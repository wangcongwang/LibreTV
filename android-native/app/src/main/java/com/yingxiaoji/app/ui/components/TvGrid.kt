package com.yingxiaoji.app.ui.components

import androidx.compose.runtime.Composable
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.yingxiaoji.app.TvSupport

/**
 * 网格每行列数：
 * - 手机版固定为 [phoneCols]；
 * - TV 版按屏幕宽度自适应：每张卡片至少 [minWidth] dp，铺满当前行（1080p 电视通常 5~6 列）。
 */
@Composable
fun adaptiveColumns(phoneCols: Int, minWidth: Dp = 150.dp): Int {
    if (!TvSupport.isTvFlavor) return phoneCols
    val widthDp = LocalConfiguration.current.screenWidthDp
    return (widthDp / minWidth.value).toInt().coerceAtLeast(phoneCols)
}
