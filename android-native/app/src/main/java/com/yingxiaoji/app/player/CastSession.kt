package com.yingxiaoji.app.player

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/** 投屏方式：自动直连优先 / 强制直连 / 强制手机中转 */
enum class CastMode(val value: String) {
    AUTO("auto"),
    DIRECT("direct"),
    DIRECT_CLOUD("direct_cloud"),
    RELAY("relay");

    companion object {
        fun from(raw: String?): CastMode =
            entries.firstOrNull { it.value.equals(raw, ignoreCase = true) || it.name.equals(raw, ignoreCase = true) }
                ?: AUTO
    }
}

/** 一条正在进行的投屏会话（进程内共享，前台服务与界面都读它） */
data class ActiveCast(
    val deviceId: String,
    val deviceName: String,
    val serviceType: String,
    val title: String,
    /** 当前解析后的片源地址（HH 等带签名时效） */
    val mediaUrl: String,
    /** 未解析的原始地址（如 hh://id/nid）：用于过期后重新换取新地址 */
    val rawUrl: String = "",
    /** 实际交给电视播放的地址（直连、云端代理或手机中转） */
    val playbackUrl: String,
    val relay: Boolean,
    /** 本条会话选择的投屏方式，看门狗按它决定是否允许切中转 */
    val mode: CastMode = CastMode.AUTO,
    /** 投屏前对原始地址做的直连探测结果 */
    val directProbe: Boolean = true,
    /** 经云端 /api/proxy 把片源以 http 地址交给电视：电视直拉云端，手机不参与推流，后台冻结不影响播放 */
    val viaCloudProxy: Boolean = false,
    /** 走手机中转时的原因，用于界面提示 */
    val fallbackReason: String? = null,
    /** 电视音量遥控服务地址（RenderingControl），没有则该电视不支持音量遥控 */
    val renderingControlUrl: String? = null,
    val renderingServiceType: String = "urn:schemas-upnp-org:service:RenderingControl:1",
    // —— 以下用于“回到正在投屏的视频”，把播放页的上下文一起存下来 ——
    val sourceKey: String = "",
    val sourceUrl: String? = null,
    val vodId: String = "",
    val episodeIndex: Int = 0,
    val totalEpisodes: Int = 0,
    val episodes: List<String> = emptyList(),
    val pic: String? = null,
    val typeName: String = "",
    val portrait: Boolean = false
)

/** 电视端播放状态：遥控面板与锁屏/通知都读这一份 */
data class CastPlaybackState(
    val positionSec: Long = 0L,
    val durationSec: Long = 0L,
    val isPlaying: Boolean = true,
    /** -1 表示未知/该电视不支持音量查询 */
    val volume: Int = -1,
    /** 遥控端每次主动拖动进度递增：前台服务据此重置卡死锚点，避免把 Seek 后缓冲误判成卡死 */
    val seekRevision: Long = 0L
)

object CastSession {
    private val _active = MutableStateFlow<ActiveCast?>(null)
    val active: StateFlow<ActiveCast?> = _active.asStateFlow()

    private val _playback = MutableStateFlow(CastPlaybackState())
    val playback: StateFlow<CastPlaybackState> = _playback.asStateFlow()

    internal fun set(cast: ActiveCast?) {
        _active.value = cast
        if (cast == null) _playback.value = CastPlaybackState()
    }

    internal fun updatePlayback(
        positionSec: Long? = null,
        durationSec: Long? = null,
        isPlaying: Boolean? = null,
        volume: Int? = null,
        seekRevision: Long? = null
    ) {
        val current = _playback.value
        _playback.value = current.copy(
            positionSec = positionSec ?: current.positionSec,
            durationSec = durationSec ?: current.durationSec,
            isPlaying = isPlaying ?: current.isPlaying,
            volume = volume ?: current.volume,
            seekRevision = seekRevision ?: current.seekRevision
        )
    }

    internal fun deviceOf(cast: ActiveCast): DlnaDevice =
        DlnaDevice(
            id = cast.deviceId,
            name = cast.deviceName,
            location = cast.deviceId,
            controlUrl = cast.deviceId,
            serviceType = cast.serviceType,
            renderingControlUrl = cast.renderingControlUrl,
            renderingServiceType = cast.renderingServiceType
        )
}
