package com.yingxiaoji.app.ui.components

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/**
 * TV 遥控器焦点高亮：被选中时放大 + 紫粉渐变描边 + 外发光，
 * 让遥控器当前选到的卡片/按钮一眼可见。
 * 注意：需放在可点击（clickable/focusable）之前，才能接收到焦点变化。
 */
fun Modifier.tvFocusHighlight(
    shape: RoundedCornerShape = RoundedCornerShape(12.dp),
    focusedScale: Float = 1.06f,
    focusBorderWidth: Dp = 3.dp
): Modifier = composed {
    var focused by remember { mutableStateOf(false) }
    val brush = Brush.horizontalGradient(listOf(Color(0xFF8B5CF6), Color(0xFFEC4899)))
    this
        .onFocusChanged { state -> focused = state.isFocused }
        .graphicsLayer {
            val s = if (focused) focusedScale else 1f
            scaleX = s
            scaleY = s
        }
        .shadow(
            elevation = if (focused) 16.dp else 0.dp,
            shape = shape,
            ambientColor = Color(0xFF8B5CF6),
            spotColor = Color(0xFFEC4899)
        )
        .drawWithContent {
            drawContent()
            if (focused) {
                val outline = shape.createOutline(size, layoutDirection, this)
                if (outline is Outline.Rounded) {
                    val r = outline.roundRect
                    drawRoundRect(
                        brush = brush,
                        topLeft = Offset(r.left, r.top),
                        size = Size(r.width, r.height),
                        cornerRadius = r.topLeftCornerRadius,
                        style = Stroke(width = focusBorderWidth.toPx())
                    )
                }
            }
        }
}