package com.yingxiaoji.app.player

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.provider.Settings
import android.support.v4.media.MediaMetadataCompat
import android.support.v4.media.session.MediaSessionCompat
import android.support.v4.media.session.PlaybackStateCompat
import android.util.Log
import android.graphics.PixelFormat
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import androidx.media.app.NotificationCompat.MediaStyle
import com.yingxiaoji.app.MainActivity
import com.yingxiaoji.app.R
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.util.concurrent.atomic.AtomicBoolean

/**
 * 投屏前台服务：
 * - 以 mediaPlayback|connectedDevice 前台服务运行，并绑定 MediaSessionCompat（鸿蒙/EMUI 后台白名单识别依据）；
 * - 持有 WakeLock + Wi-Fi 低延迟锁，并在网络恢复时重建中转；
 * - 看门狗每 6 秒检查一次电视状态，覆盖三类异常：
 *   ① 中转监听掉了 → 重建并续播；
 *   ② 电视报 STOPPED / NO_MEDIA_PRESENT（非自然播完）→ 连续两次后自动续播；
 *   ③ **电视卡在最后一帧但状态仍是 PLAYING（进度长时间不前进）→ 直接重下播放地址续播**，
 *      这是「投屏后切后台/锁屏电视卡住」最常见也最容易被漏掉的一种；
 * - 进程被系统回收后，服务被 START_STICKY 拉起时从 CastSessionStore 恢复会话并自动续播。
 */
class CastService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var wakeLock: PowerManager.WakeLock? = null
    private var wifiLock: WifiManager.WifiLock? = null
    private var networkCallback: ConnectivityManager.NetworkCallback? = null
    private var mediaSession: MediaSessionCompat? = null
    private val restoring = AtomicBoolean(false)
    private var watchdogJob: Job? = null

    @Volatile
    private var lastKnownPositionSec: Long = 0L

    @Volatile
    private var lastDurationSec: Long = 0L

    /** 恢复出来的会话需要先重新下发一次播放地址，由看门狗首轮执行 */
    @Volatile
    private var needsResume: Boolean = false

    private var lastPersistAtMs: Long = 0L

    /** 上次见到的遥控端 Seek 修订号 */
    private var lastSeekRevision: Long = 0L

    /** 进度停滞检测锚点 */
    private var stallAnchorPos: Long = 0L
    private var stallAnchorAtMs: Long = 0L

    /** 刚投屏/刚续播后的宽限期，期间不做停滞判定，避免把正常起播缓冲误判成卡死 */
    private var graceUntilMs: Long = 0L

    /** 连续失败后的退避时间点 */
    private var backoffUntilMs: Long = 0L

    private val recoverHistory = ArrayDeque<Long>()

    // —— 以下三项是针对国产 ROM 后台冻结的额外保活信号 ——
    private var silentAudioTrack: AudioTrack? = null
    private var silentAudioThread: Thread? = null

    @Volatile
    private var keepSilentAudio = false

    private var overlayView: View? = null
    private var overlayWm: WindowManager? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        createChannel()
        initMediaSession()
        registerNetworkWatcher()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopCasting()
            return START_NOT_STICKY
        }

        var active = CastSession.active.value
        if (active == null) {
            // 进程被杀后系统重启服务：会话只在内存里就全丢了，这里从磁盘捞回来
            active = CastSessionStore.load(this)
            if (active != null) {
                lastKnownPositionSec = CastSessionStore.savedPositionSec(this)
                stallAnchorPos = lastKnownPositionSec
                needsResume = true
                CastSession.set(active)
                log("判定为进程重启，恢复投屏会话：${active.deviceName} / ${active.title} @${lastKnownPositionSec}s")
            }
        }
        if (active == null) {
            stopSelf()
            return START_NOT_STICKY
        }

        // CastController 刚建立会话时会写入本条视频的起点，优先用它；否则退回上次持久化进度
        val sessionPos = CastSession.playback.value.positionSec
        lastKnownPositionSec = when {
            sessionPos > 0L -> sessionPos
            lastKnownPositionSec > 0L -> lastKnownPositionSec
            else -> CastSessionStore.savedPositionSec(this)
        }
        CastSession.updatePlayback(positionSec = lastKnownPositionSec, isPlaying = true)
        scope.launch {
            runCatching { DlnaCastManager.getVolume(CastSession.deviceOf(active)) }.getOrNull()
                ?.let { CastSession.updatePlayback(volume = it) }
        }

        updateMediaSession(active, isPlaying = true, posSec = lastKnownPositionSec, durSec = lastDurationSec)
        if (!startInForeground(active)) {
            log("进入前台失败，投屏可能被系统随时回收")
        }
        acquireLocks()
        startSilentAudio()
        attachOverlay()
        startWatchdog()
        // 被系统回收后尽量自动恢复，后台投屏不因为服务重启直接断掉
        return START_STICKY
    }

    private fun initMediaSession() {
        val session = MediaSessionCompat(this, "yingxiaoji_cast_session").apply {
            setCallback(object : MediaSessionCompat.Callback() {
                override fun onPlay() {
                    val active = CastSession.active.value ?: return
                    scope.launch {
                        runCatching { DlnaCastManager.resumeCast(CastSession.deviceOf(active)) }
                        stallAnchorAtMs = System.currentTimeMillis()
                        CastSession.updatePlayback(isPlaying = true)
                        updateMediaSession(active, isPlaying = true, posSec = lastKnownPositionSec, durSec = lastDurationSec)
                    }
                }

                override fun onPause() {
                    val active = CastSession.active.value ?: return
                    scope.launch {
                        runCatching { DlnaCastManager.pauseCast(CastSession.deviceOf(active)) }
                        CastSession.updatePlayback(isPlaying = false)
                        updateMediaSession(active, isPlaying = false, posSec = lastKnownPositionSec, durSec = lastDurationSec)
                    }
                }

                override fun onSeekTo(pos: Long) {
                    val active = CastSession.active.value ?: return
                    scope.launch {
                        val target = (pos / 1000L).coerceAtLeast(0L)
                        runCatching { DlnaCastManager.seekTo(CastSession.deviceOf(active), target) }
                        CastSession.updatePlayback(
                            positionSec = target,
                            seekRevision = CastSession.playback.value.seekRevision + 1
                        )
                    }
                }

                override fun onStop() {
                    stopCasting()
                }
            })
            isActive = true
        }
        mediaSession = session
    }

    private fun updateMediaSession(
        active: ActiveCast,
        isPlaying: Boolean,
        posSec: Long,
        durSec: Long
    ) {
        val session = mediaSession ?: return
        val stateCode = if (isPlaying) PlaybackStateCompat.STATE_PLAYING else PlaybackStateCompat.STATE_PAUSED
        val actions = PlaybackStateCompat.ACTION_PLAY or
            PlaybackStateCompat.ACTION_PAUSE or
            PlaybackStateCompat.ACTION_PLAY_PAUSE or
            PlaybackStateCompat.ACTION_SEEK_TO or
            PlaybackStateCompat.ACTION_STOP
        session.setPlaybackState(
            PlaybackStateCompat.Builder()
                .setActions(actions)
                .setState(stateCode, (posSec * 1000L).coerceAtLeast(0L), if (isPlaying) 1.0f else 0.0f)
                .build()
        )
        val meta = MediaMetadataCompat.Builder()
            .putString(MediaMetadataCompat.METADATA_KEY_TITLE, active.title.ifBlank { "正在投屏" })
            .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, "投屏到 ${active.deviceName}")
            .apply {
                if (durSec > 0L) putLong(MediaMetadataCompat.METADATA_KEY_DURATION, durSec * 1000L)
            }
            .build()
        session.setMetadata(meta)
    }

    private fun buildNotification(active: ActiveCast) =
        NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification_cast)
            .setContentTitle("正在投屏到 ${active.deviceName}")
            .setContentText(notificationText(active))
            .setContentIntent(openAppIntent())
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setCategory(NotificationCompat.CATEGORY_TRANSPORT)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .addAction(0, "停止投屏", stopIntent())
            .apply {
                mediaSession?.sessionToken?.let { token ->
                    setStyle(MediaStyle().setMediaSession(token).setShowActionsInCompactView(0))
                } ?: run {
                    setStyle(NotificationCompat.BigTextStyle().bigText(notificationText(active)))
                }
            }
            .build()

    private fun notificationText(active: ActiveCast): String = buildString {
        append(active.title)
        append(when {
            active.viaCloudProxy -> " · 云端代理播放"
            active.relay -> " · 手机中转中"
            else -> " · 直连播放"
        })
        if (active.relay) active.fallbackReason?.let { append(" · ").append(it) }
    }

    private fun openAppIntent(): PendingIntent = PendingIntent.getActivity(
        this,
        0,
        Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
        },
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    )

    private fun stopIntent(): PendingIntent = PendingIntent.getService(
        this,
        1,
        Intent(this, CastService::class.java).setAction(ACTION_STOP),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    )

    /**
     * 进入前台。历史上这里一旦抛异常就被静默吞掉，结果是「投屏能用但后台必断」，
     * 所以这里必须记录日志，并在带 type 失败时退化为不带 type 再试一次。
     */
    private fun startInForeground(active: ActiveCast): Boolean {
        // 只用 mediaPlayback：Android 14/15 对 dataSync 有 6 小时硬超时，超时后系统直接杀服务导致后台投屏中断
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
        } else {
            0
        }
        val first = runCatching {
            ServiceCompat.startForeground(this, NOTIFICATION_ID, buildNotification(active), type)
        }
        if (first.isSuccess) return true

        log("startForeground(type=$type) 失败：${first.exceptionOrNull()?.let { "${it.javaClass.simpleName} ${it.message}" }}")
        val fallback = runCatching {
            ServiceCompat.startForeground(this, NOTIFICATION_ID, buildNotification(active), 0)
        }
        if (fallback.isFailure) {
            log("startForeground 降级仍失败：${fallback.exceptionOrNull()?.let { "${it.javaClass.simpleName} ${it.message}" }}")
        }
        return fallback.isSuccess
    }

    @Suppress("DEPRECATION")
    private fun acquireLocks() {
        runCatching {
            if (wakeLock == null) {
                val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "yingxiaoji:cast").apply {
                    setReferenceCounted(false)
                    // 不设超时：长剧/长时间投屏超过几小时后仍要保持 CPU 唤醒
                    acquire()
                }
            }
            if (wifiLock == null) {
                val wm = applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
                val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                } else {
                    WifiManager.WIFI_MODE_FULL_HIGH_PERF
                }
                wifiLock = wm.createWifiLock(mode, "yingxiaoji:cast").apply {
                    setReferenceCounted(false)
                    acquire()
                }
            }
        }
    }

    /**
     * 不可闻静音音频：以 Media 通道持续播放 50Hz 近静音正弦波。
     * 国产 ROM 对「正在出声」的进程识别为前台媒体行为，冻结/掐后台的概率明显低于纯前台服务。
     * 通话中自动暂停，让路给通话。
     */
    private fun startSilentAudio() {
        if (keepSilentAudio && silentAudioThread?.isAlive == true) return
        runCatching {
            val sampleRate = 8000
            val minBuf = AudioTrack.getMinBufferSize(
                sampleRate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT
            )
            val bufSize = maxOf(minBuf, 1600)
            val track = AudioTrack(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build(),
                AudioFormat.Builder()
                    .setSampleRate(sampleRate)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .build(),
                bufSize, AudioTrack.MODE_STREAM, AudioManager.AUDIO_SESSION_ID_GENERATE
            )
            track.setVolume(0.003f)
            track.play()
            silentAudioTrack = track
            keepSilentAudio = true

            val am = getSystemService(Context.AUDIO_SERVICE) as AudioManager
            val samples = bufSize / 2
            val pcm = ShortArray(samples)
            for (i in pcm.indices) {
                val v = Math.sin(2.0 * Math.PI * 50.0 * i / sampleRate) * 4.0
                var s = Math.round(v).toShort()
                if (s.toInt() == 0) s = if ((i and 1) == 0) 2 else -2
                pcm[i] = s
            }
            silentAudioThread = Thread {
                var pausedForCall = false
                while (keepSilentAudio && silentAudioTrack != null) {
                    try {
                        val inCall = am.mode != AudioManager.MODE_NORMAL
                        if (inCall) {
                            if (!pausedForCall) {
                                runCatching { track.pause() }
                                pausedForCall = true
                            }
                            Thread.sleep(500)
                            continue
                        }
                        if (pausedForCall) {
                            runCatching { track.play() }
                            pausedForCall = false
                        }
                        val written = track.write(pcm, 0, pcm.size)
                        if (written < 0) break
                    } catch (_: Throwable) {
                        break
                    }
                }
            }.apply { priority = Thread.MAX_PRIORITY; isDaemon = true; start() }
        }.onFailure {
            log("静音保活启动失败：${it.javaClass.simpleName} ${it.message}")
            stopSilentAudio()
        }
    }

    private fun stopSilentAudio() {
        keepSilentAudio = false
        silentAudioThread?.interrupt()
        silentAudioThread = null
        runCatching { silentAudioTrack?.pause(); silentAudioTrack?.flush(); silentAudioTrack?.release() }
        silentAudioTrack = null
    }

    /** 1×1 透明悬浮窗：部分 ROM 对持有可见窗口的进程不做后台冻结；无悬浮窗权限时自动跳过 */
    private fun attachOverlay() {
        if (overlayView != null) return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) return
        runCatching {
            val wm = getSystemService(Context.WINDOW_SERVICE) as WindowManager
            val v = View(this).apply { setBackgroundColor(android.graphics.Color.TRANSPARENT) }
            val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            } else {
                @Suppress("DEPRECATION")
                WindowManager.LayoutParams.TYPE_PHONE
            }
            val lp = WindowManager.LayoutParams(
                1, 1, type,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                    WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
                    WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
                PixelFormat.TRANSLUCENT
            )
            lp.gravity = Gravity.TOP or Gravity.START
            wm.addView(v, lp)
            overlayWm = wm
            overlayView = v
        }.onFailure { overlayView = null }
    }

    private fun detachOverlay() {
        runCatching { overlayView?.let { overlayWm?.removeView(it) } }
        overlayView = null
        overlayWm = null
    }

    /**
     * 看门狗主循环（每 6 秒一轮）：
     * 1. 恢复出来的会话先把播放地址重新下发给电视；
     * 2. 中转监听异常 → 重建 + 续播；
     * 3. 电视 PLAYING 但进度卡住 → 判定画面僵死，重新下地址从当前位置续播；
     * 4. 电视 STOPPED / NO_MEDIA_PRESENT（非自然播完）→ 连续两次命中后续播。
     */
    private fun startWatchdog() {
        watchdogJob?.cancel()
        if (!needsResume) {
            stallAnchorPos = lastKnownPositionSec
        }
        stallAnchorAtMs = System.currentTimeMillis()
        graceUntilMs = System.currentTimeMillis() + START_GRACE_MS
        backoffUntilMs = 0L
        recoverHistory.clear()

        watchdogJob = scope.launch {
            var unexpectedStopCount = 0
            var consecutiveUnknown = 0
            var lastState = ""
            var stateSinceMs = System.currentTimeMillis()
            var heartbeatTick = 0
            lastSeekRevision = CastSession.playback.value.seekRevision
            // 画面停滞时先按原方式重连；连续两轮仍停滞才升级到手机中转
            var stallDirectRetries = 0

            while (isActive) {
                delay(TICK_MS)
                val active = CastSession.active.value ?: break
                val device = CastSession.deviceOf(active)
                val now = System.currentTimeMillis()
                val pb = CastSession.playback.value
                val userPaused = !pb.isPlaying

                // 用户遥控拖动进度：立即同步锚点并进入缓冲宽限期，避免把 Seek 后加载误判成画面僵死
                if (pb.seekRevision != lastSeekRevision) {
                    lastSeekRevision = pb.seekRevision
                    lastKnownPositionSec = pb.positionSec
                    stallAnchorPos = pb.positionSec
                    stallAnchorAtMs = now
                    graceUntilMs = now + 25_000L
                    stallDirectRetries = 0
                    persistThrottled(active)
                }

                // 周期心跳：重取锁 + 刷新媒体会话真实状态（暂停时不能刷成 PLAYING）
                if (++heartbeatTick % HEARTBEAT_TICKS == 0) {
                    acquireLocks()
                    updateMediaSession(active, isPlaying = !userPaused, posSec = lastKnownPositionSec, durSec = lastDurationSec)
                }

                if (needsResume) {
                    needsResume = false
                    log("恢复会话：重新下发播放地址")
                    val resumeRelay = when (active.mode) {
                        CastMode.DIRECT -> false
                        CastMode.DIRECT_CLOUD -> false
                        CastMode.RELAY -> true
                        CastMode.AUTO -> active.relay
                    }
                    if (recoverPlayback(active, device, forceRelay = resumeRelay, reason = "进程重启自动恢复")) {
                        stallAnchorAtMs = now
                        graceUntilMs = now + START_GRACE_MS
                    }
                    continue
                }

                if (active.relay && !CastRelayServer.isHealthy()) {
                    log("中转监听已停止，重建并续播")
                    if (tryRecover(active, device, forceRelay = true, reason = "后台重连", now = now)) continue
                }

                val state = runCatching { DlnaCastManager.transportState(device)?.uppercase() }.getOrNull()
                if (state == null) {
                    // 电视暂时没有响应：可能是刚切源，也可能是网络/中转已经不通
                    consecutiveUnknown++
                    if (!userPaused && consecutiveUnknown >= UNKNOWN_TICKS_BEFORE_RECOVER &&
                        active.relay &&
                        CastRelayServer.idleMillis() > RELAY_IDLE_MS &&
                        now > graceUntilMs
                    ) {
                        log("电视 ${consecutiveUnknown * TICK_MS / 1000}s 无响应且中转无人请求")
                        if (tryRecover(active, device, forceRelay = true, reason = "电视无响应", now = now)) {
                            consecutiveUnknown = 0
                            continue
                        }
                    }
                    continue
                }
                consecutiveUnknown = 0
                if (state != lastState) {
                    lastState = state
                    stateSinceMs = now
                }

                when (state) {
                    "PLAYING" -> {
                        unexpectedStopCount = 0
                        val info = runCatching { DlnaCastManager.positionInfo(device) }.getOrNull()
                        val pos = info?.positionSec ?: 0L
                        if (info != null && pos >= 0L && !(pos == 0L && lastKnownPositionSec < 3L)) {
                            if (info.durationSec > 0L) lastDurationSec = info.durationSec
                            val jumpedBackward = pos < lastKnownPositionSec - 8L
                            if (pos > stallAnchorPos || jumpedBackward) {
                                stallAnchorPos = pos
                                stallAnchorAtMs = now
                                lastKnownPositionSec = pos
                                stallDirectRetries = 0
                            } else if (!userPaused && now - stallAnchorAtMs > STALL_MS && now > graceUntilMs) {
                                // 状态说在播，进度却一直不动 —— 电视画面就是卡在这里
                                val stuckSec = (now - stallAnchorAtMs) / 1000
                                val forceRelay = when (active.mode) {
                                    CastMode.DIRECT -> false
                                    CastMode.DIRECT_CLOUD -> false
                                    CastMode.RELAY -> true
                                    CastMode.AUTO -> active.relay || stallDirectRetries >= 1 ||
                                        CastUrlResolver.hasIpBinding(active.mediaUrl)
                                }
                                log("画面停滞 ${stuckSec}s（位置 ${lastKnownPositionSec}s），自动续播 forceRelay=$forceRelay")
                                if (tryRecover(
                                        active = active,
                                        device = device,
                                        forceRelay = forceRelay,
                                        reason = if (forceRelay) "画面停滞自动续播" else "画面停滞重连",
                                        now = now
                                    )
                                ) {
                                    if (!forceRelay) stallDirectRetries++
                                    continue
                                }
                            }
                        } else if (!userPaused && active.relay &&
                            CastRelayServer.idleMillis() > RELAY_IDLE_MS &&
                            now > graceUntilMs
                        ) {
                            // 电视不返回进度（部分机器 GetPositionInfo 恒为 0）或者状态查询失败，
                            // 就用「电视多久没来要分片」兜底判断是否已经断流
                            log("电视 ${CastRelayServer.idleMillis() / 1000}s 未请求分片，自动续播")
                            if (tryRecover(active, device, forceRelay = true, reason = "中转断流续播", now = now)) continue
                        } else {
                            // 拿不到可靠进度时只续命锚点，不判卡死，避免把正常缓冲误当成僵死反复重播
                            stallAnchorAtMs = now
                        }
                        updateMediaSession(active, isPlaying = !userPaused, posSec = lastKnownPositionSec, durSec = lastDurationSec)
                        CastSession.updatePlayback(
                            positionSec = lastKnownPositionSec,
                            durationSec = lastDurationSec.takeIf { it > 0L },
                            isPlaying = !userPaused
                        )
                        persistThrottled(active)
                    }

                    "PAUSED_PLAYBACK" -> {
                        unexpectedStopCount = 0
                        // 用户主动暂停，不算卡死
                        stallAnchorAtMs = now
                        stallDirectRetries = 0
                        updateMediaSession(active, isPlaying = false, posSec = lastKnownPositionSec, durSec = lastDurationSec)
                        CastSession.updatePlayback(isPlaying = false)
                    }

                    "TRANSITIONING" -> {
                        unexpectedStopCount = 0
                        if (!userPaused && now - stateSinceMs > TRANSITION_TIMEOUT_MS && now > graceUntilMs) {
                            log("电视长时间处于切换状态，重新下发地址")
                            if (tryRecover(
                                    active,
                                    device,
                                    forceRelay = active.mode == CastMode.RELAY ||
                                        (active.mode == CastMode.AUTO && active.relay),
                                    reason = "切换无响应",
                                    now = now
                                )
                            ) continue
                        }
                    }

                    "STOPPED", "NO_MEDIA_PRESENT" -> {
                        if (userPaused) {
                            unexpectedStopCount = 0
                            continue
                        }
                        val naturalEnd = lastDurationSec > 30L && lastKnownPositionSec >= lastDurationSec - 15L
                        if (naturalEnd) {
                            stopCasting()
                            break
                        }
                        if (now > graceUntilMs) {
                            unexpectedStopCount++
                            if (unexpectedStopCount >= 2) {
                                unexpectedStopCount = 0
                                tryRecover(
                                    active = active,
                                    device = device,
                                    forceRelay = active.mode == CastMode.RELAY ||
                                        (active.mode == CastMode.AUTO && (active.relay || CastUrlResolver.hasIpBinding(active.mediaUrl))),
                                    reason = if (active.relay) "断流自动续播" else "直连断流续播",
                                    now = now
                                )
                            }
                        }
                    }
                }
            }
        }
    }

    /** 带退避/频次保护的续播入口，避免电视本身不可用时反复重下地址形成死循环 */
    private suspend fun tryRecover(
        active: ActiveCast,
        device: DlnaDevice,
        forceRelay: Boolean,
        reason: String,
        now: Long
    ): Boolean {
        if (now < backoffUntilMs) return false
        recoverHistory.addLast(now)
        while (recoverHistory.isNotEmpty() && now - recoverHistory.first() > RECOVER_WINDOW_MS) {
            recoverHistory.removeFirst()
        }
        if (recoverHistory.size > MAX_RECOVER_IN_WINDOW) {
            backoffUntilMs = now + RECOVER_BACKOFF_MS
            log("续播过于频繁（${recoverHistory.size} 次/${RECOVER_WINDOW_MS / 1000}s），暂停自动修复 ${RECOVER_BACKOFF_MS / 1000}s")
            return false
        }
        val ok = recoverPlayback(active, device, forceRelay, reason)
        if (ok) {
            backoffUntilMs = now + 15_000L
            graceUntilMs = now + START_GRACE_MS
            stallAnchorAtMs = now
        } else {
            backoffUntilMs = now + 20_000L
        }
        return ok
    }

    private suspend fun recoverPlayback(
        active: ActiveCast,
        device: DlnaDevice,
        forceRelay: Boolean,
        reason: String
    ): Boolean {
        if (!restoring.compareAndSet(false, true)) return false
        try {
            val pos = runCatching { DlnaCastManager.positionSec(device) }.getOrNull()
                ?.takeIf { it >= 0L } ?: lastKnownPositionSec

            // HH 等签名地址有时效：后台重连前先用原始 hh:// 重新换取新签名直链，避免反复重发过期 URL
            val freshMediaUrl = CastUrlResolver.resolveFresh(this, active)
            val current = active.copy(mediaUrl = freshMediaUrl)
            val ipBound = CastUrlResolver.hasIpBinding(freshMediaUrl) || current.rawUrl.startsWith("hh://")
            log("续播刷新地址：$reason → ${CastUrlResolver.shortLabel(freshMediaUrl)}")

            val firstRelay = when (current.mode) {
                CastMode.DIRECT -> false
                CastMode.DIRECT_CLOUD -> false
                CastMode.RELAY -> true
                CastMode.AUTO -> forceRelay || current.relay || ipBound
            }
            val firstUrl = when {
                firstRelay -> CastRelayServer.restart(freshMediaUrl, this) ?: freshMediaUrl
                // 云端代理会话优先原样重下代理地址，避免续播时又退回原始直链（仅限非 IP 绑定源）
                current.viaCloudProxy && !ipBound && current.playbackUrl.isNotBlank() -> current.playbackUrl
                else -> freshMediaUrl
            }
            if (applyCast(current, device, firstUrl, firstRelay, pos, reason)) return true

            // 强制直连不允许在续播时偷偷改用手机中转
            if (current.mode == CastMode.DIRECT) {
                log("强制直连续播失败，不切换手机中转")
                return false
            }

            // 直连+云端：只在这两种方式之间互换，绝不退回手机中转
            if (current.mode == CastMode.DIRECT_CLOUD) {
                val retryUrl = when {
                    current.viaCloudProxy && firstUrl != current.playbackUrl -> current.playbackUrl
                    !current.viaCloudProxy && firstUrl != freshMediaUrl -> freshMediaUrl
                    else -> null
                }
                if (retryUrl != null &&
                    applyCast(current, device, retryUrl, false, pos, "$reason·切换直连/云端")
                ) return true
                log("直连+云端续播失败，不切换手机中转")
                return false
            }

            val secondRelay = !firstRelay
            val secondUrl = if (firstRelay) {
                freshMediaUrl
            } else {
                CastRelayServer.start(freshMediaUrl, 0, this) ?: return false
            }
            if (applyCast(current, device, secondUrl, secondRelay, pos, "$reason·切换方式")) return true

            log("续播失败：$reason")
            return false
        } catch (e: Exception) {
            log("续播异常：$reason → ${e.javaClass.simpleName} ${e.message}")
            return false
        } finally {
            restoring.set(false)
        }
    }

    private suspend fun applyCast(
        active: ActiveCast,
        device: DlnaDevice,
        url: String,
        relay: Boolean,
        pos: Long,
        reason: String
    ): Boolean {
        val result = DlnaCastManager.castMedia(device, url, active.title, pos)
        if (result.isFailure) {
            log("下发地址失败：$reason → ${result.exceptionOrNull()?.message}")
            return false
        }
        val useCloud = !relay && url.contains("/api/proxy")
        val updated = active.copy(
            playbackUrl = url,
            relay = relay,
            viaCloudProxy = useCloud,
            fallbackReason = if (relay) reason else active.fallbackReason
        )
        CastSession.set(updated)
        CastSession.updatePlayback(positionSec = pos, isPlaying = true)
        lastKnownPositionSec = pos
        stallAnchorPos = pos
        stallAnchorAtMs = System.currentTimeMillis()
        graceUntilMs = System.currentTimeMillis() + START_GRACE_MS
        updateMediaSession(updated, isPlaying = true, posSec = pos, durSec = lastDurationSec)
        startInForeground(updated)
        CastSessionStore.save(this, updated, pos)
        log("续播成功：$reason @${pos}s（${if (relay) "手机中转" else "直连"}）")
        return true
    }

    private fun persistThrottled(active: ActiveCast) {
        val now = System.currentTimeMillis()
        if (now - lastPersistAtMs < PERSIST_INTERVAL_MS) return
        lastPersistAtMs = now
        CastSessionStore.save(this, active, lastKnownPositionSec)
    }

    private fun registerNetworkWatcher() {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
        var hadLoss = false
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onLost(network: Network) {
                hadLoss = true
                log("网络断开")
            }

            override fun onAvailable(network: Network) {
                if (!hadLoss) return
                val caps = cm.getNetworkCapabilities(network) ?: return
                // 只有回到 Wi-Fi 才重建中转；蜂窝网电视访问不到手机内网。
                // Wi-Fi 掉线后先走蜂窝时保持 hadLoss，等 Wi-Fi 真正恢复再重连。
                if (!caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) return
                hadLoss = false
                log("Wi-Fi 恢复，重建中转")
                restoreRelayOnNetworkBack()
            }
        }
        runCatching { cm.registerDefaultNetworkCallback(callback) }
        networkCallback = callback
    }

    private fun restoreRelayOnNetworkBack() {
        if (!restoring.compareAndSet(false, true)) return
        scope.launch {
            try {
                val active = CastSession.active.value ?: return@launch
                if (!active.relay) return@launch
                val fresh = CastUrlResolver.resolveFresh(this@CastService, active)
                val current = active.copy(mediaUrl = fresh)
                val newUrl = CastRelayServer.restart(fresh, this@CastService) ?: return@launch
                val device = CastSession.deviceOf(current)
                val pos = runCatching { DlnaCastManager.positionSec(device) }.getOrNull()
                    ?.takeIf { it >= 0L } ?: lastKnownPositionSec
                val result = DlnaCastManager.castMedia(device, newUrl, current.title, pos)
                if (result.isSuccess) {
                    val updated = current.copy(playbackUrl = newUrl)
                    CastSession.set(updated)
                    CastSession.updatePlayback(positionSec = pos, isPlaying = true)
                    lastKnownPositionSec = pos
                    stallAnchorPos = pos
                    stallAnchorAtMs = System.currentTimeMillis()
                    graceUntilMs = System.currentTimeMillis() + START_GRACE_MS
                    updateMediaSession(updated, isPlaying = true, posSec = pos, durSec = lastDurationSec)
                    startInForeground(updated)
                    CastSessionStore.save(this@CastService, updated, pos)
                }
            } finally {
                restoring.set(false)
            }
        }
    }

    private fun stopCasting() {
        val active = CastSession.active.value
        CastSession.set(null)
        CastSessionStore.clear(this)
        watchdogJob?.cancel()
        watchdogJob = null
        CastRelayServer.stop()
        stopSilentAudio()
        detachOverlay()
        runCatching {
            mediaSession?.isActive = false
            mediaSession?.release()
        }
        mediaSession = null
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
        if (active != null) {
            scope.launch {
                runCatching { DlnaCastManager.stopCast(CastSession.deviceOf(active)) }
            }
        }
    }

    private fun createChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (manager.getNotificationChannel(CHANNEL_ID) != null) return
        manager.createNotificationChannel(
            NotificationChannel(CHANNEL_ID, "投屏状态", NotificationManager.IMPORTANCE_LOW).apply {
                description = "显示正在投屏的设备与停止入口"
                setShowBadge(false)
            }
        )
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        super.onTaskRemoved(rootIntent)
        // 从最近任务划掉 App 也不结束投屏：先落盘，再把服务拉起来
        CastSession.active.value?.let { CastSessionStore.save(this, it, lastKnownPositionSec) }
        if (CastSession.active.value != null) {
            val restart = Intent(applicationContext, CastService::class.java)
            runCatching { ContextCompat.startForegroundService(applicationContext, restart) }
                .onFailure { log("划掉任务后重启服务失败：${it.javaClass.simpleName} ${it.message}") }
        }
    }

    override fun onDestroy() {
        watchdogJob?.cancel()
        watchdogJob = null
        // 只有当投屏还活着时才落盘，用户主动停止已经在 stopCasting 里清掉了
        CastSession.active.value?.let { CastSessionStore.save(this, it, lastKnownPositionSec) }
        runCatching {
            networkCallback?.let {
                (getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager)?.unregisterNetworkCallback(it)
            }
        }
        networkCallback = null
        runCatching {
            mediaSession?.isActive = false
            mediaSession?.release()
        }
        mediaSession = null
        runCatching {
            if (wakeLock?.isHeld == true) wakeLock?.release()
            if (wifiLock?.isHeld == true) wifiLock?.release()
        }
        wakeLock = null
        wifiLock = null
        stopSilentAudio()
        detachOverlay()
        super.onDestroy()
    }

    private fun log(msg: String) {
        Log.i(TAG, "[投屏] $msg")
    }

    companion object {
        private const val TAG = "YxjCast"
        private const val CHANNEL_ID = "yingxiaoji_cast"
        private const val NOTIFICATION_ID = 2001
        const val ACTION_STOP = "com.yingxiaoji.app.action.STOP_CAST"

        /** 看门狗轮询间隔：6 秒，比原来 10 秒更快发现卡死 */
        private const val TICK_MS = 6_000L

        /** 起播/续播后的宽限期，避免把正常缓冲误判为卡死 */
        private const val START_GRACE_MS = 30_000L

        /** 状态 PLAYING 但进度不动超过这个时长 → 判定画面僵死 */
        private const val STALL_MS = 25_000L

        /** 中转模式下电视多久没来请求分片算断流（仅 HLS/无进度信息时使用） */
        private const val RELAY_IDLE_MS = 45_000L

        /** 电视连续无响应的轮数（轮数 × TICK_MS） */
        private const val UNKNOWN_TICKS_BEFORE_RECOVER = 5

        /** 心跳：每 N 个看门狗周期刷新一次媒体会话/重取锁（N × TICK_MS ≈ 18 秒） */
        private const val HEARTBEAT_TICKS = 3

        /** 电视长时间卡在切换状态 */
        private const val TRANSITION_TIMEOUT_MS = 90_000L

        private const val PERSIST_INTERVAL_MS = 15_000L

        /** 频次保护：窗口内最多自动续播几次 */
        private const val RECOVER_WINDOW_MS = 10 * 60 * 1000L
        private const val MAX_RECOVER_IN_WINDOW = 6
        private const val RECOVER_BACKOFF_MS = 2 * 60 * 1000L

            fun start(context: Context, active: ActiveCast) {
            // 会话落盘由 CastController 负责（带起播进度），这里只负责把服务拉起来
            val intent = Intent(context, CastService::class.java)
            val started = runCatching { ContextCompat.startForegroundService(context, intent) }
            if (started.isFailure) {
                val err = started.exceptionOrNull()
                Log.e(TAG, "[投屏] 启动前台服务失败：${err?.javaClass?.simpleName} ${err?.message}")
                runCatching { context.startService(intent) }
                    .onFailure { Log.e(TAG, "[投屏] 退化为普通服务也失败：${it.javaClass.simpleName} ${it.message}") }
            }
        }

        fun stop(context: Context) {
            CastSessionStore.clear(context)
            runCatching { context.stopService(Intent(context, CastService::class.java)) }
        }
    }
}
