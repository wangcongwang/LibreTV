package com.yingxiaoji.app.ui.components

import androidx.compose.foundation.Canvas
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathFillType
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Fill
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.vector.PathParser

/**
 * 底部导航图标：路径数据与网页端 src/components/icon.tsx 的 NavSolidIcon 完全一致。
 * 选中态为霓虹渐变面图标，未选中态为 1.7 描边的线性图标。
 */
private data class NavPath(
    val d: String,
    val stroke: Boolean = false,
    val evenOdd: Boolean = false,
    val strokeWidth: Float = 1.7f
)

private val NAV_PATHS: Map<String, Pair<List<NavPath>, List<NavPath>>> = mapOf(
    // name -> (选中态, 未选中态)
    "home" to (
        listOf(
            NavPath(
                "M11.28 3.2a1.2 1.2 0 0 1 1.44 0l7.4 5.55c.31.24.49.61.49 1v8.95a2.2 2.2 0 0 1-2.2 2.2h-3.1a1 1 0 0 1-1-1v-4.6H9.7v4.6a1 1 0 0 1-1 1h-3.1a2.2 2.2 0 0 1-2.2-2.2V9.75c0-.39.18-.76.49-1l7.39-5.55Z"
            )
        ) to listOf(
            NavPath(
                "M4 10.6 12 3.8l8 6.8V19a1.7 1.7 0 0 1-1.7 1.7h-3.6v-5.3H9.3v5.3H5.7A1.7 1.7 0 0 1 4 19v-8.4Z",
                stroke = true
            )
        )
        ),
    "drama" to (
        listOf(
            NavPath(
                "M6.1 3.7h11.8a3.4 3.4 0 0 1 3.4 3.4v9.8a3.4 3.4 0 0 1-3.4 3.4H6.1a3.4 3.4 0 0 1-3.4-3.4V7.1a3.4 3.4 0 0 1 3.4-3.4Zm.5 2.5h10.8v11.6H6.6V6.2Z",
                evenOdd = true
            ),
            NavPath("M10.3 9.1v5.8l5-2.9-5-2.9Z")
        ) to listOf(
            NavPath("M6.9 4.7h10.2a3.6 3.6 0 0 1 3.6 3.6v7.4a3.6 3.6 0 0 1-3.6 3.6H6.9a3.6 3.6 0 0 1-3.6-3.6V8.3a3.6 3.6 0 0 1 3.6-3.6Z", stroke = true),
            NavPath("M10.5 9.3v5.4l4.7-2.7-4.7-2.7Z", stroke = true)
        )
        ),
    "download" to (
        listOf(
            NavPath(
                "M6 2.75h12A3.25 3.25 0 0 1 21.25 6v12A3.25 3.25 0 0 1 18 21.25H6A3.25 3.25 0 0 1 2.75 18V6A3.25 3.25 0 0 1 6 2.75Zm6 12.15a.9.9 0 0 1-.64-.26l-3.6-3.6a.9.9 0 1 1 1.28-1.28L11.1 11.8V6.75a.9.9 0 0 1 1.8 0v5.05l2.06-2.04a.9.9 0 1 1 1.28 1.28l-3.6 3.6a.9.9 0 0 1-.64.26Zm-4.5 1.5h9a.9.9 0 0 1 0 1.8h-9a.9.9 0 0 1 0-1.8Z",
                evenOdd = true
            )
        ) to listOf(
            NavPath("M12 3.6v10.1m0 0 3.5-3.5M12 13.7 8.5 10.2", stroke = true),
            NavPath("M4.6 16.5v1.6a2.3 2.3 0 0 0 2.3 2.3h10.2a2.3 2.3 0 0 0 2.3-2.3v-1.6", stroke = true)
        )
        ),
    "mine" to (
        listOf(
            NavPath("M12 7.8m-4.3 0a4.3 4.3 0 1 0 8.6 0a4.3 4.3 0 1 0-8.6 0"),
            NavPath("M12 13.6c4.2 0 7.6 2.3 7.6 5.1 0 1.2-.95 2.1-2.1 2.1H6.5c-1.15 0-2.1-.9-2.1-2.1 0-2.8 3.4-5.1 7.6-5.1Z")
        ) to listOf(
            NavPath("M12 7.7m-3.9 0a3.9 3.9 0 1 0 7.8 0a3.9 3.9 0 1 0-7.8 0", stroke = true),
            NavPath("M4.9 20.2c.7-3.3 3.6-5.5 7.1-5.5s6.4 2.2 7.1 5.5", stroke = true)
        )
        ),
    "headphone" to (
        listOf(
            NavPath("M5.2 14v-1.8a6.8 6.8 0 0 1 13.6 0V14", stroke = true, strokeWidth = 2.3f),
            NavPath("M3.1 13.6h1.7a1.7 1.7 0 0 1 1.7 1.7v2.2a1.7 1.7 0 0 1-1.7 1.7H3.1z"),
            NavPath("M17.5 13.6h3.4v5.6h-1.7a1.7 1.7 0 0 1-1.7-1.7v-2.2a1.7 1.7 0 0 1 1.7-1.7z")
        ) to emptyList()
        )
)

private val NAV_ACTIVE_COLORS = listOf(
    Color(0xFFB18CFF),
    Color(0xFFC86BFF),
    Color(0xFFFF6BA8)
)

@Composable
fun YingxiaojiNavIcon(
    name: String,
    active: Boolean,
    tint: Color,
    modifier: Modifier = Modifier,
    forceSolidTint: Boolean = false
) {
    val pair = NAV_PATHS[name] ?: return
    val paths = if (active || pair.second.isEmpty()) pair.first else pair.second
    if (paths.isEmpty()) return
    Canvas(modifier = modifier) {
        val scale = size.minDimension / 24f
        val gradient = Brush.linearGradient(
            colors = NAV_ACTIVE_COLORS,
            start = Offset(0f, 24f * 0.15f),
            end = Offset(24f, 24f * 0.85f)
        )
        withTransform({ scale(scale, scale, pivot = Offset.Zero) }) {
            paths.forEach { spec ->
                val path = PathParser().parsePathString(spec.d).toPath()
                if (spec.stroke) {
                    drawPath(
                        path = path,
                        color = if (active && !forceSolidTint) NAV_ACTIVE_COLORS[1] else tint,
                        style = Stroke(
                            width = spec.strokeWidth,
                            cap = StrokeCap.Round,
                            join = StrokeJoin.Round
                        )
                    )
                } else {
                    path.fillType = if (spec.evenOdd) PathFillType.EvenOdd else PathFillType.NonZero
                    if (active && !forceSolidTint) {
                        drawPath(path = path, brush = gradient, style = Fill)
                    } else {
                        drawPath(path = path, color = tint, style = Fill)
                    }
                }
            }
        }
    }
}
