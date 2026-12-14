package com.yingxiaoji.app.player

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.app.PendingIntent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.support.v4.media.MediaBrowserCompat
import android.support.v4.media.MediaDescriptionCompat
import android.support.v4.media.MediaMetadataCompat
import android.support.v4.media.session.MediaSessionCompat
import android.support.v4.media.session.PlaybackStateCompat
import android.util.Log
import androidx.core.content.ContextCompat
import androidx.media.MediaBrowserServiceCompat
import androidx.media.session.MediaButtonReceiver
import com.yingxiaoji.app.MainActivity
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import com.google.common.util.concurrent.ListenableFuture
import kotlinx.coroutines.flow.MutableStateFlow

/**
 * 兼容层媒体浏览服务。
 *
 * 汽水音乐在卓易通里能被鸿蒙播控接走，靠的是标准的
 * MediaBrowserServiceCompat + MediaSessionCompat 通道；Media3 的
 * MediaSessionService 只暴露 androidx.media3 的 binder，卓易通不会把它
 * 当成系统媒体会话。这里补一个纯标准的 MediaBrowserService，把播放状态
 * 镜像给系统，让卓易通有机会把影小集接进鸿蒙播控/实况窗。
 *
 * 它不持有播放器，只通过 MediaController 代理现有的 PlaybackService。
 */
class LegacyMediaBrowserService : MediaBrowserServiceCompat() {

    private var session: MediaSessionCompat? = null
    private var controllerFuture: ListenableFuture<MediaController>? = null
    private var controller: MediaController? = null
    private var lastArtworkMediaId: String? = null
    private var lastArtwork: Bitmap? = null
    private var lastQueueMediaId: String? = null

    private val playerListener = object : Player.Listener {
        override fun onEvents(player: Player, events: Player.Events) {
            publishState(player)
        }
    }

    override fun onCreate() {
        super.onCreate()
        val mediaSession = MediaSessionCompat(this, TAG).apply {
            // 声明为可处理媒体键/传输控制的会话，锁屏播控才会下发播放、暂停和切歌命令。
            setFlags(
                MediaSessionCompat.FLAG_HANDLES_MEDIA_BUTTONS or
                    MediaSessionCompat.FLAG_HANDLES_TRANSPORT_CONTROLS
            )
            setMediaButtonReceiver(
                MediaButtonReceiver.buildMediaButtonPendingIntent(
                    this@LegacyMediaBrowserService,
                    PlaybackStateCompat.ACTION_PLAY_PAUSE
                )
            )
            setSessionActivity(
                PendingIntent.getActivity(
                    this@LegacyMediaBrowserService,
                    1,
                    Intent(this@LegacyMediaBrowserService, MainActivity::class.java).apply {
                        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
                        putExtra(NotchIslandManager.EXTRA_OPEN_MUSIC_PLAYER, true)
                    },
                    PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
                )
            )
            setCallback(object : MediaSessionCompat.Callback() {
                override fun onPlay() {
                    this@LegacyMediaBrowserService.controller?.play()
                }

                override fun onPause() {
                    this@LegacyMediaBrowserService.controller?.pause()
                }

                override fun onStop() {
                    this@LegacyMediaBrowserService.controller?.pause()
                }

                override fun onSkipToNext() {
                    this@LegacyMediaBrowserService.controller?.seekToNext()
                }

                override fun onSkipToPrevious() {
                    this@LegacyMediaBrowserService.controller?.seekToPrevious()
                }

                override fun onSeekTo(pos: Long) {
                    this@LegacyMediaBrowserService.controller?.seekTo(pos.coerceAtLeast(0L))
                }
            }, Handler(Looper.getMainLooper()))
            isActive = true
        }
        session = mediaSession
        setSessionToken(mediaSession.sessionToken)
        connectController()
        Log.d(TAG, "legacy media browser created")
    }

    private fun connectController() {
        val token = SessionToken(this, ComponentName(this, PlaybackService::class.java))
        val future = MediaController.Builder(this, token).buildAsync()
        controllerFuture = future
        future.addListener({
            runCatching {
                val c = future.get()
                controller = c
                c.addListener(playerListener)
                publishState(c)
                Log.d(TAG, "connected to PlaybackService")
            }.onFailure {
                Log.w(TAG, "connect PlaybackService failed: ${it.message}")
            }
        }, ContextCompat.getMainExecutor(this))
    }

    private fun publishState(player: Player) {
        val mediaSession = session ?: return
        val metadata = player.mediaMetadata
        val title = metadata.title?.toString().orEmpty()
        val artist = metadata.artist?.toString().orEmpty()
        val mediaId = player.currentMediaItem?.mediaId

        val artwork = resolveArtwork(mediaId, metadata)
        val metadataBuilder = MediaMetadataCompat.Builder()
            .putString(MediaMetadataCompat.METADATA_KEY_TITLE, title)
            .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, artist)
            .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, metadata.albumTitle?.toString().orEmpty())
            .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, player.duration.coerceAtLeast(0L))
        artwork?.let {
            metadataBuilder.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, it)
            metadataBuilder.putBitmap(MediaMetadataCompat.METADATA_KEY_ART, it)
        }
        mediaSession.setMetadata(metadataBuilder.build())

        val playbackState = when {
            player.mediaItemCount == 0 -> PlaybackStateCompat.STATE_STOPPED
            player.playbackState == Player.STATE_BUFFERING -> PlaybackStateCompat.STATE_BUFFERING
            player.playbackState == Player.STATE_ENDED -> PlaybackStateCompat.STATE_STOPPED
            player.isPlaying -> PlaybackStateCompat.STATE_PLAYING
            player.playWhenReady -> PlaybackStateCompat.STATE_BUFFERING
            else -> PlaybackStateCompat.STATE_PAUSED
        }
        val actions = PlaybackStateCompat.ACTION_PLAY or
            PlaybackStateCompat.ACTION_PAUSE or
            PlaybackStateCompat.ACTION_PLAY_PAUSE or
            PlaybackStateCompat.ACTION_SKIP_TO_NEXT or
            PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS or
            PlaybackStateCompat.ACTION_SEEK_TO or
            PlaybackStateCompat.ACTION_STOP
        mediaSession.setPlaybackState(
            PlaybackStateCompat.Builder()
                .setActions(actions)
                .setState(
                    playbackState,
                    player.currentPosition.coerceAtLeast(0L),
                    player.playbackParameters.speed,
                    SystemClock.elapsedRealtime()
                )
                .setBufferedPosition(player.bufferedPosition.coerceAtLeast(0L))
                .build()
        )

        if (mediaId != null && mediaId != lastQueueMediaId) {
            lastQueueMediaId = mediaId
            val description = MediaDescriptionCompat.Builder()
                .setMediaId(mediaId)
                .setTitle(title)
                .setSubtitle(artist)
                .apply { artwork?.let { setIconBitmap(it) } }
                .build()
            mediaSession.setQueue(
                listOf(MediaSessionCompat.QueueItem(description, 0L))
            )
        }
    }

    private fun resolveArtwork(mediaId: String?, metadata: MediaMetadata): Bitmap? {
        if (mediaId == lastArtworkMediaId) return lastArtwork
        val data = metadata.artworkData ?: run {
            lastArtworkMediaId = mediaId
            lastArtwork = null
            return null
        }
        val bitmap = runCatching {
            BitmapFactory.decodeByteArray(data, 0, data.size)
        }.getOrNull()
        lastArtworkMediaId = mediaId
        lastArtwork = bitmap
        return bitmap
    }

    override fun onGetRoot(
        clientPackageName: String,
        clientUid: Int,
        rootHints: Bundle?
    ): BrowserRoot {
        if (clientPackageName != packageName) {
            externalClient.value = clientPackageName
            Log.d(TAG, "external media browser bound: $clientPackageName / $clientUid")
        }
        return BrowserRoot(ROOT_ID, null)
    }

    override fun onLoadChildren(
        parentId: String,
        result: Result<MutableList<MediaBrowserCompat.MediaItem>>
    ) {
        val items = mutableListOf<MediaBrowserCompat.MediaItem>()
        val player = controller
        if (parentId == ROOT_ID && player != null && player.mediaItemCount > 0) {
            val metadata = player.mediaMetadata
            val description = MediaDescriptionCompat.Builder()
                .setMediaId(player.currentMediaItem?.mediaId ?: ROOT_ID)
                .setTitle(metadata.title)
                .setSubtitle(metadata.artist)
                .build()
            items.add(
                MediaBrowserCompat.MediaItem(
                    description,
                    MediaBrowserCompat.MediaItem.FLAG_PLAYABLE
                )
            )
        }
        result.sendResult(items)
    }

    override fun onDestroy() {
        controller?.removeListener(playerListener)
        controller = null
        controllerFuture?.let { runCatching { MediaController.releaseFuture(it) } }
        controllerFuture = null
        session?.run {
            isActive = false
            release()
        }
        session = null
        lastArtwork?.recycle()
        lastArtwork = null
        externalClient.value = null
        Log.d(TAG, "legacy media browser destroyed")
        super.onDestroy()
    }

    companion object {
        private const val TAG = "YXJLegacyMedia"
        private const val ROOT_ID = "yingxiaoji_music_root"

        /** 被外部包（卓易通 / 鸿蒙播控）绑定的包名；null 表示还没接上。 */
        val externalClient = MutableStateFlow<String?>(null)

        fun start(context: Context) {
            runCatching {
                context.startService(Intent(context, LegacyMediaBrowserService::class.java))
            }
        }

        fun stop(context: Context) {
            runCatching {
                context.stopService(Intent(context, LegacyMediaBrowserService::class.java))
            }
        }
    }
}
