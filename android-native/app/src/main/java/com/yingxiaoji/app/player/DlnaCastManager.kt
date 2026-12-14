package com.yingxiaoji.app.player

import android.content.Context
import android.net.wifi.WifiManager
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.URL
import java.util.concurrent.TimeUnit

data class DlnaDevice(
    val id: String,
    val name: String,
    val location: String,
    val controlUrl: String,
    /** AVTransport 服务类型：多数设备是 :1，少数只暴露 :2，SOAPACTION 必须与之一致 */
    val serviceType: String = "urn:schemas-upnp-org:service:AVTransport:1",
    /** RenderingControl 控制地址：音量遥控用；电视不暴露时为 null */
    val renderingControlUrl: String? = null,
    val renderingServiceType: String = "urn:schemas-upnp-org:service:RenderingControl:1"
)

object DlnaCastManager {
    private val http = OkHttpClient.Builder()
        .connectTimeout(5, TimeUnit.SECONDS)
        .readTimeout(6, TimeUnit.SECONDS)
        .build()

    suspend fun discoverDevices(context: Context, timeoutMs: Int = 2600): List<DlnaDevice> =
        withContext(Dispatchers.IO) {
            val wifi = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
            val lock = runCatching { wifi?.createMulticastLock("yxj_dlna")?.apply { setReferenceCounted(true); acquire() } }.getOrNull()
            val locations = linkedSetOf<String>()
            try {
                val group = InetAddress.getByName("239.255.255.250")
                val searchTargets = listOf(
                    "urn:schemas-upnp-org:service:AVTransport:1",
                    "urn:schemas-upnp-org:device:MediaRenderer:1",
                    "ssdp:all"
                )
                // 华为/鸿蒙开启 WLAN+ 或双通道加速时，未绑定 wlan 网卡的 UDP 可能走错接口导致搜不到智慧屏
                val socket = createWifiBoundSocket()
                socket.use { sock ->
                    sock.soTimeout = 700
                    repeat(2) { round ->
                        for (st in searchTargets) {
                            val msg = buildString {
                                append("M-SEARCH * HTTP/1.1\r\n")
                                append("HOST: 239.255.255.250:1900\r\n")
                                append("MAN: \"ssdp:discover\"\r\n")
                                append("MX: 2\r\n")
                                append("ST: $st\r\n\r\n")
                            }.toByteArray(Charsets.UTF_8)
                            runCatching { sock.send(DatagramPacket(msg, msg.size, group, 1900)) }
                        }
                        if (round == 0) Thread.sleep(180)
                    }

                    val deadline = System.currentTimeMillis() + timeoutMs
                    val buf = ByteArray(4096)
                    while (System.currentTimeMillis() < deadline) {
                        try {
                            val pkt = DatagramPacket(buf, buf.size)
                            sock.receive(pkt)
                            val resp = String(pkt.data, 0, pkt.length, Charsets.UTF_8)
                            val loc = Regex("(?im)^LOCATION:\\s*(.+)$").find(resp)?.groupValues?.getOrNull(1)?.trim()
                            if (!loc.isNullOrBlank()) locations.add(loc)
                        } catch (_: Exception) {
                            break
                        }
                    }
                }
            } catch (_: Exception) {
                // Ignore UDP errors on restricted networks
            } finally {
                runCatching { if (lock?.isHeld == true) lock.release() }
            }

            locations.mapNotNull { loc -> runCatching { fetchDeviceInfo(loc) }.getOrNull() }
                .distinctBy { it.controlUrl }
        }

    private fun fetchDeviceInfo(location: String): DlnaDevice? {
        val req = Request.Builder().url(location).get().build()
        val xml = http.newCall(req).execute().use { res ->
            if (!res.isSuccessful) return null
            res.body?.string() ?: return null
        }
        val friendlyName = Regex("<friendlyName>([^<]+)</friendlyName>", RegexOption.IGNORE_CASE)
            .find(xml)?.groupValues?.getOrNull(1)?.trim() ?: "DLNA 电视设备"
        // 按 <service> 块逐个找 AVTransport，:1 优先、其次 :2，避免误选到 RenderingControl
        val services = Regex("<service>[\\s\\S]*?</service>", RegexOption.IGNORE_CASE)
            .findAll(xml).map { it.value }.toList()

        fun pickServices(typeRegex: Regex): List<Pair<String, String>> = services.mapNotNull { block ->
            val type = Regex("<serviceType>([^<]+)</serviceType>", RegexOption.IGNORE_CASE)
                .find(block)?.groupValues?.getOrNull(1)?.trim() ?: return@mapNotNull null
            if (!typeRegex.matches(type)) return@mapNotNull null
            val relControl = Regex("<controlURL>([^<]+)</controlURL>", RegexOption.IGNORE_CASE)
                .find(block)?.groupValues?.getOrNull(1)?.trim() ?: return@mapNotNull null
            val controlUrl = URL(URL(location), relControl).toString()
            type to controlUrl
        }

        val avCandidates = pickServices(Regex("^urn:schemas-upnp-org:service:AVTransport:[12]$", RegexOption.IGNORE_CASE))
        val rcCandidates = pickServices(Regex("^urn:schemas-upnp-org:service:RenderingControl:[12]$", RegexOption.IGNORE_CASE))
        val picked = avCandidates.firstOrNull { it.first.endsWith(":1") } ?: avCandidates.firstOrNull() ?: return null
        val rcPicked = rcCandidates.firstOrNull { it.first.endsWith(":1") } ?: rcCandidates.firstOrNull()
        return DlnaDevice(
            id = picked.second,
            name = friendlyName,
            location = location,
            controlUrl = picked.second,
            serviceType = picked.first,
            renderingControlUrl = rcPicked?.second,
            renderingServiceType = rcPicked?.first ?: "urn:schemas-upnp-org:service:RenderingControl:1"
        )
    }

    suspend fun castMedia(
        device: DlnaDevice,
        mediaUrl: String,
        title: String,
        startPositionSec: Long = 0L
    ): Result<Unit> =
        withContext(Dispatchers.IO) {
            runCatching {
                // 兼容协议相对地址（//host/path）与站内代理路径；电视只认绝对地址
                val targetUrl = when {
                    mediaUrl.startsWith("//") -> "http:$mediaUrl"
                    else -> mediaUrl.trim()
                }
                require(targetUrl.startsWith("http://") || targetUrl.startsWith("https://")) {
                    "当前地址不是电视可直接访问的绝对地址，无法投屏"
                }
                // 上一路投屏未结束时部分电视会拒绝新的 SetAVTransportURI，先尽力 Stop 并稍等片刻
                val stopped = runCatching { sendSoap(device, "Stop", "<InstanceID>0</InstanceID>") }.isSuccess
                if (stopped) {
                    runCatching { Thread.sleep(160) }
                }

                val lower = targetUrl.lowercase()
                val isHls = lower.contains(".m3u8") || lower.contains("m3u8")
                val primary = when {
                    isHls -> "application/vnd.apple.mpegurl"
                    lower.contains(".flv") -> "video/x-flv"
                    lower.contains(".webm") -> "video/webm"
                    lower.contains(".mpd") -> "application/dash+xml"
                    else -> "video/mp4"
                }
                // 严格校验 protocolInfo 的电视会因通配或特定 MIME 返回 HTTP 500 / 402，
                // 这里依次尝试常见具体 MIME、octet-stream、通配类型，最后再用空元数据兜底。
                val mimes: List<String?> = if (isHls) {
                    listOf(primary, "application/x-mpegURL", "video/mp4", "application/octet-stream", "*/*", null)
                } else {
                    listOf(primary, "video/mp4", "application/octet-stream", "*/*", null)
                }

                var lastError: Throwable? = null
                var setOk = false
                val safeTitle = title.ifBlank { "在线视频" }
                for (mime in mimes.distinct()) {
                    try {
                        setAvTransport(device, targetUrl, safeTitle, mime)
                        setOk = true
                        break
                    } catch (e: Exception) {
                        lastError = e
                    }
                }
                if (!setOk) throw lastError ?: IllegalStateException("电视拒绝 SetAVTransportURI")

                sendSoap(device, "Play", "<InstanceID>0</InstanceID><Speed>1</Speed>")

                // 续播：华为智慧屏等设备刚切片时处于 TRANSITIONING，立即 Seek 会报 701；先等其进入 PLAYING 再 Seek
                if (startPositionSec > 3L) {
                    waitUntilStatePlaying(device, 2600L)
                    runCatching {
                        sendSoap(
                            device,
                            "Seek",
                            "<InstanceID>0</InstanceID><Unit>REL_TIME</Unit><Target>${formatHms(startPositionSec)}</Target>"
                        )
                    }
                }
            }
        }

    private suspend fun waitUntilStatePlaying(device: DlnaDevice, timeoutMs: Long) {
        val deadline = System.currentTimeMillis() + timeoutMs
        while (System.currentTimeMillis() < deadline) {
            if (transportState(device)?.uppercase() == "PLAYING") return
            kotlinx.coroutines.delay(250)
        }
    }

    private fun formatHms(totalSec: Long): String {
        val h = totalSec / 3600
        val m = (totalSec % 3600) / 60
        val s = totalSec % 60
        return "%02d:%02d:%02d".format(h, m, s)
    }

    private fun setAvTransport(
        device: DlnaDevice,
        mediaUrl: String,
        title: String,
        mime: String?
    ) {
        val escapedUrl = escapeXml(mediaUrl)
        val metadata = if (mime == null) {
            ""
        } else {
            val didl = escapeXml(
                """<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" xmlns:dlna="urn:schemas-dlna-org:metadata-1-0/"><item id="0" parentID="-1" restricted="1"><dc:title>${escapeXml(title)}</dc:title><upnp:class>object.item.videoItem</upnp:class><res protocolInfo="http-get:*:$mime:*">$escapedUrl</res></item></DIDL-Lite>"""
            )
            didl
        }
        sendSoap(
            device,
            "SetAVTransportURI",
            "<InstanceID>0</InstanceID><CurrentURI>$escapedUrl</CurrentURI><CurrentURIMetaData>$metadata</CurrentURIMetaData>"
        )
    }

    suspend fun pauseCast(device: DlnaDevice): Result<Unit> =
        withContext(Dispatchers.IO) {
            runCatching {
                sendSoap(device, "Pause", "<InstanceID>0</InstanceID>")
                Unit
            }
        }

    suspend fun resumeCast(device: DlnaDevice): Result<Unit> =
        withContext(Dispatchers.IO) {
            runCatching {
                sendSoap(device, "Play", "<InstanceID>0</InstanceID><Speed>1</Speed>")
                Unit
            }
        }

    suspend fun stopCast(device: DlnaDevice): Result<Unit> =
        withContext(Dispatchers.IO) {
            runCatching {
                sendSoap(device, "Stop", "<InstanceID>0</InstanceID>")
                Unit
            }
        }

    /** 电视端跳转进度（遥控拖动进度条用）。 */
    suspend fun seekTo(device: DlnaDevice, seconds: Long): Result<Unit> =
        withContext(Dispatchers.IO) {
            runCatching {
                val target = formatHms(seconds.coerceAtLeast(0L))
                sendSoap(
                    device,
                    "Seek",
                    "<InstanceID>0</InstanceID><Unit>REL_TIME</Unit><Target>$target</Target>"
                )
                Unit
            }
        }

    /** 电视音量遥控（RenderingControl）。电视没暴露该服务时明确报错。 */
    suspend fun setVolume(device: DlnaDevice, percent: Int): Result<Unit> =
        withContext(Dispatchers.IO) {
            runCatching {
                val url = device.renderingControlUrl
                    ?: throw IllegalStateException("这台电视不支持音量遥控")
                sendSoapTo(
                    url,
                    device.renderingServiceType,
                    "SetVolume",
                    "<InstanceID>0</InstanceID><Channel>Master</Channel><DesiredVolume>${percent.coerceIn(0, 100)}</DesiredVolume>"
                )
                Unit
            }
        }

    /** 查询电视当前音量，遥控面板打开时用来对齐滑杆。 */
    suspend fun getVolume(device: DlnaDevice): Int? = withContext(Dispatchers.IO) {
        runCatching {
            val url = device.renderingControlUrl ?: return@runCatching null
            val body = sendSoapTo(
                url,
                device.renderingServiceType,
                "GetVolume",
                "<InstanceID>0</InstanceID><Channel>Master</Channel>"
            )
            Regex("<CurrentVolume>([^<]+)</CurrentVolume>", RegexOption.IGNORE_CASE)
                .find(body)?.groupValues?.getOrNull(1)?.trim()?.toIntOrNull()
        }.getOrNull()
    }

    private fun createWifiBoundSocket(): DatagramSocket {
        val wlanIp = runCatching {
            java.net.NetworkInterface.getNetworkInterfaces().toList()
                .filter { it.isUp && !it.isLoopback }
                .sortedBy { if (it.name.startsWith("wlan")) 0 else 1 }
                .asSequence()
                .flatMap { it.inetAddresses.toList().asSequence() }
                .filterIsInstance<java.net.Inet4Address>()
                .firstOrNull { !it.isLoopbackAddress && it.isSiteLocalAddress }
        }.getOrNull()
        if (wlanIp != null) {
            runCatching { return DatagramSocket(0, wlanIp) }
        }
        return DatagramSocket()
    }

    private fun sendSoap(device: DlnaDevice, action: String, innerXml: String): String =
        sendSoapTo(device.controlUrl, device.serviceType, action, innerXml)

    private fun sendSoapTo(
        controlUrl: String,
        serviceType: String,
        action: String,
        innerXml: String
    ): String {
        val envelope = """<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">
  <s:Body>
    <u:$action xmlns:u="$serviceType">
      $innerXml
    </u:$action>
  </s:Body>
</s:Envelope>"""
        val req = Request.Builder()
            .url(controlUrl)
            .header("SOAPACTION", "\"$serviceType#$action\"")
            .header("User-Agent", "YingXiaoJi/1.0 DLNA/1.0 UPnP/1.0")
            .header("Accept-Encoding", "identity")
            .header("Connection", "close")
            .post(envelope.toRequestBody("text/xml; charset=\"utf-8\"".toMediaType()))
            .build()
        http.newCall(req).execute().use { res ->
            val body = runCatching { res.body?.string() }.getOrNull().orEmpty()
            val fault = !res.isSuccessful || body.contains("<s:Fault") || body.contains("<UPnPError")
            if (fault) {
                val code = Regex("<errorCode>([\\s\\S]*?)</errorCode>").find(body)
                    ?.groupValues?.getOrNull(1)?.trim()
                val desc = Regex("<errorDescription>([\\s\\S]*?)</errorDescription>").find(body)
                    ?.groupValues?.getOrNull(1)?.trim()
                    ?: Regex("<faultstring>([\\s\\S]*?)</faultstring>", RegexOption.IGNORE_CASE).find(body)
                        ?.groupValues?.getOrNull(1)?.trim()
                // 有些电视只回一个空 500，把响应里可读文字截一小段带出来，便于判断原因
                val snippet = if (code.isNullOrBlank() && desc.isNullOrBlank()) {
                    body.replace(Regex("<[^>]+>"), " ").replace(Regex("\\s+"), " ").trim().take(120)
                } else ""
                val detail = buildString {
                    append("投屏指令 $action 失败 (HTTP ${res.code}")
                    if (!code.isNullOrBlank()) append(", code=$code")
                    if (!desc.isNullOrBlank()) append(", $desc")
                    if (snippet.isNotBlank()) append(", $snippet")
                    append(")")
                    if (res.code == 500) append("；电视可能不支持当前片源格式或地址")
                }
                throw IllegalStateException(detail)
            }
            return body
        }
    }

    /** 查询电视当前播放状态，用于直连结果校验和后台看门狗。 */
    suspend fun transportState(device: DlnaDevice): String? = withContext(Dispatchers.IO) {
        runCatching {
            val body = sendSoap(device, "GetTransportInfo", "<InstanceID>0</InstanceID>")
            Regex("<CurrentTransportState>([^<]+)</CurrentTransportState>", RegexOption.IGNORE_CASE)
                .find(body)?.groupValues?.getOrNull(1)?.trim()
        }.getOrNull()
    }

    data class DlnaPositionInfo(val positionSec: Long, val durationSec: Long)

    /** 查询电视当前进度与总时长，断流恢复时从原位置续播并识别是否自然播完。 */
    suspend fun positionInfo(device: DlnaDevice): DlnaPositionInfo? = withContext(Dispatchers.IO) {
        runCatching {
            val body = sendSoap(device, "GetPositionInfo", "<InstanceID>0</InstanceID>")
            val relHms = Regex("<RelTime>([^<]+)</RelTime>", RegexOption.IGNORE_CASE)
                .find(body)?.groupValues?.getOrNull(1)?.trim() ?: return@runCatching null
            val durHms = Regex("<TrackDuration>([^<]+)</TrackDuration>", RegexOption.IGNORE_CASE)
                .find(body)?.groupValues?.getOrNull(1)?.trim()
            val pos = parseHms(relHms) ?: return@runCatching null
            val dur = durHms?.let(::parseHms) ?: 0L
            DlnaPositionInfo(pos, dur)
        }.getOrNull()
    }

    /** 查询电视当前进度，断流恢复时从原位置续播。 */
    suspend fun positionSec(device: DlnaDevice): Long? = positionInfo(device)?.positionSec

    private fun parseHms(hms: String): Long? {
        if (hms.equals("NOT_IMPLEMENTED", ignoreCase = true)) return null
        val parts = hms.split(":").mapNotNull { it.trim().toLongOrNull() }
        return when (parts.size) {
            3 -> parts[0] * 3600 + parts[1] * 60 + parts[2]
            2 -> parts[0] * 60 + parts[1]
            1 -> parts[0]
            else -> null
        }
    }

    suspend fun waitUntilPlaying(device: DlnaDevice, timeoutMs: Long = 4000L): Boolean =
        withContext(Dispatchers.IO) {
            val deadline = System.currentTimeMillis() + timeoutMs
            while (System.currentTimeMillis() < deadline) {
                when (transportState(device)?.uppercase()) {
                    "PLAYING", "PAUSED_PLAYBACK", "TRANSITIONING" -> return@withContext true
                }
                kotlinx.coroutines.delay(350)
            }
            false
        }

    private fun escapeXml(s: String): String = s
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace("\"", "&quot;")
        .replace("'", "&apos;")
}
