package com.yingxiaoji.app.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.pulltorefresh.rememberPullToRefreshState
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.yingxiaoji.app.data.model.DoubanItem
import com.yingxiaoji.app.data.model.SearchResultItem
import com.yingxiaoji.app.data.model.VideoInfo
import com.yingxiaoji.app.data.network.ApiClient
import com.yingxiaoji.app.data.store.AppStore
import com.yingxiaoji.app.ui.components.adaptiveColumns
import com.yingxiaoji.app.ui.components.GradientPillButton
import com.yingxiaoji.app.ui.components.ShimmerBox
import com.yingxiaoji.app.ui.components.SmartImage
import com.yingxiaoji.app.ui.components.YxjTabChips
import com.yingxiaoji.app.ui.components.VideoDetailSheet
import com.yingxiaoji.app.ui.theme.LocalYxjColors
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.delay
import kotlin.math.abs

private val DRAMA_TAGS = listOf("全部", "热门", "逆袭", "霸总", "穿越", "甜宠", "悬疑", "AI 漫剧", "动漫漫剧")
private val DRAMA_SCOPES = listOf("all" to "全部", "local" to "当前推荐", "online" to "在线片源")
private val HOT_DRAMA_KEYWORDS = listOf("龙王赘婿", "绝世神医", "真假千金", "逆袭", "霸总", "穿越", "甜宠", "战神")

private data class DramaFeed(
    val hot: List<DoubanItem>,
    val rising: List<DoubanItem>,
    val sweet: List<DoubanItem>
)

/** 进程内缓存短剧首页数据，避免每次切回短剧页都重新请求网络。 */
private object DramaFeedCache {
    private val feeds = mutableMapOf<String, DramaFeed>()

    fun get(key: String): DramaFeed? = feeds[key]

    fun put(key: String, feed: DramaFeed) {
        if (feed.hot.isNotEmpty() || feed.rising.isNotEmpty() || feed.sweet.isNotEmpty()) {
            feeds[key] = feed
        }
    }
}

private fun formatDramaViews(seed: String): String {
    val h = abs(seed.hashCode())
    val valNum = 8.2 + (h % 95) / 10.0
    return String.format("%.1fK", valNum)
}

@OptIn(ExperimentalLayoutApi::class, ExperimentalMaterial3Api::class)
@Composable
fun DramaScreen(
    api: ApiClient,
    store: AppStore,
    onOpenSearch: (String) -> Unit,
    onPlayEpisode: (SearchResultItem, Int, List<String>, VideoInfo) -> Unit
) {
    val colors = LocalYxjColors.current
    val settings by store.settings.collectAsState()
    val history by store.dramaSearchHistory.collectAsState()
    val activeSources = store.getActiveSources()

    var activeTag by remember { mutableStateOf("全部") }
    var query by remember { mutableStateOf("") }
    var searchScope by remember { mutableStateOf("all") }
    var focused by remember { mutableStateOf(false) }
    val focusRequester = remember { FocusRequester() }
    val keyboard = LocalSoftwareKeyboardController.current
    val focusManager = LocalFocusManager.current
    // 只改 focused 标记不会让输入框真正失焦，取消时必须主动清掉系统焦点。
    fun dismissSearchFocus() {
        focused = false
        keyboard?.hide()
        focusManager.clearFocus(force = true)
    }
    BackHandler(enabled = focused || query.isNotBlank()) {
        query = ""
        dismissSearchFocus()
    }
    val searchActive = focused || query.isNotBlank()

    val feedKey = "${settings.serverUrl}|${activeTag}|${settings.yellowFilter}|${activeSources.hashCode()}"
    val cachedFeed = remember(feedKey) { DramaFeedCache.get(feedKey) }

    var hotItems by remember(feedKey) { mutableStateOf(cachedFeed?.hot ?: emptyList()) }
    var risingItems by remember(feedKey) { mutableStateOf(cachedFeed?.rising ?: emptyList()) }
    var sweetItems by remember(feedKey) { mutableStateOf(cachedFeed?.sweet ?: emptyList()) }
    var loading by remember(feedKey) { mutableStateOf(cachedFeed == null) }
    var refreshing by remember { mutableStateOf(false) }
    var refreshTick by remember { mutableIntStateOf(0) }

    var hotExpanded by remember { mutableStateOf(true) }
    var risingExpanded by remember { mutableStateOf(true) }
    var sweetExpanded by remember { mutableStateOf(true) }

    var remoteResults by remember { mutableStateOf<List<SearchResultItem>>(emptyList()) }
    var remoteLoading by remember { mutableStateOf(false) }
    var detailItem by remember { mutableStateOf<SearchResultItem?>(null) }

    LaunchedEffect(feedKey, refreshTick) {
        val cached = DramaFeedCache.get(feedKey)
        if (cached != null && refreshTick == 0) {
            hotItems = cached.hot
            risingItems = cached.rising
            sweetItems = cached.sweet
            loading = false
            return@LaunchedEffect
        }

        loading = hotItems.isEmpty()
        refreshing = refreshTick > 0
        runCatching {
            // 首屏改成流式：每个源单独超时，谁先回来就先上屏，不再等 5 个源全部返回。
            val firstTag = if (activeTag == "全部") "热门" else activeTag
            val firstBatch = mutableListOf<DoubanItem>()
            val firstSeen = HashSet<String>()
            fun publishFirst(batch: List<DoubanItem>) {
                val fresh = batch.filter { item ->
                    val key = item.title.trim().lowercase()
                    if (key.isBlank()) return@filter false
                    if (item.cover.isBlank() && !item.id.startsWith("uuuka:")) return@filter false
                    firstSeen.add(key)
                }
                if (fresh.isEmpty()) return
                firstBatch.addAll(fresh)
                val limited = firstBatch.take(200)
                hotItems = limited.take(66)
                risingItems = limited.drop(66).take(66)
                sweetItems = limited.drop(132).take(66)
                loading = false
            }
            runCatching {
                api.fetchShortDramaProgressive(
                    sources = activeSources,
                    tag = firstTag,
                    page = 1,
                    filterAdult = settings.yellowFilter,
                    timeoutMs = 2_500L
                ) { batch -> publishFirst(batch) }
            }.onFailure {
                // 首屏失败不在这里报错，后面的完整加载还会继续尝试。
            }
            if (firstBatch.isNotEmpty()) loading = false

            coroutineScope {
                val tags = if (activeTag == "全部") {
                    DRAMA_TAGS.drop(1)
                } else {
                    listOf(activeTag)
                }
                // 「全部」只补一页；单标签用两页分类数据，已经足够铺满三个分区。
                val fetchPages = if (activeTag == "全部") listOf(1) else listOf(1, 2, 3)
                val collected = mutableListOf<List<DoubanItem>>()

                fun publishMerged() {
                    val maxSize = collected.maxOfOrNull { it.size } ?: 0
                    val merged = buildList<DoubanItem> {
                        for (i in 0 until maxSize) {
                            collected.forEach { list -> list.getOrNull(i)?.let { add(it) } }
                        }
                    }.filter { it.title.isNotBlank() && (it.cover.isNotBlank() || it.id.startsWith("uuuka:")) }
                        .distinctBy { it.title.trim().lowercase() }
                    if (merged.isEmpty()) return
                    val limited = merged.take(200)
                    hotItems = limited.take(66)
                    risingItems = limited.drop(66).take(66)
                    sweetItems = limited.drop(132).take(66)
                    loading = false
                }

                // 每个题材完成就合并一次，页面不用等 8 个题材全部跑完才更新。
                val channel = Channel<List<DoubanItem>>(Channel.UNLIMITED)
                tags.forEach { tag ->
                    launch {
                        val list = fetchPages.flatMap { page ->
                            runCatching {
                                api.fetchShortDrama(activeSources, tag, page, settings.yellowFilter)
                            }.getOrDefault(emptyList<DoubanItem>())
                        }
                        channel.send(list)
                    }
                }
                repeat(tags.size) {
                    collected.add(channel.receive())
                    publishMerged()
                }
            }
        }
        DramaFeedCache.put(feedKey, DramaFeed(hotItems, risingItems, sweetItems))
        loading = false
        refreshing = false
    }

    LaunchedEffect(query) {
        val kw = query.trim()
        if (kw.isEmpty()) {
            remoteResults = emptyList()
            remoteLoading = false
            return@LaunchedEffect
        }
        remoteLoading = true
        delay(350)
        runCatching {
            if (activeSources.isNotEmpty()) {
                val list = api.searchStream(kw, activeSources, settings.yellowFilter) {}
                remoteResults = list.take(30)
            } else {
                val list = api.fetchShortDrama(emptyList(), kw, 1, settings.yellowFilter)
                remoteResults = list.map {
                    SearchResultItem("douban", "短剧", it.id, it.title, it.cover, "短剧", remarks = it.remarks)
                }
            }
        }
        remoteLoading = false
    }

    val localMatches = remember(query, hotItems, risingItems, sweetItems) {
        val kw = query.trim().lowercase()
        if (kw.isEmpty()) emptyList()
        else (hotItems + risingItems + sweetItems)
            .distinctBy { it.title.trim().lowercase() }
            .filter { it.title.lowercase().contains(kw) || (it.remarks ?: "").lowercase().contains(kw) }
    }

    fun openDoubanItem(item: DoubanItem) {
        val parts = item.id.split(":", limit = 2)
        val src = if (parts.size >= 2) activeSources.find { it.key == parts[0] } else null
        if (src != null) {
            // 即刻短剧的 vodId 里编码了夸克网盘地址，必须保留完整 id 给详情页解码。
            val vodId = if (src.key == "uuuka" || parts[0] == "uuuka") item.id else parts[1]
            detailItem = SearchResultItem(src.key, src.name, vodId, item.title, item.cover, "短剧", remarks = item.remarks, sourceUrl = src.url)
        } else {
            onOpenSearch(item.title)
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.homeBgBrush)
            .statusBarsPadding()
    ) {
        // 顶部：标题与搜索同排，下方为题材筛选
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 14.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                if (searchActive) {
                    IconButton(
                        onClick = {
                            query = ""
                            dismissSearchFocus()
                        },
                        modifier = Modifier.size(34.dp)
                    ) {
                        Icon(
                            Icons.AutoMirrored.Filled.ArrowBack,
                            contentDescription = "返回",
                            tint = colors.content,
                            modifier = Modifier.size(21.dp)
                        )
                    }
                } else {
                    Text("短剧", fontSize = 24.sp, fontWeight = FontWeight.Bold, color = colors.content)
                }

                Row(
                    modifier = Modifier
                        .weight(1f)
                        .height(38.dp)
                        .clip(CircleShape)
                        .background(colors.surface)
                        .border(1.dp, colors.line, CircleShape)
                        .padding(horizontal = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Icon(Icons.Filled.Search, contentDescription = null, tint = colors.faint, modifier = Modifier.size(16.dp))
                    Box(modifier = Modifier.weight(1f)) {
                        if (query.isEmpty()) {
                            Text(
                                "搜索短剧、题材、演员",
                                color = colors.faint,
                                fontSize = 13.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                        BasicTextField(
                            value = query,
                            onValueChange = { query = it; focused = true },
                            singleLine = true,
                            textStyle = TextStyle(color = colors.content, fontSize = 13.sp),
                            cursorBrush = SolidColor(colors.purple),
                            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                            keyboardActions = KeyboardActions(onSearch = {
                                if (query.isNotBlank()) store.addDramaSearch(query)
                                dismissSearchFocus()
                            }),
                            modifier = Modifier
                                .fillMaxWidth()
                                .focusRequester(focusRequester)
                                .onFocusChanged { focused = it.isFocused }
                        )
                    }
                    if (query.isNotEmpty()) {
                        Icon(
                            Icons.Filled.Close,
                            contentDescription = "清空",
                            tint = colors.faint,
                            modifier = Modifier.size(16.dp).clickable {
                                query = ""
                                dismissSearchFocus()
                            }
                        )
                    }
                }
                if (searchActive) {
                    GradientPillButton(
                        text = "搜索",
                        onClick = {
                            if (query.isNotBlank()) store.addDramaSearch(query)
                            dismissSearchFocus()
                        },
                        enabled = query.isNotBlank(),
                        fontSize = 13.sp,
                        contentPadding = PaddingValues(horizontal = 13.dp, vertical = 6.dp)
                    )
                }
            }

            YxjTabChips(
                tabs = DRAMA_TAGS.map { it to it },
                selected = activeTag,
                onSelect = { activeTag = it; refreshTick = 0 },
                contentPadding = PaddingValues(0.dp)
            )
        }

        if (query.isNotBlank()) {
            val showLocal = searchScope == "all" || searchScope == "local"
            val showOnline = searchScope == "all" || searchScope == "online"
            val visibleLocal = if (showLocal) localMatches else emptyList()
            val localNames = visibleLocal.map { it.title.trim().lowercase() }.toHashSet()
            val visibleOnline = if (showOnline) remoteResults.filter { it.name.trim().lowercase() !in localNames } else emptyList()
            val total = visibleLocal.size + visibleOnline.size
            val gridCols = adaptiveColumns(phoneCols = 3, minWidth = 128.dp)

            LazyColumn(
                modifier = Modifier.fillMaxSize().padding(horizontal = 14.dp),
                contentPadding = PaddingValues(bottom = 140.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                if (visibleLocal.isNotEmpty()) {
                    item { Text("当前推荐命中", fontSize = 15.sp, fontWeight = FontWeight.Bold, color = colors.content) }
                    items(visibleLocal.chunked(gridCols)) { row ->
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            row.forEach { d -> DramaPosterCard(d, api, Modifier.weight(1f)) { openDoubanItem(d) } }
                            repeat(gridCols - row.size) { Spacer(Modifier.weight(1f)) }
                        }
                    }
                }
                if (visibleOnline.isNotEmpty()) {
                    item { Text("在线片源", fontSize = 15.sp, fontWeight = FontWeight.Bold, color = colors.content) }
                    items(visibleOnline.chunked(gridCols)) { row ->
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            row.forEach { sr ->
                                DramaPosterCard(
                                    DoubanItem(sr.vodId, sr.name, sr.pic ?: "", remarks = sr.remarks),
                                    api,
                                    Modifier.weight(1f)
                                ) {
                                    store.addDramaSearch(query)
                                    detailItem = sr
                                }
                            }
                            repeat(gridCols - row.size) { Spacer(Modifier.weight(1f)) }
                        }
                    }
                }
                if (remoteLoading && showOnline) {
                    item {
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            CircularProgressIndicator(
                                modifier = Modifier.size(15.dp),
                                strokeWidth = 2.dp,
                                color = colors.purple
                            )
                            Text(
                                if (visibleLocal.isEmpty()) "正在全网检索短剧..." else "正在补充在线片源...",
                                fontSize = 13.sp,
                                color = colors.muted
                            )
                        }
                    }
                    item { DramaLoadingSkeleton(rows = if (visibleLocal.isEmpty()) 2 else 1, showTitle = false) }
                } else if (!remoteLoading && total == 0) {
                    item {
                        Box(
                            modifier = Modifier.fillMaxWidth().padding(vertical = 48.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(
                                "未找到「${query.trim()}」相关短剧，换个关键词试试",
                                fontSize = 13.sp,
                                color = colors.faint
                            )
                        }
                    }
                }
            }
        } else if (focused) {
            DramaSearchSuggestions(
                history = history,
                onPick = { term ->
                    query = term
                    store.addDramaSearch(term)
                    dismissSearchFocus()
                },
                onClear = { store.clearDramaSearch() }
            )
        } else {
            PullToRefreshBox(
                isRefreshing = refreshing,
                onRefresh = { refreshTick++ },
                state = rememberPullToRefreshState(),
                modifier = Modifier.fillMaxSize()
            ) {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(bottom = 140.dp, start = 14.dp, end = 14.dp),
                verticalArrangement = Arrangement.spacedBy(20.dp)
            ) {
                if (loading && hotItems.isEmpty()) {
                    item { DramaLoadingSkeleton() }
                } else {
                    if (hotItems.isNotEmpty()) {
                        item {
                            DramaSection("爆款短剧", hotItems, hotExpanded, { hotExpanded = !hotExpanded }, api) { openDoubanItem(it) }
                        }
                    }
                    if (risingItems.isNotEmpty()) {
                        item {
                            DramaSection("今日热门", risingItems, risingExpanded, { risingExpanded = !risingExpanded }, api) { openDoubanItem(it) }
                        }
                    }
                    if (sweetItems.isNotEmpty()) {
                        item {
                            DramaSection("全网热播爽剧", sweetItems, sweetExpanded, { sweetExpanded = !sweetExpanded }, api) { openDoubanItem(it) }
                        }
                    }
                }
            }
            }
        }
    }

    detailItem?.let { item ->
        VideoDetailSheet(
            item = item,
            api = api,
            store = store,
            onDismiss = { detailItem = null },
            onPlayEpisode = { chosen, idx, eps, info ->
                detailItem = null
                onPlayEpisode(chosen, idx, eps, info)
            }
        )
    }
}

@Composable
private fun DramaLoadingSkeleton(rows: Int = 2, showTitle: Boolean = true) {
    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(22.dp)
    ) {
        repeat(rows) {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                if (showTitle) {
                    ShimmerBox(
                        modifier = Modifier.width(92.dp).height(18.dp),
                        cornerRadius = 6
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    repeat(3) {
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            ShimmerBox(
                                modifier = Modifier.fillMaxWidth().aspectRatio(0.75f),
                                cornerRadius = 11
                            )
                            ShimmerBox(
                                modifier = Modifier.fillMaxWidth(0.82f).height(12.dp),
                                cornerRadius = 4
                            )
                            ShimmerBox(
                                modifier = Modifier.fillMaxWidth(0.45f).height(9.dp),
                                cornerRadius = 4
                            )
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun DramaSearchSuggestions(
    history: List<String>,
    onPick: (String) -> Unit,
    onClear: () -> Unit
) {
    val colors = LocalYxjColors.current
    LazyColumn(
        modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp),
        contentPadding = PaddingValues(top = 4.dp, bottom = 160.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        if (history.isNotEmpty()) {
            item {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text("搜索历史", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = colors.content)
                        Text("清空", fontSize = 13.sp, color = colors.faint, modifier = Modifier.clickable(onClick = onClear))
                    }
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(9.dp), verticalArrangement = Arrangement.spacedBy(9.dp)) {
                        history.forEach { term ->
                            Box(
                                modifier = Modifier
                                    .shadow(1.dp, CircleShape)
                                    .clip(CircleShape)
                                    .background(colors.surface)
                                    .clickable { onPick(term) }
                                    .padding(horizontal = 15.dp, vertical = 8.dp)
                            ) { Text(term, fontSize = 13.5.sp, color = colors.content) }
                        }
                    }
                }
            }
        }
        item {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("热门搜索", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = colors.content)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(9.dp), verticalArrangement = Arrangement.spacedBy(9.dp)) {
                    HOT_DRAMA_KEYWORDS.forEachIndexed { idx, kw ->
                        val numberColor = when (idx) {
                            0 -> Color(0xFFF43F5E)
                            1 -> Color(0xFFF97316)
                            2 -> Color(0xFFEC4899)
                            else -> Color(0xFF8B5CF6)
                        }
                        Row(
                            modifier = Modifier
                                .shadow(1.dp, CircleShape)
                                .clip(CircleShape)
                                .background(colors.surface)
                                .clickable { onPick(kw) }
                                .padding(horizontal = 14.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Text("${idx + 1}", fontSize = 13.sp, fontWeight = FontWeight.Bold, color = numberColor)
                            Text(kw, fontSize = 13.5.sp, color = colors.content)
                        }
                    }
                }
            }
        }
        item {
            Text(
                "支持剧名、题材与关键词；当前推荐优先命中，已配置点播源时自动在线检索。",
                fontSize = 13.sp,
                color = colors.faint,
                lineHeight = 20.sp
            )
        }
    }
}

/** 把“12”“第12集”“更新至12集”等统一成可读的更新进度 */
private fun dramaUpdateLabel(remarks: String?): String? {
    val raw = remarks?.trim().orEmpty()
    if (raw.isEmpty()) return null
    if (raw.contains("更新") || raw.contains("全") || raw.contains("完结")) return raw
    val digits = Regex("""(\d{1,4})""").find(raw)?.groupValues?.get(1)
    return when {
        digits != null && (raw.contains("集") || raw.all { it.isDigit() }) -> "更新至第${digits}集"
        else -> raw
    }
}

@Composable
private fun DramaFilterPill(label: String, active: Boolean, onClick: () -> Unit) {
    val colors = LocalYxjColors.current
    Box(
        modifier = Modifier
            .clip(CircleShape)
            .background(if (active) Color(0xFFEFEAFF) else colors.surface)
            .border(1.dp, if (active) Color(0xFFD8CCFF) else colors.line, CircleShape)
            .clickable(onClick = onClick)
            .padding(horizontal = 13.dp, vertical = 5.dp)
    ) {
        Text(
            label,
            fontSize = 12.sp,
            fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal,
            color = if (active) Color(0xFF7C3AED) else colors.muted
        )
    }
}

@Composable
private fun DramaSection(
    title: String,
    items: List<DoubanItem>,
    expanded: Boolean,
    onToggleExpand: () -> Unit,
    api: ApiClient,
    onOpen: (DoubanItem) -> Unit
) {
    val colors = LocalYxjColors.current
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(title, fontSize = 16.5.sp, fontWeight = FontWeight.Bold, color = colors.content)
            Text(
                text = if (expanded) "收起" else "查看更多 >",
                fontSize = 11.5.sp,
                color = colors.faint,
                modifier = Modifier.clickable(onClick = onToggleExpand).padding(4.dp)
            )
        }

        if (expanded) {
            val cols = adaptiveColumns(phoneCols = 3, minWidth = 128.dp)
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                items.chunked(cols).forEach { row ->
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        row.forEach { item ->
                            DramaPosterCard(item, api, Modifier.weight(1f)) { onOpen(item) }
                        }
                        repeat(cols - row.size) { Spacer(Modifier.weight(1f)) }
                    }
                }
            }
        } else {
            LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                items(items) { item ->
                    DramaPosterCard(item, api, Modifier.width(106.dp)) { onOpen(item) }
                }
            }
        }
    }
}

@Composable
private fun DramaPosterCard(
    item: DoubanItem,
    api: ApiClient,
    modifier: Modifier = Modifier,
    onClick: () -> Unit
) {
    val colors = LocalYxjColors.current
    val views = remember(item.id, item.title) { formatDramaViews(item.id.ifBlank { item.title }) }
    val rating = item.rating?.takeIf { it.isNotBlank() && it != "0" } ?: "7.0"

    Column(modifier = modifier.clickable(onClick = onClick)) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(0.75f)
                .clip(RoundedCornerShape(11.dp))
                .background(colors.chip)
        ) {
            SmartImage(item.cover, api, item.title, Modifier.fillMaxSize(), fallbackText = item.title)
            val badgeText = dramaUpdateLabel(item.remarks)
            if (!badgeText.isNullOrBlank()) {
                Box(
                    modifier = Modifier
                        .align(Alignment.BottomCenter)
                        .fillMaxWidth()
                        .background(Brush.verticalGradient(listOf(Color.Transparent, Color.Black.copy(alpha = 0.72f))))
                        .padding(horizontal = 6.dp, vertical = 5.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        badgeText,
                        color = Color(0xFFFFE1A1),
                        fontSize = 9.5.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
        }
        Spacer(Modifier.height(5.dp))
        Text(
            item.title,
            fontSize = 12.5.sp,
            fontWeight = FontWeight.SemiBold,
            color = colors.content,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
        Row(
            modifier = Modifier.fillMaxWidth().padding(top = 2.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                Icon(Icons.Outlined.Visibility, contentDescription = null, tint = colors.faint, modifier = Modifier.size(11.dp))
                Text(views, fontSize = 10.sp, color = colors.faint)
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                Icon(Icons.Filled.Star, contentDescription = null, tint = Color(0xFFFFB020), modifier = Modifier.size(11.dp))
                Text(rating, fontSize = 10.sp, fontWeight = FontWeight.Medium, color = colors.muted)
            }
        }
    }
}
