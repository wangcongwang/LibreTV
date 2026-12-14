package com.yingxiaoji.app.player

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.graphics.BitmapFactory
import android.os.Build
import androidx.annotation.OptIn
import androidx.core.app.NotificationCompat
import androidx.core.graphics.drawable.IconCompat
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.CommandButton
import androidx.media3.session.MediaNotification
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaStyleNotificationHelper
import com.google.common.collect.ImmutableList
import com.yingxiaoji.app.R

/**
 * 音乐前台服务通知：
 * - 锁屏/后台/灵动岛显示当前歌曲、歌手与封面；
 * - 上一首 / 播放暂停 / 下一首通过 MediaSession 下发，与 App 内播放状态实时同步；
 * - 配合 PlaybackService.startForeground 在后台持续保活并展示媒体控制。
 */
@OptIn(UnstableApi::class)
class MusicNotificationProvider(private val context: Context) : MediaNotification.Provider {

    override fun createNotification(
        session: MediaSession,
        mediaButtons: ImmutableList<CommandButton>,
        actionFactory: MediaNotification.ActionFactory,
        callback: MediaNotification.Provider.Callback
    ): MediaNotification {
        ensureChannel(context, context.getString(R.string.notification_channel_music))
        val player = session.player
        val metadata = player.mediaMetadata
        val title = metadata.title?.takeIf { it.isNotBlank() } ?: "影小集音乐"
        val artist = metadata.artist?.takeIf { it.isNotBlank() } ?: "正在播放"

        val builder = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification_music)
            .setContentTitle(title)
            .setContentText(artist)
            .setSubText("影小集")
            .setContentIntent(session.sessionActivity)
            .setOngoing(player.isPlaying || player.playWhenReady)
            .setAutoCancel(false)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setSilent(true)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setCategory(NotificationCompat.CATEGORY_TRANSPORT)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)

        metadata.artworkData?.let { data ->
            runCatching { BitmapFactory.decodeByteArray(data, 0, data.size) }.getOrNull()?.let {
                builder.setLargeIcon(it)
            }
        }

        val compactIndices = mutableListOf<Int>()
        if (player.isCommandAvailable(Player.COMMAND_SEEK_TO_PREVIOUS)) {
            compactIndices.add(compactIndices.size)
            builder.addAction(
                actionFactory.createMediaAction(
                    session,
                    IconCompat.createWithResource(context, android.R.drawable.ic_media_previous),
                    "上一首",
                    Player.COMMAND_SEEK_TO_PREVIOUS
                )
            )
        }
        val playIcon = if (player.isPlaying) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play
        compactIndices.add(compactIndices.size)
        builder.addAction(
            actionFactory.createMediaAction(
                session,
                IconCompat.createWithResource(context, playIcon),
                if (player.isPlaying) "暂停" else "播放",
                Player.COMMAND_PLAY_PAUSE
            )
        )
        if (player.isCommandAvailable(Player.COMMAND_SEEK_TO_NEXT)) {
            compactIndices.add(compactIndices.size)
            builder.addAction(
                actionFactory.createMediaAction(
                    session,
                    IconCompat.createWithResource(context, android.R.drawable.ic_media_next),
                    "下一首",
                    Player.COMMAND_SEEK_TO_NEXT
                )
            )
        }

        builder.setStyle(
            MediaStyleNotificationHelper.MediaStyle(session)
                .setShowActionsInCompactView(*compactIndices.toIntArray())
        )
        return MediaNotification(NOTIFICATION_ID, builder.build())
    }

    override fun handleCustomCommand(session: MediaSession, action: String, extras: android.os.Bundle): Boolean = false

    companion object {
        const val CHANNEL_ID = "yingxiaoji_music_v2"
        const val NOTIFICATION_ID = 2101

        fun ensureChannel(context: Context, channelName: String) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
            val nm = context.getSystemService(NotificationManager::class.java) ?: return
            val channel = NotificationChannel(
                CHANNEL_ID,
                channelName,
                NotificationManager.IMPORTANCE_DEFAULT
            ).apply {
                description = "后台播放音乐时显示当前歌曲与播放控制"
                setShowBadge(false)
                setSound(null, null)
                enableVibration(false)
                lockscreenVisibility = android.app.Notification.VISIBILITY_PUBLIC
            }
            nm.createNotificationChannel(channel)
        }
    }
}
