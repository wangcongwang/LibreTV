package com.yingxiaoji.app.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.itemsIndexed
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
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
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.yingxiaoji.app.data.model.SearchResultItem
import com.yingxiaoji.app.data.model.SourceConfig
import com.yingxiaoji.app.data.model.VideoInfo
import com.yingxiaoji.app.data.network.ApiClient
import com.yingxiaoji.app.data.store.AppStore
import com.yingxiaoji.app.ui.components.compactEpisodeLabel
import com.yingxiaoji.app.ui.components.episodeLabelOf
import com.yingxiaoji.app.ui.components.episodeUnitOf
import com.yingxiaoji.app.ui.components.tvFocusHighlight
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * TV 播放页「选集 / 播放源」合并弹窗：
 * 使用居中 Dialog（不用 ModalBottomSheet，避免 TV 上焦点丢失、底部被裁切和返回键异常），
 * 上方切播放源，下方选集，选中剧集后直接切换播放。
 */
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

    // 弹窗打开 / 切换源后自动聚焦剧集网格第一项；弹窗动画期间节点可能还没挂上，重试几次确保遥控器可用
    LaunchedEffect(gridFocusTick, loadingDetail, sheetEpisodes.size, selected.sourceKey) {
        if (!loadingDetail && sheetEpisodes.isNotEmpty()) {
            repeat(10) {
                delay(120)
                if (runCatching { firstCellFocus.requestFocus() }.isSuccess) {
                    return@LaunchedEffect
                }
            }
        }
    }

    val unit = episodeUnitOf(
        sheetInfo?.typeName ?: selected.typeName ?: currentTypeName,
        title,
        false,
        sheetEpisodes.size
    )
    val sameAsPlaying = selected.sourceKey == currentSourceKey && selected.vodId == currentVodId
    val selectedBrush = Brush.horizontalGradient(listOf(Color(0xFF8B5CF6), Color(0xFFEC4899)))
    val idleBrush = Brush.horizontalGradient(
        listOf(Color.White.copy(alpha = 0.10f), Color.White.copy(alpha = 0.10f))
    )

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        BoxWithConstraints(
            modifier = Modifier
                .fillMaxSize()
                .background(Color.Black.copy(alpha = 0.72f)),
            contentAlignment = Alignment.Center
        ) {
            val cardWidth = minOf(maxWidth * 0.72f, 980.dp)
            val cardHeight = minOf(maxHeight * 0.88f, 760.dp)
            Column(
                modifier = Modifier
                    .width(cardWidth)
                    .height(cardHeight)
                    .clip(RoundedCornerShape(18.dp))
                    .background(Color(0xF71A1A22))
                    .border(1.dp, Color.White.copy(alpha = 0.16f), RoundedCornerShape(18.dp))
                    .padding(horizontal = 20.dp, vertical = 16.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        "选集 / 播放源",
                        fontSize = 20.sp,
                        fontWeight = FontWeight.Bold,
                        color = Color.White
                    )
                    Text(
                        "按返回键关闭",
                        fontSize = 12.sp,
                        color = Color.White.copy(alpha = 0.45f)
                    )
                }
                Spacer(Modifier.height(4.dp))
                Text(
                    title,
                    fontSize = 13.sp,
                    color = Color.White.copy(alpha = 0.62f),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Spacer(Modifier.height(10.dp))

                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        "播放源（${sources.size}）",
                        fontSize = 14.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = Color.White.copy(alpha = 0.78f)
                    )
                    Text(
                        if (searching) "  正在查找其他片源…" else "  左右切换片源",
                        fontSize = 12.sp,
                        color = Color.White.copy(alpha = 0.42f)
                    )
                }
                Spacer(Modifier.height(6.dp))
                LazyRow(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    contentPadding = PaddingValues(vertical = 4.dp)
                ) {
                    itemsIndexed(sources, key = { _, s -> s.sourceKey + "|" + s.vodId }) { _, s ->
                        val active = s.sourceKey == selected.sourceKey && s.vodId == selected.vodId
                        Box(
                            modifier = Modifier
                                .tvFocusHighlight(shape = CircleShape, focusedScale = 1.06f, focusBorderWidth = 2.dp)
                                .clip(CircleShape)
                                .background(if (active) selectedBrush else idleBrush)
                                .clickable { switchToSource(s) }
                                .padding(horizontal = 16.dp, vertical = 9.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(
                                text = s.sourceName.ifBlank { s.sourceKey } + if (active) " · 当前" else "",
                                fontSize = 13.5.sp,
                                fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                                color = if (active) Color.White else Color.White.copy(alpha = 0.9f),
                                maxLines = 1
                            )
                        }
                    }
                }

                Spacer(Modifier.height(10.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        if (loadingDetail) "正在加载 ${selected.sourceName} 的剧集…"
                        else "选集（共 ${sheetEpisodes.size}$unit · ${selected.sourceName}）",
                        fontSize = 14.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = Color.White.copy(alpha = 0.78f),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    if (!loadingDetail && sheetEpisodes.isNotEmpty() && sameAsPlaying) {
                        Text(
                            "当前第 ${currentEpisodeIndex + 1}${if (unit == "期") "期" else "集"}",
                            fontSize = 12.5.sp,
                            color = Color(0xFFC4B5FD)
                        )
                    }
                }
                Spacer(Modifier.height(8.dp))

                when {
                    loadingDetail -> Box(
                        modifier = Modifier.fillMaxWidth().weight(1f),
                        contentAlignment = Alignment.Center
                    ) {
                        CircularProgressIndicator(color = Color(0xFF8B5CF6))
                    }
                    loadError != null -> Box(
                        modifier = Modifier.fillMaxWidth().weight(1f),
                        contentAlignment = Alignment.Center
                    ) {
                        Text("加载失败：$loadError", color = Color(0xFFEF4444), fontSize = 14.sp)
                    }
                    sheetEpisodes.isEmpty() -> Box(
                        modifier = Modifier.fillMaxWidth().weight(1f),
                        contentAlignment = Alignment.Center
                    ) {
                        Text("该片源暂无可播放的剧集", color = Color.White.copy(alpha = 0.6f), fontSize = 14.sp)
                    }
                    else -> LazyVerticalGrid(
                        columns = GridCells.Adaptive(82.dp),
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                        contentPadding = PaddingValues(vertical = 4.dp),
                        modifier = Modifier.fillMaxWidth().weight(1f)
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
                                    .tvFocusHighlight(RoundedCornerShape(10.dp), focusedScale = 1.08f, focusBorderWidth = 2.dp)
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(if (active) selectedBrush else idleBrush)
                                    .border(
                                        1.dp,
                                        if (active) Color.Transparent else Color.White.copy(alpha = 0.14f),
                                        RoundedCornerShape(10.dp)
                                    )
                                    .clickable { onPick(selected, sheetEpisodes, idx) }
                                    .padding(horizontal = 4.dp)
                                    .height(44.dp),
                                contentAlignment = Alignment.Center
                            ) {
                                Text(
                                    text = label,
                                    fontSize = font,
                                    fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                                    color = if (active) Color.White else Color.White.copy(alpha = 0.92f),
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
}