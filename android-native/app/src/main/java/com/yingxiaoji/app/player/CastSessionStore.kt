package com.yingxiaoji.app.player

import android.content.Context
import org.json.JSONObject

/**
 * 投屏会话持久化。
 *
 * 之前投屏状态只存在 CastSession 的内存 StateFlow 里，一旦进程被系统回收
 * （国产 ROM 切后台、锁屏、清理后台都会），服务用 START_STICKY 被拉起来时
 * CastSession 已经是空的，只能 stopSelf —— 电视那头画面就永远停在最后一帧。
 * 这里把会话落到 SharedPreferences，服务重启时能自己把投屏接回去。
 */
object CastSessionStore {
    private const val PREF_NAME = "yjx_cast_session_v1"
    private const val KEY_ACTIVE = "active"

    /** 超过这个时间的会话不再自动恢复，避免第二天打开 App 突然把电视点亮 */
    private const val MAX_AGE_MS = 12 * 60 * 60 * 1000L

    fun save(context: Context, cast: ActiveCast, positionSec: Long) {
        runCatching {
            val json = JSONObject().apply {
                put("deviceId", cast.deviceId)
                put("deviceName", cast.deviceName)
                put("serviceType", cast.serviceType)
                put("title", cast.title)
                put("mediaUrl", cast.mediaUrl)
                put("rawUrl", cast.rawUrl.ifBlank { cast.mediaUrl })
                put("playbackUrl", cast.playbackUrl)
                put("relay", cast.relay)
                put("mode", cast.mode.value)
                put("directProbe", cast.directProbe)
                put("viaCloudProxy", cast.viaCloudProxy)
                put("fallbackReason", cast.fallbackReason ?: "")
                put("renderingControlUrl", cast.renderingControlUrl ?: "")
                put("renderingServiceType", cast.renderingServiceType)
                put("sourceKey", cast.sourceKey)
                put("sourceUrl", cast.sourceUrl ?: "")
                put("vodId", cast.vodId)
                put("episodeIndex", cast.episodeIndex)
                put("totalEpisodes", cast.totalEpisodes)
                put("episodes", org.json.JSONArray(cast.episodes))
                put("pic", cast.pic ?: "")
                put("typeName", cast.typeName)
                put("portrait", cast.portrait)
                put("position", positionSec.coerceAtLeast(0L))
                put("savedAt", System.currentTimeMillis())
            }
            prefs(context).edit().putString(KEY_ACTIVE, json.toString()).apply()
        }
    }

    fun load(context: Context): ActiveCast? = runCatching {
        val raw = prefs(context).getString(KEY_ACTIVE, null) ?: return null
        val json = JSONObject(raw)
        val age = System.currentTimeMillis() - json.optLong("savedAt", 0L)
        if (age < 0L || age > MAX_AGE_MS) {
            clear(context)
            return null
        }
        val mediaUrl = json.optString("mediaUrl")
        val controlUrl = json.optString("deviceId")
        if (mediaUrl.isBlank() || controlUrl.isBlank()) return null
        ActiveCast(
            deviceId = controlUrl,
            deviceName = json.optString("deviceName", "电视"),
            serviceType = json.optString(
                "serviceType",
                "urn:schemas-upnp-org:service:AVTransport:1"
            ),
            title = json.optString("title", "正在投屏"),
            mediaUrl = mediaUrl,
            rawUrl = json.optString("rawUrl").takeIf { it.isNotBlank() } ?: mediaUrl,
            playbackUrl = json.optString("playbackUrl", mediaUrl),
            relay = json.optBoolean("relay", false),
            mode = CastMode.from(json.optString("mode", "auto")),
            directProbe = json.optBoolean("directProbe", true),
            viaCloudProxy = json.optBoolean("viaCloudProxy", false),
            fallbackReason = json.optString("fallbackReason").takeIf { it.isNotBlank() },
            renderingControlUrl = json.optString("renderingControlUrl").takeIf { it.isNotBlank() },
            renderingServiceType = json.optString(
                "renderingServiceType",
                "urn:schemas-upnp-org:service:RenderingControl:1"
            ),
            sourceKey = json.optString("sourceKey"),
            sourceUrl = json.optString("sourceUrl").takeIf { it.isNotBlank() },
            vodId = json.optString("vodId"),
            episodeIndex = json.optInt("episodeIndex", 0),
            totalEpisodes = json.optInt("totalEpisodes", 0),
            episodes = json.optJSONArray("episodes")?.let { arr ->
                (0 until arr.length()).mapNotNull { i -> arr.optString(i).takeIf { it.isNotBlank() } }
            }.orEmpty(),
            pic = json.optString("pic").takeIf { it.isNotBlank() },
            typeName = json.optString("typeName"),
            portrait = json.optBoolean("portrait", false)
        )
    }.getOrNull()

    fun savedPositionSec(context: Context): Long = runCatching {
        val raw = prefs(context).getString(KEY_ACTIVE, null) ?: return 0L
        JSONObject(raw).optLong("position", 0L)
    }.getOrDefault(0L)

    fun clear(context: Context) {
        runCatching { prefs(context).edit().remove(KEY_ACTIVE).apply() }
    }

    private fun prefs(context: Context) =
        context.applicationContext.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
}
