package com.yingxiaoji.app.player

import android.content.Context
import android.net.Uri
import com.yingxiaoji.app.data.network.DirectApi
import com.yingxiaoji.app.data.store.AppStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import java.net.URL
import java.util.concurrent.TimeUnit

/** 投屏地址辅助：识别 HH 等 IP 绑定地址，并在后台恢复/续播时重新解析签名直链。 */
internal object CastUrlResolver {
    private val httpClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(12, TimeUnit.SECONDS)
            .readTimeout(20, TimeUnit.SECONDS)
            .followRedirects(true)
            .followSslRedirects(true)
            .build()
    }

    /** HH 的 m3u8 查询串含 whip=<解析机公网 IP>，换到服务器 IP 拉取会 403 */
    fun hasIpBinding(url: String): Boolean =
        Regex("([?&])whip=", RegexOption.IGNORE_CASE).containsMatchIn(url)

    fun hhIdNid(uriOrUrl: String): Pair<String, String>? {
        if (uriOrUrl.startsWith("hh://")) {
            val parts = uriOrUrl.removePrefix("hh://").split("/")
            if (parts.size >= 2 && parts[0].isNotBlank() && parts[1].isNotBlank()) return parts[0] to parts[1]
            return null
        }
        return runCatching {
            val u = Uri.parse(uriOrUrl)
            if (!u.path.orEmpty().endsWith("/api/hh-play")) return null
            val id = u.getQueryParameter("id").orEmpty()
            val nid = u.getQueryParameter("nid").orEmpty()
            if (id.isNotBlank() && nid.isNotBlank()) id to nid else null
        }.getOrNull()
    }

    /**
     * 返回当前可用的直链：
     * - 原始地址是 hh:// 或 /api/hh-play 时，优先重新请求签名接口换取新地址（避免后台重连用已过期的 auth_key）；
     * - 解析失败且旧地址仍是 http(s) 时退回旧地址兜底。
     */
    suspend fun resolveFresh(context: Context, cast: ActiveCast): String = withContext(Dispatchers.IO) {
        val rawFromList = cast.episodes.getOrNull(cast.episodeIndex).orEmpty()
        val raw = sequenceOf(cast.rawUrl, rawFromList, cast.mediaUrl)
            .firstOrNull { it.startsWith("hh://") || it.contains("/api/hh-play") }
            ?: cast.rawUrl.ifBlank { rawFromList.ifBlank { cast.mediaUrl } }
        val hh = hhIdNid(raw)
        if (hh != null) {
            runCatching {
                val api = DirectApi(AppStore(context.applicationContext), httpClient)
                api.resolveHhPlayUrl("hh://${hh.first}/${hh.second}")
            }.getOrNull()?.takeIf { it.startsWith("http") }?.let { return@withContext it }
        }
        if (raw.startsWith("http://") || raw.startsWith("https://")) return@withContext raw
        return@withContext cast.mediaUrl
    }

    fun isHttpUrl(url: String): Boolean = url.startsWith("http://") || url.startsWith("https://")

    fun shortLabel(url: String): String = runCatching {
        val u = URL(url)
        "${u.protocol}://${u.host}${u.path.take(24)}"
    }.getOrDefault(url.take(24))
}
