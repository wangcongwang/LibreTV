package com.yingxiaoji.app.ui.components

import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.yingxiaoji.app.ui.theme.LocalYxjColors

/**
 * 与首页下拉刷新同款的小加载动画：渐变弧旋转 + 中心点呼吸。
 * 用于「上拉加载更多」等内联场景，保持全站加载动效一致。
 */
@Composable
fun CyberSpinner(
    modifier: Modifier = Modifier,
    size: Dp = 22.dp,
    showLabel: Boolean = true,
    label: String = "正在加载更多..."
) {
    val colors = LocalYxjColors.current
    val transition = rememberInfiniteTransition(label = "cyberSpinner")
    val spin by transition.animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(tween(900, easing = LinearEasing)),
        label = "spin"
    )
    val pulse by transition.animateFloat(
        initialValue = 0.85f,
        targetValue = 1.15f,
        animationSpec = infiniteRepeatable(tween(600, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "pulse"
    )

    Row(
        modifier = modifier,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Box(modifier = Modifier.size(size), contentAlignment = Alignment.Center) {
            Canvas(modifier = Modifier.fillMaxSize().rotate(spin)) {
                drawArc(
                    brush = Brush.sweepGradient(
                        listOf(Color(0xFF00B8E6), Color(0xFF8B6BFF), Color(0xFFFF6BA8), Color(0xFF00B8E6))
                    ),
                    startAngle = 0f,
                    sweepAngle = 290f,
                    useCenter = false,
                    style = Stroke(width = 2.5.dp.toPx(), cap = StrokeCap.Round)
                )
            }
            Box(
                modifier = Modifier
                    .size(size * 0.32f)
                    .scale(pulse)
                    .clip(CircleShape)
                    .background(colors.purplePinkBrush)
            )
        }
        if (showLabel) {
            Text(
                label,
                fontSize = 12.sp,
                color = colors.muted,
                modifier = Modifier.padding(start = 8.dp)
            )
        }
    }
}
