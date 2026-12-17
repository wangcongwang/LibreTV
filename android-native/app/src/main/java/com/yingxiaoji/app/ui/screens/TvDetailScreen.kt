package com.yingxiaoji.app.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.itemsIndexed
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.yingxiaoji.app.data.model.SearchResultItem
import com.yingxiaoji.app.data.model.VideoDetail
import com.yingxiaoji.app.data.model.VideoInfo
import com.yingxiaoji.app.data.network.ApiClient
import com.yingxiaoji.app.data.network.PinyinSearch
import com.yingxiaoji.app.data.store.AppStore
import com.yingxiaoji.app.ui.components.GradientPillButton
import com.yingxiaoji.app.ui.components.SmartImage
import com.yingxiaoji.app.ui.components.compactEpisodeLabel
import com.yingxiaoji.app.ui.components.episodeLabelOf
import com.yingxiaoji.app.ui.components.episodeUnitOf
import com.yingxiaoji.app.ui.components.tvFocusHighlight
import com.yingxiaoji.app.ui.theme.LocalYxjColors
import kotlinx.coroutines.delay
import kotlin.math.min

/**
 * 视频详情页（全端统一）：点击搜索结果直接进入本页，
 * 在本页内直接切换播放源和选集，选定剧集后进入播放页。
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun TvDetailScreen(
    initialItem: SearchResultItem,
    api: ApiClient,
    store: AppStore,
    onBack: () -> Unit,
    onPlay: (SearchResultItem, Int, List<String>, VideoInfo) -> Unit
) {
    val colors = LocalYxjColors.current
    var sources by remember(initialItem) { mutableStateOf(listOf(initialItem)) }
    var current by remember(initialItem) { mutableStateOf(initialItem) }
    var detail by remember(initialItem) { mutableStateOf<VideoDetail?>(null) }
    var loading by remember(initialItem) { mutableStateOf(true) }
    var error by remember(initialItem) { mutableStateOf<String?>(null) }
    val firstEpFocus = remember { FocusRequester() }

    // 聚合其它可用源：按片名搜索所有启用的片源
    LaunchedEffect(initialItem.name) {
        val title = initialItem.name
        if (title.isBlank()) return@LaunchedEffect
        val active = store.getActiveSources()
        val found = mutableListOf(initialItem)
        runCatching {
            api.searchStream(title, active, store.settings.value.yellowFilter) { outcome ->
                val hit = outcome.list.firstOrNull {
                    it.name.contains(title, ignoreCase = true) || title.contains(it.name, ignoreCase = true) ||
                        PinyinSearch.matches(title, it.name)
                }
                if (hit != null && found.none { it.sourceKey == hit.sourceKey && it.vodId == hit.vodId }) {
                    found.add(hit)
                    sources = found.toList()
                }
            }
        }
    }

    // 选中源变化 → 拉取该源详情/剧集
    LaunchedEffect(current.sourceKey, current.vodId) {
        loading = true
        error = null
        detail = null
        val src = store.resolveSource(current.sourceKey, current.sourceUrl)
        if (src == null) {
            error = "未找到片源配置"
            loading = false
        } else {
            runCatching { api.fetchDetail(current.vodId, src) }
                .onSuccess { detail = it }
                .onFailure { error = it.message ?: "获取详情失败" }
            loading = false
        }
    }

    val info = detail?.videoInfo
    val title = info?.title?.takeIf { it.isNotBlank() } ?: current.name.ifBlank { initialItem.name }
    val cover = info?.cover?.takeIf { it.isNotBlank() } ?: current.pic ?: initialItem.pic
    val eps = detail?.episodes.orEmpty()
    val epUnit = episodeUnitOf(info?.typeName ?: current.typeName ?: initialItem.typeName, title, false, eps.size)
    val metaText = listOfNotNull(
        info?.typeName ?: current.typeName ?: initialItem.typeName,
        info?.year ?: current.year ?: initialItem.year,
        info?.area ?: current.area ?: initialItem.area
    ).filter { it.isNotBlank() }.joinToString(" / ")
    val desc = info?.desc?.replace(Regex("<[^>]+>"), "")?.trim()

    LaunchedEffect(detail, current) {
        if (detail != null && eps.isNotEmpty()) {
            delay(220)
            runCatching { firstEpFocus.requestFocus() }
        }
    }

    BoxWithConstraints(modifier = Modifier.fillMaxSize().background(colors.homeBgBrush)) {
        val compact = maxWidth < 600.dp
        if (compact) {
            Column(modifier = Modifier.fillMaxSize().statusBarsPadding()) {
                SecondaryTopBar(title = title, subtitle = metaText, onBack = onBack)
                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .verticalScroll(rememberScrollState())
                        .padding(horizontal = 16.dp)
                        .padding(bottom = 28.dp)
                ) {
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Box(
                            modifier = Modifier
                                .width(94.dp)
                                .height(126.dp)
                                .clip(RoundedCornerShape(12.dp))
                                .background(colors.chip)
                        ) {
                            SmartImage(
                                url = cover,
                                api = api,
                                contentDescription = title,
                                modifier = Modifier.fillMaxSize(),
                                fallbackText = title
                            )
                        }
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                            Text(title, fontSize = 18.sp, fontWeight = FontWeight.Bold, color = colors.content, maxLines = 2)
                            val epCount = eps.size
                            val updateText = when {
                                epCount > 0 -> "更新至" + episodeLabelOf(epUnit, epCount - 1, info?.episodeNames?.getOrNull(epCount - 1))
                                !current.remarks.isNullOrBlank() -> current.remarks!!
                                !info?.remarks.isNullOrBlank() -> info?.remarks!!
                                else -> ""
                            }
                            Text(
                                listOf(current.sourceName.ifBlank { current.sourceKey }, updateText).filter { it.isNotBlank() }.joinToString(" · "),
                                fontSize = 12.sp,
                                fontWeight = if (epCount > 0) FontWeight.SemiBold else FontWeight.Normal,
                                color = if (epCount > 0) Color(0xFFF59E0B) else colors.accent
                            )
                            if (metaText.isNotEmpty()) Text(metaText, fontSize = 12.sp, color = colors.muted)
                            if (!desc.isNullOrBlank()) {
                                Text(desc, fontSize = 12.sp, color = colors.faint, maxLines = 4, overflow = TextOverflow.Ellipsis, lineHeight = 17.sp)
                            }
                        }
                    }

                    Spacer(Modifier.height(16.dp))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("播放源（${sources.size}）", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = colors.muted)
                        Spacer(Modifier.weight(1f))
                        Text("点击切换", fontSize = 11.sp, color = colors.faint)
                    }
                    Spacer(Modifier.height(8.dp))
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(sources, key = { it.sourceKey + "|" + it.vodId }) { s ->
                            val active = s.sourceKey == current.sourceKey && s.vodId == current.vodId
                            Box(
                                modifier = Modifier
                                    .clip(CircleShape)
                                    .then(
                                        if (active) Modifier.background(colors.purplePinkBrush)
                                        else Modifier.background(colors.chip).border(1.dp, colors.line, CircleShape)
                                    )
                                    .clickable { if (!active) current = s }
                                    .padding(horizontal = 14.dp, vertical = 8.dp)
                            ) {
                                Text(
                                    s.sourceName.ifBlank { s.sourceKey } + if (active) " · 当前" else "",
                                    fontSize = 12.5.sp,
                                    fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                                    color = if (active) Color.White else colors.content
                                )
                            }
                        }
                    }

                    Spacer(Modifier.height(18.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(if (eps.isNotEmpty()) "选集（共 ${eps.size}$epUnit）" else "选集", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = colors.muted)
                        if (eps.isNotEmpty()) {
                            GradientPillButton(
                                text = "立即播放",
                                onClick = { onPlay(current, 0, eps, info ?: VideoInfo(title = title, cover = cover, typeName = current.typeName ?: initialItem.typeName)) },
                                fontSize = 13.sp,
                                leadingIcon = { Icon(Icons.Filled.PlayArrow, contentDescription = null, tint = Color.White, modifier = Modifier.size(15.dp)) }
                            )
                        }
                    }
                    Spacer(Modifier.height(10.dp))
                    when {
                        loading -> Box(Modifier.fillMaxWidth().height(160.dp), contentAlignment = Alignment.Center) {
                            CircularProgressIndicator(color = colors.purple)
                        }
                        error != null -> Text("加载失败：$error", color = Color(0xFFEF4444), fontSize = 13.sp)
                        eps.isEmpty() -> Text("该片源暂无可播放的剧集", color = colors.muted, fontSize = 13.sp)
                        else -> {
                            val cols = 4
                            val rows = min(((eps.size + cols - 1) / cols), 6)
                            val gridHeight = (rows * 46 + (rows - 1) * 8).coerceAtLeast(46).dp
                            LazyVerticalGrid(
                                columns = GridCells.Fixed(cols),
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp),
                                modifier = Modifier.fillMaxWidth().height(gridHeight)
                            ) {
                                itemsIndexed(eps) { idx, _ ->
                                    val label = compactEpisodeLabel(episodeLabelOf(epUnit, idx, info?.episodeNames?.getOrNull(idx)))
                                    Box(
                                        modifier = Modifier
                                            .height(38.dp)
                                            .clip(RoundedCornerShape(8.dp))
                                            .background(colors.chip)
                                            .clickable { onPlay(current, idx, eps, info ?: VideoInfo(title = title, cover = cover, typeName = current.typeName ?: initialItem.typeName)) },
                                        contentAlignment = Alignment.Center
                                    ) {
                                        Text(
                                            text = label,
                                            fontSize = when {
                                                label.length <= 5 -> 12.sp
                                                label.length <= 8 -> 10.5.sp
                                                label.length <= 12 -> 9.sp
                                                else -> 8.sp
                                            },
                                            color = colors.content,
                                            maxLines = 1,
                                            textAlign = TextAlign.Center
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        } else {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .statusBarsPadding()
                    .padding(horizontal = 28.dp, vertical = 16.dp)
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Row(
                        modifier = Modifier
                            .clip(CircleShape)
                            .background(colors.surface)
                            .border(1.dp, colors.line, CircleShape)
                            .tvFocusHighlight(shape = CircleShape, focusedScale = 1.08f, focusBorderWidth = 2.dp)
                            .clickable(onClick = onBack)
                            .padding(horizontal = 16.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "返回", tint = colors.content, modifier = Modifier.size(20.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("返回", fontSize = 15.sp, fontWeight = FontWeight.Medium, color = colors.content)
                    }
                    Spacer(Modifier.width(20.dp))
                    Text(title, fontSize = 22.sp, fontWeight = FontWeight.Bold, color = colors.content, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                Spacer(Modifier.height(18.dp))
                Row(modifier = Modifier.weight(1f)) {
                    Column(modifier = Modifier.width(210.dp)) {
                        Box(Modifier.fillMaxWidth().aspectRatio(0.75f).clip(RoundedCornerShape(14.dp)).background(colors.chip)) {
                            SmartImage(url = cover, api = api, contentDescription = title, modifier = Modifier.fillMaxSize(), fallbackText = title)
                        }
                        Spacer(Modifier.height(10.dp))
                        if (metaText.isNotBlank()) Text(metaText, fontSize = 13.sp, color = colors.muted, maxLines = 1)
                        if (!desc.isNullOrBlank()) {
                            Spacer(Modifier.height(6.dp))
                            Text(desc, fontSize = 12.5.sp, color = colors.faint, maxLines = 5, overflow = TextOverflow.Ellipsis, lineHeight = 18.sp)
                        }
                    }
                    Spacer(Modifier.width(26.dp))
                    Column(modifier = Modifier.weight(1f)) {
                        Text("播放源（${sources.size}）", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = colors.muted)
                        Spacer(Modifier.height(8.dp))
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp), contentPadding = PaddingValues(vertical = 4.dp)) {
                            items(sources, key = { it.sourceKey + "|" + it.vodId }) { s ->
                                val active = s.sourceKey == current.sourceKey && s.vodId == current.vodId
                                Box(
                                    modifier = Modifier
                                        .clip(CircleShape)
                                        .background(if (active) colors.purplePinkBrush else SolidColor(colors.chip))
                                        .tvFocusHighlight(shape = CircleShape, focusedScale = 1.06f, focusBorderWidth = 2.dp)
                                        .clickable { if (!active) current = s }
                                        .padding(horizontal = 18.dp, vertical = 10.dp),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Text(
                                        s.sourceName.ifBlank { s.sourceKey } + if (active) " · 当前" else "",
                                        fontSize = 14.sp,
                                        fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                                        color = if (active) Color.White else colors.content,
                                        maxLines = 1
                                    )
                                }
                            }
                        }
                        Spacer(Modifier.height(18.dp))
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(if (eps.isNotEmpty()) "选集（共 ${eps.size}$epUnit）" else "选集", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = colors.muted)
                            if (eps.isNotEmpty()) {
                                GradientPillButton(
                                    text = "立即播放",
                                    onClick = { onPlay(current, 0, eps, info ?: VideoInfo(title = title, cover = cover, typeName = current.typeName ?: initialItem.typeName)) },
                                    fontSize = 14.sp,
                                    leadingIcon = { Icon(Icons.Filled.PlayArrow, contentDescription = null, tint = Color.White, modifier = Modifier.size(16.dp)) }
                                )
                            }
                        }
                        Spacer(Modifier.height(10.dp))
                        when {
                            loading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator(color = colors.purple) }
                            error != null -> Text("加载失败：$error", color = Color(0xFFEF4444), fontSize = 14.sp)
                            eps.isEmpty() -> Text("该片源暂无可播放的剧集", color = colors.muted, fontSize = 14.sp)
                            else -> LazyVerticalGrid(
                                columns = GridCells.Adaptive(84.dp),
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                                verticalArrangement = Arrangement.spacedBy(10.dp),
                                modifier = Modifier.weight(1f)
                            ) {
                                itemsIndexed(eps) { idx, _ ->
                                    val label = compactEpisodeLabel(episodeLabelOf(epUnit, idx, info?.episodeNames?.getOrNull(idx)))
                                    val font = when {
                                        label.length <= 5 -> 14.sp
                                        label.length <= 8 -> 12.5.sp
                                        label.length <= 12 -> 11.sp
                                        else -> 10.sp
                                    }
                                    Box(
                                        modifier = Modifier
                                            .then(if (idx == 0) Modifier.focusRequester(firstEpFocus) else Modifier)
                                            .height(48.dp)
                                            .clip(RoundedCornerShape(10.dp))
                                            .background(colors.chip)
                                            .tvFocusHighlight(RoundedCornerShape(10.dp), focusedScale = 1.08f, focusBorderWidth = 2.dp)
                                            .clickable { onPlay(current, idx, eps, info ?: VideoInfo(title = title, cover = cover, typeName = current.typeName ?: initialItem.typeName)) },
                                        contentAlignment = Alignment.Center
                                    ) {
                                        Text(label, fontSize = font, fontWeight = FontWeight.Medium, color = colors.content, maxLines = 1, textAlign = TextAlign.Center)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
