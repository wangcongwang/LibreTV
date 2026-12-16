package com.yingxiaoji.app.ui.screens

import android.content.Intent
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.*
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.TrendingUp
import androidx.compose.material.icons.filled.*
import androidx.compose.material.icons.outlined.FavoriteBorder
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.yingxiaoji.app.data.catalog.MusicCatalog
import com.yingxiaoji.app.data.download.NativeDownloadManager
import com.yingxiaoji.app.data.model.MusicPlaylist
import com.yingxiaoji.app.data.model.Track
import com.yingxiaoji.app.data.model.UserPlaylist
import com.yingxiaoji.app.data.network.ApiClient
import com.yingxiaoji.app.data.store.AppStore
import com.yingxiaoji.app.musicfree.MusicFreePluginEngine
import com.yingxiaoji.app.R
import com.yingxiaoji.app.player.AudioPlayerManager
import com.yingxiaoji.app.ui.components.GradientPillButton
import com.yingxiaoji.app.ui.components.ShimmerBox
import com.yingxiaoji.app.ui.components.SoftPillButton
import com.yingxiaoji.app.ui.components.SmartImage
import com.yingxiaoji.app.ui.components.YxjTabChips
import com.yingxiaoji.app.ui.components.formatDurationSec
import com.yingxiaoji.app.ui.theme.LocalYxjColors
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.PI
import kotlin.math.sin

private val MUSIC_HOT_KEYWORDS = listOf(
    "起风了", "晴天", "孤勇者", "周杰伦", "陈奕迅", "深夜", "影视原声"
)

private object MusicExtraTracksCache {
    var tracks: List<Track>? = null
}

private val MUSIC_TABS = listOf(
    "recommend" to "推荐",
    "playlist" to "歌单",
    "rank" to "排行榜",
    "artist" to "歌手",
    "category" to "分类"
)

/** 列表只展示“确实有音源”的歌：直链、可用插件、或可解析的公开音源。 */
private fun Track.hasUsableSource(enabledMusicFreeNames: Set<String>): Boolean {
    if (!previewUrl.isNullOrBlank()) return true
    if (name.isBlank()) return false
    val src = source.trim()
    if (src.isBlank()) return false
    // Apple Music 没有试听直链时，剩下的 itunes id 取不到流
    if (src.equals("itunes", ignoreCase = true)) return false
    if (src.startsWith("mf:", ignoreCase = true)) {
        return src.substring(3).trim().lowercase() in enabledMusicFreeNames
    }
    // 直连模式下 GoMusic 后端不可用
    if (src.startsWith("go:", ignoreCase = true)) return false
    return true
}

private fun Track.isInUnavailable(unavailable: Set<String>): Boolean =
    favoriteKey().lowercase() in unavailable

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun MusicScreen(
    api: ApiClient,
    store: AppStore,
    audioManager: AudioPlayerManager,
    downloadManager: NativeDownloadManager,
    musicFreeEngine: MusicFreePluginEngine
) {
    val colors = LocalYxjColors.current
    val playerState by audioManager.state.collectAsState()
    val favorites by store.favoriteTracks.collectAsState()
    val userPlaylists by store.userPlaylists.collectAsState()
    val musicHistory by store.musicSearchHistory.collectAsState()
    val musicFreePlugins by store.musicFreePlugins.collectAsState()
    val enabledMusicFreeNames = remember(musicFreePlugins) {
        musicFreePlugins.filter { it.enabled }.map { it.name.trim().lowercase() }.toSet()
    }
    val unavailableTrackKeys by audioManager.unavailableTrackKeys.collectAsState()

    var activeTab by remember { mutableStateOf("recommend") }
    var query by remember { mutableStateOf("") }
    var remoteTracks by remember { mutableStateOf<List<Track>>(emptyList()) }
    // Apple Music 30 秒试听项单独暂存，排在完整音源结果后面，避免用户点到试听
    var trialTracks by remember { mutableStateOf<List<Track>>(emptyList()) }
    var remoteLoading by remember { mutableStateOf(false) }
    var visibleSearchCount by remember { mutableIntStateOf(20) }
    var musicSearchGeneration by remember { mutableIntStateOf(0) }
    val searchListState = rememberLazyListState()
    var searchFocused by remember { mutableStateOf(false) }
    val keyboard = LocalSoftwareKeyboardController.current
    val focusManager = LocalFocusManager.current
    fun closeMusicSearch() {
        query = ""
        searchFocused = false
        keyboard?.hide()
        focusManager.clearFocus()
    }
    val musicSearchActive = searchFocused || query.isNotBlank()
    BackHandler(enabled = searchFocused || query.isNotBlank()) {
        closeMusicSearch()
    }

    var activeCategory by remember { mutableStateOf(MusicCatalog.MUSIC_CATEGORIES.first().id) }
    var rankSegment by remember { mutableStateOf(0) } // 0: 官方榜, 1: 特色榜, 2: 全球榜
    var actionTrack by remember { mutableStateOf<Track?>(null) }
    var extraMultiSourceTracks by remember {
        mutableStateOf(MusicExtraTracksCache.tracks ?: emptyList())
    }

    // 后台同步 MusicFree 插件订阅并从多个音源获取更多歌曲用于展示；进程内只拉一次
    LaunchedEffect(Unit) {
        launch { runCatching { musicFreeEngine.syncSubscriptions(force = false) } }
        if (MusicExtraTracksCache.tracks != null) return@LaunchedEffect
        val queries = listOf(
            "netease" to "热门",
            "joox" to "流行",
            "bilibili" to "热歌"
        )
        val fetched = coroutineScope {
            val domestic = queries.map { (src, kw) ->
                async { runCatching { api.searchMusic(kw, src, 50) }.getOrDefault(emptyList()) }
            }
            val enhanced = async { runCatching { api.searchNeteaseEnhanced("热门", 50) }.getOrDefault(emptyList()) }
            val goMusic = async { runCatching { api.searchGoMusic("热门", 50) }.getOrDefault(emptyList()) }
            val mf = async { runCatching { musicFreeEngine.search("热门", 1, 3) }.getOrDefault(emptyList()) }
            domestic.awaitAll().flatten() + enhanced.await() + goMusic.await() + mf.await()
        }
        val seen = MusicCatalog.TRACKS.map { "${it.name}__${it.artist}".lowercase() }.toHashSet()
        val extra = fetched.filter { t ->
            t.name.isNotBlank() && seen.add("${t.name}__${t.artist}".lowercase())
        }.take(200)
        MusicExtraTracksCache.tracks = extra
        extraMultiSourceTracks = extra
    }

    val allDisplayTracks = remember(extraMultiSourceTracks, enabledMusicFreeNames, unavailableTrackKeys) {
        (MusicCatalog.TRACKS + extraMultiSourceTracks).filter {
            it.hasUsableSource(enabledMusicFreeNames) && !it.isInUnavailable(unavailableTrackKeys)
        }
    }
    val recommendationPool = remember(enabledMusicFreeNames, unavailableTrackKeys) {
        MusicCatalog.RECOMMEND_POOL.filter {
            it.hasUsableSource(enabledMusicFreeNames) && !it.isInUnavailable(unavailableTrackKeys)
        }
    }

    LaunchedEffect(query) {
        val kw = query.trim()
        if (kw.isEmpty()) {
            musicSearchGeneration++
            remoteTracks = emptyList()
            remoteLoading = false
            visibleSearchCount = 20
            return@LaunchedEffect
        }
        val generation = ++musicSearchGeneration
        // 输入后立即进入搜索态；本地命中也会先显示，不被远程请求挡住。
        remoteLoading = true
        remoteTracks = emptyList()
        trialTracks = emptyList()
        visibleSearchCount = 20
        searchListState.scrollToItem(0)
        delay(220)
        coroutineScope {
            // 每个音源最多等 5 秒；哪个源先回来就先追加哪一批，先出一屏。
            val jobs = listOf(
                async {
                    withTimeoutOrNull(5_000L) {
                        runCatching { api.searchMusic(kw, "netease", 25) }.getOrDefault(emptyList())
                    } ?: emptyList()
                },
                async {
                    withTimeoutOrNull(5_000L) {
                        runCatching { api.searchMusic(kw, "joox", 25) }.getOrDefault(emptyList())
                    } ?: emptyList()
                },
                async {
                    withTimeoutOrNull(5_000L) {
                        runCatching { api.searchMusic(kw, "bilibili", 25) }.getOrDefault(emptyList())
                    } ?: emptyList()
                },
                async {
                    withTimeoutOrNull(5_000L) {
                        runCatching { api.searchAppleMusic(kw, 25) }.getOrDefault(emptyList())
                    } ?: emptyList()
                },
                async {
                    withTimeoutOrNull(5_000L) {
                        runCatching { api.searchNeteaseEnhanced(kw, 25) }.getOrDefault(emptyList())
                    } ?: emptyList()
                },
                async {
                    withTimeoutOrNull(5_000L) {
                        runCatching { api.searchGoMusic(kw, 25) }.getOrDefault(emptyList())
                    } ?: emptyList()
                },
                async {
                    withTimeoutOrNull(5_000L) {
                        runCatching { musicFreeEngine.search(kw, 1, 6) }.getOrDefault(emptyList())
                    } ?: emptyList()
                }
            )
            val seenRemote = HashSet<String>()
            jobs.forEach { job ->
                launch {
                    val list = job.await()
                    if (generation != musicSearchGeneration) return@launch
                    val fresh = list.filter { t ->
                        t.name.isNotBlank() && seenRemote.add("${t.name}__${t.artist}".lowercase())
                    }
                    if (fresh.isNotEmpty()) {
                        val (full, trial) = fresh.partition { it.source != "itunes" && !it.preview }
                        if (full.isNotEmpty()) remoteTracks = remoteTracks + full
                        if (trial.isNotEmpty()) trialTracks = trialTracks + trial
                        // 不等所有源：先到的结果立即追加显示，骨架只由 UI 在“无结果”时显示。
                    }
                }
            }
        }
        if (generation == musicSearchGeneration) {
            if (trialTracks.isNotEmpty()) remoteTracks = remoteTracks + trialTracks
            remoteLoading = false
        }
    }

    val localTracks = remember(query) {
        val kw = query.trim().lowercase()
        if (kw.isEmpty()) emptyList()
        else MusicCatalog.TRACKS.filter {
            it.name.lowercase().contains(kw) || it.artist.lowercase().contains(kw) || it.album.lowercase().contains(kw)
        }.take(30)
    }

    val mergedSearchTracks = remember(localTracks, remoteTracks, enabledMusicFreeNames) {
        val seen = localTracks.map { "${it.name}__${it.artist}".lowercase() }.toHashSet()
        (localTracks + remoteTracks.filter { seen.add("${it.name}__${it.artist}".lowercase()) })
            .filter { it.hasUsableSource(enabledMusicFreeNames) }
    }
    val visibleSearchTracks = remember(mergedSearchTracks, visibleSearchCount) {
        mergedSearchTracks.take(visibleSearchCount)
    }
    val searchNearBottom by remember {
        derivedStateOf {
            val info = searchListState.layoutInfo
            val last = info.visibleItemsInfo.lastOrNull()?.index ?: -1
            last >= 0 && last >= info.totalItemsCount - 3
        }
    }
    LaunchedEffect(searchNearBottom, visibleSearchCount, mergedSearchTracks.size) {
        if (searchNearBottom && visibleSearchCount < mergedSearchTracks.size) {
            visibleSearchCount = minOf(visibleSearchCount + 20, mergedSearchTracks.size)
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.musicBgBrush)
            .statusBarsPadding()
    ) {
        // 顶部栏：听歌 + 胶囊搜索框（音频源管理已移到设置）
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 14.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                if (musicSearchActive) {
                    IconButton(
                        onClick = { closeMusicSearch() },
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
                    Text("听歌", fontSize = 21.sp, fontWeight = FontWeight.Bold, color = colors.content)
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
                            Text("搜索歌曲、歌单、歌手...", color = colors.faint, fontSize = 12.5.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                        BasicTextField(
                            value = query,
                            onValueChange = { query = it },
                            singleLine = true,
                            textStyle = TextStyle(color = colors.content, fontSize = 13.sp),
                            cursorBrush = SolidColor(colors.purple),
                            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                            keyboardActions = KeyboardActions(onSearch = {
                                if (query.isNotBlank()) store.addMusicSearch(query)
                            }),
                            modifier = Modifier.fillMaxWidth().onFocusChanged { searchFocused = it.isFocused }
                        )
                    }
                    if (query.isNotEmpty()) {
                        Icon(
                            Icons.Filled.Close,
                            contentDescription = "清空",
                            tint = colors.faint,
                            modifier = Modifier.size(16.dp).clickable { closeMusicSearch() }
                        )
                    }
                }
                if (musicSearchActive) {
                    GradientPillButton(
                        text = "搜索",
                        onClick = {
                            if (query.isNotBlank()) store.addMusicSearch(query)
                            keyboard?.hide()
                            focusManager.clearFocus()
                        },
                        enabled = query.isNotBlank(),
                        fontSize = 13.sp,
                        contentPadding = PaddingValues(horizontal = 13.dp, vertical = 6.dp)
                    )
                }
            }

            if (query.isBlank() && !searchFocused) {
                YxjTabChips(
                    tabs = MUSIC_TABS,
                    selected = activeTab,
                    onSelect = { activeTab = it },
                    contentPadding = PaddingValues(0.dp)
                )
            }
        }

        if (query.isNotBlank()) {
            LazyColumn(
                state = searchListState,
                modifier = Modifier.fillMaxSize().padding(horizontal = 14.dp),
                contentPadding = PaddingValues(bottom = 160.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                item {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        if (remoteLoading) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                CircularProgressIndicator(
                                    modifier = Modifier.size(15.dp),
                                    strokeWidth = 2.dp,
                                    color = colors.purple
                                )
                                Text("正在补充更多音源...", fontSize = 12.sp, color = colors.muted)
                            }
                        } else {
                            Spacer(Modifier.width(1.dp))
                        }
                        if (mergedSearchTracks.size > 1) {
                            Box(
                                modifier = Modifier
                                    .clip(CircleShape)
                                    .background(colors.purplePinkBrush)
                                    .clickable { audioManager.play(mergedSearchTracks.first(), mergedSearchTracks) }
                                    .padding(horizontal = 12.dp, vertical = 5.dp)
                            ) {
                                Text("播放全部", color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Medium)
                            }
                        }
                    }
                }
                if (remoteLoading && mergedSearchTracks.isEmpty()) {
                    // 只有一条结果都没有时才铺骨架；本地或首批远程结果一到就立即展示。
                    items(8) { MusicSearchSkeletonRow() }
                } else if (mergedSearchTracks.isEmpty()) {
                    item {
                        Box(
                            modifier = Modifier.fillMaxWidth().padding(vertical = 48.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(
                                "未找到「${query.trim()}」相关歌曲，换个关键词试试",
                                fontSize = 13.sp,
                                color = colors.faint
                            )
                        }
                    }
                } else {
                    itemsIndexed(visibleSearchTracks) { idx, t ->
                        val isFav = favorites.any { it.favoriteKey() == t.favoriteKey() }
                        val isCur = playerState.current?.uniqueKey() == t.uniqueKey()
                        TrackRowItem(
                            index = idx + 1,
                            track = t,
                            active = isCur,
                            playing = playerState.playing,
                            favorite = isFav,
                            api = api,
                            inlineActions = false,
                            onPlay = { if (isCur) audioManager.toggle() else audioManager.play(t, mergedSearchTracks) },
                            onToggleFavorite = { store.toggleFavorite(t) },
                            onDownload = { downloadManager.enqueueTrack(t) },
                            onMore = { actionTrack = t }
                        )
                    }
                    if (visibleSearchCount < mergedSearchTracks.size) {
                        item {
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(vertical = 16.dp),
                                horizontalArrangement = Arrangement.Center,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                CircularProgressIndicator(
                                    modifier = Modifier.size(14.dp),
                                    strokeWidth = 2.dp,
                                    color = colors.purple
                                )
                                Spacer(Modifier.width(8.dp))
                                Text("上拉加载更多", fontSize = 12.sp, color = colors.faint)
                            }
                        }
                    }
                }
            }
        } else if (searchFocused) {
            LazyColumn(
                modifier = Modifier.fillMaxSize().padding(horizontal = 14.dp),
                contentPadding = PaddingValues(bottom = 160.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp)
            ) {
                if (musicHistory.isNotEmpty()) {
                    item {
                        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Text("搜索历史", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = colors.content)
                                Text(
                                    "清空",
                                    fontSize = 12.sp,
                                    color = colors.faint,
                                    modifier = Modifier.clickable { store.clearMusicSearch() }
                                )
                            }
                            FlowRow(
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                musicHistory.forEach { term ->
                                    Box(
                                        modifier = Modifier
                                            .clip(CircleShape)
                                            .background(colors.surface)
                                            .border(1.dp, colors.line, CircleShape)
                                            .clickable {
                                                query = term
                                                store.addMusicSearch(term)
                                            }
                                            .padding(horizontal = 14.dp, vertical = 7.dp)
                                    ) {
                                        Text(term, fontSize = 12.5.sp, color = colors.content)
                                    }
                                }
                            }
                        }
                    }
                }
                item {
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("热门搜索", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = colors.content)
                        FlowRow(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            MUSIC_HOT_KEYWORDS.forEachIndexed { idx, kw ->
                                val numberColor = when (idx) {
                                    0 -> Color(0xFFF43F5E)
                                    1 -> Color(0xFFF97316)
                                    2 -> Color(0xFFEC4899)
                                    else -> Color(0xFF8B5CF6)
                                }
                                Row(
                                    modifier = Modifier
                                        .clip(CircleShape)
                                        .background(colors.surface)
                                        .border(1.dp, colors.line, CircleShape)
                                        .clickable {
                                            query = kw
                                            store.addMusicSearch(kw)
                                        }
                                        .padding(horizontal = 12.dp, vertical = 7.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    Text("${idx + 1}", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = numberColor)
                                    Text(kw, fontSize = 12.5.sp, color = colors.content)
                                }
                            }
                        }
                    }
                }
            }
        } else {
            key(activeTab) {
            when (activeTab) {
                "recommend" -> {
                    val waveTrans = rememberInfiniteTransition(label = "recBannerWave")
                    val waveShift by waveTrans.animateFloat(
                        initialValue = 0f,
                        targetValue = (2f * PI).toFloat(),
                        animationSpec = infiniteRepeatable(tween(3400, easing = LinearEasing)),
                        label = "recWaveShift"
                    )
                    LazyColumn(
                        modifier = Modifier.fillMaxSize(),
                        contentPadding = PaddingValues(start = 14.dp, end = 14.dp, bottom = 160.dp),
                        verticalArrangement = Arrangement.spacedBy(18.dp)
                    ) {
                        // 音乐特辑卡片（右侧动态霓虹波形）
                        item {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(188.dp)
                                    .clip(RoundedCornerShape(22.dp))
                                    .background(
                                        Brush.linearGradient(
                                            listOf(Color(0xFF151934), Color(0xFF231D46), Color(0xFF341F52))
                                        )
                                    )
                            ) {
                                Canvas(modifier = Modifier.fillMaxSize()) {
                                    val cy = size.height * 0.56f
                                    val startX = size.width * 0.42f
                                    val colorsWave = listOf(Color(0xFF38BDF8), Color(0xFFA855F7), Color(0xFFEC4899))
                                    colorsWave.forEachIndexed { wIdx, wColor ->
                                        val path = Path()
                                        val steps = 36
                                        for (s in 0..steps) {
                                            val frac = s / steps.toFloat()
                                            val x = startX + (size.width - startX) * frac
                                            val env = sin(frac * PI).toFloat()
                                            val y = cy + sin(frac * 8f + waveShift + wIdx * 1.1f) * 26.dp.toPx() * env
                                            if (s == 0) path.moveTo(x, y) else path.lineTo(x, y)
                                        }
                                        drawPath(path, color = wColor.copy(alpha = 0.65f), style = Stroke(width = 2.dp.toPx(), cap = StrokeCap.Round))
                                    }
                                }
                                Column(
                                    modifier = Modifier
                                        .fillMaxSize()
                                        .padding(18.dp)
                                ) {
                                    Column(verticalArrangement = Arrangement.spacedBy(7.dp)) {
                                        Row(
                                            modifier = Modifier
                                                .clip(CircleShape)
                                                .background(Color.White.copy(alpha = 0.12f))
                                                .border(1.dp, Color.White.copy(alpha = 0.2f), CircleShape)
                                                .padding(horizontal = 12.dp, vertical = 5.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(5.dp)
                                        ) {
                                            Icon(Icons.Filled.Star, contentDescription = null, tint = Color(0xFFC4B5FD), modifier = Modifier.size(13.dp))
                                            Text("今日特别推荐", color = Color.White.copy(alpha = 0.92f), fontSize = 11.sp, fontWeight = FontWeight.Medium)
                                        }
                                        Text("音乐特辑 · 发现好声音", fontSize = 21.sp, fontWeight = FontWeight.Bold, color = Color.White)
                                        Text("根据你的状态，推荐适合此时的旋律", fontSize = 12.5.sp, color = Color.White.copy(alpha = 0.72f))
                                    }
                                    Spacer(Modifier.height(12.dp))
                                    Spacer(Modifier.weight(1f))
                                    GradientPillButton(
                                        text = "播放推荐",
                                        onClick = {
                                            val pool = recommendationPool.ifEmpty { allDisplayTracks }
                                            pool.firstOrNull()?.let {
                                                audioManager.play(it, pool)
                                            }
                                        },
                                        fontSize = 13.sp,
                                        leadingIcon = {
                                            Icon(Icons.Filled.PlayArrow, contentDescription = null, tint = Color.White, modifier = Modifier.size(16.dp))
                                        },
                                        contentPadding = PaddingValues(horizontal = 18.dp, vertical = 8.dp)
                                    )
                                }
                            }
                        }

                        // 三个全彩渐变快捷入口（右下角带斜放小封面）
                        item {
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                val grads = listOf(
                                    listOf(Color(0xFFFF6B6B), Color(0xFFE64962)),
                                    listOf(Color(0xFF56B4F9), Color(0xFF3A82F6)),
                                    listOf(Color(0xFF6366F1), Color(0xFF394BB8))
                                )
                                MusicCatalog.HOME_TILES.forEachIndexed { idx, tile ->
                                    val tilePl = MusicCatalog.playlistById(tile.playlistId)
                                    val tileCov = tilePl?.tracks?.firstNotNullOfOrNull { MusicCatalog.trackCoverUrl(it) }
                                    Box(
                                        modifier = Modifier
                                            .weight(1f)
                                            .height(108.dp)
                                            .clip(RoundedCornerShape(20.dp))
                                            .background(Brush.linearGradient(grads[idx]))
                                            .clickable { audioManager.openPlaylist(tile.playlistId) }
                                    ) {
                                        Column(modifier = Modifier.padding(13.dp)) {
                                            Text(tile.name, color = Color.White, fontSize = 15.5.sp, fontWeight = FontWeight.Bold, maxLines = 1)
                                            Spacer(Modifier.height(3.dp))
                                            Text(tile.hint, color = Color.White.copy(alpha = 0.88f), fontSize = 11.sp, maxLines = 1)
                                        }
                                        Box(
                                            modifier = Modifier
                                                .align(Alignment.BottomEnd)
                                                .offset(x = 7.dp, y = 7.dp)
                                                .size(56.dp)
                                                .clip(CircleShape)
                                                .border(2.dp, Color.White.copy(alpha = 0.75f), CircleShape)
                                                .background(Color.White.copy(alpha = 0.2f))
                                        ) {
                                            SmartImage(tileCov, api, tile.name, Modifier.fillMaxSize(), fallbackText = tile.name)
                                        }
                                    }
                                }
                            }
                        }

                        // AI 音乐
                        item {
                            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                    Text("AI 音乐", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = colors.content)
                                    Text(
                                        "播放全部 >",
                                        fontSize = 12.sp,
                                        color = colors.faint,
                                        modifier = Modifier.clickable {
                                            MusicCatalog.AI_TRACKS.firstOrNull()?.let { audioManager.play(it, MusicCatalog.AI_TRACKS) }
                                        }
                                    )
                                }
                                // AI 热歌横幅
                                Box(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .height(96.dp)
                                        .clip(RoundedCornerShape(20.dp))
                                        .background(
                                            Brush.linearGradient(
                                                listOf(Color(0xFF1B1440), Color(0xFF2E1B5E), Color(0xFF4C1D95))
                                            )
                                        )
                                        .clickable {
                                            MusicCatalog.AI_TRACKS.firstOrNull()?.let {
                                                audioManager.play(it, MusicCatalog.AI_TRACKS)
                                            }
                                        }
                                ) {
                                    Row(
                                        modifier = Modifier.fillMaxSize().padding(horizontal = 14.dp, vertical = 12.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                                    ) {
                                        Box(
                                            modifier = Modifier
                                                .size(62.dp)
                                                .clip(RoundedCornerShape(16.dp))
                                                .background(Brush.linearGradient(listOf(Color(0xFF4C1D95), Color(0xFF6D28D9)))),
                                            contentAlignment = Alignment.Center
                                        ) {
                                            Text("AI", color = Color(0xFFD8B4FE), fontSize = 20.sp, fontWeight = FontWeight.Bold)
                                        }
                                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                            Text("AI 热歌 · 2026", color = Color.White, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                                            Text(
                                                "网易云等平台年度 AI 歌曲精选 · ${MusicCatalog.AI_TRACKS.size} 首",
                                                color = Color.White.copy(alpha = 0.75f),
                                                fontSize = 11.sp,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis
                                            )
                                        }
                                        Box(
                                            modifier = Modifier
                                                .size(38.dp)
                                                .clip(CircleShape)
                                                .background(Color.White.copy(alpha = 0.94f)),
                                            contentAlignment = Alignment.Center
                                        ) {
                                            Icon(Icons.Filled.PlayArrow, contentDescription = "播放", tint = Color(0xFF1A1A1A), modifier = Modifier.size(21.dp))
                                        }
                                    }
                                }
                                LazyRow(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                    items(MusicCatalog.AI_TRACKS) { t ->
                                        Column(
                                            modifier = Modifier.width(106.dp).clickable { audioManager.play(t, MusicCatalog.AI_TRACKS) }
                                        ) {
                                            Box(
                                                modifier = Modifier
                                                    .size(106.dp)
                                                    .clip(RoundedCornerShape(14.dp))
                                                    .background(Color(0xFF1A1230))
                                            ) {
                                                SmartImage(MusicCatalog.trackCoverUrl(t), api, t.name, Modifier.fillMaxSize(), fallbackText = t.name)
                                                Box(
                                                    modifier = Modifier
                                                        .padding(6.dp)
                                                        .clip(CircleShape)
                                                        .background(Color.Black.copy(alpha = 0.6f))
                                                        .padding(horizontal = 6.dp, vertical = 2.dp)
                                                ) {
                                                    Text("AI", color = Color.White, fontSize = 9.sp, fontWeight = FontWeight.Bold)
                                                }
                                            }
                                            Spacer(Modifier.height(6.dp))
                                            Text(t.name, fontSize = 12.5.sp, fontWeight = FontWeight.Medium, color = colors.content, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                            Text(t.artist, fontSize = 10.5.sp, color = colors.faint, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                        }
                                    }
                                }
                            }
                        }

                        // 精选歌单（封面右下角圆形播放钮 + 底部 🎧 播放量）
                        item {
                            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                    Text("精选歌单", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = colors.content)
                                    Text("查看更多 >", fontSize = 12.sp, color = colors.faint, modifier = Modifier.clickable { activeTab = "playlist" })
                                }
                                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                    MusicCatalog.PLAYLISTS.take(3).forEach { pl ->
                                        Column(
                                            modifier = Modifier.weight(1f).clickable { audioManager.openPlaylist(pl.id) }
                                        ) {
                                            Box(
                                                modifier = Modifier
                                                    .fillMaxWidth()
                                                    .aspectRatio(1f)
                                                    .clip(RoundedCornerShape(18.dp))
                                                    .background(colors.chip)
                                            ) {
                                                val cov = pl.tracks.firstNotNullOfOrNull { MusicCatalog.trackCoverUrl(it) }
                                                SmartImage(cov, api, pl.name, Modifier.fillMaxSize(), fallbackText = pl.name)
                                                Row(
                                                    modifier = Modifier
                                                        .align(Alignment.BottomStart)
                                                        .padding(start = 9.dp, bottom = 9.dp)
                                                        .clip(CircleShape)
                                                        .background(Color.Black.copy(alpha = 0.45f))
                                                        .padding(horizontal = 8.dp, vertical = 4.dp),
                                                    verticalAlignment = Alignment.CenterVertically,
                                                    horizontalArrangement = Arrangement.spacedBy(3.dp)
                                                ) {
                                                    Icon(Icons.Filled.Headphones, contentDescription = null, tint = Color.White, modifier = Modifier.size(11.dp))
                                                    Text(pl.plays, color = Color.White, fontSize = 10.5.sp, fontWeight = FontWeight.Medium)
                                                }
                                                Box(
                                                    modifier = Modifier
                                                        .align(Alignment.BottomEnd)
                                                        .padding(9.dp)
                                                        .size(34.dp)
                                                        .clip(CircleShape)
                                                        .background(Color.White.copy(alpha = 0.94f))
                                                        .clickable {
                                                            pl.tracks.firstOrNull()?.let { audioManager.play(it, pl.tracks) }
                                                        },
                                                    contentAlignment = Alignment.Center
                                                ) {
                                                    Icon(Icons.Filled.PlayArrow, contentDescription = "播放", tint = Color(0xFF1A1A1A), modifier = Modifier.size(19.dp))
                                                }
                                            }
                                            Spacer(Modifier.height(8.dp))
                                            Text(pl.name, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = colors.content, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                                Icon(Icons.Filled.Headphones, contentDescription = null, tint = colors.faint, modifier = Modifier.size(12.dp))
                                                Text(pl.plays, fontSize = 11.5.sp, color = colors.faint)
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        // 热门歌曲（多音源聚合）
                        item {
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                Text("热门歌曲", fontSize = 22.sp, fontWeight = FontWeight.Bold, color = colors.content)
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    SoftPillButton(
                                        text = "随机播放",
                                        onClick = {
                                            val shuf = allDisplayTracks.shuffled()
                                            shuf.firstOrNull()?.let { audioManager.play(it, shuf) }
                                        },
                                        fontSize = 12.5.sp,
                                        contentPadding = PaddingValues(horizontal = 14.dp, vertical = 8.dp),
                                        leadingIcon = {
                                            Icon(Icons.Filled.Shuffle, contentDescription = null, tint = colors.content, modifier = Modifier.size(15.dp))
                                        }
                                    )
                                    SoftPillButton(
                                        text = "播放全部",
                                        onClick = {
                                            allDisplayTracks.firstOrNull()?.let { audioManager.play(it, allDisplayTracks) }
                                        },
                                        fontSize = 12.5.sp,
                                        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp),
                                        leadingIcon = {
                                            Icon(Icons.Filled.PlayArrow, contentDescription = null, tint = colors.content, modifier = Modifier.size(16.dp))
                                        }
                                    )
                                }
                            }
                        }

                        itemsIndexed(allDisplayTracks.take(200)) { idx, t ->
                            val isFav = favorites.any { it.favoriteKey() == t.favoriteKey() }
                            val isCur = playerState.current?.uniqueKey() == t.uniqueKey()
                            TrackRowItem(
                                index = idx + 1,
                                track = t,
                                active = isCur,
                                playing = playerState.playing,
                                favorite = isFav,
                                api = api,
                                onPlay = { if (isCur) audioManager.toggle() else audioManager.play(t, allDisplayTracks) },
                                onToggleFavorite = { store.toggleFavorite(t) },
                                onDownload = { downloadManager.enqueueTrack(t) },
                                onMore = { actionTrack = t }
                            )
                        }
                    }
                }
                "playlist" -> {
                    LazyColumn(
                        modifier = Modifier.fillMaxSize(),
                        contentPadding = PaddingValues(start = 14.dp, end = 14.dp, bottom = 160.dp),
                        verticalArrangement = Arrangement.spacedBy(16.dp)
                    ) {
                        if (userPlaylists.isNotEmpty()) {
                            item {
                                Text("我创建的歌单", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = colors.content)
                                Spacer(Modifier.height(10.dp))
                                LazyRow(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                    items(userPlaylists) { upl ->
                                        Column(Modifier.width(106.dp).clickable { audioManager.openPlaylist(upl.id) }) {
                                            Box(Modifier.size(106.dp).clip(RoundedCornerShape(14.dp)).background(playlistCoverBrush(upl.coverPreset))) {
                                                val cov = MusicCatalog.playlistCoverUrl(upl)
                                                if (!cov.isNullOrBlank()) {
                                                    SmartImage(cov, api, upl.name, Modifier.fillMaxSize(), fallbackText = upl.name)
                                                }
                                            }
                                            Spacer(Modifier.height(6.dp))
                                            Text(upl.name, fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                            Text("${upl.tracks.size} 首", fontSize = 10.5.sp, color = colors.faint)
                                        }
                                    }
                                }
                            }
                        }
                        items(MusicCatalog.PLAYLISTS.chunked(2)) { row ->
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                row.forEach { pl ->
                                    Column(Modifier.weight(1f).clickable { audioManager.openPlaylist(pl.id) }) {
                                        Box(Modifier.fillMaxWidth().aspectRatio(1f).clip(RoundedCornerShape(16.dp)).background(colors.chip)) {
                                            val cov = pl.tracks.firstNotNullOfOrNull { MusicCatalog.trackCoverUrl(it) }
                                            SmartImage(cov, api, pl.name, Modifier.fillMaxSize(), fallbackText = pl.name)
                                            Box(
                                                Modifier.padding(8.dp).clip(CircleShape).background(Color.Black.copy(alpha = 0.45f)).padding(horizontal = 8.dp, vertical = 3.dp)
                                            ) { Text("${pl.tracks.size} 首", color = Color.White, fontSize = 10.sp) }
                                        }
                                        Spacer(Modifier.height(6.dp))
                                        Text(pl.name, fontSize = 13.5.sp, fontWeight = FontWeight.SemiBold, color = colors.content, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                        Text(pl.desc, fontSize = 11.sp, color = colors.faint, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    }
                                }
                                if (row.size == 1) Spacer(Modifier.weight(1f))
                            }
                        }
                    }
                }
                "rank" -> {
                    LazyColumn(
                        modifier = Modifier.fillMaxSize(),
                        contentPadding = PaddingValues(start = 14.dp, end = 14.dp, bottom = 160.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        // 2×2 排行榜卡片：热歌榜 / 新歌榜 / 飙升榜 / AI 热播榜
                        item {
                            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                                MusicCatalog.RANK_BOARDS.chunked(2).forEachIndexed { rowIdx, row ->
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                                    ) {
                                        row.forEachIndexed { colIdx, board ->
                                            val boardTracks = MusicCatalog.playlistById(board.playlistId)?.tracks ?: emptyList()
                                            RankBoardCard(
                                                board = board,
                                                styleIndex = rowIdx * 2 + colIdx,
                                                tracks = boardTracks,
                                                api = api,
                                                modifier = Modifier.weight(1f),
                                                onClick = { audioManager.openPlaylist(board.playlistId) }
                                            )
                                        }
                                        if (row.size == 1) Spacer(Modifier.weight(1f))
                                    }
                                }
                            }
                        }

                        item {
                            Spacer(Modifier.height(6.dp))
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text("流行音乐榜", fontSize = 22.sp, fontWeight = FontWeight.Bold, color = colors.content)
                                    Text("今日更新 · ${allDisplayTracks.size}首", fontSize = 12.sp, color = colors.faint)
                                }
                                SoftPillButton(
                                    text = "播放全部",
                                    onClick = {
                                        allDisplayTracks.firstOrNull()?.let { audioManager.play(it, allDisplayTracks) }
                                    },
                                    fontSize = 13.sp,
                                    contentPadding = PaddingValues(horizontal = 18.dp, vertical = 9.dp),
                                    leadingIcon = {
                                        Icon(Icons.Filled.PlayArrow, contentDescription = null, tint = colors.content, modifier = Modifier.size(16.dp))
                                    }
                                )
                            }
                        }

                        itemsIndexed(allDisplayTracks.take(200)) { idx, t ->
                            val isFav = favorites.any { it.favoriteKey() == t.favoriteKey() }
                            val isCur = playerState.current?.uniqueKey() == t.uniqueKey()
                            RankSongCard(
                                index = idx + 1,
                                track = t,
                                active = isCur,
                                playing = playerState.playing,
                                favorite = isFav,
                                api = api,
                                onPlay = { if (isCur) audioManager.toggle() else audioManager.play(t, allDisplayTracks) },
                                onToggleFavorite = { store.toggleFavorite(t) },
                                onDownload = { downloadManager.enqueueTrack(t) },
                                onMore = { actionTrack = t }
                            )
                        }
                    }
                }
                "artist" -> {
                    val artists = MusicCatalog.ARTISTS
                    LazyColumn(
                        modifier = Modifier.fillMaxSize(),
                        contentPadding = PaddingValues(start = 14.dp, end = 14.dp, bottom = 160.dp),
                        verticalArrangement = Arrangement.spacedBy(16.dp)
                    ) {
                        items(artists.chunked(3)) { row ->
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                row.forEach { artist ->
                                    Column(
                                        modifier = Modifier.weight(1f).clickable {
                                            audioManager.openPlaylist("artist-${artist.name}")
                                        },
                                        horizontalAlignment = Alignment.CenterHorizontally
                                    ) {
                                        Box(
                                            modifier = Modifier
                                                .size(76.dp)
                                                .clip(CircleShape)
                                                .border(2.dp, colors.purplePinkBrush, CircleShape)
                                                .padding(3.dp)
                                                .clip(CircleShape)
                                                .background(colors.chip)
                                        ) {
                                            val cov = artist.tracks.firstNotNullOfOrNull { MusicCatalog.trackCoverUrl(it) }
                                            SmartImage(cov, api, artist.name, Modifier.fillMaxSize(), fallbackText = artist.name)
                                        }
                                        Spacer(Modifier.height(6.dp))
                                        Text(artist.name, fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold, color = colors.content, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                        Text(
                                            "${artist.tracks.size} 首 · ${artist.tracks.map { it.album }.filter { it.isNotBlank() }.distinct().size} 专辑",
                                            fontSize = 10.sp,
                                            color = colors.faint,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                    }
                                }
                                repeat(3 - row.size) { Spacer(Modifier.weight(1f)) }
                            }
                        }
                    }
                }
                "category" -> {
                    val cat = MusicCatalog.MUSIC_CATEGORIES.find { it.id == activeCategory } ?: MusicCatalog.MUSIC_CATEGORIES.first()
                    val catPls = cat.playlistIds.mapNotNull { MusicCatalog.playlistById(it) }
                    LazyColumn(
                        modifier = Modifier.fillMaxSize(),
                        contentPadding = PaddingValues(start = 14.dp, end = 14.dp, bottom = 160.dp),
                        verticalArrangement = Arrangement.spacedBy(14.dp)
                    ) {
                        item {
                            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                items(MusicCatalog.MUSIC_CATEGORIES) { c ->
                                    val sel = c.id == activeCategory
                                    Box(
                                        modifier = Modifier
                                            .clip(CircleShape)
                                            .background(if (sel) colors.purplePinkBrush else Brush.horizontalGradient(listOf(colors.surface, colors.surface)))
                                            .clickable { activeCategory = c.id }
                                            .padding(horizontal = 14.dp, vertical = 7.dp)
                                    ) {
                                        Text(c.name, fontSize = 12.sp, color = if (sel) Color.White else colors.muted, fontWeight = FontWeight.Medium)
                                    }
                                }
                            }
                        }
                        val allCat = MusicCatalog.categoryAllPlaylist(cat.id)
                        allCat?.let { all ->
                            item {
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(18.dp))
                                        .background(colors.purplePinkBrush)
                                        .clickable { audioManager.openPlaylist(all.id) }
                                        .padding(horizontal = 16.dp, vertical = 14.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                        Text("${cat.name}全部歌曲", color = Color.White, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                                        Text("共 ${all.tracks.size} 首 · 点开完整歌单", color = Color.White.copy(alpha = 0.85f), fontSize = 11.5.sp)
                                    }
                                    Box(
                                        modifier = Modifier.size(38.dp).clip(CircleShape).background(Color.White.copy(alpha = 0.22f)),
                                        contentAlignment = Alignment.Center
                                    ) {
                                        Icon(Icons.Filled.PlayArrow, contentDescription = null, tint = Color.White, modifier = Modifier.size(22.dp))
                                    }
                                }
                            }
                        }
                        items(catPls.chunked(2)) { row ->
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                row.forEach { pl ->
                                    Column(Modifier.weight(1f).clickable { audioManager.openPlaylist(pl.id) }) {
                                        Box(Modifier.fillMaxWidth().aspectRatio(1f).clip(RoundedCornerShape(16.dp)).background(colors.chip)) {
                                            val cov = pl.tracks.firstNotNullOfOrNull { MusicCatalog.trackCoverUrl(it) }
                                            SmartImage(cov, api, pl.name, Modifier.fillMaxSize(), fallbackText = pl.name)
                                        }
                                        Spacer(Modifier.height(6.dp))
                                        Text(pl.name, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = colors.content, maxLines = 1)
                                        Text("${pl.plays} 播放", fontSize = 11.sp, color = colors.faint)
                                    }
                                }
                                if (row.size == 1) Spacer(Modifier.weight(1f))
                            }
                        }
                    }
                }
            }
            }
        }
    }

    // 播放错误提示条
    playerState.error?.let { errMsg ->
        LaunchedEffect(errMsg) {
            delay(3000)
            audioManager.clearError()
        }
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(bottom = 148.dp, start = 20.dp, end = 20.dp),
            contentAlignment = Alignment.BottomCenter
        ) {
            Box(
                modifier = Modifier
                    .clip(CircleShape)
                    .background(Color(0xFF1F2937).copy(alpha = 0.92f))
                    .padding(horizontal = 16.dp, vertical = 10.dp)
            ) {
                Text(errMsg, color = Color.White, fontSize = 12.5.sp)
            }
        }
    }

    actionTrack?.let { tr ->
        TrackActionModal(
            track = tr,
            store = store,
            downloadManager = downloadManager,
            onDismiss = { actionTrack = null },
            audioManager = audioManager
        )
    }

}

@Composable
private fun HorizontalRankCard(
    title: String,
    styleIndex: Int,
    tracks: List<Track>,
    fallbackNames: List<String>,
    onClick: () -> Unit
) {
    val colors = LocalYxjColors.current
    val cardBrush = when (styleIndex % 3) {
        0 -> Brush.linearGradient(listOf(Color(0xFF6D28D9), Color(0xFFFB7185), Color(0xFFF59E0B)))
        1 -> Brush.linearGradient(listOf(Color(0xFF06B6D4), Color(0xFF3B82F6)))
        else -> Brush.linearGradient(listOf(Color(0xFF8B5CF6), Color(0xFFEC4899)))
    }
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(colors.surface)
            .border(1.dp, colors.line, RoundedCornerShape(16.dp))
            .clickable(onClick = onClick)
            .padding(10.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Box(
            modifier = Modifier
                .size(width = 96.dp, height = 84.dp)
                .clip(RoundedCornerShape(12.dp))
                .background(cardBrush)
                .padding(10.dp)
        ) {
            Text(title, color = Color.White, fontSize = 15.sp, fontWeight = FontWeight.Bold, modifier = Modifier.align(Alignment.TopStart))
            when (styleIndex % 3) {
                0 -> Icon(Icons.Filled.LocalFireDepartment, contentDescription = null, tint = Color(0xFFFDE68A), modifier = Modifier.align(Alignment.BottomEnd).size(26.dp))
                1 -> Text("New", color = Color.White.copy(alpha = 0.9f), fontSize = 14.sp, fontWeight = FontWeight.Bold, modifier = Modifier.align(Alignment.BottomEnd))
                else -> Icon(Icons.AutoMirrored.Filled.TrendingUp, contentDescription = null, tint = Color.White.copy(alpha = 0.9f), modifier = Modifier.align(Alignment.BottomEnd).size(26.dp))
            }
        }
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            val rowCount = maxOf(tracks.size, fallbackNames.size).coerceAtMost(3)
            for (i in 0 until rowCount) {
                val tr = tracks.getOrNull(i)
                val name = tr?.name ?: fallbackNames.getOrNull(i) ?: ""
                val dur = tr?.duration?.takeIf { it > 0 }?.let { formatDurationSec(it.toLong()) } ?: ""
                val numColor = when (i) {
                    0 -> Color(0xFFEF4444)
                    1 -> Color(0xFFF59E0B)
                    else -> Color(0xFFEC4899)
                }
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Row(modifier = Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text("${i + 1}", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = numColor)
                        Text(name, fontSize = 12.5.sp, color = colors.content, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    if (dur.isNotEmpty()) {
                        Text(dur, fontSize = 11.sp, color = colors.faint)
                    }
                }
            }
        }
    }
}

@Composable
private fun RankBoardCard(
    board: com.yingxiaoji.app.data.model.RankBoard,
    styleIndex: Int,
    tracks: List<Track>,
    api: ApiClient,
    modifier: Modifier = Modifier,
    onClick: () -> Unit
) {
    val colors = LocalYxjColors.current
    val brush = when (styleIndex % 4) {
        0 -> Brush.linearGradient(listOf(Color(0xFFC084FC), Color(0xFFF472B6)))
        1 -> Brush.linearGradient(listOf(Color(0xFF7C8CF8), Color(0xFF4F9CF9)))
        2 -> Brush.linearGradient(listOf(Color(0xFFFB7185), Color(0xFFF472B6)))
        else -> Brush.linearGradient(listOf(Color(0xFF8B5CF6), Color(0xFFA855F7)))
    }
    Column(
        modifier = modifier
            .clip(RoundedCornerShape(22.dp))
            .background(colors.surface)
            .clickable(onClick = onClick)
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(132.dp)
                .background(brush)
        ) {
            // 背景装饰
            when (styleIndex % 4) {
                0 -> Icon(
                    Icons.Filled.LocalFireDepartment,
                    contentDescription = null,
                    tint = Color.White.copy(alpha = 0.18f),
                    modifier = Modifier.align(Alignment.CenterEnd).padding(end = 22.dp).size(78.dp)
                )
                1 -> Row(
                    modifier = Modifier.align(Alignment.CenterEnd).padding(end = 20.dp),
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    listOf(26, 42, 60, 38, 22).forEach { h ->
                        Box(Modifier.width(5.dp).height(h.dp).clip(CircleShape).background(Color.White.copy(alpha = 0.24f)))
                    }
                }
                2 -> Icon(
                    Icons.AutoMirrored.Filled.TrendingUp,
                    contentDescription = null,
                    tint = Color.White.copy(alpha = 0.22f),
                    modifier = Modifier.align(Alignment.CenterEnd).padding(end = 24.dp).size(76.dp)
                )
                else -> Icon(
                    Icons.Filled.Star,
                    contentDescription = null,
                    tint = Color.White.copy(alpha = 0.2f),
                    modifier = Modifier.align(Alignment.CenterEnd).padding(end = 24.dp).size(74.dp)
                )
            }
            Column(
                modifier = Modifier.fillMaxSize().padding(start = 14.dp, top = 12.dp, end = 12.dp, bottom = 12.dp),
                verticalArrangement = Arrangement.SpaceBetween
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(board.name, color = Color.White, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                    Text(board.hint, color = Color.White.copy(alpha = 0.82f), fontSize = 11.5.sp)
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.Bottom
                ) {
                    Row {
                        val shown = maxOf(tracks.size, board.trackNames.size).coerceAtMost(2)
                        for (i in 0 until shown) {
                            val tr = tracks.getOrNull(i)
                            Box(
                                modifier = Modifier
                                    .padding(end = if (i < shown - 1) 0.dp else 0.dp)
                                    .offset(x = (i * 18).dp)
                                    .size(38.dp)
                                    .clip(RoundedCornerShape(9.dp))
                                    .background(Color(0xFF2A2140))
                                    .border(1.5.dp, Color.White.copy(alpha = 0.55f), RoundedCornerShape(9.dp))
                            ) {
                                SmartImage(tr?.let { MusicCatalog.trackCoverUrl(it) }, api, tr?.name ?: board.name, Modifier.fillMaxSize(), fallbackText = tr?.name ?: board.name)
                            }
                        }
                    }
                    Box(
                        modifier = Modifier
                            .size(36.dp)
                            .clip(CircleShape)
                            .background(Color.White.copy(alpha = 0.92f)),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(Icons.Filled.PlayArrow, contentDescription = "播放", tint = Color(0xFF1A1A1A), modifier = Modifier.size(20.dp))
                    }
                }
            }
            if (styleIndex == 0) {
                Box(
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .offset(x = 4.dp, y = (-4).dp)
                        .size(30.dp)
                        .clip(CircleShape)
                        .background(Color.White),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(Icons.Filled.LocalFireDepartment, contentDescription = null, tint = Color(0xFFF97316), modifier = Modifier.size(18.dp))
                }
            }
        }
        Column(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 9.dp),
            verticalArrangement = Arrangement.spacedBy(7.dp)
        ) {
            val rowCount = maxOf(tracks.size, board.trackNames.size).coerceAtMost(3)
            for (i in 0 until rowCount) {
                val tr = tracks.getOrNull(i)
                val name = tr?.name ?: board.trackNames.getOrNull(i) ?: ""
                val artist = tr?.artist.orEmpty()
                Row(horizontalArrangement = Arrangement.spacedBy(5.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        "${i + 1}",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        color = when (i) {
                            0 -> Color(0xFFEF4444)
                            1 -> Color(0xFF8B5CF6)
                            else -> Color(0xFFF59E0B)
                        }
                    )
                    Text(
                        listOf(name, artist).filter { it.isNotBlank() }.joinToString(" · "),
                        fontSize = 11.5.sp,
                        color = colors.muted,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
        }
    }
}

@Composable
private fun RankSongCard(
    index: Int,
    track: Track,
    active: Boolean,
    playing: Boolean,
    favorite: Boolean,
    api: ApiClient,
    onPlay: () -> Unit,
    onToggleFavorite: () -> Unit,
    onDownload: () -> Unit,
    onMore: () -> Unit
) {
    val colors = LocalYxjColors.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(18.dp))
            .background(if (active) colors.purple.copy(alpha = 0.1f) else colors.surface)
            .clickable(onClick = onPlay)
            .padding(horizontal = 10.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Column(
            modifier = Modifier.width(32.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(1.dp)
        ) {
            Text(
                text = String.format("%02d", index),
                fontSize = 15.sp,
                fontWeight = FontWeight.Bold,
                color = if (active) colors.purple else if (index == 1) Color(0xFFD4A017) else colors.muted
            )
            if (index <= 3) {
                Text(
                    text = if (index == 2 || index == 3) "—" else "▲1",
                    fontSize = 8.5.sp,
                    color = if (index == 1) Color(0xFFEF4444) else colors.faint,
                    fontWeight = FontWeight.Bold
                )
            }
        }
        Box(
            modifier = Modifier
                .size(46.dp)
                .clip(RoundedCornerShape(10.dp))
                .background(Color(0xFF1A1230))
        ) {
            SmartImage(MusicCatalog.trackCoverUrl(track), api, track.name, Modifier.fillMaxSize(), fallbackText = track.name)
        }
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                track.name,
                fontSize = 15.sp,
                fontWeight = FontWeight.SemiBold,
                color = if (active) colors.purple else colors.content,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Text(
                track.artist.ifBlank { track.album } + if (track.preview) " · Apple Music 试听" else if (track.source.startsWith("mf:")) " · ${track.source.removePrefix("mf:")}" else "",
                fontSize = 11.5.sp,
                color = colors.faint,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
        if (active && playing) {
            Icon(Icons.Filled.GraphicEq, contentDescription = "播放中", tint = colors.purple, modifier = Modifier.size(18.dp))
        }
        if ((track.duration ?: 0) > 0) {
            Text(formatDurationSec((track.duration ?: 0).toLong()), fontSize = 11.sp, color = colors.faint)
        }
        IconButton(onClick = onDownload, modifier = Modifier.size(28.dp)) {
            Icon(Icons.Filled.Download, contentDescription = "下载", tint = colors.faint, modifier = Modifier.size(17.dp))
        }
        IconButton(onClick = onToggleFavorite, modifier = Modifier.size(28.dp)) {
            Icon(
                if (favorite) Icons.Filled.Favorite else Icons.Outlined.FavoriteBorder,
                contentDescription = "收藏",
                tint = if (favorite) Color(0xFFFF5F8F) else colors.faint,
                modifier = Modifier.size(17.dp)
            )
        }
        IconButton(onClick = onMore, modifier = Modifier.size(28.dp)) {
            Icon(Icons.Filled.MoreHoriz, contentDescription = "更多", tint = colors.faint, modifier = Modifier.size(18.dp))
        }
    }
}

@Composable
private fun MusicSearchSkeletonRow() {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 6.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        ShimmerBox(
            modifier = Modifier.width(24.dp).height(12.dp),
            cornerRadius = 4
        )
        ShimmerBox(
            modifier = Modifier.size(44.dp),
            cornerRadius = 8
        )
        Column(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            ShimmerBox(
                modifier = Modifier.fillMaxWidth(0.65f).height(13.dp),
                cornerRadius = 4
            )
            ShimmerBox(
                modifier = Modifier.fillMaxWidth(0.42f).height(10.dp),
                cornerRadius = 4
            )
        }
        ShimmerBox(
            modifier = Modifier.size(24.dp),
            cornerRadius = 12
        )
    }
}

@Composable
fun TrackRowItem(
    index: Int,
    track: Track,
    active: Boolean,
    playing: Boolean,
    favorite: Boolean,
    api: ApiClient,
    trendUp: Boolean? = null,
    playCount: Long = 0L,
    inlineActions: Boolean = true,
    onPlay: () -> Unit,
    onToggleFavorite: () -> Unit,
    onDownload: () -> Unit,
    onMore: () -> Unit
) {
    val colors = LocalYxjColors.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(if (active) colors.purple.copy(alpha = 0.08f) else Color.Transparent)
            .clickable(onClick = onPlay)
            .padding(horizontal = 6.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Column(
            modifier = Modifier.width(24.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Text(
                text = String.format("%02d", index),
                fontSize = 12.5.sp,
                fontWeight = if (active || index <= 3) FontWeight.Bold else FontWeight.Normal,
                color = if (active) colors.purple else if (index == 1) Color(0xFFD4A017) else colors.faint
            )
            if (trendUp != null) {
                Text(
                    text = if (trendUp) "↑" else "↓",
                    fontSize = 9.sp,
                    color = if (trendUp) Color(0xFF10B981) else Color(0xFFEF4444),
                    fontWeight = FontWeight.Bold
                )
            }
        }
        Box(
            modifier = Modifier
                .size(42.dp)
                .clip(RoundedCornerShape(10.dp))
                .background(Color(0xFF1A1230))
        ) {
            SmartImage(MusicCatalog.trackCoverUrl(track), api, track.name, Modifier.fillMaxSize(), fallbackText = track.name)
        }
        Column(modifier = Modifier.weight(1f)) {
            Text(
                track.name,
                fontSize = 14.sp,
                fontWeight = FontWeight.Medium,
                color = if (active) colors.purple else colors.content,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Text(
                listOf(track.artist, track.album).filter { it.isNotBlank() }.joinToString(" · ") + if (track.preview) " · Apple Music 试听" else if (track.source.startsWith("mf:")) " · ${track.source.removePrefix("mf:")}" else "",
                fontSize = 11.5.sp,
                color = colors.faint,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            if (playCount > 0L) {
                Text("听过 $playCount 次", fontSize = 11.sp, color = colors.purple)
            }
        }
        if (active && playing) {
            Icon(Icons.Filled.GraphicEq, contentDescription = "播放中", tint = colors.purple, modifier = Modifier.size(18.dp))
        }
        if ((track.duration ?: 0) > 0) {
            Text(
                formatDurationSec((track.duration ?: 0).toLong()),
                fontSize = 11.sp,
                color = colors.faint
            )
        }
        if (inlineActions) {
            IconButton(onClick = onDownload, modifier = Modifier.size(30.dp)) {
                Icon(Icons.Filled.Download, contentDescription = "下载", tint = colors.faint, modifier = Modifier.size(17.dp))
            }
            IconButton(onClick = onToggleFavorite, modifier = Modifier.size(30.dp)) {
                Icon(
                    if (favorite) Icons.Filled.Favorite else Icons.Outlined.FavoriteBorder,
                    contentDescription = "收藏",
                    tint = if (favorite) Color(0xFFFF5F8F) else colors.faint,
                    modifier = Modifier.size(18.dp)
                )
            }
        }
        IconButton(onClick = onMore, modifier = Modifier.size(30.dp)) {
            Icon(Icons.Filled.MoreHoriz, contentDescription = "更多", tint = colors.faint, modifier = Modifier.size(18.dp))
        }
    }
}

@Composable
fun PlaylistDetailOverlay(
    playlistId: String,
    api: ApiClient,
    store: AppStore,
    audioManager: AudioPlayerManager,
    downloadManager: NativeDownloadManager,
    onDismiss: () -> Unit
) {
    val builtIn = MusicCatalog.playlistById(playlistId)
    val userPlaylists by store.userPlaylists.collectAsState()
    val userPl = userPlaylists.find { it.id == playlistId }
    var actionTrack by remember { mutableStateOf<Track?>(null) }

    if (userPl != null) {
        UserPlaylistDetailScreen(
            playlist = userPl,
            api = api,
            store = store,
            audioManager = audioManager,
            downloadManager = downloadManager,
            onDismiss = onDismiss,
            onMoreTrack = { actionTrack = it }
        )
    } else if (builtIn != null) {
        CuratedPlaylistDetailScreen(
            playlist = builtIn,
            api = api,
            store = store,
            audioManager = audioManager,
            downloadManager = downloadManager,
            onDismiss = onDismiss,
            onMoreTrack = { actionTrack = it }
        )
    }

    actionTrack?.let { tr ->
        TrackActionModal(
            track = tr,
            store = store,
            downloadManager = downloadManager,
            onDismiss = { actionTrack = null }
        )
    }
}

@Composable
private fun UserPlaylistDetailScreen(
    playlist: UserPlaylist,
    api: ApiClient,
    store: AppStore,
    audioManager: AudioPlayerManager,
    downloadManager: NativeDownloadManager,
    onDismiss: () -> Unit,
    onMoreTrack: (Track) -> Unit
) {
    val colors = LocalYxjColors.current
    val context = LocalContext.current
    val playerState by audioManager.state.collectAsState()
    val favorites by store.favoriteTracks.collectAsState()

    var batchMode by remember { mutableStateOf(false) }
    var selectedKeys by remember { mutableStateOf(setOf<String>()) }
    var showAddTracks by remember { mutableStateOf(false) }
    var showEditDialog by remember { mutableStateOf(false) }
    var editName by remember(playlist.id) { mutableStateOf(playlist.name) }
    var editDesc by remember(playlist.id) { mutableStateOf(playlist.desc) }

    val dateStr = remember(playlist.createdAt) {
        SimpleDateFormat("yyyy-MM-dd", Locale.getDefault()).format(Date(playlist.createdAt))
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.homeBgBrush)
            .statusBarsPadding()
            .navigationBarsPadding()
    ) {
        // 顶栏：< 歌单详情 编辑
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            IconButton(onClick = onDismiss) {
                Icon(Icons.AutoMirrored.Filled.KeyboardArrowLeft, contentDescription = "返回", tint = colors.content, modifier = Modifier.size(28.dp))
            }
            Text("歌单详情", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = colors.content)
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    "编辑",
                    fontSize = 13.5.sp,
                    color = colors.content,
                    modifier = Modifier.clickable {
                        editName = playlist.name
                        editDesc = playlist.desc
                        showEditDialog = true
                    }.padding(horizontal = 8.dp, vertical = 4.dp)
                )
            }
        }

        LazyColumn(
            modifier = Modifier.weight(1f),
            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            // 封面 + 标题 + 创建者 + 日期
            item {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
                        Box(
                            modifier = Modifier
                                .size(98.dp)
                                .clip(RoundedCornerShape(16.dp))
                                .background(playlistCoverBrush(playlist.coverPreset))
                        ) {
                            val cov = MusicCatalog.playlistCoverUrl(playlist)
                            if (!cov.isNullOrBlank()) {
                                SmartImage(cov, api, playlist.name, Modifier.fillMaxSize(), fallbackText = playlist.name)
                            }
                        }
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text(playlist.name, fontSize = 19.sp, fontWeight = FontWeight.Bold, color = colors.content, maxLines = 2)
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                                // 无背景 logo + 品牌名，替换原来的“我”圆形头像
                                Image(
                                    painter = painterResource(id = R.drawable.logo_mark),
                                    contentDescription = null,
                                    modifier = Modifier.size(17.dp)
                                )
                                Text("影小集", fontSize = 12.5.sp, color = colors.content)
                            }
                            Text("创建于 $dateStr", fontSize = 11.5.sp, color = colors.faint)
                        }
                    }
                    if (playlist.desc.isNotBlank()) {
                        Text(playlist.desc, fontSize = 12.5.sp, color = colors.muted, lineHeight = 18.sp)
                    }
                }
            }

            // 两个胶囊操作：+ 添加歌曲 / 批量管理
            item {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf(
                        Triple(Icons.Filled.Add, "添加歌曲") { showAddTracks = true },
                        Triple(Icons.Filled.FormatListBulleted, if (batchMode) "完成管理" else "批量管理") {
                            batchMode = !batchMode
                            selectedKeys = emptySet()
                        }
                    ).forEach { (icon, label, action) ->
                        Row(
                            modifier = Modifier
                                .weight(1f)
                                .clip(CircleShape)
                                .background(colors.surface)
                                .border(1.dp, colors.line, CircleShape)
                                .clickable { action() }
                                .padding(vertical = 8.dp),
                            horizontalArrangement = Arrangement.Center,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(icon, contentDescription = null, tint = colors.content, modifier = Modifier.size(14.dp))
                            Spacer(Modifier.width(4.dp))
                            Text(label, fontSize = 11.5.sp, color = colors.content, maxLines = 1)
                        }
                    }
                }
            }

            // 播放全部 + 随机播放 + 下载
            item {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Row(
                        modifier = Modifier
                            .weight(1.2f)
                            .clip(RoundedCornerShape(12.dp))
                            .background(colors.surface)
                            .border(1.dp, colors.line, RoundedCornerShape(12.dp))
                            .clickable {
                                playlist.tracks.firstOrNull()?.let { audioManager.play(it, playlist.tracks) }
                            }
                            .padding(vertical = 10.dp),
                        horizontalArrangement = Arrangement.Center,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(Icons.Filled.PlayArrow, contentDescription = null, tint = colors.content, modifier = Modifier.size(17.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("播放全部 (${playlist.tracks.size}首)", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = colors.content)
                    }
                    Row(
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(12.dp))
                            .background(colors.surface)
                            .border(1.dp, colors.line, RoundedCornerShape(12.dp))
                            .clickable {
                                val shuf = playlist.tracks.shuffled()
                                shuf.firstOrNull()?.let { audioManager.play(it, shuf) }
                            }
                            .padding(vertical = 10.dp),
                        horizontalArrangement = Arrangement.Center,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(Icons.Filled.Shuffle, contentDescription = null, tint = colors.content, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("随机播放", fontSize = 13.sp, color = colors.content)
                    }
                    IconButton(onClick = {
                        playlist.tracks.forEach { downloadManager.enqueueTrack(it) }
                        Toast.makeText(context, "已加入下载队列", Toast.LENGTH_SHORT).show()
                    }) {
                        Icon(Icons.Filled.Download, contentDescription = "下载全部", tint = colors.content)
                    }
                }
            }

            if (playlist.tracks.isEmpty()) {
                item {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 36.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Text("歌单还没有歌曲，点击上方「+ 添加歌曲」", fontSize = 13.sp, color = colors.faint)
                    }
                }
            } else {
                itemsIndexed(playlist.tracks) { idx, t ->
                    val isFav = favorites.any { it.favoriteKey() == t.favoriteKey() }
                    val isCur = playerState.current?.uniqueKey() == t.uniqueKey()
                    if (batchMode) {
                        val key = t.favoriteKey()
                        val checked = key in selectedKeys
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable {
                                    selectedKeys = if (checked) selectedKeys - key else selectedKeys + key
                                }
                                .padding(vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Checkbox(checked = checked, onCheckedChange = {
                                selectedKeys = if (checked) selectedKeys - key else selectedKeys + key
                            })
                            Text("${t.name} - ${t.artist}", fontSize = 13.5.sp, color = colors.content, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    } else {
                        TrackRowItem(
                            index = idx + 1,
                            track = t,
                            active = isCur,
                            playing = playerState.playing,
                            favorite = isFav,
                            api = api,
                            onPlay = { if (isCur) audioManager.toggle() else audioManager.play(t, playlist.tracks) },
                            onToggleFavorite = { store.toggleFavorite(t) },
                            onDownload = { downloadManager.enqueueTrack(t) },
                            onMore = { onMoreTrack(t) }
                        )
                    }
                }
            }
        }

        if (batchMode && selectedKeys.isNotEmpty()) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(colors.surface)
                    .padding(horizontal = 16.dp, vertical = 10.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("已选 ${selectedKeys.size} 首", fontSize = 13.sp, color = colors.content)
                GradientPillButton(
                    text = "从歌单移除",
                    onClick = {
                        playlist.tracks.filter { it.favoriteKey() in selectedKeys }.forEach {
                            store.removeTrackFromPlaylist(playlist.id, it)
                        }
                        selectedKeys = emptySet()
                        batchMode = false
                    },
                    fontSize = 12.5.sp
                )
            }
        }
    }

    if (showAddTracks) {
        AddTracksToPlaylistSheet(
            existingKeys = playlist.tracks.map { it.favoriteKey() }.toSet(),
            api = api,
            onAdd = { tr ->
                store.addTrackToPlaylist(playlist.id, tr)
                Toast.makeText(context, "已添加《${tr.name}》", Toast.LENGTH_SHORT).show()
            },
            onDismiss = { showAddTracks = false }
        )
    }

    if (showEditDialog) {
        AlertDialog(
            onDismissRequest = { showEditDialog = false },
            title = { Text("编辑歌单") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(value = editName, onValueChange = { if (it.length <= 20) editName = it }, label = { Text("歌单标题") }, singleLine = true)
                    OutlinedTextField(value = editDesc, onValueChange = { if (it.length <= 80) editDesc = it }, label = { Text("歌单描述") })
                }
            },
            confirmButton = {
                GradientPillButton(
                    text = "保存",
                    onClick = {
                        store.updateUserPlaylist(playlist.id, editName, editDesc)
                        showEditDialog = false
                    },
                    contentPadding = PaddingValues(horizontal = 20.dp, vertical = 8.dp)
                )
            },
            dismissButton = {
                GradientPillButton(
                    text = "取消",
                    onClick = { showEditDialog = false },
                    contentPadding = PaddingValues(horizontal = 20.dp, vertical = 8.dp)
                )
            }
        )
    }
}

@Composable
private fun CuratedPlaylistDetailScreen(
    playlist: MusicPlaylist,
    api: ApiClient,
    store: AppStore,
    audioManager: AudioPlayerManager,
    downloadManager: NativeDownloadManager,
    onDismiss: () -> Unit,
    onMoreTrack: (Track) -> Unit
) {
    val colors = LocalYxjColors.current
    val context = LocalContext.current
    val playerState by audioManager.state.collectAsState()
    val favorites by store.favoriteTracks.collectAsState()
    var filterOpen by remember { mutableStateOf(false) }
    var filterKw by remember { mutableStateOf("") }
    var collected by remember { mutableStateOf(false) }

    val displayTracks = remember(playlist.tracks, filterKw) {
        val kw = filterKw.trim().lowercase()
        if (kw.isEmpty()) playlist.tracks
        else playlist.tracks.filter { it.name.lowercase().contains(kw) || it.artist.lowercase().contains(kw) }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(
                Brush.verticalGradient(listOf(Color(0xFF1A2038), Color(0xFF282046), Color(0xFF1A1C2C)))
            )
            .statusBarsPadding()
            .navigationBarsPadding()
    ) {
        // 深色顶栏：< 歌单详情 搜索
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            IconButton(onClick = onDismiss) {
                Icon(Icons.AutoMirrored.Filled.KeyboardArrowLeft, contentDescription = "返回", tint = Color.White, modifier = Modifier.size(28.dp))
            }
            Text("歌单详情", color = Color.White, fontSize = 16.sp, fontWeight = FontWeight.Bold)
            Row {
                IconButton(onClick = { filterOpen = !filterOpen }) {
                    Icon(Icons.Filled.Search, contentDescription = "歌单内搜索", tint = Color.White, modifier = Modifier.size(21.dp))
                }
            }
        }

        if (filterOpen) {
            OutlinedTextField(
                value = filterKw,
                onValueChange = { filterKw = it },
                placeholder = { Text("搜索歌单内歌曲...", color = Color.White.copy(alpha = 0.5f), fontSize = 13.sp) },
                singleLine = true,
                colors = OutlinedTextFieldDefaults.colors(
                    focusedTextColor = Color.White,
                    unfocusedTextColor = Color.White,
                    focusedBorderColor = Color(0xFFA78BFA),
                    unfocusedBorderColor = Color.White.copy(alpha = 0.3f)
                ),
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp)
            )
        }

        // 毛玻璃信息卡
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 8.dp)
                .clip(RoundedCornerShape(18.dp))
                .background(Color.White.copy(alpha = 0.08f))
                .border(0.8.dp, Color.White.copy(alpha = 0.14f), RoundedCornerShape(18.dp))
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(
                    modifier = Modifier
                        .size(84.dp)
                        .clip(RoundedCornerShape(14.dp))
                        .background(Color(0xFF282046))
                ) {
                    val cov = playlist.coverUrl ?: playlist.tracks.firstNotNullOfOrNull { MusicCatalog.trackCoverUrl(it) }
                    SmartImage(cov, api, playlist.name, Modifier.fillMaxSize(), fallbackText = playlist.name)
                }
                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(playlist.name, color = Color.White, fontSize = 18.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text("${playlist.tracks.size}首 · 播放 ${playlist.plays}", color = Color.White.copy(alpha = 0.72f), fontSize = 12.sp)
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Box(Modifier.size(18.dp).clip(CircleShape).background(colors.purplePinkBrush), contentAlignment = Alignment.Center) {
                            Icon(Icons.Filled.MusicNote, contentDescription = null, tint = Color.White, modifier = Modifier.size(11.dp))
                        }
                        Text("影小集 · 音乐达人", color = Color.White.copy(alpha = 0.85f), fontSize = 12.sp)
                    }
                }
            }
            if (playlist.desc.isNotBlank()) {
                Text(playlist.desc, color = Color.White.copy(alpha = 0.75f), fontSize = 12.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(
                    modifier = Modifier
                        .clip(CircleShape)
                        .background(if (collected) Color(0xFF8B5CF6) else Color.White.copy(alpha = 0.14f))
                        .clickable {
                            collected = !collected
                            Toast.makeText(context, if (collected) "已收藏歌单" else "已取消收藏", Toast.LENGTH_SHORT).show()
                        }
                        .padding(horizontal = 14.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    Icon(if (collected) Icons.Filled.Check else Icons.Filled.Add, contentDescription = null, tint = Color.White, modifier = Modifier.size(14.dp))
                    Text(if (collected) "已收藏" else "收藏", color = Color.White, fontSize = 12.sp)
                }
            }
        }

        // 底部白色圆角曲目列表卡片
        Column(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
                .clip(RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp))
                .background(colors.surface)
                .padding(top = 14.dp, start = 14.dp, end = 14.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth().padding(bottom = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Row(
                    modifier = Modifier
                        .weight(1.2f)
                        .clip(CircleShape)
                        .background(Color(0xFF181C2E))
                        .clickable {
                            displayTracks.firstOrNull()?.let { audioManager.play(it, displayTracks) }
                        }
                        .padding(vertical = 10.dp),
                    horizontalArrangement = Arrangement.Center,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(Icons.Filled.PlayArrow, contentDescription = null, tint = Color.White, modifier = Modifier.size(17.dp))
                    Spacer(Modifier.width(4.dp))
                    Text("播放全部 (${displayTracks.size}首)", color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                }
                Row(
                    modifier = Modifier
                        .weight(1f)
                        .clip(CircleShape)
                        .background(colors.chip.copy(alpha = 0.6f))
                        .border(1.dp, colors.line, CircleShape)
                        .clickable {
                            val shuf = displayTracks.shuffled()
                            shuf.firstOrNull()?.let { audioManager.play(it, shuf) }
                        }
                        .padding(vertical = 10.dp),
                    horizontalArrangement = Arrangement.Center,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(Icons.Filled.Shuffle, contentDescription = null, tint = colors.content, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(4.dp))
                    Text("随机播放", color = colors.content, fontSize = 13.sp)
                }
                Box(
                    modifier = Modifier
                        .size(38.dp)
                        .clip(CircleShape)
                        .background(colors.chip.copy(alpha = 0.6f))
                        .border(1.dp, colors.line, CircleShape)
                        .clickable {
                            displayTracks.forEach { downloadManager.enqueueTrack(it) }
                            Toast.makeText(context, "已加入下载队列", Toast.LENGTH_SHORT).show()
                        },
                    contentAlignment = Alignment.Center
                ) {
                    Icon(Icons.Filled.Download, contentDescription = "下载全部", tint = colors.content, modifier = Modifier.size(18.dp))
                }
            }

            LazyColumn(modifier = Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
                itemsIndexed(displayTracks) { idx, t ->
                    val isFav = favorites.any { it.favoriteKey() == t.favoriteKey() }
                    val isCur = playerState.current?.uniqueKey() == t.uniqueKey()
                    TrackRowItem(
                        index = idx + 1,
                        track = t,
                        active = isCur,
                        playing = playerState.playing,
                        favorite = isFav,
                        api = api,
                        onPlay = { if (isCur) audioManager.toggle() else audioManager.play(t, displayTracks) },
                        onToggleFavorite = { store.toggleFavorite(t) },
                        onDownload = { downloadManager.enqueueTrack(t) },
                        onMore = { onMoreTrack(t) }
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AddTracksToPlaylistSheet(
    existingKeys: Set<String>,
    api: ApiClient,
    onAdd: (Track) -> Unit,
    onDismiss: () -> Unit
) {
    val colors = LocalYxjColors.current
    var kw by remember { mutableStateOf("") }
    val filtered = remember(kw) {
        val q = kw.trim().lowercase()
        if (q.isEmpty()) MusicCatalog.TRACKS
        else MusicCatalog.TRACKS.filter { it.name.lowercase().contains(q) || it.artist.lowercase().contains(q) }
    }

    ModalBottomSheet(onDismissRequest = onDismiss, containerColor = colors.surface) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("添加歌曲到歌单", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = colors.content)
            OutlinedTextField(
                value = kw,
                onValueChange = { kw = it },
                placeholder = { Text("搜索曲库歌曲...", fontSize = 13.sp) },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
            LazyColumn(modifier = Modifier.heightIn(max = 360.dp)) {
                items(filtered) { t ->
                    val added = t.favoriteKey() in existingKeys
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable(enabled = !added) { onAdd(t) }
                            .padding(vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Box(Modifier.size(38.dp).clip(RoundedCornerShape(8.dp))) {
                            SmartImage(MusicCatalog.trackCoverUrl(t), api, t.name, Modifier.fillMaxSize(), fallbackText = t.name)
                        }
                        Column(Modifier.weight(1f)) {
                            Text(t.name, fontSize = 13.5.sp, color = colors.content, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(t.artist, fontSize = 11.sp, color = colors.faint, maxLines = 1)
                        }
                        Text(
                            if (added) "已添加" else "+ 添加",
                            fontSize = 12.sp,
                            color = if (added) colors.faint else colors.purple,
                            fontWeight = FontWeight.SemiBold
                        )
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TrackActionModal(
    track: Track,
    store: AppStore,
    downloadManager: NativeDownloadManager,
    onDismiss: () -> Unit,
    audioManager: AudioPlayerManager? = null
) {
    val colors = LocalYxjColors.current
    val playlists by store.userPlaylists.collectAsState()
    val context = LocalContext.current
    var showCreate by remember { mutableStateOf(false) }
    var newName by remember { mutableStateOf("") }

    ModalBottomSheet(onDismissRequest = onDismiss, containerColor = colors.surface) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp)
                .padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            if (showCreate) {
                // 建歌单直接在弹层内完成，避免 AlertDialog 与 BottomSheet 叠加导致关闭后残留遮罩
                Text("新建歌单", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = colors.content)
                Text("创建后会自动把《${track.name}》放进去", fontSize = 12.5.sp, color = colors.muted)
                OutlinedTextField(
                    value = newName,
                    onValueChange = { newName = it.take(20) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                    placeholder = { Text("歌单名称") }
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.End,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    GradientPillButton(
                        text = "取消",
                        onClick = { showCreate = false },
                        contentPadding = PaddingValues(horizontal = 18.dp, vertical = 8.dp)
                    )
                    Spacer(Modifier.width(8.dp))
                    GradientPillButton(
                        text = "创建并加入",
                        onClick = {
                            store.createUserPlaylist(newName, "").onSuccess { pl ->
                                store.addTrackToPlaylist(pl.id, track)
                                Toast.makeText(context, "已加入《${pl.name}》", Toast.LENGTH_SHORT).show()
                                showCreate = false
                                onDismiss()
                                audioManager?.openPlaylist(pl.id)
                            }.onFailure {
                                Toast.makeText(context, it.message ?: "创建失败", Toast.LENGTH_SHORT).show()
                            }
                        }
                    )
                }
            } else {
                Text("${track.name} - ${track.artist}", fontSize = 15.sp, fontWeight = FontWeight.Bold, color = colors.content)
                val downloaded = downloadManager.isTrackDownloaded(track)
                ListItem(
                    headlineContent = { Text(if (downloaded) "已下载" else "下载歌曲 (MP3)") },
                    leadingContent = { Icon(Icons.Filled.Download, contentDescription = null) },
                    modifier = Modifier.clickable(enabled = !downloaded) {
                        if (downloadManager.enqueueTrack(track)) {
                            Toast.makeText(context, "已加入下载队列", Toast.LENGTH_SHORT).show()
                        } else {
                            Toast.makeText(context, "已经在下载队列或已下载", Toast.LENGTH_SHORT).show()
                        }
                        onDismiss()
                    }
                )
                ListItem(
                    headlineContent = { Text(if (store.isFavorite(track)) "取消收藏" else "添加到我喜欢") },
                    leadingContent = { Icon(Icons.Filled.Favorite, contentDescription = null, tint = Color(0xFFFF5F8F)) },
                    modifier = Modifier.clickable {
                        store.toggleFavorite(track)
                        onDismiss()
                    }
                )
                Text("加入歌单", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = colors.muted)
                if (playlists.isEmpty()) {
                    ListItem(
                        headlineContent = { Text("还没有歌单，新建一个") },
                        supportingContent = { Text("创建后自动把这首歌放进去") },
                        leadingContent = { Icon(Icons.Filled.Add, contentDescription = null) },
                        modifier = Modifier.clickable { showCreate = true }
                    )
                } else {
                    playlists.forEach { pl ->
                        ListItem(
                            headlineContent = { Text(pl.name) },
                            supportingContent = { Text("${pl.tracks.size} 首") },
                            leadingContent = { Icon(Icons.Filled.QueueMusic, contentDescription = null) },
                            modifier = Modifier.clickable {
                                store.addTrackToPlaylist(pl.id, track)
                                Toast.makeText(context, "已加入《${pl.name}》", Toast.LENGTH_SHORT).show()
                                onDismiss()
                            }
                        )
                    }
                    ListItem(
                        headlineContent = { Text("新建歌单并加入") },
                        leadingContent = { Icon(Icons.Filled.Add, contentDescription = null) },
                        modifier = Modifier.clickable { showCreate = true }
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun MusicFreePluginsSheet(
    store: AppStore,
    engine: MusicFreePluginEngine,
    onDismiss: () -> Unit
) {
    val colors = LocalYxjColors.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val subscriptions by store.musicFreeSubscriptions.collectAsState()
    val plugins by store.musicFreePlugins.collectAsState()
    var newSubUrl by remember { mutableStateOf("") }
    var syncing by remember { mutableStateOf(false) }

    ModalBottomSheet(onDismissRequest = onDismiss, containerColor = colors.surface) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp)
                .padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column {
                    Text("MusicFree 音源插件", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = colors.content)
                    Text(
                        "已启用 ${plugins.count { it.enabled }} / ${plugins.size} 个插件",
                        fontSize = 12.sp,
                        color = colors.faint
                    )
                }
                SoftPillButton(
                    text = if (syncing) "同步中..." else "刷新订阅",
                    onClick = {
                        if (!syncing) {
                            syncing = true
                            scope.launch {
                                val res = runCatching { engine.syncSubscriptions(force = true) }.getOrNull()
                                syncing = false
                                Toast.makeText(
                                    context,
                                    if (res != null) "已同步 ${res.size} 个插件" else "同步失败，请检查网络",
                                    Toast.LENGTH_SHORT
                                ).show()
                            }
                        }
                    },
                    fontSize = 12.sp,
                    leadingIcon = {
                        Icon(Icons.Filled.Refresh, contentDescription = null, tint = colors.content, modifier = Modifier.size(15.dp))
                    }
                )
            }

            // 添加订阅源
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                OutlinedTextField(
                    value = newSubUrl,
                    onValueChange = { newSubUrl = it },
                    placeholder = { Text("输入 plugins.json 订阅地址", fontSize = 12.5.sp) },
                    singleLine = true,
                    modifier = Modifier.weight(1f)
                )
                GradientPillButton(
                    text = "添加",
                    onClick = {
                        val url = newSubUrl.trim()
                        if (url.startsWith("http")) {
                            store.addMusicFreeSubscription(url)
                            newSubUrl = ""
                            syncing = true
                            scope.launch {
                                engine.syncSubscriptions(force = true)
                                syncing = false
                            }
                        } else {
                            Toast.makeText(context, "请输入有效的 http/https 订阅链接", Toast.LENGTH_SHORT).show()
                        }
                    },
                    fontSize = 12.sp,
                    contentPadding = PaddingValues(horizontal = 14.dp, vertical = 10.dp)
                )
            }

            // 已订阅地址
            if (subscriptions.isNotEmpty()) {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("订阅源 (${subscriptions.size})", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = colors.muted)
                    subscriptions.forEach { sub ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .background(colors.chip.copy(alpha = 0.45f))
                                .padding(horizontal = 10.dp, vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text(sub, fontSize = 11.sp, color = colors.muted, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                            if (subscriptions.size > 1) {
                                Icon(
                                    Icons.Filled.Close,
                                    contentDescription = "删除订阅",
                                    tint = colors.faint,
                                    modifier = Modifier.size(16.dp).clickable { store.removeMusicFreeSubscription(sub) }
                                )
                            }
                        }
                    }
                }
            }

            // 插件开关列表
            LazyColumn(
                modifier = Modifier.heightIn(max = 320.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                items(plugins, key = { it.url }) { plugin ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .clickable { store.toggleMusicFreePlugin(plugin.url) }
                            .padding(horizontal = 8.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(plugin.name, fontSize = 14.sp, fontWeight = FontWeight.Medium, color = colors.content)
                            Text(
                                "v${plugin.version} · ${if (plugin.url.contains("Huibq")) "多平台整合" else "插件聚合源"}",
                                fontSize = 11.sp,
                                color = colors.faint,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                        Switch(
                            checked = plugin.enabled,
                            onCheckedChange = { store.toggleMusicFreePlugin(plugin.url) }
                        )
                    }
                }
            }
        }
    }
}
