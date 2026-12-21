package com.yingxiaoji.app.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.itemsIndexed
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.yingxiaoji.app.data.model.SearchResultItem
import com.yingxiaoji.app.data.model.SourceConfig
import com.yingxiaoji.app.data.model.VideoInfo
import com.yingxiaoji.app.data.network.ApiClient
import com.yingxiaoji.app.data.store.AppStore
import com.yingxiaoji.app.ui.components.compactEpisodeLabel
import com.yingxiaoji.app.ui.components.episodeLabelOf
import com.yingxiaoji.app.ui.components.episodeUnitOf
import com.yingxiaoji.app.ui.components.tvFocusHighlight
import com.yingxiaoji.app.ui.theme.LocalYxjColors
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * TV 播放页「选集 / 播放源」合并面板：
 * 上方切播放源（聚合搜索同名片源），下方展示该片源剧集，选集后直接切换播放；
 * 解决 TV 播放中想换源/选集要先退回详情页的问题。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TvEpisodeSourceSheet(
    title: String,
    currentSourceKey: String,
    currentSourceUrl: String?,
    currentVodId: String,
    currentEpisodeIndex: Int,
    currentEpisodes: List<String>,
    currentCover: String?,
    currentTypeName: String?,
    currentVideoInfo: VideoInfo?,
    api: ApiClient,
    store: AppStore,
    onPick: (SearchResultItem, List<String>, Int) -> Unit,
    onDismiss: () -> Unit
) {
    val colors = LocalYxjColors.current
    val scope = rememberCoroutineScope()
    val currentConfig = store.resolveSource(currentSourceKey, currentSourceUrl)
    val currentItem = remember(currentSourceKey, currentVodId, currentSourceUrl, title) {
        SearchResultItem(
            sourceKey = currentSourceKey,
            sourceName = currentVideoInfo?.sourceName?.takeIf { it.isNotBlank() }
                ?: currentConfig?.name
                ?: currentSourceKey,
            vodId = currentVodId,
            name = currentVideoInfo?.title?.takeIf { it.isNotBlank() } ?: title,
            pic = currentCover,
            typeName = currentVideoInfo?.typeName ?: currentTypeName,
            sourceUrl = currentSourceUrl
        )
    }

    var sources by remember { mutableStateOf(listOf(currentItem)) }
    var selected by remember { mutableStateOf(currentItem) }
    var sheetEpisodes by remember { mutableStateOf(currentEpisodes) }
    var sheetInfo by remember { mutableStateOf(currentVideoInfo) }
    var searching by remember { mutableStateOf(true) }
    var loadingDetail by remember { mutableStateOf(false) }
    var loadError by remember { mutableStateOf<String?>(null) }
    var gridFocusTick by remember { mutableIntStateOf(0) }
    val firstCellFocus = remember { FocusRequester() }

    // 聚合搜索同名片源；当前源始终保留在第一位
    LaunchedEffect(title) {
        if (title.isBlank()) {
            searching = false
            return@LaunchedEffect
        }
        val activeSources = store.getActiveSources()
        val found = mutableListOf(currentItem)
        runCatching {
            api.searchStream(title, activeSources, store.settings.value.yellowFilter) { outcome ->
                val hit = outcome.list.firstOrNull {
                    it.name.contains(title, ignoreCase = true) ||
                        title.contains(it.name, ignoreCase = true)
                }
                if (hit != null &&
                    found.none { it.sourceKey == hit.sourceKey && it.vodId == hit.vodId } &&
                    !(hit.sourceKey == currentSourceKey && hit.vodId == currentVodId)
                ) {
                    found.add(hit)
                    sources = found.toList()
                }
            }
        }
        searching = false
    }

    fun switchToSource(item: SearchResultItem) {
        if (loadingDetail) return
        if (item.sourceKey == selected.sourceKey && item.vodId == selected.vodId) return
        selected = item
        loadError = null
        loadingDetail = true
        val src = store.resolveSource(item.sourceKey, item.sourceUrl)
            ?: SourceConfig(item.sourceKey, item.sourceName, item.sourceUrl ?: "")
        scope.launch {
            runCatching { api.fetchDetail(item.vodId, src) }
                .onSuccess { detail ->
                    sheetEpisodes = detail.episodes
                    sheetInfo = detail.videoInfo
                    gridFocusTick++
                }
                .onFailure { e ->
                    sheetEpisodes = emptyList()
                    sheetInfo = null
                    loadError = e.message ?: "切换片源失败"
                }
            loadingDetail = false
        }
    }

    // 面板打开 / 切换源后自动聚焦剧集网格第一项，遥控器上下可回到上方播放源
    LaunchedEffect(gridFocusTick, loadingDetail, sheetEpisodes.size, selected.sourceKey) {
        if (!loadingDetail && sheetEpisodes.isNotEmpty()) {
            delay(260)
            runCatching { firstCellFocus.requestFocus() }
        }
    }

    val unit = episodeUnitOf(
        sheetInfo?.typeName ?: selected.typeName ?: currentTypeName,
        title,
        false,
        sheetEpisodes.size
    )
    val sameAsPlaying = selected.sourceKey == currentSourceKey && selected.vodId == currentVodId

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = colors.surface,
        sheetMaxWidth = 960.dp
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(horizontal = 20.dp)
                .padding(bottom = 22.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    "选集 / 播放源",
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold,
                    color = colors.content
                )
                Text(
                    title,
                    fontSize = 13.sp,
                    color = colors.muted,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(start = 16.dp)
                )
            }
            Spacer(Modifier.height(12.dp))

            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    "播放源（${sources.size}）",
                    fontSize = 13.5.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = colors.muted
                )
                Text(
                    if (searching) "  正在查找其他片源…" else "  左右切换片源",
                    fontSize = 11.5.sp,
                    color = colors.faint
                )
            }
            Spacer(Modifier.height(7.dp))
            LazyRow(
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                contentPadding = PaddingValues(vertical = 4.dp)
            ) {
                itemsIndexed(sources, key = { _, s -> s.sourceKey + "|" + s.vodId }) { _, s ->
                    val active = s.sourceKey == selected.sourceKey && s.vodId == selected.vodId
                    Box(
                        modifier = Modifier
                            .tvFocusHighlight(shape = CircleShape, focusedScale = 1.06f, focusBorderWidth = 2.dp)
                            .clip(CircleShape)
                            .background(if (active) colors.purplePinkBrush else Brush.horizontalGradient(listOf(colors.chip, colors.chip)))
                            .clickable { switchToSource(s) }
                            .padding(horizontal = 16.dp, vertical = 9.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = s.sourceName.ifBlank { s.sourceKey } + if (active) " · 当前" else "",
                            fontSize = 13.5.sp,
                            fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                            color = if (active) Color.White else colors.content,
                            maxLines = 1
                        )
                    }
                }
            }

            Spacer(Modifier.height(12.dp))
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    if (loadingDetail) "正在加载 ${selected.sourceName} 的剧集…"
                    else "选集（共 ${sheetEpisodes.size}$unit · ${selected.sourceName}）",
                    fontSize = 13.5.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = colors.muted,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                if (!loadingDetail && sheetEpisodes.isNotEmpty() && sameAsPlaying) {
                    Text(
                        "当前第 ${currentEpisodeIndex + 1}${if (unit == "期") "期" else "集"}",
                        fontSize = 12.sp,
                        color = colors.purple
                    )
                }
            }
            Spacer(Modifier.height(8.dp))

            when {
                loadingDetail -> Box(
                    modifier = Modifier.fillMaxWidth().height(220.dp),
                    contentAlignment = Alignment.Center
                ) {
                    CircularProgressIndicator(color = colors.purple)
                }
                loadError != null -> Box(
                    modifier = Modifier.fillMaxWidth().height(180.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Text("加载失败：$loadError", color = Color(0xFFEF4444), fontSize = 14.sp)
                }
                sheetEpisodes.isEmpty() -> Box(
                    modifier = Modifier.fillMaxWidth().height(160.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Text("该片源暂无可播放的剧集", color = colors.muted, fontSize = 14.sp)
                }
                else -> LazyVerticalGrid(
                    columns = GridCells.Adaptive(76.dp),
                    horizontalArrangement = Arrangement.spacedBy(9.dp),
                    verticalArrangement = Arrangement.spacedBy(9.dp),
                    modifier = Modifier.fillMaxWidth().heightIn(max = 330.dp)
                ) {
                    itemsIndexed(sheetEpisodes) { idx, _ ->
                        val active = sameAsPlaying && idx == currentEpisodeIndex
                        val label = compactEpisodeLabel(
                            episodeLabelOf(unit, idx, sheetInfo?.episodeNames?.getOrNull(idx))
                        )
                        val font = when {
                            label.length <= 5 -> 14.sp
                            label.length <= 8 -> 12.sp
                            label.length <= 12 -> 10.5.sp
                            else -> 9.5.sp
                        }
                        Box(
                            modifier = Modifier
                                .then(if (idx == 0) Modifier.focusRequester(firstCellFocus) else Modifier)
                                .height(44.dp)
                                .tvFocusHighlight(RoundedCornerShape(10.dp), focusedScale = 1.08f, focusBorderWidth = 2.dp)
                                .clip(RoundedCornerShape(10.dp))
                                .background(if (active) colors.purplePinkBrush else Brush.horizontalGradient(listOf(colors.chip, colors.chip)))
                                .border(
                                    1.dp,
                                    if (active) Color.Transparent else colors.line,
                                    RoundedCornerShape(10.dp)
                                )
                                .clickable { onPick(selected, sheetEpisodes, idx) },
                            contentAlignment = Alignment.Center
                        ) {
                            Text(
                                text = label,
                                fontSize = font,
                                fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                                color = if (active) Color.White else colors.content,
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