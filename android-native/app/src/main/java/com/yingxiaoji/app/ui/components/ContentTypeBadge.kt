package com.yingxiaoji.app.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * 全站统一的片源类型标签。
 * 颜色、圆角、字号、内边距只在这里定义一次，各页面直接复用，避免同一类型在不同页面颜色/文案不一致。
 */
enum class ContentType(val label: String, val start: Color, val end: Color) {
    MOVIE("电影", Color(0xFF2E7BFF), Color(0xFF17C1E8)),
    TV("电视剧", Color(0xFF6D5DF6), Color(0xFF9B5CF6)),
    VARIETY("综艺", Color(0xFFF59E0B), Color(0xFFFB7185)),
    ANIME("动漫", Color(0xFFEC4899), Color(0xFF8B5CF6)),
    DOCUMENTARY("纪录片", Color(0xFF10B981), Color(0xFF22D3EE)),
    SHORT("短剧", Color(0xFFF43F5E), Color(0xFFFF7A45)),
    MUSIC("音乐", Color(0xFF7C5CFF), Color(0xFFB06BFF)),
    VIDEO("视频", Color(0xFF3B82F6), Color(0xFF6366F1));

    val brush: Brush get() = Brush.linearGradient(listOf(start, end))
}

private val VARIETY_HINTS = listOf(
    "综艺", "脱口秀", "喜剧大赛", "喜人", "真人秀", "访谈", "晚会", "巡演", "相声", "舞台"
)

/** 综艺按“期”计数，其它按“集”。全站集数文案统一走这里，避免各页面自己写死。 */
fun episodeUnitOf(
    typeName: String?,
    title: String = "",
    isShortDrama: Boolean = false,
    totalEpisodes: Int = 0
): String = if (resolveContentType(typeName, title, isShortDrama, totalEpisodes) == ContentType.VARIETY) "期" else "集"

/** 从片源集名里取出期号：优先 8 位更新日期（20261212），其次“第12期”里的序号。 */
fun varietyIssueOf(name: String?): String? {
    if (name.isNullOrBlank()) return null
    val date = Regex("""(20\d{2})\s*[-./年]?\s*(\d{1,2})\s*[-./月]?\s*(\d{1,2})""").find(name)
    if (date != null) {
        val y = date.groupValues[1]
        val m = date.groupValues[2].padStart(2, '0')
        val d = date.groupValues[3].padStart(2, '0')
        return "$y$m$d"
    }
    val issue = Regex("""第?\s*0*(\d{1,4})\s*期""").find(name)
    return issue?.groupValues?.get(1)
}

/** 一集的显示文案：综艺用更新日期当期号（第20261212期），其它按序号。 */
fun episodeLabelOf(unit: String, index: Int, name: String?): String =
    if (unit == "期") varietyLabelOf(name, index) else "第${index + 1}$unit"

/**
 * 综艺期号：片源里通常是“20261212第3期”“20261212特别加更”这种，
 * 统一显示成“第20261212期”“第20261212期·特别加更”，同一天多期时也能区分。
 */
fun varietyLabelOf(name: String?, index: Int): String {
    val raw = name?.trim().orEmpty()
    if (raw.isEmpty()) return "第${index + 1}期"
    val date = Regex("""(20\d{2})\s*[-./年]?\s*(\d{1,2})\s*[-./月]?\s*(\d{1,2})""").find(raw)
    if (date != null) {
        val issue = date.groupValues[1] + date.groupValues[2].padStart(2, '0') + date.groupValues[3].padStart(2, '0')
        var tail = raw.substring(date.range.last + 1).trim()
        tail = tail.replaceFirst(Regex("""^第?\s*0*\d{1,4}\s*期"""), "").trim()
        tail = tail.trimStart('·', '-', '_', '|', ' ')
        return if (tail.isEmpty()) "第${issue}期" else "第${issue}期·$tail"
    }
    val issue = Regex("""第?\s*0*(\d{1,4})\s*期""").find(raw)?.groupValues?.get(1)
    return if (issue != null) "第${issue}期" else "第${index + 1}期"
}

/** 格子太窄时把长期号压短：第20261212期·特别加更 → 20261212·特别加更。 */
fun compactEpisodeLabel(label: String): String {
    if (label.length <= 7) return label
    var out = label.removePrefix("第").replaceFirst("期·", "·")
    if (out.endsWith("期")) out = out.dropLast(1)
    return out
}

/** 统一的类型判定：优先用片源给的类型字段，其次短剧标记，最后才按集数兜底。 */
fun resolveContentType(
    typeName: String?,
    title: String = "",
    isShortDrama: Boolean = false,
    totalEpisodes: Int = 0
): ContentType {
    val type = typeName.orEmpty()
    return when {
        type.contains("短剧") -> ContentType.SHORT
        type.contains("纪录") -> ContentType.DOCUMENTARY
        type.contains("动漫") || type.contains("动画") -> ContentType.ANIME
        type.contains("综艺") || type.contains("真人秀") || type.contains("脱口秀") -> ContentType.VARIETY
        type.contains("电影") -> ContentType.MOVIE
        type.contains("剧") -> ContentType.TV
        isShortDrama -> ContentType.SHORT
        VARIETY_HINTS.any { title.contains(it) } -> ContentType.VARIETY
        totalEpisodes > 1 -> ContentType.TV
        else -> ContentType.VIDEO
    }
}

/**
 * 渐变胶囊标签。默认尺寸用于海报左上角，[small] 用于列表里的紧凑场景。
 */
@Composable
fun TypeBadge(
    type: ContentType,
    modifier: Modifier = Modifier,
    small: Boolean = false
) {
    val shape = RoundedCornerShape(if (small) 5.dp else 6.dp)
    Box(
        modifier = modifier
            .shadow(2.dp, shape)
            .clip(shape)
            .background(type.brush)
            .border(0.6.dp, Color.White.copy(alpha = 0.22f), shape)
            .padding(
                horizontal = if (small) 4.5.dp else 6.dp,
                vertical = if (small) 1.dp else 1.5.dp
            )
    ) {
        Text(
            text = type.label,
            color = Color.White,
            fontSize = if (small) 9.sp else 9.5.sp,
            fontWeight = FontWeight.SemiBold,
            letterSpacing = 0.2.sp
        )
    }
}
