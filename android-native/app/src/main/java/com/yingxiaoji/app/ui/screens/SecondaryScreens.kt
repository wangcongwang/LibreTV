package com.yingxiaoji.app.ui.screens

import androidx.annotation.OptIn
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.common.MediaItem
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.PlayerView
import com.yingxiaoji.app.BuildConfig
import com.yingxiaoji.app.data.download.NativeDownloadManager
import com.yingxiaoji.app.data.model.HistoryEntry
import com.yingxiaoji.app.data.model.LiveChannel
import com.yingxiaoji.app.data.model.MusicFreePluginItem
import com.yingxiaoji.app.data.model.Track
import com.yingxiaoji.app.data.network.ApiClient
import com.yingxiaoji.app.data.store.AppConstants
import com.yingxiaoji.app.data.store.AppStore
import com.yingxiaoji.app.data.store.DirectDefaults
import com.yingxiaoji.app.musicfree.MusicFreePluginEngine
import com.yingxiaoji.app.player.AudioPlayerManager
import com.yingxiaoji.app.ui.components.resolveContentType
import com.yingxiaoji.app.ui.components.episodeUnitOf
import com.yingxiaoji.app.ui.components.episodeLabelOf
import com.yingxiaoji.app.ui.components.compactEpisodeLabel
import com.yingxiaoji.app.ui.components.LogoMark
import com.yingxiaoji.app.ui.components.SmartImage
import com.yingxiaoji.app.ui.components.YxjTabChips
import com.yingxiaoji.app.ui.components.formatDurationSec
import com.yingxiaoji.app.ui.theme.LocalYxjColors
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import com.yingxiaoji.app.ui.components.GradientPillButton

private data class UnifiedHistoryItem(
    val id: String,
    val isMusic: Boolean,
    val isShortDrama: Boolean = false,
    val title: String,
    val subtitle: String,
    val pic: String?,
    val ts: Long,
    val durationSec: Long,
    val episodeLabel: String,
    val progress: Float,
    val track: Track?,
    val entry: HistoryEntry?
)

private fun historyGroupOf(ts: Long): String {
    val cal = java.util.Calendar.getInstance()
    val startOfToday = cal.apply {
        set(java.util.Calendar.HOUR_OF_DAY, 0); set(java.util.Calendar.MINUTE, 0)
        set(java.util.Calendar.SECOND, 0); set(java.util.Calendar.MILLISECOND, 0)
    }.timeInMillis
    return when {
        ts >= startOfToday -> "今天"
        ts >= startOfToday - 86_400_000L -> "昨天"
        else -> "更早"
    }
}

private fun relativeTime(ts: Long): String {
    val diff = (System.currentTimeMillis() - ts).coerceAtLeast(0L)
    return when {
        diff < 60_000L -> "刚才"
        diff < 3_600_000L -> "${diff / 60_000L}分钟前"
        diff < 86_400_000L -> "${diff / 3_600_000L}小时前"
        diff < 172_800_000L -> "昨天"
        else -> "${diff / 86_400_000L}天前"
    }
}

@Composable
fun HistoryScreen(
    api: ApiClient,
    store: AppStore,
    audioManager: AudioPlayerManager,
    downloadManager: NativeDownloadManager,
    onBack: () -> Unit,
    onResumeHistory: (HistoryEntry) -> Unit
) {
    val colors = LocalYxjColors.current
    val history by store.history.collectAsState()
    val recentTracks by store.recentTracks.collectAsState()
    val favorites by store.favoriteTracks.collectAsState()
    var actionTrack by remember { mutableStateOf<Track?>(null) }
    var filter by remember { mutableStateOf("all") }
    var showClearDialog by remember { mutableStateOf(false) }

    val items = remember(history, recentTracks) {
        val now = System.currentTimeMillis()
        val videos = history.map { h ->
            UnifiedHistoryItem(
                id = "v_${h.id}",
                isMusic = false,
                isShortDrama = h.isShortDrama,
                title = h.title,
                subtitle = "已观看 · ${relativeTime(h.timestamp)} | ${resolveContentType(h.typeName, h.title, h.isShortDrama, h.totalEpisodes).label}",
                pic = h.pic,
                ts = h.timestamp,
                durationSec = h.duration,
                episodeLabel = if (h.totalEpisodes > 0) {
                    val u = episodeUnitOf(h.typeName, h.title, h.isShortDrama, h.totalEpisodes)
                    if (u == "期" && h.episodeName.isNotBlank()) compactEpisodeLabel(episodeLabelOf(u, h.episodeIndex, h.episodeName))
                    else "第 ${h.episodeIndex + 1}/${h.totalEpisodes}$u"
                } else "",
                progress = if (h.duration > 0) (h.playbackPosition.toFloat() / h.duration).coerceIn(0f, 1f) else 0f,
                track = null,
                entry = h
            )
        }
        val music = recentTracks.mapIndexed { idx, t ->
            UnifiedHistoryItem(
                id = "m_${t.uniqueKey()}",
                isMusic = true,
                title = t.name,
                subtitle = listOfNotNull(
                    t.artist.takeIf { it.isNotBlank() },
                    t.album.takeIf { it.isNotBlank() },
                    "刚才"
                ).joinToString(" · "),
                pic = com.yingxiaoji.app.data.catalog.MusicCatalog.trackCoverUrl(t),
                ts = now - idx * 1000L,
                durationSec = (t.duration ?: 0).toLong(),
                episodeLabel = "",
                progress = 0f,
                track = t,
                entry = null
            )
        }
        (videos + music).sortedByDescending { it.ts }
    }
    val counts = remember(items) {
        mapOf(
            "all" to items.size,
            "video" to items.count { !it.isMusic && !it.isShortDrama },
            "drama" to items.count { !it.isMusic && it.isShortDrama },
            "music" to items.count { it.isMusic }
        )
    }
    val filtered = remember(items, filter) {
        when (filter) {
            "video" -> items.filter { !it.isMusic && !it.isShortDrama }
            "drama" -> items.filter { !it.isMusic && it.isShortDrama }
            "music" -> items.filter { it.isMusic }
            else -> items
        }
    }

    if (showClearDialog) {
        AlertDialog(
            onDismissRequest = { showClearDialog = false },
            title = { Text("清空观看历史") },
            text = { Text("将同时清除视频观看记录与最近播放的歌曲，且不可恢复。") },
            confirmButton = {
                GradientPillButton(
                    text = "清空",
                    onClick = {
                        store.clearHistory()
                        store.clearRecentTracks()
                        showClearDialog = false
                    },
                    contentPadding = PaddingValues(horizontal = 20.dp, vertical = 8.dp)
                )
            },
            dismissButton = {
                GradientPillButton(
                    text = "取消",
                    onClick = { showClearDialog = false },
                    contentPadding = PaddingValues(horizontal = 20.dp, vertical = 8.dp)
                )
            }
        )
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.homeBgBrush)
            .statusBarsPadding()
    ) {
        // 顶栏：返回 + 观看历史 + 管理
        Box(modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = onBack) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "返回", tint = colors.content)
                }
                Text("观看历史", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = colors.content)
            }
            if (items.isNotEmpty()) {
                IconButton(
                    onClick = { showClearDialog = true },
                    modifier = Modifier.align(Alignment.CenterEnd).size(40.dp)
                ) {
                    Icon(Icons.Filled.Edit, contentDescription = "管理观看历史", tint = colors.content, modifier = Modifier.size(19.dp))
                }
            }
        }

        // 分类胶囊：全部 / 视频 / 音乐（统一 Tab 样式）
        val pills = listOf("all" to "全部", "video" to "视频", "drama" to "短剧", "music" to "音乐")
            .map { (id, label) -> id to "$label (${counts[id] ?: 0})" }
        YxjTabChips(
            tabs = pills,
            selected = filter,
            onSelect = { filter = it },
            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 4.dp)
        )

        if (filtered.isEmpty()) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text("暂无观看历史", color = colors.faint, fontSize = 14.sp)
            }
        } else {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(start = 12.dp, end = 12.dp, top = 8.dp, bottom = 120.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                listOf("今天", "昨天", "更早").forEach { group ->
                    val groupItems = filtered.filter { historyGroupOf(it.ts) == group }
                    if (groupItems.isNotEmpty()) {
                        item(key = "g_$group") {
                            Text(
                                group,
                                fontSize = 16.sp,
                                fontWeight = FontWeight.Bold,
                                color = colors.content,
                                modifier = Modifier.padding(start = 6.dp, top = 10.dp, bottom = 4.dp)
                            )
                        }
                        items(groupItems, key = { it.id }) { item ->
                            HistoryUnifiedRow(
                                item = item,
                                api = api,
                                favorite = item.track?.let { tr -> favorites.any { it.favoriteKey() == tr.favoriteKey() } } == true,
                                onPlay = {
                                    val t = item.track
                                    if (t != null) {
                                        audioManager.play(t, recentTracks)
                                    } else {
                                        item.entry?.let(onResumeHistory)
                                    }
                                },
                                onToggleFavorite = { item.track?.let { store.toggleFavorite(it) } },
                                onMore = { item.track?.let { actionTrack = it } }
                            )
                        }
                    }
                }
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
private fun HistoryUnifiedRow(
    item: UnifiedHistoryItem,
    api: ApiClient,
    favorite: Boolean,
    onPlay: () -> Unit,
    onToggleFavorite: () -> Unit,
    onMore: () -> Unit = {}
) {
    val colors = LocalYxjColors.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(18.dp))
            .background(colors.surface)
            .clickable(onClick = onPlay)
            .padding(10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Box(
            modifier = Modifier
                .size(62.dp)
                .clip(RoundedCornerShape(14.dp))
                .background(colors.chip)
        ) {
            SmartImage(item.pic, api, item.title, Modifier.fillMaxSize(), fallbackText = item.title)
        }
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(
                item.title,
                fontSize = 15.sp,
                fontWeight = FontWeight.SemiBold,
                color = colors.content,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Text(
                item.subtitle,
                fontSize = 11.5.sp,
                color = colors.muted,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            if (!item.isMusic && item.episodeLabel.isNotBlank()) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .height(3.dp)
                            .clip(CircleShape)
                            .background(colors.chip)
                    ) {
                        Box(
                            modifier = Modifier
                                .fillMaxHeight()
                                .fillMaxWidth(item.progress.coerceIn(0.02f, 1f))
                                .clip(CircleShape)
                                .background(colors.purple)
                        )
                    }
                    Text(item.episodeLabel, fontSize = 10.5.sp, color = colors.faint)
                }
            }
        }
        Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(2.dp)) {
            if (item.durationSec > 0) {
                Text(formatDurationSec(item.durationSec), fontSize = 11.5.sp, color = colors.faint)
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (item.isMusic) {
                    IconButton(onClick = onToggleFavorite, modifier = Modifier.size(30.dp)) {
                        Icon(
                            if (favorite) Icons.Filled.Favorite else Icons.Filled.FavoriteBorder,
                            contentDescription = if (favorite) "取消收藏" else "收藏",
                            tint = if (favorite) Color(0xFFF43F5E) else colors.faint,
                            modifier = Modifier.size(17.dp)
                        )
                    }
                    IconButton(onClick = onMore, modifier = Modifier.size(30.dp)) {
                        Icon(
                            Icons.Filled.MoreHoriz,
                            contentDescription = "更多",
                            tint = colors.faint,
                            modifier = Modifier.size(18.dp)
                        )
                    }
                }
                Box(
                    modifier = Modifier
                        .size(32.dp)
                        .clip(CircleShape)
                        .background(colors.chip)
                        .clickable(onClick = onPlay),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(Icons.Filled.PlayArrow, contentDescription = "播放", tint = colors.content, modifier = Modifier.size(17.dp))
                }
            }
        }
    }
}

@Composable
fun FavoritesScreen(
    api: ApiClient,
    store: AppStore,
    audioManager: AudioPlayerManager,
    downloadManager: NativeDownloadManager,
    onBack: () -> Unit
) {
    val colors = LocalYxjColors.current
    val favorites by store.favoriteTracks.collectAsState()
    val playerState by audioManager.state.collectAsState()
    var actionTrack by remember { mutableStateOf<Track?>(null) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.musicBgBrush)
            .statusBarsPadding()
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            IconButton(onClick = onBack) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "返回", tint = colors.content)
            }
            Text(
                "我的收藏",
                fontSize = 20.sp,
                fontWeight = FontWeight.Bold,
                color = colors.content,
                modifier = Modifier.padding(start = 2.dp)
            )
        }

        // 大胶囊操作按钮：播放全部 / 随机播放
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            FavoriteActionButton(
                text = "播放全部",
                icon = Icons.Filled.PlayArrow,
                modifier = Modifier.weight(1f)
            ) {
                favorites.firstOrNull()?.let { audioManager.play(it, favorites) }
            }
            FavoriteActionButton(
                text = "随机播放",
                icon = Icons.Filled.Shuffle,
                modifier = Modifier.weight(1f)
            ) {
                val shuffled = favorites.shuffled()
                shuffled.firstOrNull()?.let { audioManager.play(it, shuffled) }
            }
        }

        if (favorites.isEmpty()) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text("暂无收藏歌曲，去听歌页点亮红心吧", color = colors.faint, fontSize = 14.sp)
            }
        } else {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 10.dp),
                verticalArrangement = Arrangement.spacedBy(2.dp)
            ) {
                items(favorites, key = { it.uniqueKey() }) { t ->
                    val isCur = playerState.current?.uniqueKey() == t.uniqueKey()
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(14.dp))
                            .clickable {
                                if (isCur) audioManager.toggle() else audioManager.play(t, favorites)
                            }
                            .padding(horizontal = 8.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        Box(
                            modifier = Modifier
                                .size(56.dp)
                                .clip(RoundedCornerShape(12.dp))
                                .background(colors.chip)
                        ) {
                            SmartImage(
                                com.yingxiaoji.app.data.catalog.MusicCatalog.trackCoverUrl(t),
                                api,
                                t.name,
                                Modifier.fillMaxSize(),
                                fallbackText = t.name
                            )
                        }
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(
                                t.name,
                                fontSize = 15.5.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = if (isCur) colors.purple else colors.content,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                t.artist.ifBlank { "未知歌手" },
                                fontSize = 12.5.sp,
                                color = colors.muted,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                        t.duration?.takeIf { it > 0 }?.let {
                            Text(formatDurationSec(it.toLong()), fontSize = 12.sp, color = colors.faint)
                        }
                        IconButton(
                            onClick = { store.toggleFavorite(t) },
                            modifier = Modifier.size(32.dp)
                        ) {
                            Icon(
                                Icons.Filled.Favorite,
                                contentDescription = "取消收藏",
                                tint = Color(0xFFF43F5E),
                                modifier = Modifier.size(19.dp)
                            )
                        }
                        IconButton(
                            onClick = { actionTrack = t },
                            modifier = Modifier.size(32.dp)
                        ) {
                            Icon(
                                Icons.Filled.MoreHoriz,
                                contentDescription = "更多",
                                tint = colors.faint,
                                modifier = Modifier.size(19.dp)
                            )
                        }
                    }
                }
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
private fun FavoriteActionButton(
    text: String,
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    modifier: Modifier = Modifier,
    onClick: () -> Unit
) {
    val colors = LocalYxjColors.current
    Row(
        modifier = modifier
            .height(46.dp)
            .clip(RoundedCornerShape(16.dp))
            .background(colors.surface)
            .border(1.dp, colors.line, RoundedCornerShape(16.dp))
            .clickable(onClick = onClick),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Icon(icon, contentDescription = null, tint = colors.content, modifier = Modifier.size(18.dp))
        Spacer(Modifier.width(6.dp))
        Text(text, fontSize = 14.sp, fontWeight = FontWeight.Medium, color = colors.content)
    }
}

@OptIn(UnstableApi::class)
@Composable
fun LiveScreen(
    api: ApiClient,
    store: AppStore,
    onBack: () -> Unit,
    onOpenSources: () -> Unit
) {
    val context = LocalContext.current
    val colors = LocalYxjColors.current
    val liveSources by store.liveSources.collectAsState()
    val selectedKey by store.selectedLiveKey.collectAsState()

    val currentSource = liveSources.find { it.key == selectedKey } ?: liveSources.firstOrNull()
    var channels by remember { mutableStateOf<List<LiveChannel>>(emptyList()) }
    var groups by remember { mutableStateOf<List<String>>(emptyList()) }
    var activeGroup by remember { mutableStateOf("全部") }
    var currentChannel by remember { mutableStateOf<LiveChannel?>(null) }
    var loading by remember { mutableStateOf(false) }

    val player = remember {
        // 直连直播流时带上浏览器 UA，部分 IPTV 源会拒绝 ExoPlayer 默认 UA。
        val httpFactory = DefaultHttpDataSource.Factory()
            .setUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/122.0.0.0 Safari/537.36")
            .setConnectTimeoutMs(15_000)
            .setReadTimeoutMs(15_000)
            .setAllowCrossProtocolRedirects(true)
        ExoPlayer.Builder(context, DefaultMediaSourceFactory(context).setDataSourceFactory(httpFactory)).build()
    }
    DisposableEffect(Unit) {
        onDispose { player.release() }
    }

    LaunchedEffect(currentSource?.url) {
        val url = currentSource?.url ?: return@LaunchedEffect
        loading = true
        runCatching { api.fetchLivePlaylist(url) }.onSuccess { res ->
            channels = res.channels
            groups = listOf("全部") + res.groups
            if (currentChannel == null && res.channels.isNotEmpty()) {
                currentChannel = res.channels.first()
            }
        }
        loading = false
    }

    LaunchedEffect(currentChannel?.url) {
        val chUrl = currentChannel?.url ?: return@LaunchedEffect
        player.setMediaItem(MediaItem.fromUri(chUrl))
        player.prepare()
        player.playWhenReady = true
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.homeBgBrush)
            .statusBarsPadding()
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = onBack) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "返回", tint = colors.content)
                }
                Text(currentChannel?.name ?: "电视直播", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = colors.content)
            }
            GradientPillButton(
                text = "直播源",
                onClick = onOpenSources,
                contentPadding = PaddingValues(horizontal = 14.dp, vertical = 6.dp)
            )
        }

        Box(modifier = Modifier.fillMaxWidth().aspectRatio(16f / 9f).background(Color.Black)) {
            if (currentChannel != null) {
                AndroidView(
                    factory = { ctx ->
                        PlayerView(ctx).apply {
                            this.player = player
                            useController = true
                        }
                    },
                    modifier = Modifier.fillMaxSize()
                )
            } else {
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    Text(
                        if (liveSources.isEmpty()) "请先在数据源管理中添加 M3U 直播源" else "请选择频道",
                        color = Color.White.copy(alpha = 0.7f),
                        fontSize = 13.sp
                    )
                }
            }
        }

        if (groups.isNotEmpty()) {
            LazyRow(
                contentPadding = PaddingValues(horizontal = 14.dp, vertical = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                items(groups) { g ->
                    val active = activeGroup == g
                    Box(
                        modifier = Modifier
                            .clip(CircleShape)
                            .background(if (active) colors.purple else colors.surface)
                            .clickable { activeGroup = g }
                            .padding(horizontal = 12.dp, vertical = 6.dp)
                    ) {
                        Text(g, fontSize = 12.sp, color = if (active) Color.White else colors.muted)
                    }
                }
            }
        }

        val visibleChannels = remember(channels, activeGroup) {
            if (activeGroup == "全部") channels else channels.filter { it.group == activeGroup }
        }

        if (loading && channels.isEmpty()) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = colors.purple)
            }
        } else {
            LazyColumn(
                contentPadding = PaddingValues(14.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                items(visibleChannels) { ch ->
                    val active = currentChannel?.id == ch.id
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(if (active) colors.purple.copy(alpha = 0.12f) else colors.surface)
                            .border(1.dp, if (active) colors.purple else colors.line, RoundedCornerShape(12.dp))
                            .clickable { currentChannel = ch }
                            .padding(horizontal = 14.dp, vertical = 12.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(ch.name, fontSize = 14.sp, fontWeight = if (active) FontWeight.Bold else FontWeight.Medium, color = colors.content)
                        if (!ch.group.isNullOrBlank()) {
                            Text(ch.group, fontSize = 11.sp, color = colors.faint)
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun SourceManagerScreen(
    api: ApiClient,
    store: AppStore,
    musicFreeEngine: MusicFreePluginEngine,
    onBack: () -> Unit
) {
    val colors = LocalYxjColors.current
    val scope = rememberCoroutineScope()
    val customSources by store.customSources.collectAsState()
    val envSources by store.envSources.collectAsState()
    val selectedKeys by store.selectedKeys.collectAsState()
    val vodSubscriptions by store.vodSubscriptions.collectAsState()
    val liveSources by store.liveSources.collectAsState()
    val selectedLiveKey by store.selectedLiveKey.collectAsState()
    val audioSubscriptions by store.musicFreeSubscriptions.collectAsState()
    val musicFreePlugins by store.musicFreePlugins.collectAsState()

    var addOpen by remember { mutableStateOf(false) }
    var addType by remember { mutableStateOf("vod") } // "vod" / "vod_sub" / "live" / "audio"
    var nameInput by remember { mutableStateOf("") }
    var urlInput by remember { mutableStateOf("") }
    var testMsg by remember { mutableStateOf<String?>(null) }
    var syncingVod by remember { mutableStateOf(false) }
    var syncingAudio by remember { mutableStateOf(false) }
    var testingAll by remember { mutableStateOf(false) }
    var speedResults by remember { mutableStateOf<Map<String, Pair<Boolean, Int>>>(emptyMap()) }

    fun refreshVodSubscriptions() {
        if (syncingVod) return
        syncingVod = true
        scope.launch {
            val res = runCatching {
                api.syncTvBoxSubscriptions(force = true)
            }.getOrNull()
            syncingVod = false
            testMsg = if (res != null) {
                if (res.first + res.second > 0) {
                    "TVBox 接口同步完成：${res.first} 个点播源、${res.second} 个直播源"
                } else {
                    "接口已请求完成，但没有提取到可用站点，接口可能已失效"
                }
            } else {
                "TVBox 接口同步失败，请检查网络"
            }
        }
    }

    fun refreshAudioSubscriptions() {
        if (syncingAudio) return
        syncingAudio = true
        scope.launch {
            val res = runCatching {
                musicFreeEngine.syncSubscriptions(force = true)
            }.getOrNull()
            syncingAudio = false
            testMsg = if (res != null) {
                "已同步 ${res.size} 个音频插件"
            } else {
                "音频订阅同步失败，请检查网络"
            }
        }
    }

    val uniqueSubscriptions = remember(audioSubscriptions) {
        audioSubscriptions.distinctBy { it.lowercase() }
    }
    // 同名插件只保留一个入口，优先保留已启用的，其次优先 Huibq 源。
    val uniqueAudioPlugins = remember(musicFreePlugins) {
        musicFreePlugins.asSequence()
            .filter { it.name.isNotBlank() && it.url.isNotBlank() }
            .filter { it.name.trim().lowercase() !in AppConstants.HIDDEN_AUDIO_PLUGIN_NAMES }
            .sortedWith(
                compareByDescending<MusicFreePluginItem> { it.enabled }
                    .thenByDescending { it.url.contains("Huibq/keep-alive") }
                    .thenBy { it.name.lowercase() }
            )
            .distinctBy { it.name.trim().lowercase() }
            .toList()
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.homeBgBrush)
            .statusBarsPadding()
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = onBack) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "返回", tint = colors.content)
                }
                Text("数据源管理", fontSize = 18.sp, fontWeight = FontWeight.Bold, color = colors.content)
            }
            GradientPillButton(
                text = "+ 添加源",
                onClick = {
                    nameInput = ""
                    urlInput = ""
                    addType = "vod"
                    addOpen = true
                },
                contentPadding = PaddingValues(horizontal = 14.dp, vertical = 6.dp)
            )
        }

        if (testMsg != null) {
            Text(
                testMsg ?: "",
                color = colors.accent,
                fontSize = 12.sp,
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp)
            )
        }

        LazyColumn(
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            item {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text("点播采集源（${envSources.size + customSources.size}）", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = colors.content)
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                        GradientPillButton(
                            text = if (testingAll) "测速中..." else "一键测速",
                            onClick = {
                                if (!testingAll) {
                                    val all = envSources + customSources
                                    if (all.isNotEmpty()) {
                                        testingAll = true
                                        speedResults = emptyMap()
                                        testMsg = "正在测速 ${all.size} 个点播源..."
                                        scope.launch {
                                            val results = coroutineScope {
                                                all.map { src ->
                                                    async { src.key to api.testSource(src.url) }
                                                }.awaitAll()
                                            }.toMap()
                                            speedResults = results
                                            testingAll = false
                                            val failedManaged = results
                                                .filter {
                                                    !it.value.first &&
                                                        it.key != "hhduc" &&
                                                        (it.key.startsWith("env_") || it.key.startsWith("tvbox_"))
                                                }
                                                .keys
                                            val ok = results.values.count { it.first }
                                            if (ok > 0 && failedManaged.isNotEmpty()) {
                                                val failedUrls = all
                                                    .filter { it.key in failedManaged }
                                                    .map { it.url }
                                                store.blockVodUrls(failedUrls)
                                                store.removeEnvSources(failedManaged)
                                                speedResults = results.filterKeys { it !in failedManaged }
                                                testMsg = "测速完成：已移除 ${failedManaged.size} 个不通的源，剩余 $ok 个可用"
                                            } else {
                                                testMsg = "测速完成：$ok/${all.size} 个点播源可用"
                                            }
                                        }
                                    }
                                }
                            },
                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 5.dp)
                        )
                        Text(
                            "恢复内置",
                            fontSize = 12.sp,
                            color = colors.accent,
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .clickable {
                                    store.restoreDefaultSources()
                                    speedResults = emptyMap()
                                    testMsg = "已恢复内置点播源，测速确认不通的不会放回"
                                }
                                .padding(horizontal = 8.dp, vertical = 4.dp)
                        )
                    }
                }
            }
            items(envSources + customSources) { src ->
                val checked = src.key in selectedKeys
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(14.dp))
                        .background(colors.surface)
                        .border(1.dp, colors.line, RoundedCornerShape(14.dp))
                        .clickable { store.toggleSourceSelected(src.key) }
                        .padding(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Checkbox(checked = checked, onCheckedChange = { store.toggleSourceSelected(src.key) })
                    Column(modifier = Modifier.weight(1f)) {
                        Text(src.name, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = colors.content)
                        Text(src.url, fontSize = 11.sp, color = colors.faint, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    val speed = speedResults[src.key]
                    when {
                        speed != null -> Text(
                            if (speed.first) "${speed.second}ms" else "不通",
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Medium,
                            color = if (speed.first) Color(0xFF22C55E) else Color(0xFFEF4444)
                        )
                        testingAll -> Text("测速中", fontSize = 11.sp, color = colors.faint)
                    }
                    if (src.key.startsWith("custom_")) {
                        IconButton(onClick = { store.removeCustomSource(src.key) }, modifier = Modifier.size(32.dp)) {
                            Icon(Icons.Filled.DeleteOutline, contentDescription = "删除", tint = Color(0xFFEF4444), modifier = Modifier.size(18.dp))
                        }
                    }
                }
            }

            item {
                Spacer(Modifier.height(4.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        "TVBox 多仓订阅（${vodSubscriptions.size}）",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = colors.muted
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            if (syncingVod) "同步中..." else "刷新订阅",
                            fontSize = 12.sp,
                            color = colors.accent,
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .clickable { refreshVodSubscriptions() }
                                .padding(horizontal = 6.dp, vertical = 4.dp)
                        )
                        Text(
                            "恢复内置",
                            fontSize = 12.sp,
                            color = colors.accent,
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .clickable {
                                    store.restoreDefaultVodSubscriptions()
                                    testMsg = "已恢复内置点播多仓订阅"
                                    refreshVodSubscriptions()
                                }
                                .padding(horizontal = 6.dp, vertical = 4.dp)
                        )
                        Text(
                            "+ 添加多仓",
                            fontSize = 12.sp,
                            color = colors.accent,
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .clickable {
                                    nameInput = ""
                                    urlInput = ""
                                    addType = "vod_sub"
                                    addOpen = true
                                }
                                .padding(horizontal = 6.dp, vertical = 4.dp)
                        )
                    }
                }
            }
            items(vodSubscriptions.distinctBy { it.lowercase() }) { sub ->
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(colors.chip.copy(alpha = 0.45f))
                        .padding(horizontal = 10.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("TVBox 点播多仓", fontSize = 12.sp, color = colors.content)
                        Text(sub, fontSize = 11.sp, color = colors.faint, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    if (vodSubscriptions.size > 1) {
                        IconButton(onClick = { store.removeVodSubscription(sub) }, modifier = Modifier.size(32.dp)) {
                            Icon(Icons.Filled.DeleteOutline, contentDescription = "删除点播多仓", tint = Color(0xFFEF4444), modifier = Modifier.size(18.dp))
                        }
                    }
                }
            }

            item {
                Spacer(Modifier.height(8.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("TVBox 接口（${vodSubscriptions.size}）", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = colors.content)
                        Text(
                            "自动提取接口里的 AppleCMS 站点，不支持 spider/jar",
                            fontSize = 11.sp,
                            color = colors.faint
                        )
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                        GradientPillButton(
                            text = if (syncingVod) "同步中..." else "同步接口",
                            onClick = { refreshVodSubscriptions() },
                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 5.dp)
                        )
                        Text(
                            "恢复内置",
                            fontSize = 12.sp,
                            color = colors.accent,
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .clickable {
                                    store.restoreDefaultVodSubscriptions()
                                    testMsg = "已恢复内置 TVBox 接口"
                                    refreshVodSubscriptions()
                                }
                                .padding(horizontal = 8.dp, vertical = 4.dp)
                        )
                    }
                }
            }
            items(vodSubscriptions) { sub ->
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(14.dp))
                        .background(colors.surface)
                        .border(1.dp, colors.line, RoundedCornerShape(14.dp))
                        .padding(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            DirectDefaults.tvboxInterfaceName(sub),
                            fontSize = 14.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = colors.content
                        )
                        Text(sub, fontSize = 11.sp, color = colors.faint, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    if (syncingVod) {
                        Text("同步中", fontSize = 11.sp, color = colors.faint)
                    }
                    IconButton(
                        onClick = { store.removeVodSubscription(sub) },
                        modifier = Modifier.size(32.dp)
                    ) {
                        Icon(
                            Icons.Filled.DeleteOutline,
                            contentDescription = "删除 TVBox 接口",
                            tint = Color(0xFFEF4444),
                            modifier = Modifier.size(18.dp)
                        )
                    }
                }
            }

            item {
                Spacer(Modifier.height(8.dp))
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("IPTV 直播源（${liveSources.size}）", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = colors.content)
                        Text(
                            "恢复内置",
                            fontSize = 12.sp,
                            color = colors.accent,
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .clickable {
                                    store.restoreDefaultLiveSources()
                                    testMsg = "已恢复内置直播源"
                                }
                                .padding(horizontal = 8.dp, vertical = 4.dp)
                        )
                    }
                    GradientPillButton(
                        text = "+ 添加直播源",
                        onClick = {
                            nameInput = ""
                            urlInput = ""
                            addType = "live"
                            addOpen = true
                        },
                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 5.dp)
                    )
                }
            }
            items(liveSources) { lsrc ->
                val isSelectedLive = lsrc.key == selectedLiveKey
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(14.dp))
                        .background(if (isSelectedLive) colors.purple.copy(alpha = 0.08f) else colors.surface)
                        .border(1.dp, if (isSelectedLive) colors.purple else colors.line, RoundedCornerShape(14.dp))
                        .clickable { store.selectLiveSource(lsrc.key) }
                        .padding(12.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text(lsrc.name, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = colors.content)
                            if (isSelectedLive) {
                                Text("当前", fontSize = 10.sp, color = colors.purple, fontWeight = FontWeight.Bold)
                            }
                        }
                        Text(lsrc.url, fontSize = 11.sp, color = colors.faint, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    IconButton(onClick = { store.removeLiveSource(lsrc.key) }, modifier = Modifier.size(32.dp)) {
                        Icon(Icons.Filled.DeleteOutline, contentDescription = "删除", tint = Color(0xFFEF4444), modifier = Modifier.size(18.dp))
                    }
                }
            }

            item {
                Spacer(Modifier.height(8.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("音频数据源（${uniqueAudioPlugins.size}）", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = colors.content)
                        Text(
                            "MusicFree 插件音源",
                            fontSize = 11.sp,
                            color = colors.faint
                        )
                    }
                    Column(horizontalAlignment = Alignment.End) {
                        GradientPillButton(
                            text = "+ 添加音频源",
                            onClick = {
                                nameInput = ""
                                urlInput = ""
                                addType = "audio"
                                addOpen = true
                            },
                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 5.dp)
                        )
                        Text(
                            if (syncingAudio) "同步中..." else "刷新订阅",
                            fontSize = 11.sp,
                            color = colors.accent,
                            modifier = Modifier
                                .padding(top = 5.dp, end = 2.dp)
                                .clickable { refreshAudioSubscriptions() }
                        )
                    }
                }
            }

            item {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        "订阅地址（${uniqueSubscriptions.size}）",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = colors.muted
                    )
                    Text(
                        "恢复内置",
                        fontSize = 12.sp,
                        color = colors.accent,
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .clickable {
                                store.restoreDefaultMusicFreeSubscriptions()
                                testMsg = "已恢复内置音频订阅"
                                refreshAudioSubscriptions()
                            }
                            .padding(horizontal = 8.dp, vertical = 4.dp)
                    )
                }
            }
            items(uniqueSubscriptions) { sub ->
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(colors.chip.copy(alpha = 0.45f))
                        .padding(horizontal = 10.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("MusicFree 订阅源", fontSize = 12.sp, color = colors.content)
                        Text(sub, fontSize = 11.sp, color = colors.faint, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    if (uniqueSubscriptions.size > 1) {
                        IconButton(onClick = { store.removeMusicFreeSubscription(sub) }, modifier = Modifier.size(32.dp)) {
                            Icon(Icons.Filled.DeleteOutline, contentDescription = "删除音频订阅", tint = Color(0xFFEF4444), modifier = Modifier.size(18.dp))
                        }
                    }
                }
            }

            item {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text("音频插件源", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = colors.muted)
                    Text(
                        "已启用 ${uniqueAudioPlugins.count { it.enabled }} / ${uniqueAudioPlugins.size}",
                        fontSize = 11.sp,
                        color = colors.faint
                    )
                }
            }
            if (uniqueAudioPlugins.isEmpty()) {
                item {
                    Text(
                        "暂无音频插件，点“刷新订阅”同步。",
                        fontSize = 12.sp,
                        color = colors.faint,
                        modifier = Modifier.padding(vertical = 6.dp)
                    )
                }
            }
            items(uniqueAudioPlugins, key = { it.url }) { plugin ->
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(colors.surface)
                        .border(1.dp, colors.line, RoundedCornerShape(12.dp))
                        .clickable { store.toggleMusicFreePlugin(plugin.url) }
                        .padding(horizontal = 10.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(plugin.name, fontSize = 13.5.sp, fontWeight = FontWeight.Medium, color = colors.content)
                        Text(
                            "v${plugin.version} · ${plugin.subscriptionUrl.substringAfter("://").substringBefore("/").ifBlank { "本地插件" }}",
                            fontSize = 10.5.sp,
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

    if (addOpen) {
        AlertDialog(
            onDismissRequest = { addOpen = false },
            title = {
                Text(
                    when (addType) {
                        "vod" -> "添加 AppleCMS 点播源"
                        "vod_sub" -> "添加 TVBox 多仓订阅"
                        "live" -> "添加 M3U / TXT 直播源"
                        else -> "添加音频订阅源"
                    }
                )
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (addType != "audio" && addType != "vod_sub") {
                        OutlinedTextField(
                            value = nameInput,
                            onValueChange = { nameInput = it },
                            label = { Text("名称") },
                            singleLine = true
                        )
                    }
                    OutlinedTextField(
                        value = urlInput,
                        onValueChange = { urlInput = it },
                        label = {
                            Text(
                                when (addType) {
                                    "audio" -> "plugins.json 订阅地址"
                                    "vod_sub" -> "tvbox JSON 订阅地址"
                                    else -> "接口/订阅地址"
                                }
                            )
                        },
                        singleLine = true
                    )
                }
            },
            confirmButton = {
                GradientPillButton(
                    text = "添加",
                    onClick = {
                        val valid = if (addType == "audio" || addType == "vod_sub") {
                            urlInput.trim().startsWith("http://") || urlInput.trim().startsWith("https://")
                        } else {
                            nameInput.isNotBlank() && urlInput.isNotBlank()
                        }
                        if (valid) {
                            when (addType) {
                                "vod" -> store.addCustomSource(nameInput, urlInput)
                                "vod_sub" -> {
                                    store.addVodSubscription(urlInput)
                                    refreshVodSubscriptions()
                                }
                                "live" -> store.addLiveSource(nameInput, urlInput)
                                else -> {
                                    store.addMusicFreeSubscription(urlInput)
                                    syncingAudio = true
                                    scope.launch {
                                        val res = runCatching {
                                            musicFreeEngine.syncSubscriptions(force = true)
                                        }.getOrNull()
                                        syncingAudio = false
                                        testMsg = if (res != null) {
                                            "已添加并同步 ${res.size} 个音频插件"
                                        } else {
                                            "订阅已添加，但同步失败，请检查网络"
                                        }
                                    }
                                }
                            }
                            addOpen = false
                        }
                    },
                    contentPadding = PaddingValues(horizontal = 20.dp, vertical = 8.dp)
                )
            },
            dismissButton = {
                GradientPillButton(
                    text = "取消",
                    onClick = { addOpen = false },
                    contentPadding = PaddingValues(horizontal = 20.dp, vertical = 8.dp)
                )
            }
        )
    }
}

@Composable
fun AboutScreen(onBack: () -> Unit) {
    val colors = LocalYxjColors.current
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.homeBgBrush)
            .statusBarsPadding()
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            IconButton(onClick = onBack) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "返回", tint = colors.content)
            }
            Text("关于影小集", fontSize = 18.sp, fontWeight = FontWeight.Bold, color = colors.content)
        }
        Column(
            modifier = Modifier.fillMaxSize().padding(24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Spacer(Modifier.height(24.dp))
            LogoMark(Modifier.size(64.dp))
            Text("影小集", fontSize = 22.sp, fontWeight = FontWeight.Bold, color = colors.content)
            Text("Android 原生版 v${BuildConfig.VERSION_NAME}", fontSize = 13.sp, color = colors.muted)
            Spacer(Modifier.height(12.dp))
            Text(
                "影小集是一款集影视搜索、短剧、在线听歌、电视直播与本地离线下载于一体的全能媒体平台，基于 Jetpack Compose 与 Media3 原生构建。",
                fontSize = 13.5.sp,
                color = colors.muted,
                lineHeight = 20.sp
            )
        }
    }
}

@Composable
fun MusicRankScreen(
    api: ApiClient,
    store: AppStore,
    audioManager: AudioPlayerManager,
    downloadManager: NativeDownloadManager,
    onBack: () -> Unit
) {
    val colors = LocalYxjColors.current
    val recentTracks by store.recentTracks.collectAsState()
    val favorites by store.favoriteTracks.collectAsState()
    val playCounts by store.playCounts.collectAsState()
    val playerState by audioManager.state.collectAsState()
    var tab by remember { mutableStateOf("week") }
    var actionTrack by remember { mutableStateOf<Track?>(null) }

    val rankList = remember(tab, recentTracks, favorites, playCounts) {
        val known = (recentTracks + favorites + com.yingxiaoji.app.data.catalog.MusicCatalog.TRACKS)
            .distinctBy { it.favoriteKey() }
        val base = if (tab == "week") {
            known.filter { (playCounts[it.favoriteKey()] ?: 0L) > 0L }
        } else {
            known
        }
        base.sortedWith(
            compareByDescending<Track> { playCounts[it.favoriteKey()] ?: 0L }
                .thenBy { it.name }
        ).take(if (tab == "week") 30 else 50)
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.musicBgBrush)
            .statusBarsPadding()
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = onBack) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "返回", tint = colors.content)
                }
                Text("听歌排行", fontSize = 18.sp, fontWeight = FontWeight.Bold, color = colors.content)
            }
            GradientPillButton(
                text = "播放全部",
                onClick = { rankList.firstOrNull()?.let { audioManager.play(it, rankList) } },
                contentPadding = PaddingValues(horizontal = 14.dp, vertical = 6.dp)
            )
        }

        YxjTabChips(
            tabs = listOf("week" to "最近一周", "all" to "所有时间"),
            selected = tab,
            onSelect = { tab = it },
            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 4.dp)
        )

        LazyColumn(
            contentPadding = PaddingValues(horizontal = 14.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            itemsIndexed(rankList) { idx, t ->
                val isFav = favorites.any { it.favoriteKey() == t.favoriteKey() }
                val isCur = playerState.current?.uniqueKey() == t.uniqueKey()
                TrackRowItem(
                    index = idx + 1,
                    track = t,
                    active = isCur,
                    playing = playerState.playing,
                    favorite = isFav,
                    api = api,
                    playCount = playCounts[t.favoriteKey()] ?: 0L,
                    onPlay = { if (isCur) audioManager.toggle() else audioManager.play(t, rankList) },
                    onToggleFavorite = { store.toggleFavorite(t) },
                    onDownload = { downloadManager.enqueueTrack(t) },
                    onMore = { actionTrack = t }
                )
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
