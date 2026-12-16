package com.yingxiaoji.app.ui.screens

import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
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
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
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
import com.yingxiaoji.app.data.model.SuggestItem
import com.yingxiaoji.app.data.model.VideoInfo
import com.yingxiaoji.app.data.network.ApiClient
import com.yingxiaoji.app.data.network.PinyinSearch
import com.yingxiaoji.app.data.store.AppStore
import com.yingxiaoji.app.ui.components.AggregatedVideoCard
import com.yingxiaoji.app.ui.components.tvFocusHighlight
import com.yingxiaoji.app.ui.components.SmartImage
import com.yingxiaoji.app.ui.components.VideoDetailSheet
import com.yingxiaoji.app.ui.components.aggregateSearchResults
import com.yingxiaoji.app.ui.theme.LocalYxjColors
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import com.yingxiaoji.app.ui.components.SearchTopBar
import com.yingxiaoji.app.TvSupport
import com.yingxiaoji.app.ui.components.adaptiveColumns

private data class HotBoard(
    val id: String,
    val title: String,
    val badge: String? = null,
    val accentColor: Color,
    val items: List<DoubanItem>
)

/** 热搜榜进程内缓存：来回切进搜索页不再重新拉，超过 30 分钟才后台静默刷新。 */
private object HotBoardMemory {
    private const val TTL_MS = 30 * 60 * 1000L
    var boards: List<HotBoard> = emptyList()
        private set
    private var loadedAt: Long = 0L

    val isFresh: Boolean
        get() = boards.isNotEmpty() && System.currentTimeMillis() - loadedAt < TTL_MS

    fun save(list: List<HotBoard>) {
        if (list.isEmpty()) return
        boards = list
        loadedAt = System.currentTimeMillis()
    }
}

private fun interleaveDoubanItems(a: List<DoubanItem>, b: List<DoubanItem>, limit: Int): List<DoubanItem> {
    val seen = HashSet<String>()
    val out = mutableListOf<DoubanItem>()
    val maxLen = maxOf(a.size, b.size)
    for (i in 0 until maxLen) {
        for (src in listOf(a, b)) {
            val item = src.getOrNull(i) ?: continue
            if (seen.add(item.id)) {
                out.add(item)
                if (out.size >= limit) return out
            }
        }
    }
    return out
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SearchScreen(
    initialQuery: String,
    api: ApiClient,
    store: AppStore,
    onBack: () -> Unit,
    onPlayEpisode: (SearchResultItem, Int, List<String>, VideoInfo) -> Unit,
    /** TV 版：点击搜索结果直接跳播放页（不走底部详情弹窗） */
    onOpenItem: ((SearchResultItem) -> Unit)? = null
) {
    val colors = LocalYxjColors.current
    val scope = rememberCoroutineScope()
    val settings by store.settings.collectAsState()
    val history by store.videoSearchHistory.collectAsState()
    val activeSources = store.getActiveSources()

    var query by remember { mutableStateOf(initialQuery) }
    var submittedQuery by remember { mutableStateOf(initialQuery) }
    var suggestions by remember { mutableStateOf<List<SuggestItem>>(emptyList()) }
    var results by remember { mutableStateOf<List<SearchResultItem>>(emptyList()) }
    var searching by remember { mutableStateOf(false) }
    var searchTimedOut by remember { mutableStateOf(false) }
    var searchJob by remember { mutableStateOf<Job?>(null) }
    var searchGeneration by remember { mutableIntStateOf(0) }
    var settledCount by remember { mutableIntStateOf(0) }
    var detailItem by remember { mutableStateOf<SearchResultItem?>(null) }
    fun openResult(item: SearchResultItem) {
        if (TvSupport.isTvFlavor && onOpenItem != null) onOpenItem(item) else detailItem = item
    }

    var hotBoards by remember { mutableStateOf(HotBoardMemory.boards) }
    var hotBoardsLoading by remember { mutableStateOf(HotBoardMemory.boards.isEmpty()) }

    fun executeSearch(q: String) {
        val kw = q.trim().take(100)
        if (kw.isEmpty()) return
        searchJob?.cancel()
        val generation = ++searchGeneration
        query = kw
        submittedQuery = kw
        store.addVideoSearch(kw)
        suggestions = emptyList()
        results = emptyList()
        settledCount = 0
        searchTimedOut = false
        searching = true
        searchJob = scope.launch {
            // 拼音首字母/拼音查询（如 xyj）→ 先转出中文片名候选，原词 + 候选一起搜
            val terms = mutableListOf(kw)
            if (PinyinSearch.isPinyinQuery(kw)) {
                runCatching { PinyinSearch.candidates(kw) }.getOrDefault(emptyList())
                    .forEach { c -> if (c.isNotBlank() && c != kw && terms.none { it == c }) terms.add(c) }
            }
            // 给整次搜索一个总上限：快到时间的源先出结果，慢源不再无限拖住转圈。
            val done = try {
                withTimeoutOrNull(8_000L) {
                    val seen = java.util.Collections.synchronizedSet(mutableSetOf<String>())
                    coroutineScope {
                        terms.forEach { term ->
                            launch {
                                api.searchStream(term, activeSources, settings.yellowFilter) { outcome ->
                                    if (generation == searchGeneration) {
                                        settledCount++
                                        val fresh = outcome.list.filter { seen.add(it.sourceKey + "|" + it.vodId) }
                                        if (fresh.isNotEmpty()) {
                                            results = results + fresh
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                null
            }
            if (generation == searchGeneration) {
                // 本地模糊匹配：保留片名 包含 / 拼音首字母 / 全拼 / 隔字 命中的结果
                if (results.isNotEmpty()) {
                    val matched = results.filter { item -> terms.any { PinyinSearch.matches(it, item.name) } }
                    if (matched.isNotEmpty()) results = matched
                }
                searchTimedOut = done == null
                searching = false
            }
        }
    }

    LaunchedEffect(initialQuery) {
        if (initialQuery.isNotBlank()) {
            executeSearch(initialQuery)
        }
    }

    // 加载 5 大热搜榜单（综合热搜 / 电影 / 电视剧 / 综艺 / 动漫）
    LaunchedEffect(submittedQuery) {
        if (submittedQuery.isNotBlank()) return@LaunchedEffect
        val cached = HotBoardMemory.boards
        if (cached.isNotEmpty()) {
            // 有缓存先直接显示，不闪骨架屏
            hotBoards = cached
            hotBoardsLoading = false
            if (HotBoardMemory.isFresh) return@LaunchedEffect
        } else if (hotBoards.isEmpty()) {
            hotBoardsLoading = true
        }
        runCatching {
            coroutineScope {
                val m = async { api.fetchDouban("movie", "热门", 0, 15, yearRange = "2025,2026", sort = "T") }
                val t = async { api.fetchDouban("tv", "热门", 0, 15, yearRange = "2025,2026", sort = "T") }
                val v = async { api.fetchDouban("tv", "综艺", 0, 15, yearRange = "2025,2026", sort = "T") }
                val a = async { api.fetchDouban("tv", "动画", 0, 15, yearRange = "2025,2026", sort = "T") }
                val movies = runCatching { m.await() }.getOrDefault(emptyList())
                val tvs = runCatching { t.await() }.getOrDefault(emptyList())
                val variety = runCatching { v.await() }.getOrDefault(emptyList())
                val anime = runCatching { a.await() }.getOrDefault(emptyList())
                val boards = listOf(
                    HotBoard("all", "综合热搜", "HOT", Color(0xFFF43F5E), interleaveDoubanItems(movies, tvs, 15)),
                    HotBoard("movie", "电影", null, Color(0xFFF59E0B), movies.take(15)),
                    HotBoard("tv", "电视剧", null, colors.accent, tvs.take(15)),
                    HotBoard("variety", "综艺", null, Color(0xFF10B981), variety.take(15)),
                    HotBoard("anime", "动漫", null, Color(0xFFA855F7), anime.take(15))
                )
                if (boards.any { it.items.isNotEmpty() }) {
                    hotBoards = boards
                    HotBoardMemory.save(boards)
                }
            }
        }
        hotBoardsLoading = false
    }

    LaunchedEffect(query) {
        val kw = query.trim()
        if (kw.length < 2 || kw == submittedQuery) {
            suggestions = emptyList()
            return@LaunchedEffect
        }
        delay(180)
        var sug = runCatching { api.fetchSuggest(kw) }.getOrDefault(emptyList())
        if (sug.isEmpty() && PinyinSearch.isPinyinQuery(kw)) {
            // 拼音首字母/拼音：用百度联想转出中文片名候选作为联想词
            val py = runCatching { PinyinSearch.candidates(kw) }.getOrDefault(emptyList())
            if (py.isNotEmpty()) sug = py.map { SuggestItem(title = it) }
        }
        suggestions = sug
    }

    val groups = remember(results) { aggregateSearchResults(results) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.homeBgBrush)
            .statusBarsPadding()
    ) {
        // 统一搜索顶栏：左返回 + 中间输入框 + 右搜索
        SearchTopBar(
            query = query,
            onQueryChange = { query = it },
            placeholder = "搜索电影、剧集、短剧、动漫、综艺...",
            onBack = onBack,
            onSearch = { executeSearch(query) },
            onClear = {
                searchJob?.cancel()
                searchGeneration++
                query = ""
                submittedQuery = ""
                results = emptyList()
                searching = false
                searchTimedOut = false
            }
        )
        HorizontalDivider(color = colors.line, thickness = 0.5.dp)

        if (submittedQuery.isBlank()) {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(vertical = 14.dp, horizontal = 0.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp)
            ) {
                // 搜索联想
                if (suggestions.isNotEmpty()) {
                    item {
                        Column(modifier = Modifier.padding(horizontal = 16.dp)) {
                            Text("搜索联想", fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold, color = colors.muted)
                            Spacer(Modifier.height(6.dp))
                            suggestions.forEach { sug ->
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .tvFocusHighlight(RoundedCornerShape(8.dp), focusedScale = 1.02f, focusBorderWidth = 2.dp)
                                        .clickable { executeSearch(sug.title) }
                                        .padding(vertical = 9.dp),
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Text(sug.title, fontSize = 13.5.sp, color = colors.content)
                                    if (!sug.year.isNullOrBlank()) {
                                        Text(sug.year, fontSize = 12.sp, color = colors.faint)
                                    }
                                }
                            }
                        }
                    }
                }

                // 搜索历史胶囊
                if (history.isNotEmpty()) {
                    item {
                        Column(modifier = Modifier.padding(horizontal = 16.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text("搜索历史", fontSize = 13.5.sp, fontWeight = FontWeight.Bold, color = colors.content)
                                Text(
                                    "清空",
                                    fontSize = 12.sp,
                                    color = colors.faint,
                                    modifier = Modifier.clickable { store.clearVideoSearch() }
                                )
                            }
                            Spacer(Modifier.height(8.dp))
                            FlowRow(
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                history.forEach { term ->
                                    Box(
                                        modifier = Modifier
                                            .clip(CircleShape)
                                            .background(colors.surface)
                                            .border(1.dp, colors.line, CircleShape)
                                            .tvFocusHighlight(shape = CircleShape, focusedScale = 1.08f, focusBorderWidth = 2.dp)
                                            .clickable { executeSearch(term) }
                                            .padding(horizontal = 12.dp, vertical = 6.dp)
                                    ) {
                                        Text(term, fontSize = 12.sp, color = colors.content)
                                    }
                                }
                            }
                        }
                    }
                }

                // 5 大横向滑动热搜榜（综合热搜 / 电影 / 电视剧 / 综艺 / 动漫）
                item {
                    if (hotBoardsLoading) {
                        LazyRow(
                            contentPadding = PaddingValues(horizontal = 14.dp),
                            horizontalArrangement = Arrangement.spacedBy(12.dp)
                        ) {
                            items(3) { HotBoardSkeletonCard() }
                        }
                    } else if (hotBoards.isNotEmpty()) {
                        if (TvSupport.isTvFlavor) {
                            // TV 版：热搜榜按屏宽自动换行铺开，避免遥控器横向滑动
                            FlowRow(
                                modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 4.dp),
                                horizontalArrangement = Arrangement.spacedBy(12.dp),
                                verticalArrangement = Arrangement.spacedBy(12.dp)
                            ) {
                                hotBoards.forEach { board ->
                                    HotBoardCard(
                                        board = board,
                                        api = api,
                                        onClickItem = { item -> executeSearch(item.title) }
                                    )
                                }
                            }
                        } else {
                            LazyRow(
                                contentPadding = PaddingValues(horizontal = 14.dp, vertical = 4.dp),
                                horizontalArrangement = Arrangement.spacedBy(12.dp)
                            ) {
                                items(hotBoards, key = { it.id }) { board ->
                                    HotBoardCard(
                                        board = board,
                                        api = api,
                                        onClickItem = { item -> executeSearch(item.title) }
                                    )
                                }
                            }
                        }
                    }
                }

                item { Spacer(Modifier.height(60.dp)) }
            }
        } else {
            Column(modifier = Modifier.fillMaxSize().padding(horizontal = 14.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    val statusText = when {
                        searching -> "“$submittedQuery”（${settledCount.coerceAtMost(activeSources.size)}/${activeSources.size} 源…）"
                        searchTimedOut -> "“$submittedQuery”（${groups.size} 部 · 部分源超时）"
                        else -> "“$submittedQuery”（${groups.size} 部）"
                    }
                    Text(statusText, fontSize = 13.sp, color = colors.muted, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (searching) {
                            CircularProgressIndicator(modifier = Modifier.size(14.dp), strokeWidth = 2.dp, color = colors.purple)
                        }
                        Box(
                            modifier = Modifier
                                .clip(CircleShape)
                                .background(colors.chip)
                                .tvFocusHighlight(shape = CircleShape, focusedScale = 1.08f, focusBorderWidth = 2.dp)
                                .clickable {
                                    query = ""
                                    submittedQuery = ""
                                    results = emptyList()
                                }
                                .padding(horizontal = 10.dp, vertical = 4.dp)
                        ) {
                            Text("返回热搜", fontSize = 11.5.sp, color = colors.muted)
                        }
                    }
                }

                if (activeSources.isEmpty()) {
                    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        Text("请先添加并勾选点播源", color = colors.muted, fontSize = 13.sp)
                    }
                } else if (searching && groups.isEmpty()) {
                    SearchResultListSkeleton()
                } else if (groups.isEmpty() && !searching) {
                    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        Text("没有找到匹配的结果，请尝试其他关键词或更换点播源", color = colors.muted, fontSize = 13.5.sp)
                    }
                } else {
                    val resultCols = adaptiveColumns(phoneCols = 1, minWidth = 400.dp)
                    LazyColumn(
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                        contentPadding = PaddingValues(bottom = 100.dp)
                    ) {
                        if (resultCols > 1) {
                            items(groups.chunked(resultCols), key = { it.first().key }) { row ->
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                                ) {
                                    row.forEach { group ->
                                        Box(modifier = Modifier.weight(1f)) {
                                            AggregatedVideoCard(group, api) { selectedItem ->
                                                openResult(selectedItem)
                                            }
                                        }
                                    }
                                    repeat(resultCols - row.size) { Spacer(Modifier.weight(1f)) }
                                }
                            }
                        } else {
                            items(groups, key = { it.key }) { group ->
                                AggregatedVideoCard(group, api) { selectedItem ->
                                    openResult(selectedItem)
                                }
                            }
                        }
                        if (searching) {
                            item { SearchResultCardSkeleton() }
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
private fun SearchSkeletonBox(modifier: Modifier) {
    val colors = LocalYxjColors.current
    val transition = rememberInfiniteTransition(label = "searchSkeleton")
    val pulse by transition.animateFloat(
        initialValue = 0.45f,
        targetValue = 0.95f,
        animationSpec = infiniteRepeatable(
            animation = tween(700),
            repeatMode = RepeatMode.Reverse
        ),
        label = "searchSkeletonAlpha"
    )
    Box(modifier.alpha(pulse).background(colors.chip))
}

@Composable
private fun SearchResultCardSkeleton() {
    val colors = LocalYxjColors.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(colors.card)
            .border(1.dp, colors.line, RoundedCornerShape(12.dp))
            .padding(10.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        SearchSkeletonBox(
            Modifier
                .width(86.dp)
                .height(114.dp)
                .clip(RoundedCornerShape(8.dp))
        )
        Column(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            SearchSkeletonBox(
                Modifier
                    .fillMaxWidth(0.72f)
                    .height(15.dp)
                    .clip(RoundedCornerShape(4.dp))
            )
            SearchSkeletonBox(
                Modifier
                    .fillMaxWidth(0.46f)
                    .height(11.dp)
                    .clip(RoundedCornerShape(4.dp))
            )
            Spacer(Modifier.height(2.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                repeat(3) {
                    SearchSkeletonBox(
                        Modifier
                            .width(46.dp)
                            .height(22.dp)
                            .clip(RoundedCornerShape(6.dp))
                    )
                }
            }
        }
    }
}

@Composable
private fun SearchResultListSkeleton() {
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        verticalArrangement = Arrangement.spacedBy(10.dp),
        contentPadding = PaddingValues(bottom = 100.dp)
    ) {
        items(6) { SearchResultCardSkeleton() }
    }
}

@Composable
private fun HotBoardSkeletonCard() {
    val colors = LocalYxjColors.current
    Column(
        modifier = Modifier
            .width(296.dp)
            .height(420.dp)
            .clip(RoundedCornerShape(16.dp))
            .background(colors.surface)
            .border(1.dp, colors.line, RoundedCornerShape(16.dp))
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            SearchSkeletonBox(
                Modifier
                    .width(88.dp)
                    .height(18.dp)
                    .clip(RoundedCornerShape(5.dp))
            )
            SearchSkeletonBox(
                Modifier
                    .width(38.dp)
                    .height(18.dp)
                    .clip(RoundedCornerShape(5.dp))
            )
        }
        repeat(5) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                SearchSkeletonBox(
                    Modifier
                        .width(18.dp)
                        .height(18.dp)
                        .clip(RoundedCornerShape(4.dp))
                )
                SearchSkeletonBox(
                    Modifier
                        .width(46.dp)
                        .height(60.dp)
                        .clip(RoundedCornerShape(6.dp))
                )
                Column(
                    modifier = Modifier.weight(1f),
                    verticalArrangement = Arrangement.spacedBy(7.dp)
                ) {
                    SearchSkeletonBox(
                        Modifier
                            .fillMaxWidth(0.78f)
                            .height(12.dp)
                            .clip(RoundedCornerShape(4.dp))
                    )
                    SearchSkeletonBox(
                        Modifier
                            .fillMaxWidth(0.42f)
                            .height(9.dp)
                            .clip(RoundedCornerShape(4.dp))
                    )
                }
            }
        }
    }
}

@Composable
private fun HotBoardCard(
    board: HotBoard,
    api: ApiClient,
    onClickItem: (DoubanItem) -> Unit
) {
    val colors = LocalYxjColors.current
    Column(
        modifier = Modifier
            .width(300.dp)
            .clip(RoundedCornerShape(16.dp))
            .background(colors.surface)
            .border(1.dp, colors.line, RoundedCornerShape(16.dp))
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(board.title, fontSize = 16.sp, fontWeight = FontWeight.Bold, color = board.accentColor)
            if (!board.badge.isNullOrBlank()) {
                Text(board.badge, fontSize = 11.sp, fontWeight = FontWeight.Bold, color = Color(0xFFFB7185))
            }
        }

        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            board.items.forEachIndexed { idx, item ->
                val rank = idx + 1
                val rankBg = when (rank) {
                    1 -> Color(0xFFF43F5E)
                    2 -> Color(0xFFF97316)
                    3 -> Color(0xFFF59E0B)
                    else -> Color(0xFF1E293B).copy(alpha = 0.85f)
                }
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .tvFocusHighlight(RoundedCornerShape(10.dp), focusedScale = 1.02f, focusBorderWidth = 2.dp)
                        .clickable { onClickItem(item) },
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Box(
                        modifier = Modifier
                            .width(48.dp)
                            .height(64.dp)
                            .clip(RoundedCornerShape(8.dp))
                            .background(colors.chip)
                            .border(0.5.dp, colors.line, RoundedCornerShape(8.dp))
                    ) {
                        SmartImage(item.cover, api, item.title, Modifier.fillMaxSize(), fallbackText = item.title)
                        Box(
                            modifier = Modifier
                                .align(Alignment.TopStart)
                                .defaultMinSize(minWidth = 18.dp, minHeight = 18.dp)
                                .clip(RoundedCornerShape(bottomEnd = 8.dp))
                                .background(rankBg)
                                .padding(horizontal = 4.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Text("$rank", color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                        }
                    }

                    Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(
                            item.title,
                            fontSize = 14.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = colors.content,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(5.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(4.dp))
                                    .background(Color(0xFFF97316).copy(alpha = 0.1f))
                                    .padding(horizontal = 6.dp, vertical = 2.dp)
                            ) {
                                Text("热度榜 #$rank", fontSize = 10.5.sp, fontWeight = FontWeight.Medium, color = Color(0xFFF97316))
                            }
                            if (!item.remarks.isNullOrBlank()) {
                                Box(
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(4.dp))
                                        .background(colors.accent.copy(alpha = 0.1f))
                                        .padding(horizontal = 6.dp, vertical = 2.dp)
                                ) {
                                    Text(
                                        item.remarks,
                                        fontSize = 10.5.sp,
                                        fontWeight = FontWeight.Medium,
                                        color = colors.accent,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                            }
                            if (!item.rating.isNullOrBlank()) {
                                Box(
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(4.dp))
                                        .background(Color(0xFFF59E0B).copy(alpha = 0.1f))
                                        .padding(horizontal = 6.dp, vertical = 2.dp)
                                ) {
                                    Text("★ 评分 ${item.rating}", fontSize = 10.5.sp, fontWeight = FontWeight.Medium, color = Color(0xFFD97706))
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
