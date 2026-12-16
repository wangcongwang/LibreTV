package com.yingxiaoji.app.ui.screens

import com.yingxiaoji.app.TvSupport
import com.yingxiaoji.app.ui.components.adaptiveColumns

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.*
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Tune
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.pulltorefresh.PullToRefreshState
import androidx.compose.material3.pulltorefresh.rememberPullToRefreshState
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.yingxiaoji.app.data.model.DoubanItem
import com.yingxiaoji.app.data.model.HistoryEntry
import com.yingxiaoji.app.data.model.HomeFilters
import com.yingxiaoji.app.data.network.ApiClient
import com.yingxiaoji.app.data.store.AppStore
import com.yingxiaoji.app.ui.components.*
import com.yingxiaoji.app.ui.theme.LocalYxjColors
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.delay

private val HOME_TYPES = listOf(
    "home" to "推荐",
    "movie" to "电影",
    "tv" to "剧集",
    "short" to "短剧",
    "anime" to "动漫",
    "variety" to "综艺"
)

private val TAGS_BY_TYPE = mapOf(
    "home" to listOf("热门", "最新", "豆瓣高分", "动作", "喜剧", "爱情", "悬疑", "科幻"),
    "movie" to listOf("热门", "最新", "经典", "豆瓣高分", "冷门佳片", "华语", "欧美", "韩国", "日本"),
    "tv" to listOf("热门", "美剧", "英剧", "韩剧", "日剧", "国产剧", "港剧", "纪录片"),
    "short" to listOf("热门", "逆袭", "甜宠", "古装", "都市", "悬疑", "战神", "重生"),
    "anime" to listOf("热门", "日本动画", "动画电影", "国产动画"),
    "variety" to listOf("热门", "真人秀", "脱口秀", "选秀", "访谈")
)

private val HOT_LIST_TABS = listOf(
    "douban_movie_weekly" to "电影周榜",
    "douban_tv_chinese" to "国产剧周榜",
    "douban_tv_global" to "海外剧周榜",
    "douban_show_chinese" to "国内综艺",
    "douban_show_global" to "海外综艺",
    "baidu_teleplay" to "百度热播剧"
)

/** 进程内只提示一次，避免每次返回首页都弹“继续追剧” */
private object ResumePromptOnce {
    var shown = false
}

private data class HomeFeedSnapshot(
    val carousel: List<DoubanItem>,
    val feed: List<DoubanItem>,
    val animeVariety: List<DoubanItem>,
    val bangumiDays: Map<Int, List<DoubanItem>>,
    val hotList: List<DoubanItem>
)

/** 首页列表缓存：再次进入直接复用，只有下拉刷新才重新请求。 */
private object HomeFeedCache {
    private val snapshots = mutableMapOf<String, HomeFeedSnapshot>()

    fun get(key: String): HomeFeedSnapshot? = snapshots[key]

    fun put(key: String, snapshot: HomeFeedSnapshot) {
        snapshots[key] = snapshot
    }
}

private suspend fun fetchDoubanPages(
    api: ApiClient,
    type: String,
    tag: String,
    limit: Int = 200,
    country: String = "",
    yearRange: String = "",
    genre: String = "",
    sort: String = "T"
): List<DoubanItem> = kotlinx.coroutines.coroutineScope {
    val pageCount = ((limit + 49) / 50).coerceAtLeast(1)
    val pages = (0 until pageCount).map { page ->
        async {
            runCatching {
                api.fetchDouban(type, tag, page * 50, 50, country, yearRange, genre, sort)
            }.getOrDefault(emptyList())
        }
    }.awaitAll()
    pages.flatten().distinctBy { it.id }.take(limit)
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HomeScreen(
    api: ApiClient,
    store: AppStore,
    filters: HomeFilters,
    onOpenSearch: (String) -> Unit,
    onOpenFilter: () -> Unit,
    onResumeHistory: (HistoryEntry) -> Unit,
    hasActiveCast: Boolean = false
) {
    val colors = LocalYxjColors.current
    val settings by store.settings.collectAsState()
    val history by store.history.collectAsState()
    val activeSources = store.getActiveSources()

    var activeType by remember(filters.category) {
        mutableStateOf(filters.category.ifEmpty { "home" })
    }
    var activeTag by remember { mutableStateOf("热门") }
    var hotListId by remember { mutableStateOf(HOT_LIST_TABS.first().first) }

    val cacheKey = "${settings.recommendSource}|$activeType|$activeTag|${filters.hashCode()}|${settings.serverUrl}|$hotListId"
    val cachedSnapshot = remember(cacheKey) { HomeFeedCache.get(cacheKey) }

    var carouselItems by remember(cacheKey) { mutableStateOf(cachedSnapshot?.carousel ?: emptyList()) }
    var feedItems by remember(cacheKey) { mutableStateOf(cachedSnapshot?.feed ?: emptyList()) }
    var animeVarietyItems by remember(cacheKey) { mutableStateOf(cachedSnapshot?.animeVariety ?: emptyList()) }
    var loading by remember(cacheKey) { mutableStateOf(cachedSnapshot == null) }
    var isRefreshing by remember { mutableStateOf(false) }
    var refreshNonce by remember { mutableIntStateOf(0) }
    var error by remember { mutableStateOf<String?>(null) }

    var hotExpanded by remember { mutableStateOf(true) }
    var animeExpanded by remember { mutableStateOf(true) }
    var picksExpanded by remember { mutableStateOf(true) }

    // Continue watching banner：每次启动 App 只在首页提示一次（5s 自动消失）
    var resumeBanner by remember { mutableStateOf<HistoryEntry?>(null) }
    // 退出动画期间继续持有内容，避免 resumeBanner 置空后卡片瞬间消失
    var resumeBannerCard by remember { mutableStateOf<HistoryEntry?>(null) }
    LaunchedEffect(resumeBanner) {
        resumeBanner?.let { resumeBannerCard = it }
    }
    LaunchedEffect(Unit) {
        if (ResumePromptOnce.shown) return@LaunchedEffect
        ResumePromptOnce.shown = true
        val latest = history.firstOrNull()
        if (latest != null) {
            resumeBanner = latest
            delay(5000)
            resumeBanner = null
        }
    }

    // Bangumi & Hot-List state
    var bangumiDays by remember(cacheKey) { mutableStateOf(cachedSnapshot?.bangumiDays ?: emptyMap()) }
    var bangumiWeekday by remember { mutableIntStateOf(0) }
    var hotListItems by remember(cacheKey) { mutableStateOf(cachedSnapshot?.hotList ?: emptyList()) }

    LaunchedEffect(cacheKey, refreshNonce) {
        val snapshot = HomeFeedCache.get(cacheKey)
        if (snapshot != null && refreshNonce == 0) {
            carouselItems = snapshot.carousel
            feedItems = snapshot.feed
            animeVarietyItems = snapshot.animeVariety
            bangumiDays = snapshot.bangumiDays
            hotListItems = snapshot.hotList
            loading = false
            isRefreshing = false
            error = null
            return@LaunchedEffect
        }

        if (refreshNonce > 0) isRefreshing = true else loading = true
        error = null
        var newCarousel = carouselItems
        var newFeed = feedItems
        var newAnimeVariety = animeVarietyItems
        var newBangumi = bangumiDays
        var newHotList = hotListItems
        try {
            when (settings.recommendSource) {
                "bangumi" -> {
                    val res = api.fetchBangumiCalendar()
                    newBangumi = res.days.associate { it.weekday to it.items }
                }
                "hot-list" -> {
                    newHotList = api.fetchHotList(hotListId)
                }
                else -> {
                    val yearRange = when (filters.year) {
                        "2026" -> "2026,2026"
                        "2025" -> "2025,2025"
                        "2024" -> "2024,2024"
                        "2023" -> "2023,2023"
                        "2020-2022" -> "2020,2022"
                        "2010-2019" -> "2010,2019"
                        "2000-2009" -> "1990,2009"
                        else -> "2025,2026"
                    }
                    val country = filters.country.ifEmpty {
                        if (activeType in listOf("anime", "variety")) "" else if (activeTag == "热门") "CN_HK_TW" else ""
                    }
                    val effectiveTag = filters.language.ifEmpty { activeTag }
                    if (activeType == "home") {
                        kotlinx.coroutines.coroutineScope {
                            val cMovies = async { fetchDoubanPages(api, "movie", "华语", 100, "CN_HK_TW", yearRange) }
                            val cTvs = async { fetchDoubanPages(api, "tv", "国产剧", 100, "CN_HK_TW", yearRange) }
                            val fMovies = async { fetchDoubanPages(api, "movie", effectiveTag, 100, country, yearRange, filters.genre, filters.sort) }
                            val fTvs = async { fetchDoubanPages(api, "tv", effectiveTag, 100, country, yearRange, filters.genre, filters.sort) }
                            val fAnime = async { fetchDoubanPages(api, "tv", "动画", 24, "", yearRange) }
                            val fVar = async { fetchDoubanPages(api, "tv", "综艺", 24, "", yearRange) }

                            newCarousel = interleave(cMovies.await(), cTvs.await()).take(8)
                            newFeed = interleave(fMovies.await(), fTvs.await()).take(200)
                            newAnimeVariety = interleave(fAnime.await(), fVar.await()).take(24)
                        }
                    } else if (activeType == "short") {
                        val pages = (1..5).map { page ->
                            async {
                                runCatching {
                                    api.fetchShortDrama(activeSources, effectiveTag, page, settings.yellowFilter)
                                }.getOrDefault(emptyList())
                            }
                        }.awaitAll()
                        val list = pages.flatten().distinctBy { it.title.trim().lowercase() }
                        // 即刻短剧没有封面，只进短剧列表，不占首页大图轮播。
                        newCarousel = list.filterNot { it.id.startsWith("uuuka:") }
                            .shuffled().take(6)
                        newFeed = list.take(200)
                    } else if (activeType == "anime") {
                        val doubanTag = if (effectiveTag == "热门") "动画" else effectiveTag
                        val list = fetchDoubanPages(
                            api,
                            if (effectiveTag == "动画电影") "movie" else "tv",
                            doubanTag,
                            200,
                            filters.country,
                            yearRange,
                            filters.genre,
                            filters.sort
                        )
                        newCarousel = list.shuffled().take(6)
                        newFeed = list
                    } else if (activeType == "variety") {
                        val doubanTag = if (effectiveTag == "热门") "综艺" else effectiveTag
                        val list = fetchDoubanPages(
                            api, "tv", doubanTag, 200, filters.country, yearRange, filters.genre, filters.sort
                        )
                        newCarousel = list.shuffled().take(6)
                        newFeed = list
                    } else {
                        val list = fetchDoubanPages(
                            api, activeType, effectiveTag, 200, country, yearRange, filters.genre, filters.sort
                        )
                        newCarousel = list.shuffled().take(6)
                        newFeed = list
                    }
                }
            }
        } catch (e: Exception) {
            error = e.message ?: "加载失败"
        } finally {
            carouselItems = newCarousel
            feedItems = newFeed
            animeVarietyItems = newAnimeVariety
            bangumiDays = newBangumi
            hotListItems = newHotList
            if (newFeed.isNotEmpty() || newCarousel.isNotEmpty() || newBangumi.isNotEmpty() || newHotList.isNotEmpty()) {
                HomeFeedCache.put(
                    cacheKey,
                    HomeFeedSnapshot(newCarousel, newFeed, newAnimeVariety, newBangumi, newHotList)
                )
            }
            if (refreshNonce > 0) delay(450)
            loading = false
            isRefreshing = false
        }
    }

    val pullRefreshState = rememberPullToRefreshState()

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.homeBgBrush)
    ) {
        Column(modifier = Modifier.fillMaxSize().statusBarsPadding()) {
            // 顶部导航栏：Logo + 简化搜索胶囊 + 筛选按钮（跳转新页面）
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(52.dp)
                    .padding(horizontal = 14.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                LogoMark(modifier = Modifier.size(30.dp))
                Row(
                    modifier = Modifier
                        .weight(1f)
                        .height(38.dp)
                        .clip(CircleShape)
                        .background(if (colors.isDark) Color.White.copy(alpha = 0.1f) else Color.White)
                        .border(1.dp, if (colors.isDark) Color.White.copy(alpha = 0.14f) else Color.Black.copy(alpha = 0.06f), CircleShape)
                        .clickable { onOpenSearch("") }
                        .padding(horizontal = 14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Icon(Icons.Filled.Search, contentDescription = "搜索", tint = colors.faint, modifier = Modifier.size(16.dp))
                    Text(
                        text = "搜索影视、音乐...",
                        color = colors.faint,
                        fontSize = 13.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
                Box(
                    modifier = Modifier
                        .size(36.dp)
                        .clip(CircleShape)
                        .clickable(onClick = onOpenFilter),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        Icons.Filled.Tune,
                        contentDescription = "筛选",
                        tint = if (filters.activeCount() > 0) colors.accent else colors.content,
                        modifier = Modifier.size(21.dp)
                    )
                    if (filters.activeCount() > 0) {
                        Box(
                            modifier = Modifier
                                .align(Alignment.TopEnd)
                                .padding(4.dp)
                                .size(8.dp)
                                .clip(CircleShape)
                                .background(colors.accent)
                        )
                    }
                }
            }

            if (settings.recommendSource == "bangumi") {
                val weekdays = listOf("全部", "周一", "周二", "周三", "周四", "周五", "周六", "周日")
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 14.dp, vertical = 6.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    items(weekdays.indices.toList()) { idx ->
                        val active = bangumiWeekday == idx
                        FilterChipPill(weekdays[idx], active) { bangumiWeekday = idx }
                    }
                }
                val list = if (bangumiWeekday == 0) bangumiDays.values.flatten() else bangumiDays[bangumiWeekday].orEmpty()
                DoubanGridContent(list, loading, api, onOpenSearch)
            } else if (settings.recommendSource == "hot-list") {
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 14.dp, vertical = 6.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    items(HOT_LIST_TABS) { (id, label) ->
                        FilterChipPill(label, hotListId == id) { hotListId = id }
                    }
                }
                DoubanGridContent(hotListItems, loading, api, onOpenSearch)
            } else {
                // 一级分类栏（统一胶囊 Tab）
                YxjTabChips(
                    tabs = HOME_TYPES,
                    selected = activeType,
                    onSelect = {
                        activeType = it
                        activeTag = "热门"
                        refreshNonce = 0
                    }
                )

                PullToRefreshBox(
                    isRefreshing = isRefreshing,
                    onRefresh = { refreshNonce++ },
                    state = pullRefreshState,
                    indicator = {
                        CyberPullRefreshIndicator(
                            state = pullRefreshState,
                            isRefreshing = isRefreshing,
                            modifier = Modifier.align(Alignment.TopCenter)
                        )
                    },
                    modifier = Modifier.fillMaxSize()
                ) {
                    LazyColumn(
                        modifier = Modifier.fillMaxSize(),
                        contentPadding = PaddingValues(bottom = 140.dp)
                    ) {
                        // 轮播图：TV 版隐藏，直接展示下面的海报列表
                        if (!TvSupport.isTvFlavor && carouselItems.isNotEmpty()) {
                            item {
                                CarouselBanner(carouselItems, api, onOpenSearch)
                            }
                        } else if (!TvSupport.isTvFlavor && loading) {
                            item {
                                Box(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(horizontal = 14.dp, vertical = 6.dp)
                                        .aspectRatio(1.85f)
                                        .clip(RoundedCornerShape(18.dp))
                                        .background(colors.chip)
                                )
                            }
                        }

                        // 二级标签（电影/剧集/短剧）
                        if (activeType !in listOf("home", "anime", "variety")) {
                            item {
                                val tags = TAGS_BY_TYPE[activeType].orEmpty()
                                LazyRow(
                                    contentPadding = PaddingValues(horizontal = 14.dp, vertical = 8.dp),
                                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    items(tags) { t ->
                                        val selected = activeTag == t
                                        Box(
                                            modifier = Modifier
                                                .clip(CircleShape)
                                                .background(if (selected) colors.purple else colors.surface)
                                                .clickable { activeTag = t; refreshNonce = 0 }
                                                .padding(horizontal = 14.dp, vertical = 6.dp)
                                        ) {
                                            Text(
                                                text = t,
                                                fontSize = 12.sp,
                                                fontWeight = FontWeight.Medium,
                                                color = if (selected) Color.White else colors.muted
                                            )
                                        }
                                    }
                                }
                            }
                        }

                        if (activeType == "home") {
                            if (loading && feedItems.isEmpty()) {
                                item { HomeFeedSkeleton() }
                            } else {
                                val hot = feedItems.take(100)
                                val picks = feedItems.drop(100).take(100)

                                item {
                                    FeedSectionHeader("热门推荐", hotExpanded) { hotExpanded = !hotExpanded }
                                }
                                if (hotExpanded) {
                                    items(hot.chunked(30)) { chunk ->
                                        ThreeColPosterGrid(chunk, api, onOpenSearch)
                                    }
                                } else {
                                    item { HorizontalPosterRow(hot, api, onOpenSearch) }
                                }

                                if (animeVarietyItems.isNotEmpty()) {
                                    item {
                                        Spacer(Modifier.height(14.dp))
                                        FeedSectionHeader("动漫综艺", animeExpanded) { animeExpanded = !animeExpanded }
                                    }
                                    if (animeExpanded) {
                                        items(animeVarietyItems.chunked(12)) { chunk ->
                                            TwoColLandscapeGrid(chunk, api, onOpenSearch)
                                        }
                                    } else {
                                        item { HorizontalLandscapeRow(animeVarietyItems, api, onOpenSearch) }
                                    }
                                }

                                if (picks.isNotEmpty()) {
                                    item {
                                        Spacer(Modifier.height(14.dp))
                                        FeedSectionHeader("热播精选", picksExpanded) { picksExpanded = !picksExpanded }
                                    }
                                    if (picksExpanded) {
                                        items(picks.chunked(30)) { chunk ->
                                            ThreeColPosterGrid(chunk, api, onOpenSearch)
                                        }
                                    } else {
                                        item { HorizontalPosterRow(picks, api, onOpenSearch) }
                                    }
                                }
                            }
                        } else {
                            if (loading && feedItems.isEmpty()) {
                                item { HomeGridSkeleton(rows = 3) }
                            } else if (error != null && feedItems.isEmpty()) {
                                item {
                                    Box(Modifier.fillMaxWidth().padding(32.dp), contentAlignment = Alignment.Center) {
                                        Text("加载失败：$error", color = colors.faint, fontSize = 13.sp)
                                    }
                                }
                            } else {
                                items(feedItems.chunked(30)) { chunk ->
                                    ThreeColPosterGrid(chunk, api, onOpenSearch, showRemarks = activeType == "short")
                                }
                            }
                        }
                    }
                }
            }
        }

        // “继续追剧”改为底部悬浮卡片：压在底部导航上方，有投屏悬浮球时自动再抬高
        AnimatedVisibility(
            visible = resumeBanner != null,
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .navigationBarsPadding()
                .padding(
                    start = 12.dp,
                    end = 12.dp,
                    bottom = if (hasActiveCast) 146.dp else 76.dp
                ),
            enter = slideInVertically(animationSpec = tween(260)) { it } + fadeIn(tween(180)),
            exit = slideOutVertically(animationSpec = tween(200)) { it } + fadeOut(tween(140))
        ) {
            resumeBannerCard?.let { banner ->
                ResumeBannerCard(
                    banner = banner,
                    api = api,
                    onOpen = {
                        resumeBanner = null
                        onResumeHistory(banner)
                    },
                    onClose = { resumeBanner = null }
                )
            }
        }
    }
}

@Composable
private fun ResumeBannerCard(
    banner: HistoryEntry,
    api: com.yingxiaoji.app.data.network.ApiClient,
    onOpen: () -> Unit,
    onClose: () -> Unit
) {
    val colors = LocalYxjColors.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(colors.surface)
            .border(1.dp, colors.accent.copy(alpha = 0.4f), RoundedCornerShape(16.dp))
            .clickable(onClick = onOpen)
            .padding(10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Box(
            modifier = Modifier
                .size(width = 36.dp, height = 48.dp)
                .clip(RoundedCornerShape(8.dp))
                .background(colors.chip)
        ) {
            SmartImage(banner.pic, api, banner.title, Modifier.fillMaxSize(), fallbackText = banner.title)
        }
        Column(modifier = Modifier.weight(1f)) {
            Text("继续追剧：${banner.title}", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = colors.content, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(
                "上次看到 " + episodeLabelOf(episodeUnitOf(banner.typeName, banner.title, banner.isShortDrama, banner.totalEpisodes), banner.episodeIndex, banner.episodeName) + if (banner.playbackPosition > 3) " · ${formatDurationSec(banner.playbackPosition)}" else "",
                fontSize = 11.sp,
                color = colors.muted
            )
        }
        Box(
            modifier = Modifier
                .clip(CircleShape)
                .background(colors.accent)
                .padding(horizontal = 10.dp, vertical = 6.dp)
        ) {
            Text("继续观看", color = colors.onAccent, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
        }
        IconButton(onClick = onClose, modifier = Modifier.size(28.dp)) {
            Icon(Icons.Filled.Close, contentDescription = "关闭", tint = colors.faint, modifier = Modifier.size(16.dp))
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CyberPullRefreshIndicator(
    state: PullToRefreshState,
    isRefreshing: Boolean,
    modifier: Modifier = Modifier
) {
    val colors = LocalYxjColors.current
    val progress = state.distanceFraction.coerceIn(0f, 1.5f)
    if (progress <= 0.02f && !isRefreshing) return

    val infiniteTransition = rememberInfiniteTransition(label = "cyberRefresh")
    val spin by infiniteTransition.animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(tween(900, easing = LinearEasing)),
        label = "spin"
    )
    val pulse by infiniteTransition.animateFloat(
        initialValue = 0.85f,
        targetValue = 1.15f,
        animationSpec = infiniteRepeatable(tween(600, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "pulse"
    )

    val visibleAlpha = if (isRefreshing) 1f else (progress * 1.4f).coerceIn(0f, 1f)
    val offsetY = if (isRefreshing) 12.dp else (progress * 44f).coerceAtMost(54f).dp

    Row(
        modifier = modifier
            .padding(top = offsetY)
            .alpha(visibleAlpha)
            .clip(CircleShape)
            .background(if (colors.isDark) Color(0xFF141C2B).copy(alpha = 0.94f) else Color.White.copy(alpha = 0.96f))
            .border(
                1.dp,
                Brush.horizontalGradient(listOf(Color(0xFF00B8E6), Color(0xFF8B6BFF), Color(0xFFFF6BA8))),
                CircleShape
            )
            .padding(horizontal = 14.dp, vertical = 7.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Box(
            modifier = Modifier.size(22.dp),
            contentAlignment = Alignment.Center
        ) {
            val angle = if (isRefreshing) spin else progress * 240f
            Canvas(
                modifier = Modifier
                    .fillMaxSize()
                    .rotate(angle)
            ) {
                drawArc(
                    brush = Brush.sweepGradient(
                        listOf(Color(0xFF00B8E6), Color(0xFF8B6BFF), Color(0xFFFF6BA8), Color(0xFF00B8E6))
                    ),
                    startAngle = 0f,
                    sweepAngle = if (isRefreshing) 290f else (progress * 270f).coerceIn(40f, 320f),
                    useCenter = false,
                    style = Stroke(width = 3.dp.toPx(), cap = StrokeCap.Round)
                )
            }
            Box(
                modifier = Modifier
                    .size(7.dp)
                    .scale(if (isRefreshing) pulse else 1f)
                    .clip(CircleShape)
                    .background(colors.purplePinkBrush)
            )
        }
        Text(
            text = when {
                isRefreshing -> "正在加载精彩内容..."
                progress >= 1.0f -> "松手立即刷新"
                else -> "下拉刷新片库"
            },
            fontSize = 11.5.sp,
            fontWeight = FontWeight.SemiBold,
            color = colors.content
        )
    }
}

@Composable
private fun CarouselBanner(
    items: List<DoubanItem>,
    api: ApiClient,
    onPick: (String) -> Unit
) {
    val pagerState = rememberPagerState(pageCount = { items.size })
    LaunchedEffect(items.size) {
        if (items.size > 1) {
            while (true) {
                delay(4500)
                val next = (pagerState.currentPage + 1) % items.size
                pagerState.animateScrollToPage(next)
            }
        }
    }

    Box(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 8.dp)
    ) {
        HorizontalPager(
            state = pagerState,
            contentPadding = PaddingValues(horizontal = 14.dp),
            pageSpacing = 10.dp
        ) { page ->
            val item = items[page]
            val hiRes = item.cover.replace(
                Regex("/view/photo/(?:s_ratio_poster|m_ratio_poster|s|m)/public/", RegexOption.IGNORE_CASE),
                "/view/photo/l/public/"
            )
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .aspectRatio(1.85f)
                    .clip(RoundedCornerShape(18.dp))
                    .background(Color(0xFF0F172A))
                    .clickable { onPick(item.title) }
            ) {
                SmartImage(
                    url = hiRes,
                    api = api,
                    contentDescription = item.title,
                    modifier = Modifier.fillMaxSize(),
                    fallbackText = item.title
                )
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(
                            Brush.horizontalGradient(
                                0.0f to Color.Black.copy(alpha = 0.78f),
                                0.52f to Color.Black.copy(alpha = 0.30f),
                                1.0f to Color.Transparent
                            )
                        )
                )
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(
                            Brush.verticalGradient(
                                0.45f to Color.Transparent,
                                1.0f to Color.Black.copy(alpha = 0.85f)
                            )
                        )
                )
                Column(
                    modifier = Modifier
                        .align(Alignment.BottomStart)
                        .padding(start = 16.dp, bottom = 16.dp, end = 80.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Text(
                            text = item.title,
                            color = Color.White,
                            fontSize = 19.sp,
                            fontWeight = FontWeight.Bold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f, fill = false)
                        )
                        if (!item.rating.isNullOrBlank() && item.rating != "0") {
                            Text(
                                text = "★ ${item.rating}",
                                color = Color(0xFFFFC94D),
                                fontSize = 13.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                        }
                    }
                }
            }
        }

        if (items.size > 1) {
            Row(
                modifier = Modifier
                    .align(Alignment.BottomEnd)
                    .padding(end = 26.dp, bottom = 14.dp),
                horizontalArrangement = Arrangement.spacedBy(5.dp)
            ) {
                items.take(8).forEachIndexed { i, _ ->
                    val active = i == pagerState.currentPage % 8
                    Box(
                        modifier = Modifier
                            .height(6.dp)
                            .width(if (active) 16.dp else 6.dp)
                            .clip(CircleShape)
                            .background(if (active) Color(0xFF5B6CF9) else Color.White.copy(alpha = 0.45f))
                    )
                }
            }
        }
    }
}

@Composable
private fun HomeSkeletonBox(modifier: Modifier) {
    val colors = LocalYxjColors.current
    val transition = rememberInfiniteTransition(label = "homeSkeleton")
    val pulse by transition.animateFloat(
        initialValue = 0.45f,
        targetValue = 0.95f,
        animationSpec = infiniteRepeatable(
            animation = tween(700),
            repeatMode = RepeatMode.Reverse
        ),
        label = "homeSkeletonAlpha"
    )
    Box(modifier.alpha(pulse).background(colors.chip))
}

@Composable
private fun HomeGridSkeleton(rows: Int = 3) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 14.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        repeat(rows) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                repeat(3) {
                    Column(
                        modifier = Modifier.weight(1f),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        HomeSkeletonBox(
                            Modifier
                                .fillMaxWidth()
                                .aspectRatio(0.68f)
                                .clip(RoundedCornerShape(10.dp))
                        )
                        HomeSkeletonBox(
                            Modifier
                                .fillMaxWidth(0.82f)
                                .height(12.dp)
                                .clip(RoundedCornerShape(4.dp))
                        )
                        HomeSkeletonBox(
                            Modifier
                                .fillMaxWidth(0.45f)
                                .height(9.dp)
                                .clip(RoundedCornerShape(4.dp))
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun HomeFeedSkeleton() {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 14.dp, vertical = 4.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            HomeSkeletonBox(
                Modifier
                    .width(88.dp)
                    .height(18.dp)
                    .clip(RoundedCornerShape(5.dp))
            )
            HomeSkeletonBox(
                Modifier
                    .width(52.dp)
                    .height(12.dp)
                    .clip(RoundedCornerShape(4.dp))
            )
        }
        HomeGridSkeleton(rows = 2)
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 14.dp, vertical = 4.dp)
        ) {
            HomeSkeletonBox(
                Modifier
                    .width(88.dp)
                    .height(18.dp)
                    .clip(RoundedCornerShape(5.dp))
            )
        }
        HomeGridSkeleton(rows = 1)
    }
}

@Composable
private fun FeedSectionHeader(title: String, expanded: Boolean, onToggle: () -> Unit) {
    val colors = LocalYxjColors.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 14.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(title, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = colors.content)
        Text(
            text = if (expanded) "收起" else "查看更多 >",
            fontSize = 12.sp,
            color = colors.faint,
            modifier = Modifier.clickable(onClick = onToggle).padding(4.dp)
        )
    }
}

@Composable
private fun HorizontalPosterRow(
    items: List<DoubanItem>,
    api: ApiClient,
    onPick: (String) -> Unit
) {
    LazyRow(
        contentPadding = PaddingValues(horizontal = 14.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        items(items) { item ->
            PosterCard(
                item = item,
                api = api,
                onClick = { onPick(item.title) },
                modifier = Modifier.width(108.dp)
            )
        }
    }
}

@Composable
private fun HorizontalLandscapeRow(
    items: List<DoubanItem>,
    api: ApiClient,
    onPick: (String) -> Unit
) {
    LazyRow(
        contentPadding = PaddingValues(horizontal = 14.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        items(items) { item ->
            LandscapeCard(
                item = item,
                api = api,
                onClick = { onPick(item.title) },
                modifier = Modifier.width(164.dp)
            )
        }
    }
}

@Composable
private fun ThreeColPosterGrid(
    items: List<DoubanItem>,
    api: ApiClient,
    onPick: (String) -> Unit,
    showRemarks: Boolean = false
) {
    val cols = adaptiveColumns(phoneCols = 3, minWidth = 128.dp)
    Column(
        modifier = Modifier.padding(horizontal = 14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        items.chunked(cols).forEach { row ->
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                row.forEach { item ->
                    PosterCard(
                        item = item,
                        api = api,
                        onClick = { onPick(item.title) },
                        modifier = Modifier.weight(1f),
                        showRemarks = showRemarks
                    )
                }
                repeat(cols - row.size) {
                    Spacer(Modifier.weight(1f))
                }
            }
        }
    }
}

@Composable
private fun TwoColLandscapeGrid(
    items: List<DoubanItem>,
    api: ApiClient,
    onPick: (String) -> Unit
) {
    val cols = adaptiveColumns(phoneCols = 2, minWidth = 220.dp)
    Column(
        modifier = Modifier.padding(horizontal = 14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        items.chunked(cols).forEach { row ->
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                row.forEach { item ->
                    LandscapeCard(item, api, onClick = { onPick(item.title) }, modifier = Modifier.weight(1f))
                }
                repeat(cols - row.size) { Spacer(Modifier.weight(1f)) }
            }
        }
    }
}

@Composable
private fun DoubanGridContent(
    items: List<DoubanItem>,
    loading: Boolean,
    api: ApiClient,
    onPick: (String) -> Unit
) {
    val colors = LocalYxjColors.current
    if (loading && items.isEmpty()) {
        HomeGridSkeleton(rows = 3)
    } else {
        LazyColumn(contentPadding = PaddingValues(bottom = 140.dp, top = 8.dp)) {
            item { ThreeColPosterGrid(items, api, onPick) }
        }
    }
}

@Composable
private fun FilterChipPill(label: String, active: Boolean, onClick: () -> Unit) {
    val colors = LocalYxjColors.current
    Box(
        modifier = Modifier
            .clip(CircleShape)
            .background(if (active) colors.accent else colors.chip)
            .clickable(onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 6.dp)
    ) {
        Text(label, fontSize = 12.sp, color = if (active) colors.onAccent else colors.muted)
    }
}

private fun interleave(a: List<DoubanItem>, b: List<DoubanItem>): List<DoubanItem> {
    val seen = HashSet<String>()
    val out = mutableListOf<DoubanItem>()
    val max = maxOf(a.size, b.size)
    for (i in 0 until max) {
        if (i < a.size && seen.add(a[i].id)) out.add(a[i])
        if (i < b.size && seen.add(b[i].id)) out.add(b[i])
    }
    return out
}
