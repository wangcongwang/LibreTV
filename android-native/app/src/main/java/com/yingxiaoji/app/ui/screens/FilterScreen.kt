package com.yingxiaoji.app.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.ExpandLess
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.yingxiaoji.app.data.model.DoubanItem
import com.yingxiaoji.app.data.model.HomeFilters
import com.yingxiaoji.app.data.network.ApiClient
import com.yingxiaoji.app.data.store.AppStore
import com.yingxiaoji.app.TvSupport
import com.yingxiaoji.app.ui.components.CyberSpinner
import com.yingxiaoji.app.ui.components.adaptiveColumns
import com.yingxiaoji.app.ui.components.PosterCard
import com.yingxiaoji.app.ui.components.tvFocusHighlight
import com.yingxiaoji.app.ui.theme.LocalYxjColors
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

private val FILTER_CATEGORIES = listOf(
    "" to "全部",
    "tv" to "电视剧",
    "movie" to "电影",
    "variety" to "综艺",
    "anime" to "动漫",
    "documentary" to "纪录片",
    "short" to "短剧"
)

private val FILTER_SORTS = listOf(
    "T" to "最热",
    "R" to "最新上架",
    "S" to "高分好评"
)

private val FILTER_GENRES = listOf(
    "" to "类型",
    "爱情" to "爱情",
    "都市" to "都市",
    "青春" to "青春",
    "奇幻" to "奇幻",
    "武侠" to "武侠",
    "古装" to "古装",
    "喜剧" to "喜剧",
    "动作" to "动作",
    "科幻" to "科幻",
    "悬疑" to "悬疑",
    "犯罪" to "犯罪",
    "惊悚" to "惊悚"
)

private val FILTER_COUNTRIES = listOf(
    "" to "地区",
    "中国大陆" to "内地",
    "中国香港" to "中国香港",
    "中国台湾" to "中国台湾",
    "美国" to "美国",
    "日本" to "日本",
    "韩国" to "韩国",
    "泰国" to "泰国",
    "英国" to "英国"
)

private val FILTER_YEARS = listOf(
    "" to "年份",
    "2026" to "2026",
    "2025" to "2025",
    "2024" to "2024",
    "2023" to "2023",
    "2020-2022" to "2020-2022",
    "2010-2019" to "2010年代",
    "earlier" to "更早"
)

@Composable
fun FilterScreen(
    initialFilters: HomeFilters,
    api: ApiClient,
    store: AppStore,
    onBack: () -> Unit,
    onApplyToHome: (HomeFilters) -> Unit,
    onOpenSearch: (String) -> Unit,
    onOpenHistory: (() -> Unit)? = null,
    onOpenMine: (() -> Unit)? = null
) {
    val colors = LocalYxjColors.current
    val scope = rememberCoroutineScope()
    val settings by store.settings.collectAsState()
    val activeSources = store.getActiveSources()
    val listState = rememberLazyListState()

    var draft by remember { mutableStateOf(initialFilters) }
    var collapsed by remember { mutableStateOf(false) }
    var results by remember { mutableStateOf<List<DoubanItem>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var loadingMore by remember { mutableStateOf(false) }
    var pageStart by remember { mutableIntStateOf(0) }
    var hasMore by remember { mutableStateOf(true) }

    suspend fun fetchPage(offset: Int): List<DoubanItem> {
        val yearRange = when (draft.year) {
            "2026" -> "2026,2026"
            "2025" -> "2025,2025"
            "2024" -> "2024,2024"
            "2023" -> "2023,2023"
            "2020-2022" -> "2020,2022"
            "2010-2019" -> "2010,2019"
            "earlier" -> "1990,2009"
            else -> ""
        }
        return when (draft.category) {
            "short" -> {
                val page = (offset / 24) + 1
                api.fetchShortDrama(activeSources, draft.genre.ifEmpty { "热门" }, page, settings.yellowFilter)
            }
            "variety" -> api.fetchDouban("tv", "综艺", offset, 24, draft.country, yearRange, draft.genre, draft.sort, strictFilters = true)
            "anime" -> api.fetchDouban("tv", "动画", offset, 24, draft.country, yearRange, draft.genre, draft.sort, strictFilters = true)
            "documentary" -> api.fetchDouban("tv", "纪录片", offset, 24, draft.country, yearRange, draft.genre, draft.sort, strictFilters = true)
            "movie", "tv" -> api.fetchDouban(draft.category, "热门", offset, 24, draft.country, yearRange, draft.genre, draft.sort, strictFilters = true)
            else -> coroutineScope {
                val m = async { runCatching { api.fetchDouban("movie", "热门", offset, 12, draft.country, yearRange, draft.genre, draft.sort, strictFilters = true) }.getOrDefault(emptyList()) }
                val t = async { runCatching { api.fetchDouban("tv", "热门", offset, 12, draft.country, yearRange, draft.genre, draft.sort, strictFilters = true) }.getOrDefault(emptyList()) }
                (m.await() + t.await()).distinctBy { it.id }
            }
        }
    }

    fun triggerLoadMore() {
        if (loading || loadingMore || !hasMore) return
        scope.launch {
            loadingMore = true
            val nextStart = pageStart + 24
            runCatching { fetchPage(nextStart) }
                .onSuccess { more ->
                    if (more.isEmpty()) {
                        hasMore = false
                    } else {
                        pageStart = nextStart
                        val existingIds = results.map { it.id }.toHashSet()
                        val added = more.filter { existingIds.add(it.id) }
                        if (added.isEmpty()) {
                            hasMore = false
                        } else {
                            results = results + added
                        }
                    }
                }
                .onFailure { hasMore = false }
            loadingMore = false
        }
    }

    LaunchedEffect(draft, settings.serverUrl) {
        loading = true
        pageStart = 0
        hasMore = true
        runCatching { fetchPage(0) }
            .onSuccess { list ->
                results = list
                hasMore = list.size >= 12
            }
            .onFailure { results = emptyList() }
        loading = false
    }

    val shouldLoadMore by remember {
        derivedStateOf {
            val info = listState.layoutInfo
            val lastVisible = info.visibleItemsInfo.lastOrNull()?.index ?: 0
            info.totalItemsCount > 0 && lastVisible >= info.totalItemsCount - 2
        }
    }

    LaunchedEffect(shouldLoadMore, loading, loadingMore, hasMore, results.size) {
        if (shouldLoadMore && !loading && !loadingMore && hasMore && results.isNotEmpty()) {
            triggerLoadMore()
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.homeBgBrush)
            .statusBarsPadding()
    ) {
        if (TvSupport.isTvFlavor) {
            // TV 首页顶栏：无返回按钮，右上角固定「搜索 / 历史记录 / 我的」三个入口
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(56.dp)
                    .padding(horizontal = 16.dp)
            ) {
                Text(
                    "影小集",
                    fontSize = 20.sp,
                    fontWeight = FontWeight.Bold,
                    color = colors.content,
                    modifier = Modifier.align(Alignment.CenterStart)
                )
                Row(
                    modifier = Modifier.align(Alignment.CenterEnd),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    TvTopAction("搜索", Icons.Filled.Search) { onOpenSearch("") }
                    TvTopAction("历史记录", Icons.Filled.History) { onOpenHistory?.invoke() }
                    TvTopAction("我的", Icons.Filled.Person) { onOpenMine?.invoke() }
                }
            }
        } else {
            // 顶部栏：返回 + 居中标题「筛选」+ 右侧搜索图标（对齐网页版 /filter）
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(52.dp)
                    .padding(horizontal = 8.dp)
            ) {
                IconButton(onClick = onBack, modifier = Modifier.align(Alignment.CenterStart)) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "返回", tint = colors.content)
                }
                Text(
                    "筛选",
                    fontSize = 16.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = colors.content,
                    modifier = Modifier.align(Alignment.Center)
                )
                IconButton(onClick = { onOpenSearch("") }, modifier = Modifier.align(Alignment.CenterEnd)) {
                    Icon(Icons.Filled.Search, contentDescription = "搜索", tint = colors.content)
                }
            }
        }
        HorizontalDivider(color = colors.line, thickness = 0.5.dp)

        val gridCols = adaptiveColumns(phoneCols = 3, minWidth = 128.dp)
        LazyColumn(
            state = listState,
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(bottom = 36.dp)
        ) {
            // 多行横向筛选胶囊栏（与网页版 /filter 一致）
            item {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 12.dp, vertical = 10.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    val categoryOptions = if (TvSupport.isTvFlavor) FILTER_CATEGORIES.filter { it.first != "short" } else FILTER_CATEGORIES
                    FilterRowPills(categoryOptions, draft.category) { draft = draft.copy(category = it) }
                    if (!collapsed) {
                        // 短剧走资源站关键词检索，地区/年份/排序不支持，直接藏起来，避免选了不生效
                        val shortMode = draft.category == "short"
                        if (!shortMode) {
                            FilterRowPills(FILTER_SORTS, draft.sort) { draft = draft.copy(sort = it) }
                        }
                        FilterRowPills(FILTER_GENRES, draft.genre) { draft = draft.copy(genre = it) }
                        if (!shortMode) {
                            FilterRowPills(FILTER_COUNTRIES, draft.country) { draft = draft.copy(country = it) }
                            FilterRowPills(FILTER_YEARS, draft.year) { draft = draft.copy(year = it) }
                        }
                    }
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .tvFocusHighlight(RoundedCornerShape(10.dp), focusedScale = 1.02f, focusBorderWidth = 2.dp)
                            .clickable { collapsed = !collapsed }
                            .padding(vertical = 4.dp),
                        horizontalArrangement = Arrangement.Center,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(if (collapsed) "展开筛选" else "收起", fontSize = 12.sp, color = colors.muted)
                        Spacer(Modifier.width(2.dp))
                        Icon(
                            if (collapsed) Icons.Filled.ExpandMore else Icons.Filled.ExpandLess,
                            contentDescription = null,
                            tint = colors.muted,
                            modifier = Modifier.size(16.dp)
                        )
                    }
                }
            }

            if (loading && results.isEmpty()) {
                item {
                    Box(Modifier.fillMaxWidth().height(240.dp), contentAlignment = Alignment.Center) {
                        CyberSpinner(size = 28.dp, label = "正在加载...")
                    }
                }
            } else if (results.isEmpty()) {
                item {
                    Box(Modifier.fillMaxWidth().height(200.dp), contentAlignment = Alignment.Center) {
                        Text("暂无符合条件的影片，请调整筛选条件", color = colors.faint, fontSize = 13.sp)
                    }
                }
            } else {
                items(results.chunked(gridCols)) { row ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 12.dp)
                            .padding(bottom = 12.dp),
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        row.forEach { item ->
                            PosterCard(
                                item = item,
                                api = api,
                                onClick = { onOpenSearch(item.title) },
                                modifier = Modifier.weight(1f)
                            )
                        }
                        repeat(gridCols - row.size) { Spacer(Modifier.weight(1f)) }
                    }
                }

                item {
                    Box(
                        modifier = Modifier.fillMaxWidth().padding(vertical = 20.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        when {
                            loadingMore -> CyberSpinner(size = 22.dp, label = "正在加载更多...")
                            hasMore -> CyberSpinner(size = 18.dp, label = "上拉加载更多...")
                            else -> Text("已显示全部 ${results.size} 部影片", fontSize = 12.sp, color = colors.faint)
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun FilterRowPills(
    options: List<Pair<String, String>>,
    selected: String,
    onSelect: (String) -> Unit
) {
    val colors = LocalYxjColors.current
    if (TvSupport.isTvFlavor) {
        // TV 版：筛选项按屏宽自动换行铺满，不再单行横向滚动
        FlowRow(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalArrangement = Arrangement.spacedBy(2.dp)
        ) {
            options.forEach { (value, title) ->
                FilterPill(value, title, selected == value, colors, onSelect)
            }
        }
    } else {
        LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            items(options) { (value, title) ->
                FilterPill(value, title, selected == value, colors, onSelect)
            }
        }
    }
}

@Composable
private fun FilterPill(
    value: String,
    title: String,
    active: Boolean,
    colors: com.yingxiaoji.app.ui.theme.YxjColors,
    onSelect: (String) -> Unit
) {
    Box(
        modifier = Modifier
            .clip(CircleShape)
            .background(if (active) colors.accent.copy(alpha = 0.15f) else Color.Transparent)
            .tvFocusHighlight(shape = CircleShape, focusedScale = 1.08f, focusBorderWidth = 2.dp)
            .clickable { onSelect(value) }
            .padding(horizontal = 12.dp, vertical = 5.dp)
    ) {
        Text(
            text = title,
            fontSize = 13.sp,
            fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal,
            color = if (active) colors.accent else colors.content.copy(alpha = 0.8f)
        )
    }
}


/** TV 顶栏右侧功能按钮（图标 + 文字，方便遥控器定位） */
@Composable
private fun TvTopAction(label: String, icon: androidx.compose.ui.graphics.vector.ImageVector, onClick: () -> Unit) {
    val colors = LocalYxjColors.current
    Row(
        modifier = Modifier
            .clip(CircleShape)
            .background(colors.chip)
            .tvFocusHighlight(shape = CircleShape, focusedScale = 1.06f, focusBorderWidth = 2.dp)
            .clickable(onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp)
    ) {
        Icon(icon, contentDescription = label, tint = colors.content, modifier = Modifier.size(18.dp))
        Text(label, fontSize = 14.sp, fontWeight = FontWeight.Medium, color = colors.content)
    }
}
