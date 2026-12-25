package com.yingxiaoji.app.player

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * 投屏遥控：播放/暂停、拖动进度、电视音量。
 * 所有指令都直接发给电视（DLNA），手机端只做遥控器，不参与播放。
 */
object CastRemote {
    suspend fun setPlaying(cast: ActiveCast, playing: Boolean): Result<Unit> =
        withContext(Dispatchers.IO) {
            runCatching {
                val device = CastSession.deviceOf(cast)
                if (playing) {
                    DlnaCastManager.resumeCast(device).getOrThrow()
                } else {
                    DlnaCastManager.pauseCast(device).getOrThrow()
                }
                CastSession.updatePlayback(isPlaying = playing)
                Unit
            }
        }

    suspend fun seekTo(cast: ActiveCast, seconds: Long): Result<Unit> =
        withContext(Dispatchers.IO) {
            runCatching {
                val target = seconds.coerceAtLeast(0L)
                DlnaCastManager.seekTo(CastSession.deviceOf(cast), target).getOrThrow()
                CastSession.updatePlayback(positionSec = target, seekRevision = CastSession.playback.value.seekRevision + 1)
                Unit
            }
        }

    suspend fun setVolume(cast: ActiveCast, percent: Int): Result<Unit> =
        withContext(Dispatchers.IO) {
            runCatching {
                val target = percent.coerceIn(0, 100)
                DlnaCastManager.setVolume(CastSession.deviceOf(cast), target).getOrThrow()
                CastSession.updatePlayback(volume = target)
                Unit
            }
        }
}
