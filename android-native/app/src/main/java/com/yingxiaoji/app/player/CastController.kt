package com.yingxiaoji.app.player

import android.content.Context
import com.yingxiaoji.app.data.store.AppConstants
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

/**
 * 投屏编排：
 * 1. 优先直连，电视能直接拉流时省流量、画质更稳；下发后短暂确认电视没有立即拒绝/停播；
 * 2. HH 等带 `whip=<公网 IP>` 绑定的地址不走云端代理（服务器 IP ≠ 手机公网 IP，必 403），
 *    直连不可用时回退手机本地中转（中转已移除会触发 403 的 CDN Referer）；
 * 3. 成功后拉起前台 CastService，让投屏在后台保持可控。
 */
object CastController {
    private val mutex = Mutex()

    suspend fun start(
        context: Context,
        device: DlnaDevice,
        mediaUrl: String,
        title: String,
        mode: CastMode = CastMode.AUTO,
        startPositionSec: Long = 0L,
        proxyBase: String? = null,
        rawUrl: String = "",
        // 播放页上下文：存下来后，首页投屏悬浮按钮可以准确回到这条视频
        sourceKey: String = "",
        sourceUrl: String? = null,
        vodId: String = "",
        episodeIndex: Int = 0,
        totalEpisodes: Int = 0,
        episodes: List<String> = emptyList(),
        pic: String? = null,
        typeName: String = "",
        portrait: Boolean = false
    ): Result<ActiveCast> = withContext(Dispatchers.IO) {
        mutex.withLock {
            var relayStarted = false
            var viaCloudProxy = false
            var fallbackReason: String? = null
            runCatching {
                require(CastUrlResolver.isHttpUrl(mediaUrl)) {
                    "当前地址未解析成有效直链，无法投屏"
                }
                val effectiveRaw = rawUrl.ifBlank {
                    episodes.getOrNull(episodeIndex).orEmpty().ifBlank { mediaUrl }
                }
                // HH 占位地址本身可识别为 IP 绑定（即便当前直链参数形态变了）
                val ipBound = effectiveRaw.startsWith("hh://") || CastUrlResolver.hasIpBinding(mediaUrl)
                val directProbe = if (mode == CastMode.RELAY) false else CastProbe.canDirectPlay(mediaUrl)
                var playbackUrl = mediaUrl
                var result: Result<Unit> = Result.failure(IllegalStateException("尚未尝试投屏"))
                var lastError: String? = null

                suspend fun tryDeliver(
                    targetUrl: String,
                    label: String,
                    checkState: Boolean = true
                ): Boolean {
                    val r = DlnaCastManager.castMedia(device, targetUrl, title, startPositionSec)
                    if (r.isFailure) {
                        lastError = r.exceptionOrNull()?.message ?: "${label}失败"
                        android.util.Log.w("YxjCast", "$label SetAVTransportURI 失败: $lastError")
                        return false
                    }
                    if (checkState && !verifyTvAcceptedStream(device)) {
                        lastError = "${label}后电视未进入播放"
                        android.util.Log.w("YxjCast", "$label 下发成功但电视未进入播放状态")
                        return false
                    }
                    playbackUrl = targetUrl
                    result = r
                    return true
                }

                if (mode == CastMode.RELAY) {
                    val relay = CastRelayServer.start(mediaUrl, 0, context)
                        ?: throw IllegalStateException("手机中转启动失败，请检查局域网或稍后重试")
                    relayStarted = true
                    fallbackReason = "手动选择手机中转"
                    if (!tryDeliver(relay, "手机中转", checkState = false)) {
                        throw IllegalStateException(lastError ?: "电视拒绝手机中转地址")
                    }
                } else {
                    // 1) 电视直连原始地址
                    var delivered = tryDeliver(mediaUrl, "电视直连")
                    // 部分电视不支持 TLS：尝试同域 http 直链
                    if (!delivered && mediaUrl.startsWith("https://")) {
                        val httpUrl = "http://" + mediaUrl.removePrefix("https://")
                        if (CastProbe.probeHttpDirect(httpUrl)) {
                            delivered = tryDeliver(httpUrl, "HTTP 直连")
                        }
                    }

                    // 2) 云端代理（仅非 IP 绑定地址）：电视直接拉服务器中转，手机不参与推流
                    if (!delivered && (mode == CastMode.AUTO || mode == CastMode.DIRECT_CLOUD) && !ipBound) {
                        val proxyUrl = cloudProxyUrl(mediaUrl, proxyBase)
                        if (tryDeliver(proxyUrl, "云端代理")) {
                            viaCloudProxy = true
                            delivered = true
                        }
                    }

                    // 3) 手机本地中转（IP 绑定源最可靠的兜底：电视只连手机局域网 HTTP，手机按正确公网 IP 拉流）
                    if (!delivered) {
                        if (mode == CastMode.DIRECT) {
                            throw IllegalStateException(
                                "强制直连失败：${lastError ?: "电视拒绝播放"}；地址：${CastUrlResolver.shortLabel(mediaUrl)}"
                            )
                        }
                        if (mode == CastMode.DIRECT_CLOUD) {
                            throw IllegalStateException(
                                if (ipBound) {
                                    "该源地址绑定了当前设备公网 IP，云端代理无法代拉；请改用「自动」或「手机中转」"
                                } else {
                                    "直连和云端都不行：${lastError ?: "电视拒绝播放"}；地址：${CastUrlResolver.shortLabel(mediaUrl)}"
                                }
                            )
                        }
                        val relay = CastRelayServer.start(mediaUrl, 0, context)
                        if (relay != null) {
                            fallbackReason = when {
                                ipBound -> "源地址含公网 IP 限制，已切手机本地中转"
                                directProbe -> "电视直连不可用，已切手机中转"
                                else -> "直连探测未通过，已切手机中转"
                            }
                            relayStarted = true
                            delivered = tryDeliver(relay, "手机中转兜底", checkState = false)
                        }
                    }
                    result.getOrThrow()
                }

                val active = ActiveCast(
                    deviceId = device.controlUrl,
                    deviceName = device.name,
                    serviceType = device.serviceType,
                    title = title,
                    mediaUrl = mediaUrl,
                    rawUrl = effectiveRaw,
                    playbackUrl = playbackUrl,
                    relay = relayStarted,
                    mode = mode,
                    directProbe = directProbe,
                    viaCloudProxy = viaCloudProxy,
                    fallbackReason = fallbackReason,
                    renderingControlUrl = device.renderingControlUrl,
                    renderingServiceType = device.renderingServiceType,
                    sourceKey = sourceKey,
                    sourceUrl = sourceUrl,
                    vodId = vodId,
                    episodeIndex = episodeIndex,
                    totalEpisodes = totalEpisodes,
                    episodes = episodes,
                    pic = pic,
                    typeName = typeName,
                    portrait = portrait
                )
                CastSession.set(active)
                CastSession.updatePlayback(positionSec = startPositionSec, isPlaying = true)
                // 先落盘再拉服务：服务若因进程被杀而重启，全靠这份记录把投屏接回来
                CastSessionStore.save(context, active, startPositionSec)
                CastService.start(context, active)
                active
            }.onFailure {
                if (CastSession.active.value == null) {
                    CastRelayServer.stop()
                    CastSessionStore.clear(context)
                }
            }
        }
    }

    /**
     * SOAP SetAVTransportURI 成功只代表电视收下了 URI；像云端代理拉 403 这类情况，
     * 电视会在 1~3 秒内掉到 STOPPED / NO_MEDIA_PRESENT。这里短轮询一次，及时进入下一条候选路径。
     */
    private suspend fun verifyTvAcceptedStream(device: DlnaDevice, timeoutMs: Long = 4200L): Boolean {
        delay(1100L)
        val deadline = System.currentTimeMillis() + timeoutMs
        var lastState: String? = null
        while (System.currentTimeMillis() < deadline) {
            val s = DlnaCastManager.transportState(device)?.uppercase()
            if (s != null) {
                lastState = s
                if (s == "STOPPED" || s == "NO_MEDIA_PRESENT") return false
                if (s == "PLAYING") return true
            }
            delay(550L)
        }
        // 设备不支持 GetTransportInfo（返回 null）时按 SOAP 成功处理；返回 TRANSITIONING 也继续给缓冲机会
        return lastState == null || lastState == "TRANSITIONING" || lastState == "PLAYING"
    }

    suspend fun stop(context: Context) = withContext(Dispatchers.IO) {
        mutex.withLock {
            CastSession.active.value?.let { active ->
                runCatching { DlnaCastManager.stopCast(CastSession.deviceOf(active)) }
            }
            CastRelayServer.stop()
            CastSession.set(null)
            CastService.stop(context)
        }
    }
}


/** 把原始片源包成云端代理地址：电视直拉我们的服务器，手机不参与推流。 */
private fun cloudProxyUrl(raw: String, configuredBase: String?): String {
    val base = when {
        !configuredBase.isNullOrBlank() && configuredBase != AppConstants.DIRECT_SITE_URL -> configuredBase
        else -> AppConstants.LEGACY_SITE_URL
    }.trimEnd('/')
    // 电视只认 http/file：代理地址强制走 http（legacy 本就是 http）
    val httpBase = if (base.startsWith("https://")) "http://" + base.removePrefix("https://") else base
    return "$httpBase/api/proxy?url=" + URLEncoder.encode(raw, "UTF-8")
}

/** 模拟电视侧请求：不带 Referer，只带通用 UA，判断原始地址能否被电视直接拉取。 */
private object CastProbe {
    suspend fun canDirectPlay(url: String): Boolean = withContext(Dispatchers.IO) {
        if (!url.startsWith("http://") && !url.startsWith("https://")) return@withContext false
        var conn: HttpURLConnection? = null
        val ok = runCatching {
            conn = (URL(url).openConnection() as HttpURLConnection).apply {
                connectTimeout = 2500
                readTimeout = 3500
                instanceFollowRedirects = true
                requestMethod = "GET"
                // 显式不设置 Referer/Origin，避免触发 HH 等 CDN 防盗链
                setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36")
                setRequestProperty("Range", "bytes=0-2047")
            }
            val code = conn!!.responseCode
            val type = conn!!.contentType.orEmpty().lowercase()
            code in 200..299 && !type.contains("text/html")
        }.getOrDefault(false)
        runCatching { conn?.disconnect() }
        ok
    }

    /** 探测同域 http 直链是否可用（电视不支持 TLS 时降级直连，仍不走手机中转） */
    fun probeHttpDirect(httpUrl: String): Boolean = runCatching {
        var conn: HttpURLConnection? = null
        val ok = runCatching {
            conn = (URL(httpUrl).openConnection() as HttpURLConnection).apply {
                connectTimeout = 1500
                readTimeout = 1500
                instanceFollowRedirects = false
                requestMethod = "GET"
                setRequestProperty("Range", "bytes=0-127")
                setRequestProperty("User-Agent",
                    "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36")
            }
            val code = conn!!.responseCode
            when {
                code == 200 || code == 206 -> true
                code in 301..308 -> conn!!.getHeaderField("Location")?.lowercase()?.startsWith("http://") == true
                else -> false
            }
        }.getOrDefault(false)
        runCatching { conn?.disconnect() }
        ok
    }.getOrDefault(false)
}
