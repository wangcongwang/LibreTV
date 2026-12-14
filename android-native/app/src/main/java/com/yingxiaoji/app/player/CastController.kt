package com.yingxiaoji.app.player

import android.content.Context
import com.yingxiaoji.app.data.store.AppConstants
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/**
 * 投屏编排：
 * 1. 优先直连，电视能直接拉流时省流量、画质更稳；
 * 2. 直连被拒时，按模式选择云端代理或手机中转；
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
                val directProbe = if (mode == CastMode.RELAY) false else CastProbe.canDirectPlay(mediaUrl)
                var playbackUrl = mediaUrl
                var result: Result<Unit>

                if (mode == CastMode.RELAY) {
                    // 强制手机中转：中转起不来就直接报错，不再偷偷改直连
                    val relay = CastRelayServer.start(mediaUrl)
                        ?: throw IllegalStateException("手机中转启动失败，请检查局域网或稍后重试")
                    playbackUrl = relay
                    relayStarted = true
                    fallbackReason = "手动选择手机中转"
                    result = DlnaCastManager.castMedia(device, relay, title, startPositionSec)
                } else {
                    // 先直连下发；SOAP 成功即算直连已交付，不再因短时间内未上报 PLAYING 就误切中转
                    result = DlnaCastManager.castMedia(device, mediaUrl, title, startPositionSec)
                    var directErr = result.exceptionOrNull()?.message
                    // 部分电视不支持 TLS：先探测同域 http 直链，能用就仍由电视直拉，不进手机中转
                    if (result.isFailure && mediaUrl.startsWith("https://")) {
                        val httpUrl = "http://" + mediaUrl.removePrefix("https://")
                        if (CastProbe.probeHttpDirect(httpUrl)) {
                            val httpResult = DlnaCastManager.castMedia(device, httpUrl, title, startPositionSec)
                            if (httpResult.isSuccess) {
                                result = httpResult
                                playbackUrl = httpUrl
                                directErr = null
                            } else {
                                directErr = httpResult.exceptionOrNull()?.message
                            }
                        }
                    }
                    if (result.isFailure && (mode == CastMode.AUTO || mode == CastMode.DIRECT_CLOUD)) {
                        // 自动/直连+云端：电视直拉云端服务器，手机只发控制指令，不进手机中转。
                        val proxyUrl = cloudProxyUrl(mediaUrl, proxyBase)
                        val cloudResult = DlnaCastManager.castMedia(device, proxyUrl, title, startPositionSec)
                        if (cloudResult.isSuccess) {
                            result = cloudResult
                            playbackUrl = proxyUrl
                            viaCloudProxy = true
                            directErr = null
                        } else {
                            directErr = cloudResult.exceptionOrNull()?.message
                        }
                    }
                    if (result.isFailure) {
                        // 把电视返回的真实错误码/描述带到面板，避免只显示笼统的“电视拒绝直连”
                        val sig = runCatching {
                            val u = URL(mediaUrl)
                            "${u.protocol}://${u.host}${u.path.take(28)}"
                        }.getOrDefault(mediaUrl.take(28))
                        fallbackReason = when {
                            directErr != null -> "直连被拒：$directErr；地址：$sig"
                            !directProbe -> "直连探测未通过；地址：$sig"
                            else -> "电视拒绝直连；地址：$sig"
                        }
                        android.util.Log.w("YxjCast", "直连失败 fallback=$fallbackReason")
                        if (mode == CastMode.DIRECT) {
                            // 强制直连：失败就明确报错，绝不自动切手机中转
                            throw IllegalStateException(
                                "强制直连失败：${directErr ?: "电视拒绝播放"}；地址：$sig"
                            )
                        }
                        if (mode == CastMode.DIRECT_CLOUD) {
                            // 直连+云端：云端也失败就停在云端，不再退回手机中转
                            throw IllegalStateException(
                                "直连和云端都不行：${directErr ?: "电视拒绝播放"}；地址：$sig"
                            )
                        }
                        val relay = CastRelayServer.start(mediaUrl)
                        if (relay != null) {
                            relayStarted = true
                            playbackUrl = relay
                            result = DlnaCastManager.castMedia(device, relay, title, startPositionSec)
                        }
                    }
                }
                result.getOrThrow()

                val active = ActiveCast(
                    deviceId = device.controlUrl,
                    deviceName = device.name,
                    serviceType = device.serviceType,
                    title = title,
                    mediaUrl = mediaUrl,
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
