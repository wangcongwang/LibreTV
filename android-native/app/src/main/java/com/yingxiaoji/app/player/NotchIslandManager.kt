package com.yingxiaoji.app.player

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ObjectAnimator
import android.animation.ValueAnimator
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Outline
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.provider.Settings
import android.text.TextUtils
import android.util.Log
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewOutlineProvider
import android.view.WindowInsets
import android.view.WindowManager
import android.view.animation.PathInterpolator
import android.view.animation.LinearInterpolator
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.core.graphics.drawable.toBitmap
import com.yingxiaoji.app.YingxiaojiApp
import coil.imageLoader
import coil.request.ImageRequest
import coil.request.SuccessResult
import com.yingxiaoji.app.MainActivity
import com.yingxiaoji.app.data.catalog.MusicCatalog
import com.yingxiaoji.app.data.model.PlayMode
import com.yingxiaoji.app.data.model.Track
import com.yingxiaoji.app.data.network.ApiClient
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.Locale
import kotlin.math.abs
import kotlin.math.sin

/**
 * 后台刘海 / 挖孔屏灵动胶囊悬浮窗（位于系统最上层 TYPE_APPLICATION_OVERLAY）：
 * - 默认态（收起胶囊）：直接对齐前置挖孔摄像头位置悬浮，圆形封面 + 滚动歌名/歌手 + 动态紫青声波律动；
 * - 展开态（控制卡片）：平滑形变展开为黑曜石渐变描边玻璃卡片，支持进度拖动、收藏、切歌与「打开播放器」。
 */
class NotchIslandManager(
    private val context: Context,
    private val api: ApiClient
) {
    private val appWindowManager by lazy {
        context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
    }

    /**
     * 鸿蒙会把普通 TYPE_APPLICATION_OVERLAY 的触摸挡在状态栏/挖孔区域之外。
     * 无障碍服务开启后改用 TYPE_ACCESSIBILITY_OVERLAY（可信窗口），才能真正点中胶囊。
     */
    private val windowManager: WindowManager
        get() = NotchAccessibilityService.instance?.windowManager ?: appWindowManager
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

    private var islandView: View? = null
    private var bubbleView: DesktopMusicBubbleView? = null
    private var panelView: View? = null
    private var panelWindowManager: WindowManager? = null
    private var isPanelVisible = false
    private var isPanelClosing = false
    private var transitionHostView: View? = null
    private var islandWindowManager: WindowManager? = null
    private var transitionWindowManager: WindowManager? = null
    private var coverView: ImageView? = null
    private var titleView: TextView? = null
    private var subtitleView: TextView? = null
    private var waveformView: WaveformBarsView? = null
    private var playPauseView: PlayPauseCircleView? = null
    private var heartView: HeartIconView? = null
    private var seekBarView: GradientSeekView? = null
    private var timeLeftView: TextView? = null
    private var timeRightView: TextView? = null
    private var playModeView: PlayModeIconView? = null
    private var expandedPlayMode: PlayMode = PlayMode.SEQUENCE
    private var lyricView: TextView? = null
    private var lyricNextView: TextView? = null
    private var lyrics: List<LrcLine> = emptyList()
    private var lyricsLoaded = false

    private var artworkJob: Job? = null
    private var lastTrackKey: String? = null
    private var lastArtworkBitmap: Bitmap? = null
    private var capsuleCoverView: ImageView? = null
    private var capsuleCoverAnimator: ObjectAnimator? = null

    private var isMusicPlayerExpanded = false
    private var isAppInBackground = false
    private var dismissedByUser = false
    private var isExpanded = false
    private var currentTrack: Track? = null
    private var isPlaying = false
    private var hideSelfDrawnPill = false
    private var pillOffsetXDp = 0
    private var pillOffsetYDp = 0
    private var bubbleDownRawX = 0f
    private var bubbleDownRawY = 0f
    private var bubbleStartX = 0
    private var bubbleStartY = 0
    private var bubbleDragging = false
    private var currentLayoutParams: WindowManager.LayoutParams? = null
    private var isFavorite = false
    private var positionMs = 0L
    private var durationMs = 0L
    private var activeMorphAnimator: ValueAnimator? = null
    private var cachedCutoutRects: List<Rect>? = null
    private var cachedCutoutPathRect: Rect? = null
    private var cachedStatusBarTopPx: Int = 0

    private var onTogglePlay: (() -> Unit)? = null
    private var onSkipNext: (() -> Unit)? = null
    private var onSkipPrev: (() -> Unit)? = null
    private var onSeekTo: ((Long) -> Unit)? = null
    private var onToggleFavorite: (() -> Unit)? = null
    private var onCyclePlayMode: (() -> Unit)? = null

    fun setCallbacks(
        onToggle: () -> Unit,
        onNext: () -> Unit,
        onPrev: () -> Unit,
        onSeek: (Long) -> Unit = {},
        onFavorite: () -> Unit = {},
        onCyclePlayMode: () -> Unit = {}
    ) {
        onTogglePlay = onToggle
        onSkipNext = onNext
        onSkipPrev = onPrev
        onSeekTo = onSeek
        onToggleFavorite = onFavorite
        this.onCyclePlayMode = onCyclePlayMode
    }

    fun onPlayModeChanged(mode: PlayMode) {
        expandedPlayMode = mode
        playModeView?.setMode(mode)
    }

    /**
     * 由 MainActivity 通过 WindowInsets 传入真实硬件挖孔矩形与状态栏高度，
     * 避免从 Application/Service 上下文读取 currentWindowMetrics 时拿不到真实 cutout。
     */
    fun updateDisplayCutout(cutoutRects: List<Rect>?, cutoutPathRect: Rect?, statusBarTopPx: Int) {
        cachedCutoutRects = cutoutRects?.map { Rect(it) }
        cachedCutoutPathRect = cutoutPathRect?.let { Rect(it) }
        if (statusBarTopPx > 0) {
            cachedStatusBarTopPx = statusBarTopPx
        }
        if (islandView != null && !isExpanded) {
            hide()
            refresh()
        }
    }

    fun onForegroundChanged(inBackground: Boolean) {
        isAppInBackground = inBackground
        if (!inBackground) {
            dismissedByUser = false
            isExpanded = false
        }
        refresh()
    }

    /** 全屏播放器打开时隐藏胶囊，避免和播放页顶部控件叠在一起 */
    fun setMusicPlayerExpanded(expanded: Boolean) {
        if (isMusicPlayerExpanded == expanded) return
        isMusicPlayerExpanded = expanded
        if (expanded) isExpanded = false
        refresh()
    }

    fun onPlaybackChanged(track: Track?, playing: Boolean) {
        if (track?.uniqueKey() != currentTrack?.uniqueKey()) {
            dismissedByUser = false
            lastArtworkBitmap = null
        }
        currentTrack = track
        isPlaying = playing
        refresh()
        if (isPanelVisible && track != null) {
            bindPanel(track)
        }
    }

    /** 测试系统播控胶囊时，隐藏自绘悬浮窗，避免两个胶囊叠在一起。 */
    fun setHideSelfDrawnPill(hide: Boolean) {
        if (hideSelfDrawnPill == hide) return
        hideSelfDrawnPill = hide
        refresh()
    }

    /** 手动水平微调，单位 dp；用于抵消卓易通虚拟显示的固定偏移。 */
    fun setPillOffsetXDp(offsetDp: Int) {
        if (pillOffsetXDp == offsetDp) return
        pillOffsetXDp = offsetDp
        if (currentTrack != null && (isPlaying || isExpanded)) {
            hide()
            refresh()
        }
    }

    /** 手动垂直微调，单位 dp；正数向下，负数向上。 */
    fun setPillOffsetYDp(offsetDp: Int) {
        if (pillOffsetYDp == offsetDp) return
        pillOffsetYDp = offsetDp
        if (currentTrack != null && (isPlaying || isExpanded)) {
            hide()
            refresh()
        }
    }

    /** 把桌面胶囊恢复到默认居中位置。 */
    fun resetBubblePosition() {
        context.getSharedPreferences(BUBBLE_PREFS, Context.MODE_PRIVATE).edit().clear().apply()
        context.getSharedPreferences("yingxiaoji_native_prefs", Context.MODE_PRIVATE)
            .edit()
            .putInt("pill_offset_x_dp", 0)
            .putInt("pill_offset_y_dp", 0)
            .apply()
        pillOffsetXDp = 0
        pillOffsetYDp = 0
        hide()
        refresh()
    }

    fun onProgressChanged(posMs: Long, durMs: Long) {
        positionMs = posMs.coerceAtLeast(0L)
        durationMs = durMs.coerceAtLeast(0L)
        if (islandView != null && isExpanded) {
            updateProgressViews()
        }
        bindPanelProgress()
    }

    fun onLyricsChanged(lines: List<LrcLine>) {
        lyrics = lines.filter { it.text.isNotBlank() }.sortedBy { it.timeMs }
        lyricsLoaded = true
        updateLyricViews(force = true)
    }

    fun clearLyrics() {
        lyrics = emptyList()
        lyricsLoaded = false
        updateLyricViews(force = true)
    }

    fun onFavoriteChanged(favorite: Boolean) {
        isFavorite = favorite
        heartView?.setFavorite(favorite)
    }

    private fun refresh() {
        val track = currentTrack
        // 回到挖孔胶囊：胶囊固定在屏幕顶边/挖孔处，不再悬浮在内容区。
        val shouldShow = !hideSelfDrawnPill &&
            !isMusicPlayerExpanded &&
            !dismissedByUser &&
            track != null &&
            canDrawOverlays() &&
            isAppInBackground

        if (!shouldShow) {
            hide()
            return
        }
        showOrUpdate(track!!)
    }

    private fun canDrawOverlays(): Boolean {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(context)
    }

    private fun dp(v: Float): Int =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, context.resources.displayMetrics).toInt()

    private fun dpF(v: Float): Float =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, context.resources.displayMetrics)

    private fun expandedCardWidthPx(
        screenW: Int = context.resources.displayMetrics.widthPixels
    ): Int = minOf(dp(352f), screenW - dp(24f)).coerceAtLeast(dp(240f))

    private fun resolveStatusBarHeightPx(): Int {
        if (cachedStatusBarTopPx > 0) return cachedStatusBarTopPx
        val resId = context.resources.getIdentifier("status_bar_height", "dimen", "android")
        return if (resId > 0) context.resources.getDimensionPixelSize(resId) else 0
    }

    private fun resolveSafeTopPx(): Int {
        val statusBarH = resolveStatusBarHeightPx()
        val cutoutBottom = resolveTopCutoutRect()?.bottom ?: 0
        var cutoutSafeTop = 0
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            cutoutSafeTop = runCatching {
                appWindowManager.currentWindowMetrics.windowInsets.displayCutout?.safeInsetTop ?: 0
            }.getOrDefault(0)
        }
        return maxOf(statusBarH, cutoutBottom, cutoutSafeTop)
    }

    private fun resolveTopCutoutRect(): Rect? {
        val screenW = context.resources.displayMetrics.widthPixels
        val topRects = cachedCutoutRects
            ?.filter { it.width() > 0 && it.height() > 0 && it.top <= dp(80f) }
            ?.takeIf { it.isNotEmpty() }
            ?: run {
                val cutout = when {
                    Build.VERSION.SDK_INT >= Build.VERSION_CODES.R -> {
                        runCatching {
                            appWindowManager.currentWindowMetrics.windowInsets.displayCutout
                        }.getOrNull() ?: runCatching { context.display?.cutout }.getOrNull()
                    }
                    Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q -> {
                        @Suppress("DEPRECATION")
                        runCatching { appWindowManager.defaultDisplay?.cutout }.getOrNull()
                    }
                    else -> null
                } ?: null
                cutout?.boundingRects?.filter {
                    it.width() > 0 && it.height() > 0 && it.top <= dp(80f)
                }.orEmpty()
            }

        // 优先用 DisplayCutout.cutoutPath 的真实外接矩形：它通常比 boundingRects
        // 更贴近实际挖孔/药丸的外形，上边缘和中心都更准。
        val pathRect = cachedCutoutPathRect?.takeIf {
            it.width() > 0 && it.height() > 0 && it.width() <= screenW * 0.45f
        }

        if (topRects.isEmpty()) return pathRect
        // 鸿蒙/双前摄机型会返回两个或多个独立摄像头挖孔矩形。
        // 先剔掉“整条状态栏”这种明显不是摄像头的超宽矩形，再把所有摄像头挖孔并成联合矩形，
        // 这样中心点取的是整组挖孔的中心，而不是单个摄像头的中心。
        val cameraRects = topRects.filter { it.width() <= screenW * 0.45f }
        val merged = if (cameraRects.isNotEmpty()) cameraRects else topRects
        val union = Rect(merged.first())
        for (i in 1 until merged.size) union.union(merged[i])

        // 如果 boundingRects 只剩一条“整个状态栏”的超宽矩形，它无法代表摄像头中心，
        // 此时有 cutoutPath 就优先用 cutoutPath 的真实外接矩形。
        if (cameraRects.isEmpty()) return pathRect ?: union

        // path 外接矩形如果和联合矩形宽度接近，说明它包住了整组挖孔，优先用它；
        // 如果只包住其中一颗摄像头，则继续用联合矩形。
        return if (pathRect != null && pathRect.width() >= union.width() * 0.85f) {
            pathRect
        } else {
            union
        }
    }

    /** 胶囊内部留给挖孔/双前摄的宽度；异常大的系统矩形直接封顶，避免胶囊撑出屏幕 */
    private fun collapsedCutoutWidthPx(): Int {
        val raw = resolveTopCutoutRect()?.width() ?: 0
        if (raw <= 0) return 0
        val screenW = context.resources.displayMetrics.widthPixels
        return raw.coerceAtMost(minOf(dp(120f), (screenW * 0.38f).toInt()))
    }

    /**
     * 胶囊应该对齐的横向中心：始终取顶部挖孔联合矩形的中心。
     * 单挖孔就是摄像头中心；双挖孔/多挖孔取整组挖孔的中心，
     * 不再用屏幕中心兜底，否则偏心挖孔会整体偏移。
     */
    private fun resolvePillCenterX(): Float {
        val cutout = resolveTopCutoutRect()
            ?: return context.resources.displayMetrics.widthPixels / 2f
        return cutout.centerX().toFloat()
    }

    /**
     * 收起胶囊高度：状态栏高度的 2/3。
     * 状态栏高度取 MainActivity 传入的 statusBars inset；拿不到时退回挖孔高度的 2/3。
     */
    private fun resolveCollapsedPillHeightPx(): Int {
        val statusBarH = resolveStatusBarHeightPx()
        if (statusBarH > 0) return (statusBarH * 2 / 3).coerceAtLeast(dp(12f))
        val cutout = resolveTopCutoutRect()
        return if (cutout != null && cutout.height() > 0) {
            (cutout.height() * 2 / 3).coerceAtLeast(dp(12f))
        } else {
            dp(17f)
        }
    }

    private fun collapsedCoverSizePx(pillH: Int): Int =
        (pillH - dp(4f)).coerceAtLeast(dp(18f))

    private fun collapsedSideGapPx(): Int = dp(2f)

    // 封面四周留白一致：封面比胶囊矮 4dp，所以左右也各留 2dp；
    // 总宽保持不变，把左边收掉的 6dp 让给右侧歌名区。
    private fun collapsedLeftPadPx(): Int = dp(2f)

    private fun collapsedRightPadPx(): Int = dp(12f)

    private fun collapsedTitleWidthPx(): Int = dp(38f)

    /** 胶囊总宽：左封面 + 挖孔空档 + 右歌名，保证歌名不会被摄像头孔压住。 */
    private fun resolveCollapsedPillWidthPx(): Int {
        val cutoutW = collapsedCutoutWidthPx()
        if (cutoutW <= 0) return dp(172f)
        val pillH = resolveCollapsedPillHeightPx()
        val base = collapsedLeftPadPx() +
            collapsedCoverSizePx(pillH) +
            collapsedSideGapPx() +
            cutoutW +
            collapsedSideGapPx() +
            collapsedTitleWidthPx() +
            collapsedRightPadPx()
        val cutout = resolveTopCutoutRect() ?: return base
        val screenW = context.resources.displayMetrics.widthPixels
        val rightContent = collapsedSideGapPx() +
            collapsedTitleWidthPx() +
            collapsedRightPadPx()
        // 胶囊按屏幕居中后，歌名区必须从摄像头右边缘之后开始；
        // 反推出需要的最小总宽，避免半高胶囊变窄后歌名钻到挖孔下面。
        val needed = 2 * cutout.right - screenW + 2 * rightContent
        return maxOf(base, needed).coerceAtMost(screenW)
    }

    /**
     * 胶囊垂直位置：底边距状态栏底边 2dp。
     */
    private fun resolveCollapsedY(): Int {
        val statusBarH = resolveStatusBarHeightPx()
        val barH = if (statusBarH > 0) {
            statusBarH
        } else {
            resolveTopCutoutRect()?.bottom ?: 0
        }
        return (barH - resolveCollapsedPillHeightPx() - dp(2f)).coerceAtLeast(0)
    }

    /**
     * 收起胶囊的左边界（绝对屏幕坐标）：直接按整块屏幕宽度居中。
     * 不再按挖孔中心或摄像头空档中心定位。
     */
    private fun resolveCutoutPillOffsetX(): Int {
        val screenW = context.resources.displayMetrics.widthPixels
        val pillW = resolveCollapsedPillWidthPx()
        return ((screenW - pillW) / 2) + dp(pillOffsetXDp.toFloat())
    }

    private fun resolveTopOffsetPx(expanded: Boolean): Int {
        val safeTop = resolveSafeTopPx()
        return if (expanded) {
            (safeTop + dp(10f)).coerceAtLeast(dp(42f))
        } else {
            resolveCollapsedY().coerceAtLeast(0) + dp(pillOffsetYDp.toFloat())
        }
    }

    private fun overlayWindowType(): Int {
        // 无障碍可信窗口优先：鸿蒙上只有它能稳定拿到状态栏/挖孔区域的触摸
        if (NotchAccessibilityService.instance != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP_MR1) {
            return WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY
        }
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }
    }

    private fun addOverlayView(view: View, params: WindowManager.LayoutParams): Boolean {
        return runCatching { windowManager.addView(view, params) }.isSuccess
    }

    /**
     * 旧窗口等下一帧再移除。新窗口刚 addView 时还没完成第一帧绘制，
     * 立刻 remove 旧窗口会露出一个透明帧，看起来就是“闪一下”。
     */
    private fun removeAfterNextFrame(view: View?, wm: WindowManager?) {
        if (view == null) return
        val targetWm = wm ?: windowManager
        view.postOnAnimation {
            runCatching { targetWm.removeViewImmediate(view) }
        }
    }

    private fun applyCutoutAndNoLimitFlags(params: WindowManager.LayoutParams) {
        var flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
            WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
            // 鸿蒙锁屏后仍保留音乐胶囊，不跟随 Activity 一起消失
            WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            flags = flags or WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS
        }
        params.flags = flags
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            params.fitInsetsTypes = 0
            params.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            params.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        }
    }

    private fun buildLayoutParams(expanded: Boolean): WindowManager.LayoutParams {
        val pillW = resolveCollapsedPillWidthPx()
        val pillH = resolveCollapsedPillHeightPx()
        return WindowManager.LayoutParams(
            // 展开态用全屏透明宿主铺满桌面，卡片外的点击才能稳定命中并收起；
            // WRAP_CONTENT + ACTION_OUTSIDE 在卓易通上不可靠。
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            overlayWindowType(),
            0,
            PixelFormat.TRANSLUCENT
        ).apply {
            applyCutoutAndNoLimitFlags(this)
            if (expanded) {
                flags = flags or WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH
                gravity = Gravity.TOP or Gravity.START
                x = 0
                y = 0
            } else {
                width = pillW
                height = pillH + dp(20f)
                gravity = Gravity.TOP or Gravity.START
                x = resolveCutoutPillOffsetX()
                y = resolveCollapsedY().coerceAtLeast(0) + dp(pillOffsetYDp.toFloat())
            }
        }
    }

    private fun buildTransitionLayoutParams(heightPx: Int): WindowManager.LayoutParams {
        return WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            heightPx,
            overlayWindowType(),
            0,
            PixelFormat.TRANSLUCENT
        ).apply {
            applyCutoutAndNoLimitFlags(this)
            gravity = Gravity.TOP or Gravity.START
            x = 0
            y = 0
        }
    }

    private fun openAppPlayer() {
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
            putExtra(EXTRA_OPEN_MUSIC_PLAYER, true)
        }
        val pi = PendingIntent.getActivity(
            context,
            2102,
            intent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        runCatching { pi.send() }.onFailure {
            runCatching { context.startActivity(intent) }
        }
        isExpanded = false
        hide()
    }

    /** 点击展开卡外部空白：收回刘海并回到胶囊。 */
    private fun collapseExpandedCard() {
        if (!isExpanded) return
        isExpanded = false
        currentTrack?.let { rebuildView(it) }
    }

    private fun rebuildView(track: Track) {
        val oldView = islandView
        if (oldView == null && transitionHostView == null) {
            showRestingView(track)
            return
        }
        morphToState(track, toExpanded = isExpanded)
    }

    /** 无障碍服务开关后窗口类型会从普通悬浮窗切到可信窗口，必须重建一次才能生效 */
    fun onAccessibilityStateChanged() {
        val track = currentTrack ?: return
        if (islandView == null && transitionHostView == null) return
        cancelMorphAnimation()
        hide()
        showOrUpdate(track)
    }

    private fun showRestingView(track: Track) {
        cancelMorphAnimation()
        if (isExpanded) stopCapsuleCoverRotation()
        val oldTransition = transitionHostView
        val oldTransitionWm = transitionWindowManager
        val oldView = islandView
        val oldWm = islandWindowManager
        val view = if (isExpanded) createExpandedHost() else createCollapsedPill()
        val params = buildLayoutParams(isExpanded)
        val wm = windowManager

        if (!addOverlayView(view, params)) {
            if (oldView == null) {
                islandView = null
                currentLayoutParams = null
            }
            return
        }
        islandView = view
        islandWindowManager = wm
        currentLayoutParams = params
        bindTrackData(track)

        oldView?.let { removeAfterNextFrame(it, oldWm) }
        oldTransition?.let {
            removeAfterNextFrame(it, oldTransitionWm)
            transitionHostView = null
            transitionWindowManager = null
        }
    }

    /**
     * 单窗口连续形变过渡：
     * 在一个全宽透明画布内同步插值宽高、圆角、X/Y 位置与内容透明度，
     * 避免多次 updateViewLayout 引起的掉帧与生硬跳变。
     */
    private fun morphToState(track: Track, toExpanded: Boolean) {
        cancelMorphAnimation()
        stopCapsuleCoverRotation()
        val screenW = context.resources.displayMetrics.widthPixels

        val pillHolder = createCollapsedPill()
        val pillCore = pillHolder.findViewWithTag<View>("pill_core") ?: (pillHolder as FrameLayout).getChildAt(0)
        val expandedCard = createExpandedCard()

        // 分别在未挂载状态测量收起胶囊与展开卡片的真实尺寸
        val pillH = resolveCollapsedPillHeightPx()
        pillCore.measure(
            View.MeasureSpec.makeMeasureSpec(screenW, View.MeasureSpec.AT_MOST),
            View.MeasureSpec.makeMeasureSpec(pillH, View.MeasureSpec.EXACTLY)
        )
        val pillW = pillCore.measuredWidth.coerceAtLeast(dp(150f))

        val cardW = expandedCardWidthPx(screenW)
        expandedCard.measure(
            View.MeasureSpec.makeMeasureSpec(cardW, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED)
        )
        val cardH = expandedCard.measuredHeight.coerceAtLeast(dp(150f))

        val pillCenterX = resolveCutoutPillOffsetX() + pillW / 2f
        val pillY = resolveTopOffsetPx(expanded = false).toFloat()
        val cardCenterX = screenW / 2f
        val cardY = resolveTopOffsetPx(expanded = true).toFloat()

        val fromW = if (toExpanded) pillW.toFloat() else cardW.toFloat()
        val toW = if (toExpanded) cardW.toFloat() else pillW.toFloat()
        val fromH = if (toExpanded) pillH.toFloat() else cardH.toFloat()
        val toH = if (toExpanded) cardH.toFloat() else pillH.toFloat()
        val pillRadius = pillH / 2f
        val fromRadius = if (toExpanded) pillRadius else dpF(26f)
        val toRadius = if (toExpanded) dpF(26f) else pillRadius
        val fromCenterX = if (toExpanded) pillCenterX else cardCenterX
        val toCenterX = if (toExpanded) cardCenterX else pillCenterX
        val fromY = if (toExpanded) pillY else cardY
        val toY = if (toExpanded) cardY else pillY

        // 提取子内容视图，剥离原有外框后放进统一的形变容器中
        (pillCore.parent as? FrameLayout)?.removeView(pillCore)
        val pillBg = pillCore.background
        pillCore.background = null
        pillCore.elevation = 0f

        val cardBg = expandedCard.background
        expandedCard.background = null
        expandedCard.elevation = 0f

        val morphDrawable = GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            // 从纯黑胶囊过渡到暗色卡片，避免形变结束的一瞬间颜色“跳”一下。
            setColor(if (toExpanded) Color.BLACK else Color.parseColor("#F50B0D16"))
            cornerRadius = fromRadius
            setStroke(
                dp(1f),
                if (toExpanded) Color.TRANSPARENT else Color.argb(31, 255, 255, 255)
            )
        }

        val pillFill = Color.BLACK
        val cardFill = Color.parseColor("#F20F131E")

        var currentCorner = fromRadius
        val morphContainer = FrameLayout(context).apply {
            background = morphDrawable
            elevation = if (toExpanded) 0f else dpF(18f)
            outlineProvider = object : ViewOutlineProvider() {
                override fun getOutline(view: View, outline: Outline) {
                    outline.setRoundRect(0, 0, view.width, view.height, currentCorner)
                }
            }
            clipToOutline = true
        }

        // 先填充数据，保证过渡过程封面与歌名同步显示
        bindTrackDataIntoViews(track, pillCore, expandedCard)

        pillCore.alpha = if (toExpanded) 1f else 0f
        expandedCard.alpha = if (toExpanded) 0f else 1f
        morphContainer.addView(
            pillCore,
            FrameLayout.LayoutParams(pillW, pillH, Gravity.CENTER_HORIZONTAL or Gravity.TOP)
        )
        morphContainer.addView(
            expandedCard,
            FrameLayout.LayoutParams(cardW, cardH, Gravity.CENTER_HORIZONTAL or Gravity.TOP)
        )

        val host = FrameLayout(context)
        host.addView(
            morphContainer,
            FrameLayout.LayoutParams(fromW.toInt(), fromH.toInt(), Gravity.TOP or Gravity.START)
        )
        morphContainer.translationX = fromCenterX - fromW / 2f
        morphContainer.translationY = fromY

        val hostHeight = (maxOf(pillY + pillH, cardY + cardH) + dp(28f)).toInt()
        val hostParams = buildTransitionLayoutParams(hostHeight)

        val wm = windowManager
        runCatching {
            wm.addView(host, hostParams)
            transitionHostView = host
            transitionWindowManager = wm
        }.onFailure {
            pillCore.background = pillBg
            expandedCard.background = cardBg
            showRestingView(track)
            return
        }

        // 过渡容器就位后移除旧的静止窗口
        islandView?.let { old ->
            removeAfterNextFrame(old, islandWindowManager ?: wm)
            islandView = null
            islandWindowManager = null
            currentLayoutParams = null
        }

        val notchW = minOf(pillW.toFloat(), maxOf(dpF(54f), collapsedCutoutWidthPx().toFloat()))
        val notchH = pillH.toFloat()
        val notchCenterX = resolvePillCenterX()
        val notchCenterY = pillY + notchH / 2f
        val fromCenterY = fromY + fromH / 2f
        val toCenterY = toY + toH / 2f
        val retractEnd = 0.26f
        // 收起时不再“先缩到刘海停一下、再快速弹回胶囊”，而是一条连续的水滴形收缩曲线：
        // 先被吸向刘海并收窄，再顺着惯性展开成胶囊，中间没有停顿。
        val collapsePinch = (minOf(fromW, toW) - notchW).coerceAtLeast(0f) * 0.82f

        fun smooth(x: Float): Float {
            val v = x.coerceIn(0f, 1f)
            return v * v * (3f - 2f * v)
        }

        val animator = ValueAnimator.ofFloat(0f, 1f).apply {
            duration = if (toExpanded) 280L else 360L
            interpolator = LinearInterpolator()
            addUpdateListener { anim ->
                val t = anim.animatedValue as Float
                val w: Float
                val h: Float
                val cx: Float
                val cy: Float
                val radius: Float

                if (toExpanded) {
                    if (t <= retractEnd) {
                        // 第一段：胶囊先缩回刘海中心
                        val u = smooth(t / retractEnd)
                        w = lerp(fromW, notchW, u)
                        h = lerp(fromH, notchH, u)
                        cx = lerp(fromCenterX, notchCenterX, u)
                        cy = lerp(fromCenterY, notchCenterY, u)
                        radius = lerp(fromRadius, pillRadius, u)
                    } else {
                        // 第二段：播放器从刘海向外展开
                        val u = smooth((t - retractEnd) / (1f - retractEnd))
                        w = lerp(notchW, toW, u)
                        h = lerp(notchH, toH, u)
                        cx = lerp(notchCenterX, toCenterX, u)
                        cy = lerp(notchCenterY, toCenterY, u)
                        radius = lerp(pillRadius, toRadius, u)
                    }
                } else {
                    // 收起：单一连续曲线。宽度先收窄（水滴腰部），再展开成胶囊；
                    // 高度/中心/圆角同时缓慢过渡，避免两段式在刘海处卡一拍。
                    val u = smooth(t)
                    w = (lerp(fromW, toW, u) - collapsePinch * sin((Math.PI * u).toFloat()))
                        .coerceAtLeast(1f)
                    h = lerp(fromH, toH, u)
                    cx = lerp(fromCenterX, toCenterX, u)
                    cy = lerp(fromCenterY, toCenterY, u)
                    radius = lerp(fromRadius, toRadius, u)
                }

                val pillAlpha = if (toExpanded) {
                    1f - smooth(t / 0.36f)
                } else {
                    smooth((t - 0.22f) / 0.66f)
                }
                val cardAlpha = if (toExpanded) {
                    smooth((t - 0.10f) / 0.54f)
                } else {
                    1f - smooth(t / 0.62f)
                }

                // 胶囊是纯黑，展开卡是暗色玻璃；形变过程中同步过渡底色和描边，
                // 静止窗口换回来时就不会出现颜色跳变。
                val bgProgress = if (toExpanded) {
                    smooth((t - 0.10f) / 0.62f)
                } else {
                    1f - smooth(t)
                }
                morphDrawable.setColor(blendColor(pillFill, cardFill, bgProgress))
                morphDrawable.setStroke(
                    dp(1f),
                    Color.argb((31f * bgProgress).toInt(), 255, 255, 255)
                )
                morphContainer.elevation = dpF(18f) * bgProgress

                val y = cy - h / 2f
                currentCorner = radius
                morphDrawable.cornerRadius = currentCorner

                val lp = morphContainer.layoutParams
                lp.width = w.toInt().coerceAtLeast(1)
                lp.height = h.toInt().coerceAtLeast(1)
                morphContainer.layoutParams = lp
                morphContainer.translationX = cx - w / 2f
                morphContainer.translationY = y
                morphContainer.invalidateOutline()

                // 展开收尾保留极轻的回弹；收起只做连续收缩，不再额外弹一下。
                val bounce = if (toExpanded && t > 0.82f) {
                    1f + 0.008f * sin(((t - 0.82f) / 0.18f * Math.PI).toFloat())
                } else {
                    1f
                }
                morphContainer.scaleX = bounce
                morphContainer.scaleY = bounce

                if (toExpanded) {
                    pillCore.alpha = pillAlpha
                    pillCore.scaleX = 0.94f + 0.06f * pillAlpha
                    pillCore.scaleY = 0.94f + 0.06f * pillAlpha
                    expandedCard.alpha = cardAlpha
                    expandedCard.translationY = (1f - cardAlpha) * dpF(4f)
                } else {
                    expandedCard.alpha = cardAlpha
                    expandedCard.translationY = 0f
                    pillCore.alpha = pillAlpha
                    pillCore.scaleX = 0.97f + 0.03f * pillAlpha
                    pillCore.scaleY = 0.97f + 0.03f * pillAlpha
                }
            }
            addListener(object : AnimatorListenerAdapter() {
                private var cancelled = false
                override fun onAnimationCancel(animation: Animator) {
                    cancelled = true
                }

                override fun onAnimationEnd(animation: Animator) {
                    activeMorphAnimator = null
                    if (!cancelled && currentTrack != null && !isMusicPlayerExpanded && !dismissedByUser) {
                        showRestingView(currentTrack!!)
                    } else {
                        transitionHostView?.let {
                            runCatching { (transitionWindowManager ?: windowManager).removeViewImmediate(it) }
                            transitionHostView = null
                            transitionWindowManager = null
                        }
                    }
                }
            })
        }
        activeMorphAnimator = animator
        animator.start()
    }

    private fun lerp(start: Float, end: Float, fraction: Float): Float =
        start + (end - start) * fraction

    private fun blendColor(from: Int, to: Int, fraction: Float): Int {
        val f = fraction.coerceIn(0f, 1f)
        val a = (Color.alpha(from) + (Color.alpha(to) - Color.alpha(from)) * f).toInt()
        val r = (Color.red(from) + (Color.red(to) - Color.red(from)) * f).toInt()
        val g = (Color.green(from) + (Color.green(to) - Color.green(from)) * f).toInt()
        val b = (Color.blue(from) + (Color.blue(to) - Color.blue(from)) * f).toInt()
        return Color.argb(a, r, g, b)
    }

    private fun cancelMorphAnimation() {
        activeMorphAnimator?.cancel()
        activeMorphAnimator = null
    }

    private fun bindTrackDataIntoViews(track: Track, pillCore: View, expandedCard: View) {
        val pillTitle = pillCore.findViewWithTag<TextView>("pill_title")
        val pillCover = pillCore.findViewWithTag<ImageView>("pill_cover")
        val pillWave = pillCore.findViewWithTag<WaveformBarsView>("pill_wave")
        pillTitle?.text = if (track.artist.isNotBlank()) "${track.name} · ${track.artist}" else track.name
        pillWave?.setPlaying(isPlaying)
        lastArtworkBitmap?.let { pillCover?.setImageBitmap(it) }

        val cardCover = expandedCard.findViewWithTag<ImageView>("card_cover")
        val cardTitle = expandedCard.findViewWithTag<TextView>("card_title")
        val cardSub = expandedCard.findViewWithTag<TextView>("card_sub")
        val cardPlay = expandedCard.findViewWithTag<PlayPauseCircleView>("card_play")
        val cardHeart = expandedCard.findViewWithTag<HeartIconView>("card_heart")
        val cardSeek = expandedCard.findViewWithTag<GradientSeekView>("card_seek")
        val cardTimeL = expandedCard.findViewWithTag<TextView>("card_time_l")
        val cardTimeR = expandedCard.findViewWithTag<TextView>("card_time_r")
        val cardMode = expandedCard.findViewWithTag<PlayModeIconView>("card_mode")

        cardTitle?.text = track.name
        cardSub?.text = track.artist.ifBlank { "未知歌手" }
        cardPlay?.setPlaying(isPlaying)
        cardHeart?.setFavorite(isFavorite)
        cardMode?.setMode(expandedPlayMode)
        lastArtworkBitmap?.let { cardCover?.setImageBitmap(it) }

        val dur = durationMs.coerceAtLeast(0L)
        val pos = positionMs.coerceIn(0L, if (dur > 0L) dur else Long.MAX_VALUE)
        val ratio = if (dur > 0L) (pos.toFloat() / dur.toFloat()).coerceIn(0f, 1f) else 0f
        cardSeek?.setProgress(ratio)
        cardTimeL?.text = formatTimeMs(pos)
        cardTimeR?.text = formatTimeMs(dur)
        lyricView = null
        lyricNextView = null
    }

    private fun createCollapsedPill(): View {
        val pillH = resolveCollapsedPillHeightPx()
        val coverSize = collapsedCoverSizePx(pillH)
        val gap = collapsedSideGapPx()
        val leftPad = collapsedLeftPadPx()
        val rightPad = collapsedRightPadPx()
        val titleW = collapsedTitleWidthPx()
        val cutoutW = collapsedCutoutWidthPx()
        val hasCutout = cutoutW > 0
        val pillW = resolveCollapsedPillWidthPx()

        // 挖孔正好夹在封面和歌名中间：封面贴挖孔左侧，歌名从摄像头右边缘之后开始。
        val coverLeft = leftPad
        val pillX = resolveCutoutPillOffsetX()
        val cutout = resolveTopCutoutRect()
        val baseTitleLeft = if (hasCutout) {
            leftPad + coverSize + gap + cutoutW + gap
        } else {
            leftPad + coverSize + dp(10f)
        }
        val titleLeft = if (hasCutout && cutout != null) {
            maxOf(baseTitleLeft, cutout.right - pillX + gap)
        } else {
            baseTitleLeft
        }

        val pill = FrameLayout(context).apply {
            tag = "pill_core"
            isClickable = false
            isFocusable = false
            minimumWidth = pillW
            minimumHeight = pillH
            // 参考图：纯黑胶囊，无渐变描边、无波形，只保留封面和歌名
            background = GradientDrawable().apply {
                shape = GradientDrawable.RECTANGLE
                setColor(Color.BLACK)
                cornerRadius = pillH / 2f
            }
            elevation = 0f
        }

        // 挖孔正中是摄像头开孔，本身没有触摸传感器；封面和歌名分别放在挖孔左右两侧，
        // 点两侧的内容区就能展开，不再依赖点挖孔中心。
        val container = TouchInterceptFrameLayout(context).apply {
            isClickable = true
            isFocusable = false
            setBackgroundColor(Color.argb(1, 0, 0, 0))
            // 视觉上黑色胶囊与挖孔等高、上边缘对齐；窗口底部只留 20dp 透明触控补偿。
            setPadding(0, 0, 0, dp(20f))
            // 胶囊固定在挖孔位置，不再支持拖动；点按只负责展开。
            setOnClickListener {
                isExpanded = true
                currentTrack?.let { rebuildView(it) }
            }
        }

        val ivCover = ImageView(context).apply {
            tag = "pill_cover"
            scaleType = ImageView.ScaleType.CENTER_CROP
            setImageResource(android.R.drawable.ic_media_play)
            setBackgroundColor(Color.parseColor("#FF1C1E2E"))
            outlineProvider = object : ViewOutlineProvider() {
                override fun getOutline(view: View, outline: Outline) {
                    // 胶囊里的封面用正圆，和展开态保持一致
                    outline.setOval(0, 0, view.width, view.height)
                }
            }
            clipToOutline = true
        }
        pill.addView(
            ivCover,
            FrameLayout.LayoutParams(coverSize, coverSize, Gravity.START or Gravity.CENTER_VERTICAL).apply {
                leftMargin = coverLeft
            }
        )

        val tvTitle = TextView(context).apply {
            tag = "pill_title"
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f)
            typeface = Typeface.DEFAULT
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.MARQUEE
            marqueeRepeatLimit = -1
            isSingleLine = true
            isSelected = true
            setPadding(0, 0, 0, 0)
        }
        pill.addView(
            tvTitle,
            FrameLayout.LayoutParams(titleW, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.START or Gravity.CENTER_VERTICAL).apply {
                leftMargin = titleLeft
            }
        )

        coverView = ivCover
        capsuleCoverView = ivCover
        titleView = tvTitle
        subtitleView = null
        waveformView = null
        playPauseView = null
        heartView = null
        seekBarView = null
        timeLeftView = null
        timeRightView = null
        lyricView = null
        lyricNextView = null
        updateCapsuleCoverRotation()

        container.addView(
            pill,
            FrameLayout.LayoutParams(
                pillW,
                pillH,
                Gravity.TOP
            )
        )
        return container
    }

    private fun createExpandedCard(
        onCollapse: (() -> Unit)? = null,
        @Suppress("UNUSED_PARAMETER") desktopMode: Boolean = false
    ): View {
        val screenW = context.resources.displayMetrics.widthPixels
        val cardW = expandedCardWidthPx(screenW)
        val innerW = cardW - dp(32f)

        val card = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16f), dp(16f), dp(16f), dp(14f))
            background = GradientDrawable().apply {
                shape = GradientDrawable.RECTANGLE
                // 深色半透明玻璃卡：上沿略亮、下沿更沉，避免整块死黑。
                setColors(
                    intArrayOf(
                        Color.parseColor("#F20F131E"),
                        Color.parseColor("#E80A0C14")
                    )
                )
                cornerRadius = dpF(26f)
                setStroke(dp(1f), Color.parseColor("#1FFFFFFF"))
            }
            elevation = dpF(16f)
            layoutParams = LinearLayout.LayoutParams(cardW, LinearLayout.LayoutParams.WRAP_CONTENT)
            isClickable = true
            setOnClickListener { openAppPlayer() }
            setOnTouchListener { _, event ->
                if (event.actionMasked == MotionEvent.ACTION_OUTSIDE) {
                    collapseExpandedCard()
                    true
                } else {
                    false
                }
            }
        }

        // 顶部：大封面 + 歌名/歌手 + 右侧收起圆钮
        val topRow = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }

        val coverRadius = dpF(15f)
        val ivCover = ImageView(context).apply {
            tag = "card_cover"
            scaleType = ImageView.ScaleType.CENTER_CROP
            setImageResource(android.R.drawable.ic_media_play)
            setBackgroundColor(Color.parseColor("#FF1C1E2E"))
            outlineProvider = object : ViewOutlineProvider() {
                override fun getOutline(view: View, outline: Outline) {
                    outline.setRoundRect(0, 0, view.width, view.height, coverRadius)
                }
            }
            clipToOutline = true
        }
        topRow.addView(ivCover, LinearLayout.LayoutParams(dp(60f), dp(60f)))

        val infoCol = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(14f), 0, dp(6f), 0)
        }
        val tvTitle = TextView(context).apply {
            tag = "card_title"
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f)
            typeface = Typeface.DEFAULT_BOLD
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            includeFontPadding = false
            text = "\u00A0"
        }
        val tvSub = TextView(context).apply {
            tag = "card_sub"
            setTextColor(Color.parseColor("#B8FFFFFF"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            includeFontPadding = false
            setPadding(0, dp(6f), 0, 0)
            text = "\u00A0"
        }
        infoCol.addView(tvTitle)
        infoCol.addView(tvSub)
        topRow.addView(infoCol, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))

        val btnCollapse = MicroActionButton(context).apply {
            setOnClickListener {
                if (onCollapse != null) {
                    onCollapse()
                } else {
                    collapseExpandedCard()
                }
            }
        }
        topRow.addView(btnCollapse, LinearLayout.LayoutParams(dp(28f), dp(28f)))
        card.addView(topRow, LinearLayout.LayoutParams(innerW, LinearLayout.LayoutParams.WRAP_CONTENT))

        // 进度行：左时间 + 细进度线 + 右时间，同一行内联
        val progressRow = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val tvLeft = TextView(context).apply {
            tag = "card_time_l"
            setTextColor(Color.parseColor("#99FFFFFF"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 10f)
            includeFontPadding = false
            gravity = Gravity.START
            text = "00:00"
        }
        val seekBar = GradientSeekView(context).apply {
            tag = "card_seek"
            onSeekListener = { ratio ->
                val dur = durationMs.coerceAtLeast(0L)
                if (dur > 0L) {
                    val target = (dur * ratio).toLong()
                    positionMs = target
                    updateProgressViews()
                    onSeekTo?.invoke(target)
                }
            }
        }
        val tvRight = TextView(context).apply {
            tag = "card_time_r"
            setTextColor(Color.parseColor("#99FFFFFF"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 10f)
            includeFontPadding = false
            gravity = Gravity.END
            text = "00:00"
        }
        progressRow.addView(tvLeft, LinearLayout.LayoutParams(dp(40f), LinearLayout.LayoutParams.WRAP_CONTENT))
        val seekLp = LinearLayout.LayoutParams(0, dp(22f), 1f).apply {
            setMargins(dp(8f), 0, dp(8f), 0)
        }
        progressRow.addView(seekBar, seekLp)
        progressRow.addView(tvRight, LinearLayout.LayoutParams(dp(40f), LinearLayout.LayoutParams.WRAP_CONTENT))
        val progressLp = LinearLayout.LayoutParams(innerW, dp(28f)).apply {
            topMargin = dp(11f)
        }
        card.addView(progressRow, progressLp)

        // 底部五键：播放模式 / 上一首 / 播放暂停 / 下一首 / 收藏
        val controlsRow = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
        }
        val controlsLp = LinearLayout.LayoutParams(innerW, dp(46f)).apply {
            topMargin = dp(8f)
        }

        fun addControlSlot(child: View, sizeDp: Float) {
            val slot = FrameLayout(context)
            slot.addView(
                child,
                FrameLayout.LayoutParams(dp(sizeDp), dp(sizeDp), Gravity.CENTER)
            )
            controlsRow.addView(
                slot,
                LinearLayout.LayoutParams(0, dp(46f), 1f)
            )
        }

        val ivMode = PlayModeIconView(context).apply {
            tag = "card_mode"
            setMode(expandedPlayMode)
            setOnClickListener { onCyclePlayMode?.invoke() }
        }
        addControlSlot(ivMode, 24f)

        val ivPrev = TransportSkipView(context, isNext = false).apply {
            setOnClickListener { onSkipPrev?.invoke() }
        }
        addControlSlot(ivPrev, 30f)

        val ivPlay = PlayPauseCircleView(context).apply {
            tag = "card_play"
            setOnClickListener { onTogglePlay?.invoke() }
        }
        addControlSlot(ivPlay, 40f)

        val ivNext = TransportSkipView(context, isNext = true).apply {
            setOnClickListener { onSkipNext?.invoke() }
        }
        addControlSlot(ivNext, 30f)

        val ivHeart = HeartIconView(context).apply {
            tag = "card_heart"
            setFavorite(isFavorite)
            setOnClickListener { onToggleFavorite?.invoke() }
        }
        addControlSlot(ivHeart, 26f)

        card.addView(controlsRow, controlsLp)

        coverView = ivCover
        titleView = tvTitle
        subtitleView = tvSub
        waveformView = null
        playPauseView = ivPlay
        heartView = ivHeart
        seekBarView = seekBar
        timeLeftView = tvLeft
        timeRightView = tvRight
        playModeView = ivMode
        // 截图中的展开卡不再展示同步歌词，也不保留底部“关闭桌面小球”入口。
        lyricView = null
        lyricNextView = null
        return card
    }

    /**
     * 展开态的静止宿主：铺满全屏的透明层，卡片外任意位置都能接住点击并收起。
     * 卡片本身再包一层滑动容器，左滑露出右侧圆形垃圾桶删除按钮，删除只关闭本次弹窗。
     */
    private fun createExpandedHost(): View {
        val screenW = context.resources.displayMetrics.widthPixels
        val cardW = expandedCardWidthPx(screenW)
        val card = createExpandedCard()
        card.measure(
            View.MeasureSpec.makeMeasureSpec(cardW, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED)
        )
        val cardH = card.measuredHeight.coerceAtLeast(dp(150f))
        val cardY = resolveTopOffsetPx(expanded = true)

        val deleteSize = dp(48f)
        val deleteGap = dp(8f)
        val deleteButton = DeleteTrashButton(context).apply {
            contentDescription = "删除"
            elevation = dpF(4f)
            setOnClickListener { dismissExpandedForNow() }
        }

        val swipeWrap = FrameLayout(context).apply {
            clipChildren = true
            clipToPadding = true
        }
        swipeWrap.addView(
            deleteButton,
            FrameLayout.LayoutParams(deleteSize, deleteSize, Gravity.END or Gravity.CENTER_VERTICAL).apply {
                rightMargin = deleteGap
            }
        )
        swipeWrap.addView(
            card,
            FrameLayout.LayoutParams(cardW, cardH, Gravity.START or Gravity.TOP)
        )

        val host = FrameLayout(context).apply {
            setBackgroundColor(Color.TRANSPARENT)
            isClickable = true
            setOnClickListener { collapseExpandedCard() }
        }
        host.addView(
            swipeWrap,
            FrameLayout.LayoutParams(cardW, cardH, Gravity.TOP or Gravity.CENTER_HORIZONTAL).apply {
                topMargin = cardY
            }
        )

        val touchSlop = ViewConfiguration.get(context).scaledTouchSlop
        var downRawX = 0f
        var downRawY = 0f
        var tracking = false
        var revealed = false
        val revealPx = (deleteSize + deleteGap * 2f)

        fun setDeleteRevealed(show: Boolean) {
            if (revealed == show) return
            revealed = show
            card.animate().cancel()
            card.animate()
                .translationX(if (show) -revealPx else 0f)
                .setDuration(if (show) 220L else 180L)
                .setInterpolator(PathInterpolator(0.22f, 1f, 0.36f, 1f))
                .start()
        }

        card.setOnTouchListener { v, event ->
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    downRawX = event.rawX
                    downRawY = event.rawY
                    tracking = true
                    true
                }

                MotionEvent.ACTION_MOVE -> {
                    val dx = event.rawX - downRawX
                    val dy = event.rawY - downRawY
                    if (tracking && abs(dx) > touchSlop && abs(dx) > abs(dy)) {
                        setDeleteRevealed(dx < 0)
                        tracking = false
                    }
                    true
                }

                MotionEvent.ACTION_UP -> {
                    if (tracking) {
                        val dx = event.rawX - downRawX
                        val dy = event.rawY - downRawY
                        if (abs(dx) <= touchSlop && abs(dy) <= touchSlop) {
                            if (revealed) {
                                setDeleteRevealed(false)
                            } else {
                                v.performClick()
                            }
                        }
                    }
                    tracking = false
                    true
                }

                MotionEvent.ACTION_CANCEL -> {
                    tracking = false
                    true
                }

                else -> false
            }
        }
        return host
    }

    /** 左滑删除：只关闭当前这次弹窗，不写“永久关闭”，下次播放/刷新仍会出现。 */
    private fun dismissExpandedForNow() {
        if (!isExpanded) return
        isExpanded = false
        hide()
        Toast.makeText(context, "已关闭本次弹窗，下次播放还会出现", Toast.LENGTH_SHORT).show()
    }

    private fun showBubble(track: Track) {
        val existing = bubbleView
        if (existing == null) {
            val view = DesktopMusicBubbleView(context)
            val lp = buildBubbleLayoutParams()
            // 音乐球落在桌面安全区，不需要无障碍可信窗口；固定用应用悬浮窗，
            // 避免用户开过“胶囊触摸增强”后被带到不可用的 TYPE_ACCESSIBILITY_OVERLAY。
            val wm = appWindowManager
            if (runCatching { wm.addView(view, lp) }.isFailure) return
            bubbleView = view
            islandView = view
            islandWindowManager = wm
            currentLayoutParams = lp
            coverView = view.coverView
            view.touchTarget.setOnClickListener { togglePanel() }
            view.touchTarget.setOnTouchListener { v, event -> handleBubbleTouch(v, event) }
            bindBubbleData(track)
            // 部分机型窗口挂载后播放态回调会晚一拍，再补一次，避免小球停在静态帧。
            view.postDelayed({ if (bubbleView === view) view.setPlaying(actualPlaying()) }, 600L)
            Log.d("YXJBubble", "bubble shown at ${lp.x},${lp.y}")
        } else {
            bindBubbleData(track)
        }
    }

    private fun bindBubbleData(track: Track) {
        bubbleView?.setPlaying(actualPlaying())
        val key = track.uniqueKey()
        if (lastTrackKey == key && lastArtworkBitmap != null) {
            bubbleView?.setCover(lastArtworkBitmap)
        } else if (lastTrackKey != key) {
            lastTrackKey = key
            loadCover(track)
        }
    }

    private fun actualPlaying(): Boolean {
        val fromState = runCatching {
            (context.applicationContext as YingxiaojiApp).audioManager.state.value.playing
        }.getOrDefault(false)
        // 卓易通后台有时会短暂拿不到 MediaController 状态，保留最后一次播放态，避免音乐球误判为暂停。
        return fromState || isPlaying
    }

    private fun togglePanel() {
        if (isPanelVisible) hidePanel() else showPanel()
    }

    private fun showPanel() {
        val track = currentTrack ?: return
        if (isPanelClosing) return
        if (panelView == null) {
            // 复用旧胶囊展开卡片的视觉：渐变描边深色卡、渐变进度条、圆形播放键。
            val view = createExpandedCard(onCollapse = { hidePanel() }, desktopMode = true)
            val lp = buildPanelLayoutParams()
            val wm = appWindowManager
            view.alpha = 0f
            view.scaleX = 0.94f
            view.scaleY = 0.94f
            if (runCatching { wm.addView(view, lp) }.isFailure) return
            view.setOnTouchListener { _, event ->
                if (event.actionMasked == MotionEvent.ACTION_OUTSIDE) {
                    hidePanel()
                    true
                } else {
                    false
                }
            }
            panelView = view
            panelWindowManager = wm
        }
        val view = panelView ?: return
        isPanelVisible = true
        isPanelClosing = false
        bindPanel(track)
        view.animate().cancel()
        view.visibility = View.VISIBLE
        view.animate()
            .alpha(1f)
            .scaleX(1f)
            .scaleY(1f)
            .setDuration(280L)
            .setInterpolator(PathInterpolator(0.16f, 1f, 0.3f, 1f))
            .start()
        bubbleView?.let { bubble ->
            bubble.animate().cancel()
            bubble.animate()
                .alpha(0f)
                .scaleX(0.82f)
                .scaleY(0.82f)
                .setDuration(180L)
                .setInterpolator(PathInterpolator(0.4f, 0f, 1f, 1f))
                .withEndAction {
                    if (isPanelVisible) {
                        bubble.visibility = View.INVISIBLE
                        bubble.alpha = 1f
                        bubble.scaleX = 1f
                        bubble.scaleY = 1f
                    }
                }
                .start()
        }
    }

    private fun bindPanel(track: Track? = currentTrack) {
        val t = track ?: return
        titleView?.text = t.name
        subtitleView?.text = t.artist.ifBlank { "未知歌手" }
        playPauseView?.setPlaying(actualPlaying())
        heartView?.setFavorite(isFavorite)
        playModeView?.setMode(expandedPlayMode)
        coverView?.setImageBitmap(lastArtworkBitmap)
        bindPanelProgress()
    }

    private fun hidePanel(animate: Boolean = true, restoreBubble: Boolean = true) {
        val view = panelView
        isPanelVisible = false
        if (view == null) {
            isPanelClosing = false
            return
        }
        if (isPanelClosing) return
        if (restoreBubble) {
            bubbleView?.let { bubble ->
                bubble.animate().cancel()
                bubble.visibility = View.VISIBLE
                if (animate) {
                    bubble.alpha = 0f
                    bubble.scaleX = 0.84f
                    bubble.scaleY = 0.84f
                    bubble.animate()
                        .alpha(1f)
                        .scaleX(1f)
                        .scaleY(1f)
                        .setDuration(220L)
                        .setInterpolator(PathInterpolator(0.16f, 1f, 0.3f, 1f))
                        .start()
                } else {
                    bubble.alpha = 1f
                    bubble.scaleX = 1f
                    bubble.scaleY = 1f
                }
            }
        }
        if (!animate) {
            removePanelImmediate()
            return
        }
        isPanelClosing = true
        view.animate().cancel()
        view.animate()
            .alpha(0f)
            .scaleX(0.94f)
            .scaleY(0.94f)
            .setDuration(180L)
            .setInterpolator(PathInterpolator(0.4f, 0f, 1f, 1f))
            .withEndAction { removePanelImmediate() }
            .start()
    }

    private fun removePanelImmediate() {
        val view = panelView ?: return
        view.animate().cancel()
        runCatching { (panelWindowManager ?: appWindowManager).removeViewImmediate(view) }
        panelView = null
        panelWindowManager = null
        isPanelVisible = false
        isPanelClosing = false
    }

    private fun buildPanelLayoutParams(): WindowManager.LayoutParams {
        val screenW = context.resources.displayMetrics.widthPixels
        val width = expandedCardWidthPx(screenW)
        return WindowManager.LayoutParams(
            width,
            WindowManager.LayoutParams.WRAP_CONTENT,
            bubbleWindowType(),
            0,
            PixelFormat.TRANSLUCENT
        ).apply {
            applyCutoutAndNoLimitFlags(this)
            flags = flags or WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH
            // 展开卡贴在挖孔屏顶部，和旧胶囊展开位置一致，不再落在屏幕底部。
            gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
            y = (resolveSafeTopPx() + dp(10f)).coerceAtLeast(dp(42f))
        }
    }

    private fun bindPanelProgress() {
        if (!isPanelVisible) return
        val dur = durationMs.coerceAtLeast(0L)
        val pos = positionMs.coerceIn(0L, if (dur > 0L) dur else Long.MAX_VALUE)
        val ratio = if (dur > 0L) (pos.toFloat() / dur.toFloat()).coerceIn(0f, 1f) else 0f
        seekBarView?.setProgress(ratio)
        timeLeftView?.text = formatTimeMs(pos)
        timeRightView?.text = formatTimeMs(dur)
    }

    /** 用户主动关闭桌面小球：写入设置，App 内「设置 → 桌面音乐球」仍可重新打开。 */
    fun closeBubble() {
        val app = context.applicationContext as? YingxiaojiApp
        runCatching {
            app?.store?.updateSettings { it.copy(hideSelfDrawnPill = true) }
        }
        hideSelfDrawnPill = true
        hide()
        Toast.makeText(context, "已关闭桌面音乐球，可在 设置 → 桌面音乐球 重新打开", Toast.LENGTH_SHORT).show()
    }

    private fun bubbleWindowType(): Int {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }
    }

    private fun buildBubbleLayoutParams(): WindowManager.LayoutParams {
        val size = dp(88f)
        val screenW = context.resources.displayMetrics.widthPixels
        val screenH = context.resources.displayMetrics.heightPixels
        val prefs = context.getSharedPreferences(BUBBLE_PREFS, Context.MODE_PRIVATE)
        // 88dp 窗口中视觉主体是居中 56dp：右侧留 16dp、底部留 24dp，和 App 内一致。
        val defaultX = (screenW - dp(88f)).coerceAtLeast(0)
        val defaultY = (screenH - dp(96f)).coerceAtLeast(0)
        val x = prefs.getInt("x", defaultX).coerceIn(0, (screenW - size).coerceAtLeast(0))
        val y = prefs.getInt("y", defaultY).coerceIn(0, (screenH - size).coerceAtLeast(0))
        return WindowManager.LayoutParams(
            size,
            size,
            bubbleWindowType(),
            0,
            PixelFormat.TRANSLUCENT
        ).apply {
            applyCutoutAndNoLimitFlags(this)
            gravity = Gravity.TOP or Gravity.START
            this.x = x
            this.y = y
        }
    }

    private fun handleBubbleTouch(v: View, event: MotionEvent): Boolean {
        val lp = currentLayoutParams ?: return false
        val touchSlop = ViewConfiguration.get(context).scaledTouchSlop
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                bubbleDownRawX = event.rawX
                bubbleDownRawY = event.rawY
                bubbleStartX = lp.x
                bubbleStartY = lp.y
                bubbleDragging = false
                return true
            }

            MotionEvent.ACTION_MOVE -> {
                val dx = (event.rawX - bubbleDownRawX).toInt()
                val dy = (event.rawY - bubbleDownRawY).toInt()
                if (!bubbleDragging && (abs(dx) > touchSlop || abs(dy) > touchSlop)) {
                    bubbleDragging = true
                }
                if (bubbleDragging) {
                    val screenW = context.resources.displayMetrics.widthPixels
                    val screenH = context.resources.displayMetrics.heightPixels
                    val windowW = lp.width.coerceAtLeast(dp(1f))
                    val windowH = lp.height.coerceAtLeast(dp(1f))
                    lp.x = (bubbleStartX + dx).coerceIn(0, (screenW - windowW).coerceAtLeast(0))
                    lp.y = (bubbleStartY + dy).coerceIn(0, (screenH - windowH).coerceAtLeast(0))
                    runCatching {
                        (islandWindowManager ?: appWindowManager)
                            .updateViewLayout(bubbleView ?: v, lp)
                    }
                }
                return true
            }

            MotionEvent.ACTION_UP -> {
                if (bubbleDragging) {
                    context.getSharedPreferences(BUBBLE_PREFS, Context.MODE_PRIVATE)
                        .edit()
                        .putInt("x", lp.x)
                        .putInt("y", lp.y)
                        .apply()
                } else {
                    v.performClick()
                }
                return true
            }

            MotionEvent.ACTION_CANCEL -> {
                bubbleDragging = false
                return true
            }
        }
        return false
    }

    private fun showOrUpdate(track: Track) {
        if (islandView == null && transitionHostView == null) {
            rebuildView(track)
            return
        }
        bindTrackData(track)
    }

    private fun bindTrackData(track: Track) {
        if (isExpanded) {
            titleView?.text = track.name
            subtitleView?.text = listOfNotNull(
                track.artist.takeIf { it.isNotBlank() },
                if (isPlaying) "正在播放" else "已暂停"
            ).joinToString(" · ")
            playPauseView?.setPlaying(isPlaying)
            heartView?.setFavorite(isFavorite)
            updateProgressViews()
        } else {
            titleView?.text = if (track.artist.isNotBlank()) "${track.name} · ${track.artist}" else track.name
            waveformView?.setPlaying(isPlaying)
            updateCapsuleCoverRotation()
        }

        val key = track.uniqueKey()
        if (lastTrackKey == key && lastArtworkBitmap != null) {
            coverView?.setImageBitmap(lastArtworkBitmap)
        } else if (lastTrackKey != key) {
            lastTrackKey = key
            loadCover(track)
        }
    }

    private fun updateProgressViews() {
        val dur = durationMs.coerceAtLeast(0L)
        val pos = positionMs.coerceIn(0L, if (dur > 0L) dur else Long.MAX_VALUE)
        val ratio = if (dur > 0L) (pos.toFloat() / dur.toFloat()).coerceIn(0f, 1f) else 0f
        seekBarView?.setProgress(ratio)
        timeLeftView?.text = formatTimeMs(pos)
        timeRightView?.text = formatTimeMs(dur)
        updateLyricViews()
    }

    private fun updateLyricViews(force: Boolean = false) {
        val currentView = lyricView ?: return
        val nextView = lyricNextView

        val currentText: String
        val nextText: String
        if (lyrics.isEmpty()) {
            currentText = if (lyricsLoaded) "暂无歌词" else "歌词加载中…"
            nextText = ""
        } else {
            val target = positionMs + 120L
            var low = 0
            var high = lyrics.lastIndex
            var index = 0
            while (low <= high) {
                val mid = (low + high) / 2
                if (lyrics[mid].timeMs <= target) {
                    index = mid
                    low = mid + 1
                } else {
                    high = mid - 1
                }
            }
            currentText = lyrics[index].text
            nextText = lyrics.getOrNull(index + 1)?.text.orEmpty()
        }

        if (!force && currentView.text.toString() == currentText) return
        currentView.animate().cancel()
        currentView.text = currentText
        currentView.alpha = if (force) 1f else 0.35f
        currentView.animate().alpha(1f).setDuration(220L).start()
        nextView?.text = nextText
    }

    private fun formatTimeMs(ms: Long): String {
        val totalSec = (ms / 1000L).coerceAtLeast(0L)
        val min = totalSec / 60L
        val sec = totalSec % 60L
        return String.format(Locale.getDefault(), "%02d:%02d", min, sec)
    }

    /** 胶囊封面顺时针旋转；暂停时停在当前角度，恢复播放后从当前角度继续。 */
    private fun updateCapsuleCoverRotation() {
        val view = capsuleCoverView ?: return
        capsuleCoverAnimator?.cancel()
        capsuleCoverAnimator = null
        if (!isPlaying) return
        val start = view.rotation
        val animator = ObjectAnimator.ofFloat(view, "rotation", start, start + 360f).apply {
            duration = 14_000L
            repeatCount = ValueAnimator.INFINITE
            repeatMode = ValueAnimator.RESTART
            interpolator = LinearInterpolator()
        }
        capsuleCoverAnimator = animator
        animator.start()
    }

    private fun stopCapsuleCoverRotation() {
        capsuleCoverAnimator?.cancel()
        capsuleCoverAnimator = null
        capsuleCoverView = null
    }

    private fun loadCover(track: Track) {
        artworkJob?.cancel()
        artworkJob = scope.launch {
            val bitmap: Bitmap? = withContext(Dispatchers.IO) {
                val raw = MusicCatalog.trackCoverUrl(track)
                val url = api.resolveCoverUrl(raw) ?: return@withContext null
                runCatching {
                    val req = ImageRequest.Builder(context)
                        .data(url)
                        .size(160)
                        .allowHardware(false)
                        .build()
                    val res = context.imageLoader.execute(req)
                    (res as? SuccessResult)?.drawable?.toBitmap()
                }.getOrNull()
            }
            if (bitmap != null) {
                lastArtworkBitmap = bitmap
                coverView?.setImageBitmap(bitmap)
            }
        }
    }

    private fun removeCurrentViewOnly() {
        cancelMorphAnimation()
        stopCapsuleCoverRotation()
        islandView?.let { v ->
            v.animate().cancel()
            runCatching { (islandWindowManager ?: windowManager).removeViewImmediate(v) }
        }
        transitionHostView?.let { v ->
            v.animate().cancel()
            runCatching { (transitionWindowManager ?: windowManager).removeViewImmediate(v) }
        }
        islandView = null
        islandWindowManager = null
        transitionHostView = null
        transitionWindowManager = null
        bubbleView = null
        coverView = null
        titleView = null
        subtitleView = null
        waveformView = null
        playPauseView = null
        heartView = null
        seekBarView = null
        timeLeftView = null
        timeRightView = null
    }

    fun hide() {
        hidePanel(animate = false, restoreBubble = false)
        artworkJob?.cancel()
        removeCurrentViewOnly()
        isExpanded = false
        lastTrackKey = null
        lastArtworkBitmap = null
    }

    companion object {
        const val EXTRA_OPEN_MUSIC_PLAYER = "extra_open_music_player"
        private const val BUBBLE_PREFS = "yxj_bubble_v2"
    }
}

// —— 自定义矢量组件 ——

/** 收起胶囊背后的呼吸渐变光环：透明度与轻微缩放随节奏起伏，纯视觉层不拦截触摸 */
private class HaloRingView(context: Context) : View(context) {
    private val ringPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = dpF(1.6f)
    }
    private val glowPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
    }
    private var anim: ValueAnimator? = null
    private var phase = 0f

    private fun dpF(v: Float): Float =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, resources.displayMetrics)

    init {
        isClickable = false
        isFocusable = false
    }

    private fun start() {
        anim?.cancel()
        anim = ValueAnimator.ofFloat(0f, 1f).apply {
            repeatCount = ValueAnimator.INFINITE
            repeatMode = ValueAnimator.RESTART
            duration = 2200L
            interpolator = android.view.animation.AccelerateDecelerateInterpolator()
            addUpdateListener { phase = it.animatedValue as Float; invalidate() }
        }
        anim?.start()
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        start()
    }

    override fun onDetachedFromWindow() {
        anim?.cancel()
        anim = null
        super.onDetachedFromWindow()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        if (width <= 0 || height <= 0) return
        val inset = dpF(3f)
        val rect = RectF(inset, inset, width - inset, height - inset)
        val radius = minOf(width, height) / 2f

        // 呼吸：明暗在 0.25 ~ 0.55 之间起伏
        val breath = 0.25f + 0.30f * abs(sin(phase * Math.PI.toFloat() * 2f))
        ringPaint.alpha = (breath * 255).toInt()
        ringPaint.shader = LinearGradient(
            0f, 0f, width.toFloat(), height.toFloat(),
            intArrayOf(
                Color.parseColor("#A855F7"),
                Color.parseColor("#EC4899"),
                Color.parseColor("#22D3EE")
            ),
            null, Shader.TileMode.CLAMP
        )
        canvas.drawRoundRect(rect, radius, radius, ringPaint)

        // 外圈柔光：随呼吸向外轻微扩散
        val glowAlpha = (breath * 0.18f * 255).toInt()
        glowPaint.alpha = glowAlpha
        glowPaint.shader = LinearGradient(
            0f, 0f, width.toFloat(), 0f,
            intArrayOf(
                Color.parseColor("#3322D3EE"),
                Color.parseColor("#33A855F7"),
                Color.parseColor("#33EC4899")
            ),
            null, Shader.TileMode.CLAMP
        )
        canvas.drawRoundRect(rect, radius, radius, glowPaint)
    }
}

/**
 * 参考截图里的桌面删除态：半透明深色圆形底 + 白色线性垃圾桶图标。
 * 不依赖系统图标资源，避免不同 ROM 把垃圾桶画成别的样子。
 */
private class DeleteTrashButton(context: Context) : View(context) {
    private val circlePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#CC10131A")
        style = Paint.Style.FILL
    }
    private val ringPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#26FFFFFF")
        style = Paint.Style.STROKE
        strokeWidth = dp(0.8f)
    }
    private val iconPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.WHITE
        style = Paint.Style.STROKE
        strokeWidth = dp(1.7f)
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
    }

    init {
        isClickable = true
        isFocusable = true
    }

    private fun dp(v: Float): Float =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, resources.displayMetrics)

    override fun drawableStateChanged() {
        super.drawableStateChanged()
        alpha = if (isPressed) 0.72f else 1f
    }

    override fun onDraw(canvas: Canvas) {
        val cx = width / 2f
        val cy = height / 2f
        val radius = minOf(width, height) / 2f - dp(0.5f)
        canvas.drawCircle(cx, cy, radius, circlePaint)
        canvas.drawCircle(cx, cy, radius - dp(0.4f), ringPaint)

        val half = radius * 0.46f
        val lidY = cy - radius * 0.26f
        // 桶盖
        canvas.drawLine(cx - half, lidY, cx + half, lidY, iconPaint)
        // 提手
        val handleRect = RectF(
            cx - half * 0.34f,
            lidY - radius * 0.24f,
            cx + half * 0.34f,
            lidY + radius * 0.04f
        )
        canvas.drawArc(handleRect, 180f, 180f, false, iconPaint)
        // 桶身：上宽下窄的梯形，更像参考图里的垃圾桶
        val bodyTop = lidY + radius * 0.12f
        val bodyBottom = cy + radius * 0.46f
        val body = Path().apply {
            moveTo(cx - half * 0.72f, bodyTop)
            lineTo(cx + half * 0.72f, bodyTop)
            lineTo(cx + half * 0.60f, bodyBottom)
            lineTo(cx - half * 0.60f, bodyBottom)
            close()
        }
        canvas.drawPath(body, iconPaint)
        // 两条竖线
        val inset = radius * 0.14f
        canvas.drawLine(
            cx - half * 0.24f, bodyTop + inset,
            cx - half * 0.20f, bodyBottom - inset,
            iconPaint
        )
        canvas.drawLine(
            cx + half * 0.24f, bodyTop + inset,
            cx + half * 0.20f, bodyBottom - inset,
            iconPaint
        )
    }
}

private class GradientBorderDrawable(
    fillColor: Int,
    private var cornerRadiusPx: Float,
    private val strokeWidthPx: Float,
    private val gradientColors: IntArray
) : Drawable() {
    private val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
        color = fillColor
    }
    private val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = strokeWidthPx
    }
    private val rect = RectF()

    fun setCornerRadius(radiusPx: Float) {
        cornerRadiusPx = radiusPx
        invalidateSelf()
    }

    override fun onBoundsChange(bounds: Rect) {
        super.onBoundsChange(bounds)
        val half = strokeWidthPx / 2f
        rect.set(
            bounds.left + half,
            bounds.top + half,
            bounds.right - half,
            bounds.bottom - half
        )
        if (bounds.width() > 0 && bounds.height() > 0) {
            strokePaint.shader = LinearGradient(
                rect.left, rect.top, rect.right, rect.bottom,
                gradientColors, null, Shader.TileMode.CLAMP
            )
        }
    }

    override fun draw(canvas: Canvas) {
        canvas.drawRoundRect(rect, cornerRadiusPx, cornerRadiusPx, fillPaint)
        canvas.drawRoundRect(rect, cornerRadiusPx, cornerRadiusPx, strokePaint)
    }

    override fun setAlpha(alpha: Int) {
        fillPaint.alpha = alpha
        strokePaint.alpha = alpha
    }

    override fun setColorFilter(colorFilter: android.graphics.ColorFilter?) {
        fillPaint.colorFilter = colorFilter
        strokePaint.colorFilter = colorFilter
    }

    @Deprecated("Deprecated in Java")
    override fun getOpacity(): Int = PixelFormat.TRANSLUCENT
}

private class WaveformBarsView(context: Context) : View(context) {    private var playing = false
    private var phase = 0f
    private var animJob: Job? = null
    private val animScope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private val barPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
    }
    private val barRect = RectF()

    fun setPlaying(isPlaying: Boolean) {
        if (playing == isPlaying) return
        playing = isPlaying
        if (playing) startAnim() else stopAnim()
        invalidate()
    }

    private fun startAnim() {
        if (animJob?.isActive == true) return
        animJob = animScope.launch {
            while (isActive && playing) {
                phase += 0.28f
                invalidate()
                delay(55L)
            }
        }
    }

    private fun stopAnim() {
        animJob?.cancel()
        animJob = null
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        if (playing) startAnim()
    }

    override fun onDetachedFromWindow() {
        stopAnim()
        super.onDetachedFromWindow()
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        if (w > 0 && h > 0) {
            barPaint.shader = LinearGradient(
                0f, h.toFloat(), w.toFloat(), 0f,
                intArrayOf(Color.parseColor("#A855F7"), Color.parseColor("#22D3EE")),
                null, Shader.TileMode.CLAMP
            )
        }
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val availW = (width - paddingLeft - paddingRight).toFloat()
        val availH = (height - paddingTop - paddingBottom).toFloat()
        if (availW <= 0f || availH <= 0f) return

        val count = 4
        val barW = (availW / (count * 2f - 1f)).coerceAtLeast(2f)
        val gap = (availW - barW * count) / (count - 1)
        val offsets = floatArrayOf(0f, 1.3f, 2.6f, 0.8f)

        for (i in 0 until count) {
            val frac = if (playing) {
                0.35f + 0.65f * abs(sin((phase + offsets[i]).toDouble())).toFloat()
            } else {
                when (i) {
                    1 -> 0.55f
                    2 -> 0.42f
                    else -> 0.28f
                }
            }
            val bh = (availH * frac).coerceAtLeast(barW)
            val left = paddingLeft + i * (barW + gap)
            val top = paddingTop + (availH - bh) / 2f
            barRect.set(left, top, left + barW, top + bh)
            canvas.drawRoundRect(barRect, barW / 2f, barW / 2f, barPaint)
        }
    }
}

private class MicroActionButton(context: Context) : View(context) {
    private val bgPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#22FFFFFF")
        style = Paint.Style.FILL
    }
    private val iconPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#E6FFFFFF")
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
    }
    private val path = Path()

    init {
        isClickable = true
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val cx = width / 2f
        val cy = height / 2f
        val r = minOf(width, height) / 2f
        canvas.drawCircle(cx, cy, r, bgPaint)

        iconPaint.strokeWidth = (r * 0.14f).coerceAtLeast(2.5f)
        val s = r * 0.38f
        path.reset()
        path.moveTo(cx - s * 1.15f, cy - s * 0.35f)
        path.lineTo(cx, cy + s * 0.55f)
        path.lineTo(cx + s * 1.15f, cy - s * 0.35f)
        canvas.drawPath(path, iconPaint)
    }
}

private class PlayModeIconView(context: Context) : View(context) {
    private var mode = PlayMode.SEQUENCE
    private val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#D9FFFFFF")
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
    }
    private val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#E6FFFFFF")
        style = Paint.Style.FILL
        textAlign = Paint.Align.CENTER
        typeface = Typeface.DEFAULT_BOLD
    }
    private val path = Path()

    init {
        isClickable = true
    }

    fun setMode(value: PlayMode) {
        if (mode == value) return
        mode = value
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        if (width <= 0 || height <= 0) return
        val cx = width / 2f
        val cy = height / 2f
        val size = minOf(width, height).toFloat()
        val s = size * 0.36f
        strokePaint.strokeWidth = (size * 0.075f).coerceAtLeast(1.8f)
        when (mode) {
            PlayMode.SHUFFLE -> drawShuffle(canvas, cx, cy, s)
            PlayMode.REPEAT_ONE -> drawRepeat(canvas, cx, cy, s, true)
            else -> drawRepeat(canvas, cx, cy, s, false)
        }
    }

    private fun drawRepeat(canvas: Canvas, cx: Float, cy: Float, s: Float, single: Boolean) {
        val left = cx - s * 0.9f
        val right = cx + s * 0.9f
        val top = cy - s * 0.48f
        val bottom = cy + s * 0.48f
        path.reset()
        // 上下两条横线错开，形成首尾相接的循环箭头。
        path.moveTo(left, top)
        path.lineTo(right - s * 0.28f, top)
        path.moveTo(left + s * 0.28f, bottom)
        path.lineTo(right, bottom)
        path.moveTo(right, top)
        path.lineTo(right, bottom)
        path.moveTo(left, bottom)
        path.lineTo(left, top)
        canvas.drawPath(path, strokePaint)
        drawArrow(canvas, right - s * 0.28f, top, 1f, s * 0.28f)
        drawArrow(canvas, left + s * 0.28f, bottom, -1f, s * 0.28f)

        if (single) {
            textPaint.textSize = s * 0.78f
            val baseline = cy - (textPaint.ascent() + textPaint.descent()) / 2f
            canvas.drawText("1", cx, baseline, textPaint)
        }
    }

    private fun drawShuffle(canvas: Canvas, cx: Float, cy: Float, s: Float) {
        val left = cx - s * 0.9f
        val right = cx + s * 0.9f
        val top = cy - s * 0.48f
        val bottom = cy + s * 0.48f
        path.reset()
        path.moveTo(left, top)
        path.lineTo(right - s * 0.25f, bottom)
        path.moveTo(left, bottom)
        path.lineTo(right - s * 0.25f, top)
        canvas.drawPath(path, strokePaint)
        drawArrow(canvas, right - s * 0.25f, bottom, 1f, s * 0.28f)
        drawArrow(canvas, right - s * 0.25f, top, 1f, s * 0.28f)
    }

    private fun drawArrow(canvas: Canvas, tipX: Float, tipY: Float, dirX: Float, length: Float) {
        path.reset()
        path.moveTo(tipX - dirX * length * 0.55f, tipY - length * 0.45f)
        path.lineTo(tipX, tipY)
        path.lineTo(tipX - dirX * length * 0.55f, tipY + length * 0.45f)
        canvas.drawPath(path, strokePaint)
    }
}

private class GradientSeekView(context: Context) : View(context) {
    private var progress = 0f
    private var dragging = false
    var onSeekListener: ((Float) -> Unit)? = null

    private val trackBgPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#29FFFFFF")
        style = Paint.Style.FILL
    }
    private val activePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
    }
    private val thumbGlowPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#55A855F7")
        style = Paint.Style.FILL
    }
    private val thumbPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.WHITE
        style = Paint.Style.FILL
    }
    private val rect = RectF()

    fun setProgress(p: Float) {
        if (dragging) return
        progress = p.coerceIn(0f, 1f)
        invalidate()
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        if (w > 0) {
            activePaint.shader = LinearGradient(
                0f, 0f, w.toFloat(), 0f,
                intArrayOf(
                    Color.parseColor("#A855F7"),
                    Color.parseColor("#EC4899"),
                    Color.parseColor("#22D3EE")
                ),
                null, Shader.TileMode.CLAMP
            )
        }
    }

    override fun onTouchEvent(event: MotionEvent): Boolean {
        val w = width.toFloat().coerceAtLeast(1f)
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                dragging = true
                progress = (event.x / w).coerceIn(0f, 1f)
                invalidate()
                return true
            }
            MotionEvent.ACTION_MOVE -> {
                progress = (event.x / w).coerceIn(0f, 1f)
                invalidate()
                return true
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                dragging = false
                progress = (event.x / w).coerceIn(0f, 1f)
                invalidate()
                onSeekListener?.invoke(progress)
                return true
            }
        }
        return super.onTouchEvent(event)
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val w = width.toFloat()
        val cy = height / 2f
        val trackH = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, 3.5f, resources.displayMetrics)
        val thumbR = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, 5f, resources.displayMetrics)
        val pad = thumbR + 2f
        val usableW = (w - pad * 2f).coerceAtLeast(1f)

        rect.set(pad, cy - trackH / 2f, w - pad, cy + trackH / 2f)
        canvas.drawRoundRect(rect, trackH / 2f, trackH / 2f, trackBgPaint)

        val activeEnd = pad + usableW * progress
        rect.set(pad, cy - trackH / 2f, activeEnd, cy + trackH / 2f)
        canvas.drawRoundRect(rect, trackH / 2f, trackH / 2f, activePaint)

        canvas.drawCircle(activeEnd, cy, thumbR * 1.65f, thumbGlowPaint)
        canvas.drawCircle(activeEnd, cy, thumbR, thumbPaint)
    }
}

private class HeartIconView(context: Context) : View(context) {
    private var fav = false
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val path = Path()

    init {
        isClickable = true
    }

    fun setFavorite(isFav: Boolean) {
        if (fav == isFav) return
        fav = isFav
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val cx = width / 2f
        val cy = height / 2f
        val s = minOf(width, height) * 0.27f

        path.reset()
        path.moveTo(cx, cy + s * 0.9f)
        path.cubicTo(cx - s * 1.4f, cy + s * 0.1f, cx - s * 1.15f, cy - s * 0.95f, cx, cy - s * 0.3f)
        path.cubicTo(cx + s * 1.15f, cy - s * 0.95f, cx + s * 1.4f, cy + s * 0.1f, cx, cy + s * 0.9f)
        path.close()

        if (fav) {
            paint.style = Paint.Style.FILL
            paint.color = Color.parseColor("#FF5F8F")
            canvas.drawPath(path, paint)
        } else {
            paint.style = Paint.Style.STROKE
            paint.strokeWidth = (s * 0.19f).coerceAtLeast(2.8f)
            paint.strokeJoin = Paint.Join.ROUND
            paint.color = Color.parseColor("#CCFFFFFF")
            canvas.drawPath(path, paint)
        }
    }
}

private class TransportSkipView(context: Context, private val isNext: Boolean) : View(context) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.WHITE
        style = Paint.Style.FILL
    }
    private val path = Path()

    init {
        isClickable = true
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val cx = width / 2f
        val cy = height / 2f
        val s = minOf(width, height) * 0.22f
        val barW = (s * 0.24f).coerceAtLeast(3f)

        path.reset()
        if (isNext) {
            path.moveTo(cx - s * 0.75f, cy - s * 0.75f)
            path.lineTo(cx + s * 0.35f, cy)
            path.lineTo(cx - s * 0.75f, cy + s * 0.75f)
            path.close()
            canvas.drawPath(path, paint)
            canvas.drawRoundRect(
                RectF(cx + s * 0.45f, cy - s * 0.75f, cx + s * 0.45f + barW, cy + s * 0.75f),
                barW / 2f, barW / 2f, paint
            )
        } else {
            canvas.drawRoundRect(
                RectF(cx - s * 0.45f - barW, cy - s * 0.75f, cx - s * 0.45f, cy + s * 0.75f),
                barW / 2f, barW / 2f, paint
            )
            path.moveTo(cx + s * 0.75f, cy - s * 0.75f)
            path.lineTo(cx - s * 0.35f, cy)
            path.lineTo(cx + s * 0.75f, cy + s * 0.75f)
            path.close()
            canvas.drawPath(path, paint)
        }
    }
}

private class PlayPauseCircleView(context: Context) : View(context) {
    private var playing = false
    private val bgPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#0EFFFFFF")
        style = Paint.Style.FILL
    }
    private val iconPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.WHITE
        style = Paint.Style.FILL
    }
    private val path = Path()
    private val rect = RectF()

    init {
        isClickable = true
    }

    fun setPlaying(isPlaying: Boolean) {
        if (playing == isPlaying) return
        playing = isPlaying
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val cx = width / 2f
        val cy = height / 2f
        val r = minOf(width, height) / 2f
        // 截图中的播放键是纯白图标，不再使用紫粉渐变实心圆。
        canvas.drawCircle(cx, cy, r, bgPaint)

        val s = r * 0.46f
        if (playing) {
            val barW = (s * 0.34f).coerceAtLeast(3.5f)
            val gap = s * 0.40f
            rect.set(cx - gap / 2f - barW, cy - s * 0.85f, cx - gap / 2f, cy + s * 0.85f)
            canvas.drawRoundRect(rect, barW / 2f, barW / 2f, iconPaint)
            rect.set(cx + gap / 2f, cy - s * 0.85f, cx + gap / 2f + barW, cy + s * 0.85f)
            canvas.drawRoundRect(rect, barW / 2f, barW / 2f, iconPaint)
        } else {
            path.reset()
            path.moveTo(cx - s * 0.45f, cy - s * 0.85f)
            path.lineTo(cx + s * 0.95f, cy)
            path.lineTo(cx - s * 0.45f, cy + s * 0.85f)
            path.close()
            canvas.drawPath(path, iconPaint)
        }
    }
}

/** 胶囊根容器：强制自己处理触摸，避免封面/文字子 View 把点击吃掉 */
private class TouchInterceptFrameLayout(context: Context) : FrameLayout(context) {
    override fun onInterceptTouchEvent(ev: MotionEvent): Boolean = true
}
