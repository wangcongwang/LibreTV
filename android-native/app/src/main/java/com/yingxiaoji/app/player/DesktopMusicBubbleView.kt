package com.yingxiaoji.app.player

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Outline
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.SweepGradient
import android.graphics.drawable.GradientDrawable
import android.os.SystemClock
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewOutlineProvider
import android.view.animation.LinearInterpolator
import android.view.animation.PathInterpolator
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.TextView

/**
 * 桌面圆形音乐悬浮球。
 * 尺寸与 App 内 FloatingMusicBubbleOverlay 对齐：
 * 56dp 外圈、48dp 旋转封面盘、2dp 渐变描边、72dp 呼吸光晕、
 * 58dp 起的单圈水波纹、底部三根 EQ、暂停播放角标。
 */
class DesktopMusicBubbleView(context: Context) : FrameLayout(context) {

    /** App 内封面加载目标，48dp 圆盘里的图片。 */
    val coverView: ImageView

    /** 真正的点击/拖动区域，和外圈 56dp 一致。 */
    val touchTarget: View

    private val discView: FrameLayout
    private val ringView: StaticRingView
    private val glowView: View
    private val rippleView: RippleRingView
    private val playBadge: View
    private val eqView: EqBarsView
    private var coverAnimator: ValueAnimator? = null
    private var glowAnimator: ValueAnimator? = null
    private var rippleAnimator: ValueAnimator? = null
    private var playing = false

    init {
        // 外框 88dp 只为了容纳扩散到 82dp 的水波纹；视觉主体仍是 56dp。
        val windowSize = dp(88f)
        layoutParams = LayoutParams(windowSize, windowSize)
        clipChildren = false
        clipToPadding = false

        glowView = View(context).apply {
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                gradientType = GradientDrawable.RADIAL_GRADIENT
                colors = intArrayOf(0x66A43CF4, 0x338B60FF, 0x00A43CF4)
                gradientRadius = dp(36f).toFloat()
            }
            visibility = GONE
        }
        addView(glowView, LayoutParams(dp(72f), dp(72f), Gravity.CENTER))

        rippleView = RippleRingView(context)
        rippleView.visibility = GONE
        addView(rippleView, LayoutParams(dp(58f), dp(58f), Gravity.CENTER))

        touchTarget = FrameLayout(context).apply {
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(Color.parseColor("#FF0D1526"))
            }
            elevation = dpF(12f)
            outlineProvider = object : ViewOutlineProvider() {
                override fun getOutline(view: View, outline: Outline) {
                    outline.setOval(0, 0, view.width, view.height)
                }
            }
            clipToOutline = true
        }
        addView(touchTarget, LayoutParams(dp(56f), dp(56f), Gravity.CENTER))

        discView = FrameLayout(context).apply {
            clipChildren = false
            clipToPadding = false
        }
        touchTarget.addView(discView, LayoutParams(dp(48f), dp(48f), Gravity.CENTER))

        coverView = ImageView(context).apply {
            scaleType = ImageView.ScaleType.CENTER_CROP
            setBackgroundColor(Color.parseColor("#FF0D1526"))
            outlineProvider = object : ViewOutlineProvider() {
                override fun getOutline(view: View, outline: Outline) {
                    outline.setOval(0, 0, view.width, view.height)
                }
            }
            clipToOutline = true
        }
        discView.addView(coverView, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))

        ringView = StaticRingView(context)
        discView.addView(ringView, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))

        playBadge = FrameLayout(context).apply {
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(0x73000000)
            }
            visibility = GONE
            addView(
                TextView(context).apply {
                    text = "▶"
                    setTextColor(Color.WHITE)
                    textSize = 14f
                    gravity = Gravity.CENTER
                },
                LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)
            )
        }
        touchTarget.addView(playBadge, LayoutParams(dp(22f), dp(22f), Gravity.CENTER))

        eqView = EqBarsView(context).apply {
            // 封面外圈有 12dp elevation，EQ 必须更高才会画在封面之上。
            elevation = dpF(20f)
        }
        addView(
            eqView,
            LayoutParams(dp(20f), dp(14f), Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL).apply {
                bottomMargin = dp(14f)
            }
        )
    }

    fun setCover(bitmap: android.graphics.Bitmap?) {
        coverView.setImageBitmap(bitmap)
    }

    fun setPlaying(playing: Boolean) {
        this.playing = playing
        applyPlayingState(playing)
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        applyPlayingState(playing)
    }

    private fun applyPlayingState(playing: Boolean) {
        playBadge.visibility = if (playing) GONE else VISIBLE
        glowView.visibility = if (playing) VISIBLE else GONE
        eqView.setPlaying(playing)
        if (playing) {
            startCoverSpin()
            startGlow()
            startRipple()
        } else {
            stopCoverSpin()
            stopGlow()
            stopRipple()
        }
    }

    private fun startCoverSpin() {
        if (coverAnimator?.isRunning == true) return
        coverAnimator = ValueAnimator.ofFloat(discView.rotation, discView.rotation + 360f).apply {
            duration = 14000L
            repeatCount = ValueAnimator.INFINITE
            interpolator = LinearInterpolator()
            addUpdateListener { discView.rotation = it.animatedValue as Float }
            start()
        }
    }

    private fun stopCoverSpin() {
        coverAnimator?.cancel()
        coverAnimator = null
        discView.rotation = 0f
    }

    private fun startGlow() {
        if (glowAnimator?.isRunning == true) return
        glowAnimator = ValueAnimator.ofFloat(0.92f, 1.12f).apply {
            duration = 1000L
            repeatMode = ValueAnimator.REVERSE
            repeatCount = ValueAnimator.INFINITE
            interpolator = PathInterpolator(0.4f, 0f, 0.2f, 1f)
            addUpdateListener {
                val scale = it.animatedValue as Float
                glowView.scaleX = scale
                glowView.scaleY = scale
            }
            start()
        }
    }

    private fun stopGlow() {
        glowAnimator?.cancel()
        glowAnimator = null
        glowView.scaleX = 1f
        glowView.scaleY = 1f
    }

    private fun startRipple() {
        if (rippleAnimator?.isRunning == true) return
        rippleView.visibility = VISIBLE
        rippleAnimator = ValueAnimator.ofFloat(0f, 1f).apply {
            duration = 1800L
            repeatCount = ValueAnimator.INFINITE
            interpolator = LinearInterpolator()
            addUpdateListener {
                val p = it.animatedValue as Float
                val scale = 1f + p * 0.42f
                rippleView.scaleX = scale
                rippleView.scaleY = scale
                rippleView.alpha = (1f - p) * 0.55f
            }
            start()
        }
    }

    private fun stopRipple() {
        rippleAnimator?.cancel()
        rippleAnimator = null
        rippleView.scaleX = 1f
        rippleView.scaleY = 1f
        rippleView.alpha = 0f
        rippleView.visibility = GONE
    }

    override fun onDetachedFromWindow() {
        stopCoverSpin()
        stopGlow()
        stopRipple()
        eqView.setPlaying(false)
        super.onDetachedFromWindow()
    }

    private fun dp(v: Float): Int = dpF(v).toInt()

    private fun dpF(v: Float): Float =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, resources.displayMetrics)
}

/** 48dp 封面盘上的 2dp 渐变描边，和封面一起旋转。 */
private class StaticRingView(context: Context) : View(context) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = dpF(2f)
    }
    private val rect = RectF()
    private var shader: SweepGradient? = null

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        shader = SweepGradient(
            w / 2f,
            h / 2f,
            intArrayOf(
                Color.parseColor("#2EE8B5"),
                Color.parseColor("#33A8FF"),
                Color.parseColor("#8B60FF"),
                Color.parseColor("#F04A85"),
                Color.parseColor("#2EE8B5")
            ),
            null
        )
    }

    override fun onDraw(canvas: Canvas) {
        val inset = paint.strokeWidth / 2f
        rect.set(inset, inset, width - inset, height - inset)
        paint.shader = shader ?: SweepGradient(
            width / 2f,
            height / 2f,
            intArrayOf(
                Color.parseColor("#2EE8B5"),
                Color.parseColor("#33A8FF"),
                Color.parseColor("#8B60FF"),
                Color.parseColor("#F04A85"),
                Color.parseColor("#2EE8B5")
            ),
            null
        )
        canvas.drawArc(rect, 0f, 360f, false, paint)
    }

    private fun dpF(v: Float): Float =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, resources.displayMetrics)
}

/** 58dp 起、单圈向外扩散淡出的水波纹，对应 App 内 ripple。 */
private class RippleRingView(context: Context) : View(context) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = dpF(1.5f)
    }
    private val rect = RectF()
    private var shader: SweepGradient? = null

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        shader = SweepGradient(
            w / 2f,
            h / 2f,
            intArrayOf(
                Color.parseColor("#2EE8B5"),
                Color.parseColor("#33A8FF"),
                Color.parseColor("#8B60FF"),
                Color.parseColor("#F04A85")
            ),
            null
        )
    }

    override fun onDraw(canvas: Canvas) {
        val inset = paint.strokeWidth / 2f
        rect.set(inset, inset, width - inset, height - inset)
        paint.shader = shader ?: SweepGradient(
            width / 2f,
            height / 2f,
            intArrayOf(
                Color.parseColor("#2EE8B5"),
                Color.parseColor("#33A8FF"),
                Color.parseColor("#8B60FF"),
                Color.parseColor("#F04A85")
            ),
            null
        )
        canvas.drawArc(rect, 0f, 360f, false, paint)
    }

    private fun dpF(v: Float): Float =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, resources.displayMetrics)
}

/** 底部三根 EQ：2dp 宽、2dp 间距、3～8.5dp 高，对应 App 内节奏。 */
private class EqBarsView(context: Context) : View(context) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE }
    private var playing = false
    private val tick = object : Runnable {
        override fun run() {
            invalidate()
            if (playing) postOnAnimation(this)
        }
    }

    init {
        visibility = GONE
        background = GradientDrawable().apply {
            cornerRadius = dpF(6f)
            setColor(0xCC121826.toInt())
        }
        setPadding(dpF(5f).toInt(), dpF(2.5f).toInt(), dpF(5f).toInt(), dpF(2.5f).toInt())
    }

    fun setPlaying(value: Boolean) {
        visibility = if (value) VISIBLE else GONE
        if (playing == value) return
        playing = value
        if (playing) {
            postOnAnimation(tick)
        } else {
            removeCallbacks(tick)
            invalidate()
        }
    }

    override fun onDraw(canvas: Canvas) {
        val t = SystemClock.uptimeMillis()
        val values = floatArrayOf(
            triangle(t, 840L, 0.30f, 1.00f),
            triangle(t, 1120L, 0.55f, 1.00f),
            triangle(t, 720L, 0.25f, 0.95f)
        )
        val barW = dpF(2f)
        val gap = dpF(2f)
        val base = height - paddingBottom.toFloat()
        var x = paddingLeft.toFloat()
        for (v in values) {
            val h = dpF(3f) + dpF(v * 5.5f)
            canvas.drawRoundRect(x, base - h, x + barW, base, barW / 2f, barW / 2f, paint)
            x += barW + gap
        }
    }

    private fun triangle(t: Long, period: Long, min: Float, max: Float): Float {
        val p = (t % period).toFloat() / period.toFloat()
        val wave = if (p < 0.5f) p * 2f else (1f - p) * 2f
        return min + (max - min) * wave
    }

    private fun dpF(v: Float): Float =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, resources.displayMetrics)
}
