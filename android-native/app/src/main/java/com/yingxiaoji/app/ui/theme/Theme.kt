package com.yingxiaoji.app.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import com.yingxiaoji.app.data.model.ThemeChoice

data class YxjColors(
    val isDark: Boolean,
    val page: Color,
    val surface: Color,
    val surfaceRaised: Color,
    val card: Color,
    val chip: Color,
    val hover: Color,
    val line: Color,
    val content: Color,
    val muted: Color,
    val faint: Color,
    val accent: Color,
    val onAccent: Color,
    val purple: Color,
    val pink: Color,
    val blue: Color,
    val ratingGold: Color,
    val homeBgBrush: Brush,
    val musicBgBrush: Brush,
    val purplePinkBrush: Brush
)

val LightYxjColors = YxjColors(
    isDark = false,
    page = Color(0xFFF6F7F9),
    surface = Color(0xFFFFFFFF),
    surfaceRaised = Color(0xFFFFFFFF),
    card = Color(0xFFFFFFFF),
    chip = Color(0xFFEEF0F3),
    hover = Color(0xFFE9ECF0),
    line = Color(0xFFE0E3E8),
    content = Color(0xFF1A1A1A),
    muted = Color(0xFF5F6368),
    faint = Color(0xFF6B7280),
    accent = Color(0xFF2563EB),
    onAccent = Color(0xFFFFFFFF),
    purple = Color(0xFF8B6BFF),
    pink = Color(0xFFFF6BA8),
    blue = Color(0xFF5B6CF9),
    ratingGold = Color(0xFFFFC94D),
    homeBgBrush = Brush.verticalGradient(
        0.0f to Color(0xFFEEF2FF),
        0.22f to Color(0xFFF7F3FC),
        0.48f to Color(0xFFFCFBFD),
        1.0f to Color(0xFFFFFFFF)
    ),
    musicBgBrush = Brush.verticalGradient(
        0.0f to Color(0xFFFDF4EC),
        0.24f to Color(0xFFFBF5FA),
        0.56f to Color(0xFFF9F7FD),
        1.0f to Color(0xFFFFFFFF)
    ),
    purplePinkBrush = Brush.horizontalGradient(
        listOf(Color(0xFF8B6BFF), Color(0xFFFF6BA8))
    )
)

val DarkYxjColors = YxjColors(
    isDark = true,
    page = Color(0xFF0B101A),
    surface = Color(0xFF141C29),
    surfaceRaised = Color(0xFF141C29),
    card = Color(0xFF0D141F),
    chip = Color(0xFF16202E),
    hover = Color(0xFF1D2A3D),
    line = Color(0xFF223045),
    content = Color(0xFFE6F2FF),
    muted = Color(0xFF8599B2),
    faint = Color(0xFF7A8CA6),
    accent = Color(0xFF00B8E6),
    onAccent = Color(0xFF08131F),
    purple = Color(0xFF8B6BFF),
    pink = Color(0xFFFF6BA8),
    blue = Color(0xFF5B6CF9),
    ratingGold = Color(0xFFFFC94D),
    homeBgBrush = Brush.verticalGradient(
        listOf(Color(0xFF0B101A), Color(0xFF141C29))
    ),
    musicBgBrush = Brush.verticalGradient(
        listOf(Color(0xFF0B101A), Color(0xFF141C29))
    ),
    purplePinkBrush = Brush.horizontalGradient(
        listOf(Color(0xFF8B6BFF), Color(0xFFFF6BA8))
    )
)

val LocalYxjColors = staticCompositionLocalOf { LightYxjColors }

@Composable
fun YingxiaojiTheme(
    themeChoice: ThemeChoice = ThemeChoice.SYSTEM,
    content: @Composable () -> Unit
) {
    val systemDark = isSystemInDarkTheme()
    val dark = when (themeChoice) {
        ThemeChoice.DARK -> true
        ThemeChoice.LIGHT -> false
        ThemeChoice.SYSTEM -> systemDark
    }
    val colors = if (dark) DarkYxjColors else LightYxjColors
    val m3Scheme = if (dark) {
        darkColorScheme(
            primary = colors.accent,
            onPrimary = colors.onAccent,
            background = colors.page,
            surface = colors.surface,
            onBackground = colors.content,
            onSurface = colors.content
        )
    } else {
        lightColorScheme(
            primary = colors.accent,
            onPrimary = colors.onAccent,
            background = colors.page,
            surface = colors.surface,
            onBackground = colors.content,
            onSurface = colors.content
        )
    }

    CompositionLocalProvider(LocalYxjColors provides colors) {
        MaterialTheme(
            colorScheme = m3Scheme,
            content = content
        )
    }
}
