package com.yingxiaoji.app.player

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import androidx.annotation.OptIn
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import com.yingxiaoji.app.MainActivity
import com.yingxiaoji.app.R

class PlaybackService : MediaSessionService() {
    private var mediaSession: MediaSession? = null
    private lateinit var notificationProvider: MusicNotificationProvider
    private var wakeLock: PowerManager.WakeLock? = null
    private val mainHandler = Handler(Looper.getMainLooper())

    private fun updateWakeLock(active: Boolean) {
        runCatching {
            if (!active) {
                wakeLock?.let { if (it.isHeld) it.release() }
                return
            }
            if (wakeLock?.isHeld == true) return
            val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return
            val lock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "yxj:musicPlayback")
            lock.setReferenceCounted(false)
            lock.acquire()
            wakeLock = lock
        }
    }

    @OptIn(UnstableApi::class)
    override fun onCreate() {
        super.onCreate()
        MusicNotificationProvider.ensureChannel(
            this,
            getString(R.string.notification_channel_music)
        )
        notificationProvider = MusicNotificationProvider(this)
        setMediaNotificationProvider(notificationProvider)

        val httpFactory = DefaultHttpDataSource.Factory()
            .setAllowCrossProtocolRedirects(true)
            .setConnectTimeoutMs(12_000)
            .setReadTimeoutMs(20_000)
            .setUserAgent(
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
            )
        val dataSourceFactory = DefaultDataSource.Factory(this, httpFactory)

        val exoPlayer = ExoPlayer.Builder(this)
            .setMediaSourceFactory(DefaultMediaSourceFactory(dataSourceFactory))
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                    .setUsage(C.USAGE_MEDIA)
                    .build(),
                true
            )
            .setHandleAudioBecomingNoisy(true)
            .build()

        // 鸿蒙 / EMUI 息屏后容易冻结网络与 CPU：持有播放唤醒锁，保证锁屏继续拉流
        runCatching { exoPlayer.setWakeMode(C.WAKE_MODE_NETWORK) }

        // 包装 ForwardingPlayer，使通知栏 / 锁屏 / 蓝牙耳机 / 灵动岛的上一首、下一首直接触发歌单切换
        val sessionPlayer = object : ForwardingPlayer(exoPlayer) {
            override fun getAvailableCommands(): Player.Commands {
                return super.getAvailableCommands().buildUpon()
                    .addAll(
                        Player.COMMAND_SEEK_TO_PREVIOUS,
                        Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM,
                        Player.COMMAND_SEEK_TO_NEXT,
                        Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM
                    )
                    .build()
            }

            override fun isCommandAvailable(command: Int): Boolean {
                return when (command) {
                    Player.COMMAND_SEEK_TO_PREVIOUS,
                    Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM,
                    Player.COMMAND_SEEK_TO_NEXT,
                    Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM -> true
                    else -> super.isCommandAvailable(command)
                }
            }

            override fun seekToNext() {
                onSkipNext?.invoke() ?: super.seekToNext()
            }

            override fun seekToNextMediaItem() {
                onSkipNext?.invoke() ?: super.seekToNextMediaItem()
            }

            override fun seekToPrevious() {
                onSkipPrev?.invoke() ?: super.seekToPrevious()
            }

            override fun seekToPreviousMediaItem() {
                onSkipPrev?.invoke() ?: super.seekToPreviousMediaItem()
            }
        }

        val sessionActivity = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
                // 点控制中心 / 锁屏媒体卡时直接展开 App 内音乐播放器
                putExtra(NotchIslandManager.EXTRA_OPEN_MUSIC_PLAYER, true)
            },
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        exoPlayer.addListener(object : Player.Listener {
            override fun onIsPlayingChanged(isPlaying: Boolean) {
                updateWakeLock(isPlaying || exoPlayer.playWhenReady)
                mediaSession?.let { session ->
                    if (exoPlayer.mediaItemCount > 0) {
                        onUpdateNotification(session, isPlaying || exoPlayer.playWhenReady)
                    }
                }
            }

            override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
                updateWakeLock(playWhenReady || exoPlayer.isPlaying)
            }

            override fun onPlaybackStateChanged(playbackState: Int) {
                if (playbackState == Player.STATE_ENDED) {
                    // 播完一首：保持唤醒锁与前台通知，直接交给管理器解析下一首，避免后台被冻结导致中断
                    mediaSession?.let { session ->
                        if (exoPlayer.mediaItemCount > 0) {
                            onUpdateNotification(session, true)
                        }
                    }
                    mainHandler.post { onTrackEnded?.invoke() }
                    return
                }
                if (playbackState == Player.STATE_READY || playbackState == Player.STATE_BUFFERING) {
                    updateWakeLock(exoPlayer.playWhenReady || exoPlayer.isPlaying)
                    mediaSession?.let { session ->
                        if (exoPlayer.mediaItemCount > 0) {
                            onUpdateNotification(session, exoPlayer.isPlaying || exoPlayer.playWhenReady)
                        }
                    }
                }
            }

            override fun onMediaMetadataChanged(mediaMetadata: androidx.media3.common.MediaMetadata) {
                mediaSession?.let { session ->
                    if (exoPlayer.mediaItemCount > 0) {
                        onUpdateNotification(session, exoPlayer.isPlaying || exoPlayer.playWhenReady)
                    }
                }
            }
        })

        mediaSession = MediaSession.Builder(this, sessionPlayer)
            .setSessionActivity(sessionActivity)
            .build()
    }

    @OptIn(UnstableApi::class)
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP_FOREGROUND) {
            updateWakeLock(false)
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
            stopSelf()
            return START_NOT_STICKY
        }
        updateWakeLock(mediaSession?.player?.playWhenReady == true || mediaSession?.player?.isPlaying == true)
        // 通过 startForegroundService 启动时立即调用 startForeground，避免 Android 12+ 前台超时异常；
        // 随后歌曲开始播放时，MediaSessionService 会通过 MusicNotificationProvider 自动刷新为带媒体控制按钮的通知。
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && (mediaSession?.player?.mediaItemCount ?: 0) == 0) {
            val placeholder = NotificationCompat.Builder(this, MusicNotificationProvider.CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_notification_music)
                .setContentTitle("影小集")
                .setContentText("正在准备播放音乐...")
                .setContentIntent(mediaSession?.sessionActivity)
                .setSilent(true)
                .setPriority(NotificationCompat.PRIORITY_DEFAULT)
                .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
                .build()
            val fgType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
            } else 0
            ServiceCompat.startForeground(this, MusicNotificationProvider.NOTIFICATION_ID, placeholder, fgType)
        } else {
            mediaSession?.let { session ->
                onUpdateNotification(session, session.player.isPlaying || session.player.playWhenReady)
            }
        }
        return super.onStartCommand(intent, flags, startId)
    }

    @OptIn(UnstableApi::class)
    override fun onUpdateNotification(session: MediaSession, startInForegroundRequired: Boolean) {
        // 无论前台还是后台播放，都交由 MediaSessionService + MusicNotificationProvider 更新通知并维持前台服务
        super.onUpdateNotification(
            session,
            startInForegroundRequired || session.player.isPlaying || session.player.playWhenReady
        )
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? = mediaSession

    override fun onTaskRemoved(rootIntent: Intent?) {
        val player = mediaSession?.player
        if (player == null || !player.playWhenReady || player.mediaItemCount == 0) {
            stopSelf()
        }
    }

    override fun onDestroy() {
        updateWakeLock(false)
        mainHandler.removeCallbacksAndMessages(null)
        mediaSession?.run {
            player.release()
            release()
            mediaSession = null
        }
        super.onDestroy()
    }

    companion object {
        const val ACTION_STOP_FOREGROUND = "com.yingxiaoji.app.action.STOP_MUSIC_FOREGROUND"
        var onSkipNext: (() -> Unit)? = null
        var onSkipPrev: (() -> Unit)? = null
        var onTrackEnded: (() -> Unit)? = null

        fun startForeground(context: Context) {
            val intent = Intent(context, PlaybackService::class.java)
            ContextCompat.startForegroundService(context, intent)
        }

        fun stopForegroundService(context: Context) {
            val intent = Intent(context, PlaybackService::class.java).apply {
                action = ACTION_STOP_FOREGROUND
            }
            runCatching { context.startService(intent) }
        }
    }
}
