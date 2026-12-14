package com.yingxiaoji.app.ui.components

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Cast
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.yingxiaoji.app.player.ActiveCast
import com.yingxiaoji.app.ui.theme.LocalYxjColors
import kotlinx.coroutines.delay

/** 首页投屏状态：点悬浮球直接回到正在投屏的视频；没有视频信息时才展开状态卡 */
@Composable
fun ActiveCastBar(
    cast: ActiveCast,
    onStop: () -> Unit,
    onOpenVideo: (() -> Unit)? = null,
    modifier: Modifier = Modifier
) {
    val colors = LocalYxjColors.current
    var minimized by rememberSaveable { mutableStateOf(true) }

    // 展开后 6 秒无操作自动收回，继续浏览时不再挡内容
    LaunchedEffect(minimized) {
        if (!minimized) {
            delay(6000)
            minimized = true
        }
    }

    AnimatedContent(
        targetState = minimized,
        modifier = modifier.padding(horizontal = 12.dp, vertical = 4.dp),
        contentAlignment = Alignment.CenterEnd,
        transitionSpec = {
            (slideInHorizontally(animationSpec = tween(220)) { it / 5 } +
                fadeIn(tween(180)) +
                scaleIn(
                    initialScale = 0.88f,
                    transformOrigin = TransformOrigin(1f, 0.5f),
                    animationSpec = tween(220)
                )).togetherWith(
                slideOutHorizontally(animationSpec = tween(180)) { it / 5 } +
                    fadeOut(tween(140)) +
                    scaleOut(
                        targetScale = 0.82f,
                        transformOrigin = TransformOrigin(1f, 0.5f),
                        animationSpec = tween(180)
                    )
            )
        },
        label = "castBarToggle"
    ) { collapsed ->
        if (collapsed) {
            Box(
                modifier = Modifier
                    .size(44.dp)
                    .shadow(7.dp, CircleShape)
                    .clip(CircleShape)
                    .background(colors.surface)
                    .border(1.dp, colors.purple.copy(alpha = 0.25f), CircleShape)
                    .clickable {
                        // 有视频信息就一步回到投屏视频，避免先展开再点“回到视频”
                        if (onOpenVideo != null) onOpenVideo() else minimized = false
                    },
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    Icons.Filled.Cast,
                    contentDescription = "投屏中，点按回到视频",
                    tint = colors.purple,
                    modifier = Modifier.size(20.dp)
                )
                Box(
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(top = 8.dp, end = 8.dp)
                        .size(6.dp)
                        .clip(CircleShape)
                        .background(Color(0xFF22C55E))
                )
            }
        } else {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .shadow(10.dp, RoundedCornerShape(16.dp))
                    .clip(RoundedCornerShape(16.dp))
                    .background(colors.surface)
                    .border(1.dp, colors.purple.copy(alpha = 0.22f), RoundedCornerShape(16.dp))
                    // 整张状态卡点按也回到视频；没有视频信息时只吞掉点击，避免点穿
                    .clickable(
                        interactionSource = remember { MutableInteractionSource() },
                        indication = null
                    ) { onOpenVideo?.invoke() }
                    .padding(horizontal = 12.dp, vertical = 9.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(
                    Icons.Filled.Cast,
                    contentDescription = null,
                    tint = colors.purple,
                    modifier = Modifier.size(18.dp)
                )
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        "正在投屏：${cast.deviceName}",
                        fontSize = 12.5.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = colors.purple,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        "${cast.title} · ${when {
                            cast.viaCloudProxy -> "云端代理 · 熄屏不影响"
                            cast.relay -> "手机中转${cast.fallbackReason?.let { " · $it" } ?: ""}"
                            else -> "直连播放"
                        }}",
                        fontSize = 10.5.sp,
                        color = colors.muted,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
                onOpenVideo?.let { open ->
                    Row(
                        modifier = Modifier
                            .clip(CircleShape)
                            .background(colors.purple.copy(alpha = 0.12f))
                            .clickable(onClick = open)
                            .padding(horizontal = 9.dp, vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(3.dp)
                    ) {
                        Icon(
                            Icons.Filled.PlayArrow,
                            contentDescription = null,
                            tint = colors.purple,
                            modifier = Modifier.size(13.dp)
                        )
                        Text("回到视频", fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = colors.purple)
                    }
                }
                IconButton(onClick = { minimized = true }, modifier = Modifier.size(28.dp)) {
                    Icon(
                        Icons.Filled.KeyboardArrowDown,
                        contentDescription = "收起投屏浮窗",
                        tint = colors.faint,
                        modifier = Modifier.size(20.dp)
                    )
                }
                GradientPillButton(
                    text = "停止",
                    onClick = onStop,
                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 5.dp)
                )
            }
        }
    }
}
