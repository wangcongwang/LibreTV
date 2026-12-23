package com.yingxiaoji.app.ui.screens

import android.view.KeyEvent
import com.yingxiaoji.app.TvPlaybackKeys
import com.yingxiaoji.app.TvSupport

import android.app.Activity
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.res.Configuration
import android.media.audiofx.LoudnessEnhancer
import android.net.Uri
import android.provider.Settings

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.*
import androidx.compose.material.icons.outlined.BookmarkBorder
import androidx.compose.material.icons.outlined.FavoriteBorder
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import com.yingxiaoji.app.data.download.NativeDownloadManager
import com.yingxiaoji.app.data.model.*
import com.yingxiaoji.app.data.network.ApiClient
import com.yingxiaoji.app.data.store.AppStore
import com.yingxiaoji.app.player.ActiveCast
import com.yingxiaoji.app.player.CastController
import com.yingxiaoji.app.player.CastMode
import com.yingxiaoji.app.player.CastRemote
import com.yingxiaoji.app.player.CastSession
import com.yingxiaoji.app.player.DlnaCastManager
import com.yingxiaoji.app.player.DlnaDevice
import com.yingxiaoji.app.ui.components.formatDurationSec
import com.yingxiaoji.app.ui.components.episodeUnitOf
import com.yingxiaoji.app.ui.components.episodeLabelOf
import com.yingxiaoji.app.ui.components.compactEpisodeLabel
import com.yingxiaoji.app.ui.theme.LocalYxjColors
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import com.yingxiaoji.app.ui.components.GradientPillButton
import com.yingxiaoji.app.ui.components.SmartImage
import com.yingxiaoji.app.ui.components.tvFocusHighlight

/**
 * 视频/短剧下载完成后，从详情、收藏、历史或短剧页再次播放时优先使用本地文件。
 * 旧任务没有 source/vod 元数据，因此同时按标题、集数和下载时的真实播放地址兜底匹配。
 */
private fun findLocalVideoPath(
    downloads: List<DownloadTaskEntry>,
    rawUrl: String,
    title: String,
    index: Int,
    episodeCount: Int,
    sourceKey: String? = null,
    vodId: String? = null
): String? {
    fun key(value: String): String = value.lowercase()
        .replace(Regex("[\\s\\-–—_·•，。、【】（）()《》:：]+"), "")
        .trim()

    fun urlKey(value: String): String = value.substringBefore('#').substringBefore('?').trimEnd('/')

    fun episodeOf(value: String): Int? =
        Regex("第\\s*0*(\\d+)\\s*[集话期]").find(value)?.groupValues?.getOrNull(1)?.toIntOrNull()

    fun baseTitleOf(value: String): String {
        val ep = Regex("第\\s*0*(\\d+)\\s*[集话期]").find(value)
        val base = if (ep == null) value else value.substring(0, ep.range.first)
        return key(base)
    }

    val candidates = downloads.asSequence()
        .filter { it.status == "completed" && it.category != "music" }
        .filter { !it.localPath.isNullOrBlank() && java.io.File(it.localPath).exists() }
        .sortedByDescending { it.createdAt }
        .toList()
    if (candidates.isEmpty()) return null

    // 1) 新版下载任务带 sourceKey/vodId/集数，优先精确命中，换签名地址也不会跑回网络。
    if (!sourceKey.isNullOrBlank() && !vodId.isNullOrBlank()) {
        candidates.firstOrNull {
            it.sourceKey == sourceKey && it.vodId == vodId &&
                (it.episodeIndex == null || it.episodeIndex == index)
        }?.localPath?.let { return it }
    }

    // 2) 原始播放地址完全相同；签名地址只比协议+域名+路径，忽略会变化的 query。
    if (rawUrl.isNotBlank() && !rawUrl.startsWith("file:")) {
        val rawDecoded = Uri.decode(rawUrl)
        candidates.firstOrNull {
            it.url == rawUrl || it.url == rawDecoded ||
                urlKey(it.url) == urlKey(rawDecoded)
        }?.localPath?.let { return it }
    }

    val currentEpisode = episodeOf(title) ?: if (episodeCount > 1) index + 1 else null
    val currentBase = baseTitleOf(title)
    val exactTitle = key(title)

    // 3) 标题完全一致（单集视频 / 下载标题就是当前标题）。
    candidates.firstOrNull { key(it.title) == exactTitle }?.localPath?.let { return it }

    // 4) 同一部剧的同集：兼容“第1集 / 第01集 / 第1话”等写法。
    candidates.firstOrNull {
        val taskEpisode = episodeOf(it.title)
        currentEpisode != null && taskEpisode == currentEpisode &&
            baseTitleOf(it.title) == currentBase
    }?.localPath?.let { return it }

    // 5) 旧任务兜底：同一标题前缀，且集数对得上；单集视频要求任务标题里没有“第N集”。
    return candidates.firstOrNull {
        val t = key(it.title)
        val taskEpisode = episodeOf(it.title)
        currentBase.isNotBlank() && baseTitleOf(it.title) == currentBase &&
            (
                (currentEpisode != null && taskEpisode == currentEpisode) ||
                    (currentEpisode == null && episodeCount <= 1 && !t.contains("第"))
                )
    }?.localPath
}

@OptIn(ExperimentalMaterial3Api::class)
@androidx.annotation.OptIn(UnstableApi::class)
@Composable
fun WatchScreen(
    sourceKey: String,
    sourceUrl: String?,
    vodId: String,
    title: String,
    initialIndex: Int,
    initialEpisodes: List<String>,
    pic: String?,
    directUrl: String?,
    forcePortrait: Boolean = false,
    typeName: String = "",
    onSearch: (String) -> Unit = {},
    /** 从首页“回到视频”进来：默认展开投屏遥控面板 */
    openCastRemote: Boolean = false,
    api: ApiClient,
    store: AppStore,
    downloadManager: NativeDownloadManager,
    onBack: () -> Unit,
    onHome: () -> Unit
) {
    val context = LocalContext.current
    val activity = context as? Activity
    val colors = LocalYxjColors.current
    val settings by store.settings.collectAsState()
    val skipMarks by store.skipMarks.collectAsState()
    val downloads by store.downloads.collectAsState()

    var episodes by remember { mutableStateOf(initialEpisodes) }
    var currentIndex by remember { mutableIntStateOf(initialIndex) }
    var videoTitle by remember { mutableStateOf(title) }
    var coverUrl by remember { mutableStateOf(pic) }
    var currentSourceKey by remember { mutableStateOf(sourceKey) }
    var currentVodId by remember { mutableStateOf(vodId) }
    var currentSourceUrl by remember { mutableStateOf(sourceUrl) }

    var reversed by remember { mutableStateOf(false) }
    // TV 版进入播放页直接全屏播放，在播放器上可换源/选集
    var isFullscreen by remember { mutableStateOf(TvSupport.isTvFlavor) }
    var isLandscape by remember { mutableStateOf(TvSupport.isTvFlavor) }
    var playerControlsVisible by remember { mutableStateOf(true) }
    var episodeSheetOpen by remember { mutableStateOf(false) }
    var speed by remember { mutableFloatStateOf(1.0f) }
    var qualityHeights by remember { mutableStateOf<List<Int>>(emptyList()) }
    var selectedQualityHeight by remember { mutableIntStateOf(0) } // 0 = 自动
    var switchOpen by remember { mutableStateOf(false) }
    var skipPanelOpen by remember { mutableStateOf(false) }
    var castOpen by remember { mutableStateOf(false) }
    var videoInfo by remember { mutableStateOf<VideoInfo?>(null) }
    var descExpanded by remember { mutableStateOf(false) }
    var related by remember { mutableStateOf<List<DoubanItem>>(emptyList()) }
    var relatedFor by remember { mutableStateOf("") }
    val activeCast by CastSession.active.collectAsState()
    val castPlayback by CastSession.playback.collectAsState()
    // 电视正在播的就是当前这一集：本地播放器不自动出声，避免手机和电视双重声音
    val castingThisEpisode = activeCast?.let {
        it.vodId == currentVodId && it.sourceKey == currentSourceKey && it.episodeIndex == currentIndex
    } == true
    val castScope = rememberCoroutineScope()

    var castRemoteOpen by remember { mutableStateOf(false) }
    var castRemoteShown by remember { mutableStateOf(false) }
    LaunchedEffect(openCastRemote, activeCast?.vodId) {
        // 从首页投屏悬浮球点进来：直接弹出轻量遥控面板，不再跳设备扫描那一堆
        if (openCastRemote && !castRemoteShown && activeCast != null) {
            castRemoteOpen = true
            castRemoteShown = true
        }
    }

    // 短剧强制竖屏播放，全屏也不横过来
    LaunchedEffect(forcePortrait) {
        // TV 版固定横屏，不因短剧强制竖屏
        if (forcePortrait && !TvSupport.isTvFlavor) activity?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
    }

    // Fetch detail if episodes weren't passed
    LaunchedEffect(currentSourceKey, currentVodId) {
        if (currentVodId.isNotBlank() && directUrl.isNullOrBlank()) {
            val src = store.resolveSource(currentSourceKey, currentSourceUrl)
            if (src != null) {
                runCatching { api.fetchDetail(currentVodId, src) }.onSuccess { d ->
                    videoInfo = d.videoInfo
                    if (episodes.isEmpty()) episodes = d.episodes
                    if (videoTitle.isBlank()) videoTitle = d.videoInfo.title ?: "未知视频"
                    if (coverUrl.isNullOrBlank()) coverUrl = d.videoInfo.cover
                }
            }
        }
    }

    // 相关推荐：按当前片名同类目拉一页豆瓣热门，点卡片回到搜索
    LaunchedEffect(currentVodId, currentSourceKey, typeName, videoInfo?.typeName) {
        // 从“本地下载”进入时不再请求任何在线推荐，断网也能直接播放本地文件。
        if (sourceKey == "local" || directUrl?.let {
                it.startsWith("file:") || it.startsWith("content:") ||
                    (it.startsWith("/") && java.io.File(it).exists())
            } == true
        ) return@LaunchedEffect
        val tn = videoInfo?.typeName?.takeIf { it.isNotBlank() } ?: typeName
        if (related.isNotEmpty() && relatedFor == tn) return@LaunchedEffect
        val (category, tag) = when {
            tn.contains("动漫") || tn.contains("动画") -> "tv" to "动画"
            tn.contains("综艺") -> "tv" to "综艺"
            tn.contains("纪录") -> "tv" to "纪录片"
            tn.contains("剧") || tn.contains("短剧") -> "tv" to "热门"
            else -> "movie" to "热门"
        }
        runCatching { api.fetchDouban(category, tag, 0, 12) }.onSuccess { list ->
            related = list.filter { it.title.isNotBlank() && it.title != videoTitle }.take(10)
            relatedFor = tn
        }
    }

    val rawUrl = remember(episodes, currentIndex, directUrl) {
        if (episodes.isNotEmpty()) {
            episodes[currentIndex.coerceIn(0, episodes.lastIndex)]
        } else {
            directUrl ?: ""
        }
    }
    // HH影视返回的是 hh://vodId/nid 占位地址，真正播放前再换签名地址。
    val localPath = remember(rawUrl, videoTitle, currentIndex, episodes.size, downloads, currentSourceKey, currentVodId) {
        findLocalVideoPath(
            downloads, rawUrl, videoTitle, currentIndex, episodes.size,
            sourceKey = currentSourceKey,
            vodId = currentVodId
        )
    }
    val localVideoUri = localPath?.let { Uri.fromFile(java.io.File(it)).toString() }
    // 本地下载任务：HLS 分片累计的整片时长，播放器元数据偏短时作为兜底
    val localEntry = downloads.firstOrNull { it.localPath == localPath }
    var playableUrl by remember(rawUrl, localVideoUri) {
        mutableStateOf(
            localVideoUri ?: when {
                rawUrl.startsWith("hh://") -> ""
                rawUrl.startsWith("/") && java.io.File(rawUrl).exists() ->
                    android.net.Uri.fromFile(java.io.File(rawUrl)).toString()
                else -> rawUrl
            }
        )
    }
    var resolving by remember(rawUrl, localVideoUri) { mutableStateOf(false) }
    var resolveError by remember(rawUrl, localVideoUri) { mutableStateOf<String?>(null) }

    // 综艺按“期”、其余按“集”；typeName 固定后全页文案统一
    val epUnit = episodeUnitOf(videoInfo?.typeName ?: typeName, videoTitle, forcePortrait, episodes.size)
    // 综艺期号取片源的更新日期（第20261212期），取不到再退回序号
    val epNames = videoInfo?.episodeNames.orEmpty()
    val epLabelOf: (Int) -> String = { idx -> episodeLabelOf(epUnit, idx, epNames.getOrNull(idx)) }
    val currentEpLabel = epLabelOf(currentIndex)

    // “缓存全集”：整季按集数顺序入队，下载器同时最多跑 5 集，其余显示“等待下载”
    val cacheAllScope = rememberCoroutineScope()
    val cacheAllEpisodes: (String) -> Unit = { category ->
        val targets = episodes.withIndex().filter { it.value.isNotBlank() }
        if (targets.isEmpty()) {
            android.widget.Toast.makeText(context, "还没有获取到剧集地址", android.widget.Toast.LENGTH_SHORT).show()
        } else {
            android.widget.Toast.makeText(context, "正在解析 ${targets.size}$epUnit 地址…", android.widget.Toast.LENGTH_SHORT).show()
            cacheAllScope.launch {
                val queued = mutableListOf<Int>()
                targets.chunked(4).forEach { chunk ->
                    val resolved = coroutineScope {
                        chunk.map { (idx, epUrl) ->
                            async {
                                idx to if (isDirectMediaUrl(epUrl)) epUrl else api.resolvePlayUrl(epUrl)
                            }
                        }.awaitAll()
                    }
                    resolved.sortedBy { it.first }.forEach { (idx, resolvedUrl) ->
                        val realUrl = resolvedUrl ?: return@forEach
                        val label = if (episodes.size > 1) " ${epLabelOf(idx)}" else ""
                        downloadManager.enqueueVideo(
                            "$videoTitle$label",
                            realUrl,
                            category = category,
                            pic = coverUrl,
                            sourceKey = currentSourceKey,
                            vodId = currentVodId,
                            episodeIndex = idx,
                            totalEpisodes = episodes.size,
                            typeName = videoInfo?.typeName ?: typeName
                        )
                        queued.add(idx)
                    }
                }
                android.widget.Toast.makeText(
                    context,
                    "已加入全集下载队列（共 ${queued.size}$epUnit，最多同时下载 5 集）",
                    android.widget.Toast.LENGTH_SHORT
                ).show()
            }
        }
    }

    LaunchedEffect(rawUrl, localVideoUri) {
        val directLocal = rawUrl.startsWith("file:") || rawUrl.startsWith("content:") ||
            (rawUrl.startsWith("/") && java.io.File(rawUrl).exists())
        if (localVideoUri != null || directLocal) {
            playableUrl = localVideoUri ?: rawUrl
            resolving = false
            resolveError = null
            return@LaunchedEffect
        }
        resolving = true
        resolveError = null
        val resolved = api.resolvePlayUrl(rawUrl)
        playableUrl = resolved.orEmpty()
        if (resolved.isNullOrBlank()) {
            resolveError = "播放地址解析失败"
        }
        resolving = false
    }

    var isPlayerPlaying by remember { mutableStateOf(false) }
    var isPlayerBuffering by remember { mutableStateOf(true) }
    var playerPosMs by remember { mutableLongStateOf(0L) }
    var playerDurMs by remember { mutableLongStateOf(0L) }

    // ExoPlayer instance
    val player = remember {
        // 直连片源时统一浏览器 UA，减少采集站 / CDN 的 403。
        val httpFactory = DefaultHttpDataSource.Factory()
            .setUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/122.0.0.0 Safari/537.36")
            .setConnectTimeoutMs(15_000)
            .setReadTimeoutMs(15_000)
            .setAllowCrossProtocolRedirects(true)
        val dataSourceFactory = DefaultDataSource.Factory(context, httpFactory)
        ExoPlayer.Builder(context, DefaultMediaSourceFactory(context).setDataSourceFactory(dataSourceFactory))
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(C.USAGE_MEDIA)
                    .setContentType(C.AUDIO_CONTENT_TYPE_MOVIE)
                    .build(),
                true
            )
            // 断开蓝牙/有线耳机时系统发出 ACTION_AUDIO_BECOMING_NOISY，播放器自动暂停，避免切外放继续播放
            .setHandleAudioBecomingNoisy(true)
            .build()
    }
    // 播放时保持 CPU/网络唤醒（配合 KEEP_SCREEN_ON，避免 TV 待机时断流）
    DisposableEffect(player) {
        runCatching { player.setWakeMode(androidx.media3.common.C.WAKE_MODE_NETWORK) }
        onDispose { }
    }

    val episodePlayKey = "$currentSourceKey|$currentVodId|$currentIndex"
    // 切集/换源瞬间立即停掉并清空上一集：进度条立刻归零，
    // 同时避免新集地址解析期间旧集继续播放，把旧集进度写进新一集。
    LaunchedEffect(episodePlayKey, rawUrl, localVideoUri) {
        runCatching {
            player.stop()
            player.clearMediaItems()
        }
        playerPosMs = 0L
        playerDurMs = 0L
        isPlayerPlaying = false
        isPlayerBuffering = true
    }
    var lastStartedPlayKey by remember { mutableStateOf<String?>(null) }

    // Volume boost via LoudnessEnhancer
    DisposableEffect(settings.volumeBoost) {
        val enhancer = runCatching {
            LoudnessEnhancer(player.audioSessionId).apply {
                setTargetGain(if (settings.volumeBoost) 900 else 0)
                enabled = settings.volumeBoost
            }
        }.getOrNull()
        onDispose { enhancer?.release() }
    }

    // Save history entry
    LaunchedEffect(currentSourceKey, currentVodId, currentIndex, videoTitle) {
        if (currentVodId.isNotBlank()) {
            store.upsertHistory(
                HistoryEntry(
                    id = "${currentSourceKey}_$currentVodId",
                    sourceKey = currentSourceKey,
                    sourceUrl = currentSourceUrl,
                    vodId = currentVodId,
                    title = videoTitle,
                    pic = coverUrl,
                    episodeIndex = currentIndex,
                    totalEpisodes = episodes.size,
                    playbackPosition = store.getProgress(currentSourceKey, currentVodId, currentIndex),
                    isShortDrama = forcePortrait,
                    typeName = typeName,
                    episodeName = epNames.getOrNull(currentIndex).orEmpty()
                )
            )
        }
    }

    // Load media & restore position
    LaunchedEffect(episodePlayKey, playableUrl) {
        if (playableUrl.isNotBlank()) {
            val switched = lastStartedPlayKey != null && lastStartedPlayKey != episodePlayKey
            lastStartedPlayKey = episodePlayKey
            selectedQualityHeight = 0
            // 换集/换源时清掉上一集固定清晰度的轨道覆盖，让新片源重新自适应
            player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
                .clearOverridesOfType(C.TRACK_TYPE_VIDEO)
                .setMaxVideoSize(Int.MAX_VALUE, Int.MAX_VALUE)
                .build()
            player.setMediaItem(MediaItem.fromUri(playableUrl))
            if (switched) {
                // 主动切换集数/片源后一律从头播放，并清掉该集可能残留的旧进度
                store.clearProgress(currentSourceKey, currentVodId, currentIndex)
                player.seekTo(0L)
            } else {
                val savedSec = store.getProgress(currentSourceKey, currentVodId, currentIndex)
                if (savedSec > 3L) {
                    player.seekTo(savedSec * 1000L)
                }
            }
            player.prepare()
            // 这一集正在电视上投屏：手机端只做遥控器，不再本地播放出声
            player.playWhenReady = !castingThisEpisode
        }
    }

    LaunchedEffect(castingThisEpisode) {
        if (castingThisEpisode) player.pause()
    }

    // 监听播放器实际拿到的视频轨道，清晰度菜单只列真实存在的档位
    DisposableEffect(player) {
        val listener = object : Player.Listener {
            override fun onTracksChanged(tracks: Tracks) {
                val heights = tracks.groups
                    .filter { it.type == C.TRACK_TYPE_VIDEO }
                    .flatMap { group ->
                        (0 until group.length).mapNotNull { index ->
                            group.getTrackFormat(index).height.takeIf { it > 0 }
                        }
                    }
                    .distinct()
                    .sortedDescending()
                qualityHeights = heights
                if (selectedQualityHeight != 0 && selectedQualityHeight !in heights) {
                    selectedQualityHeight = 0
                }
            }
        }
        player.addListener(listener)
        onDispose { player.removeListener(listener) }
    }

    fun selectQuality(height: Int) {
        val builder = player.trackSelectionParameters.buildUpon()
            .clearOverridesOfType(C.TRACK_TYPE_VIDEO)
            .setTrackTypeDisabled(C.TRACK_TYPE_VIDEO, false)
        // 向下兼容：所选清晰度精确轨道不存在时，自动退到不高于它的最高档；都没有就选最低档
        val target = if (height <= 0) 0 else when {
            qualityHeights.contains(height) -> height
            else -> qualityHeights.filter { it <= height }.maxOrNull() ?: qualityHeights.minOrNull() ?: 0
        }
        selectedQualityHeight = target
        if (target <= 0) {
            builder.setMaxVideoSize(Int.MAX_VALUE, Int.MAX_VALUE)
        } else {
            // 限制最高分辨率 ≤ 目标档：即使切档也只会向下选，避免高码率卡顿
            builder.setMaxVideoSize(Int.MAX_VALUE, target)
            var matched = false
            player.currentTracks.groups.forEach { group ->
                if (group.type != C.TRACK_TYPE_VIDEO) return@forEach
                for (index in 0 until group.length) {
                    if (group.getTrackFormat(index).height == target) {
                        builder.addOverride(
                            TrackSelectionOverride(group.mediaTrackGroup, index)
                        )
                        matched = true
                        break
                    }
                }
            }
            if (!matched) builder.setMaxVideoSize(Int.MAX_VALUE, target)
        }
        player.trackSelectionParameters = builder.build()
    }

    LaunchedEffect(speed) {
        player.setPlaybackSpeed(speed)
    }

    // Autoplay next listener + progress saver
    DisposableEffect(player, currentIndex, episodes.size, settings.autoplayNext) {
        val listener = object : Player.Listener {
            override fun onPlaybackStateChanged(playbackState: Int) {
                if (playbackState == Player.STATE_ENDED && settings.autoplayNext && currentIndex < episodes.size - 1) {
                    currentIndex++
                }
            }
        }
        player.addListener(listener)
        onDispose { player.removeListener(listener) }
    }

    // Periodic progress & skip-mark enforcement
    val markKey = remember(videoTitle, currentSourceKey, currentVodId) {
        videoTitle.ifBlank { "$currentSourceKey:$currentVodId" }
    }
    LaunchedEffect(player, currentIndex, markKey, settings.autoSkipSegments) {
        while (true) {
            delay(1000)
            val posSec = player.currentPosition / 1000L
            val durSec = (player.duration / 1000L).coerceAtLeast(0L)
            if (player.isPlaying && currentVodId.isNotBlank()) {
                store.updateProgress(currentSourceKey, currentVodId, currentIndex, posSec, durSec)
            }
            if (settings.autoSkipSegments && durSec > 10L) {
                val mark = skipMarks[markKey]
                if (mark != null && mark.enabled) {
                    for (seg in mark.segments) {
                        if (seg.type == "opening" && posSec in 0 until seg.end) {
                            player.seekTo(seg.end * 1000L)
                            break
                        } else if (seg.type == "middle" && posSec in seg.start until seg.end) {
                            player.seekTo(seg.end * 1000L)
                            break
                        } else if (seg.type == "ending" && seg.tailSeconds != null) {
                            val startAt = durSec - seg.tailSeconds
                            if (posSec >= startAt && startAt > 10L) {
                                if (settings.autoplayNext && currentIndex < episodes.size - 1) {
                                    currentIndex++
                                } else {
                                    player.pause()
                                }
                                break
                            }
                        }
                    }
                }
            }
        }
    }

    DisposableEffect(Unit) {
        onDispose {
            if (!TvSupport.isTvFlavor) activity?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
            player.release()
        }
    }

    fun setPlayerOrientation(landscape: Boolean) {
        isLandscape = landscape
        // TV 版本来就是横屏，不再切换方向
        if (TvSupport.isTvFlavor) return
        activity?.requestedOrientation = if (landscape) {
            ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        } else {
            ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
        }
    }

    // 普通视频全屏 = 横屏；退出全屏 = 回竖屏。
    fun toggleFullscreen() {
        val next = !isFullscreen
        isFullscreen = next
        setPlayerOrientation(next)
    }

    // 播放器旋转按钮：竖屏进入横屏，再按回竖屏；短剧页也允许旋转。
    fun toggleRotation() {
        val next = !isLandscape
        isFullscreen = next
        setPlayerOrientation(next)
    }

    // 播放时保持屏幕常亮（FLAG_KEEP_SCREEN_ON 同时阻止系统屏保/休眠）；暂停/退出页面恢复系统策略
    DisposableEffect(isPlayerPlaying, activity) {
        val win = activity?.window
        if (isPlayerPlaying) {
            win?.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        } else if (!TvSupport.isTvFlavor) {
            win?.clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
        onDispose {
            if (!TvSupport.isTvFlavor) {
                win?.clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            }
        }
    }

    // TV 待机/切后台再回来：之前正在播放则自动续播，并恢复屏幕常亮
    val watchLifecycleOwner = androidx.compose.ui.platform.LocalLifecycleOwner.current
    DisposableEffect(watchLifecycleOwner, player, activity) {
        var resumeOnForeground = false
        val observer = androidx.lifecycle.LifecycleEventObserver { _, event ->
            when (event) {
                androidx.lifecycle.Lifecycle.Event.ON_PAUSE -> {
                    resumeOnForeground = player.isPlaying || player.playWhenReady
                    if (!TvSupport.isTvFlavor) {
                        activity?.window?.clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                    }
                }
                androidx.lifecycle.Lifecycle.Event.ON_RESUME -> {
                    if (resumeOnForeground && !player.isPlaying) {
                        runCatching { player.play() }
                    }
                    resumeOnForeground = false
                    if (TvSupport.isTvFlavor || player.isPlaying || player.playWhenReady) {
                        activity?.window?.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                    }
                }
                else -> {}
            }
        }
        watchLifecycleOwner.lifecycle.addObserver(observer)
        onDispose { watchLifecycleOwner.lifecycle.removeObserver(observer) }
    }
    val effectiveDurMs = if (localVideoUri != null && (localEntry?.totalDuration ?: 0L) > 0L) {
        maxOf(playerDurMs, (localEntry?.totalDuration ?: 0L) * 1000L)
    } else {
        playerDurMs
    }
    var isBookmarked by remember { mutableStateOf(false) }
    var hideControlsTick by remember { mutableIntStateOf(0) }
    // 快进/快退等临时反馈唤出的控制栏：很快自动隐藏，恢复干净画面
    var controlsBrief by remember { mutableStateOf(false) }

    var stallCount by remember { mutableIntStateOf(0) }
    var stallWindowStart by remember { mutableLongStateOf(0L) }
    DisposableEffect(player) {
        val uiListener = object : Player.Listener {
            override fun onIsPlayingChanged(isPlaying: Boolean) {
                isPlayerPlaying = isPlaying
            }

            override fun onPlaybackStateChanged(playbackState: Int) {
                isPlayerBuffering = playbackState == Player.STATE_BUFFERING
                if (playbackState == Player.STATE_READY) {
                    playerDurMs = player.duration.coerceAtLeast(0L)
                }
                if (playbackState == Player.STATE_BUFFERING) {
                    val now = android.os.SystemClock.elapsedRealtime()
                    if (now - stallWindowStart > 20_000L) {
                        stallWindowStart = now
                        stallCount = 0
                    }
                    stallCount++
                    // 固定清晰度下短时间内连续缓冲（网络/解码跟不上）：自动向下兼容降一档
                    if (selectedQualityHeight > 0 && stallCount >= 2) {
                        stallCount = 0
                        val lower = qualityHeights.filter { it < selectedQualityHeight }.maxOrNull() ?: 0
                        if (lower != selectedQualityHeight) {
                            selectQuality(lower)
                            android.widget.Toast.makeText(
                                context,
                                if (lower == 0) "当前清晰度加载较慢，已自动切到“自动”"
                                else "当前清晰度加载较慢，已自动降到 ${lower}P",
                                android.widget.Toast.LENGTH_SHORT
                            ).show()
                        }
                    }
                }
            }
        }
        player.addListener(uiListener)
        onDispose { player.removeListener(uiListener) }
    }

    LaunchedEffect(player, isPlayerPlaying) {
        while (true) {
            playerPosMs = player.currentPosition.coerceAtLeast(0L)
            playerDurMs = player.duration.coerceAtLeast(0L)
            delay(if (isPlayerPlaying) 250L else 600L)
        }
    }

    LaunchedEffect(playerControlsVisible, isPlayerPlaying, hideControlsTick, controlsBrief) {
        if (playerControlsVisible && isPlayerPlaying && !forcePortrait) {
            val delayMs = if (controlsBrief) {
                if (TvSupport.isTvFlavor) 1_200L else 1_400L
            } else {
                if (TvSupport.isTvFlavor) 8_000L else 3600L
            }
            delay(delayMs)
            playerControlsVisible = false
            controlsBrief = false
        }
    }

    fun cyclePlaybackSpeed() {
        val speeds = listOf(1.0f, 1.25f, 1.5f, 2.0f)
        val nextIdx = (speeds.indexOfFirst { kotlin.math.abs(it - speed) < 0.05f } + 1) % speeds.size
        speed = speeds[nextIdx]
        android.widget.Toast.makeText(context, "倍速 ${speed}x", android.widget.Toast.LENGTH_SHORT).show()
    }

    fun togglePlayPause() {
        // 当前这集正在电视上投：播放键直接遥控电视，避免手机本地也跟着出声
        val cast = activeCast
        if (castingThisEpisode && cast != null) {
            playerControlsVisible = true
            castScope.launch {
                CastRemote.setPlaying(cast, !castPlayback.isPlaying)
                hideControlsTick++
            }
            return
        }
        if (player.isPlaying) {
            player.pause()
            playerControlsVisible = true
            controlsBrief = false
        } else {
            player.play()
            controlsBrief = false
            hideControlsTick++
        }
    }

    // 短剧模式：04 短剧·沉浸式播放
    if (forcePortrait) {
        val posSec = playerPosMs / 1000L
        val durSec = playerDurMs / 1000L
        val totalEps = episodes.size.coerceAtLeast(1)
        val landscape = LocalConfiguration.current.orientation == Configuration.ORIENTATION_LANDSCAPE
        var cleanScreen by remember { mutableStateOf(false) }

        Box(modifier = Modifier.fillMaxSize().background(Color.Black)) {
            if (playableUrl.isNotBlank()) {
                AndroidView(
                    factory = { ctx ->
                        PlayerView(ctx).apply {
                            this.player = player
                            useController = false
                            resizeMode = AspectRatioFrameLayout.RESIZE_MODE_FIT
                        }
                    },
                    modifier = Modifier
                        .fillMaxSize()
                        .pointerInput(Unit) {
                            detectTapGestures(
                                onTap = { togglePlayPause() },
                                onDoubleTap = { togglePlayPause() }
                            )
                        }
                )
            }

            if (playableUrl.isBlank() || isPlayerBuffering) {
                Column(
                    modifier = Modifier.align(Alignment.Center),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    CircularProgressIndicator(
                        color = Color.White,
                        strokeWidth = 2.6.dp
                    )
                    if (resolveError != null) {
                        Text(
                            resolveError!!,
                            color = Color.White.copy(alpha = 0.86f),
                            fontSize = 12.sp,
                            modifier = Modifier.padding(top = 10.dp)
                        )
                    } else if (resolving) {
                        Text(
                            "正在解析播放地址…",
                            color = Color.White.copy(alpha = 0.72f),
                            fontSize = 12.sp,
                            modifier = Modifier.padding(top = 10.dp)
                        )
                    }
                }
            } else if (!isPlayerPlaying) {
                Box(
                    modifier = Modifier
                        .align(Alignment.Center)
                        .size(64.dp)
                        .clip(CircleShape)
                        .background(Color.Black.copy(alpha = 0.42f))
                        .clickable { togglePlayPause() },
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        Icons.Filled.PlayArrow,
                        contentDescription = "播放",
                        tint = Color.White.copy(alpha = 0.92f),
                        modifier = Modifier.size(38.dp)
                    )
                }
            }

            // 非清屏模式下显示所有遮罩文字与控制按钮
            AnimatedVisibility(
                visible = !cleanScreen,
                enter = fadeIn(),
                exit = fadeOut(),
                modifier = Modifier.fillMaxSize()
            ) {
                Box(modifier = Modifier.fillMaxSize()) {
                    // 顶部渐变：返回 + 剧名 · 第X集 / X/Y集 + 旋转
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .align(Alignment.TopCenter)
                            .background(
                                Brush.verticalGradient(
                                    listOf(Color.Black.copy(alpha = 0.65f), Color.Transparent)
                                )
                            )
                            .statusBarsPadding()
                            .padding(horizontal = 12.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Box(
                            modifier = Modifier
                                .size(36.dp)
                                .clip(CircleShape)
                                .clickable(onClick = onBack),
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(
                                Icons.AutoMirrored.Filled.ArrowBack,
                                contentDescription = "返回",
                                tint = Color.White,
                                modifier = Modifier.size(22.dp)
                            )
                        }
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = if (episodes.size > 1) "$videoTitle · $currentEpLabel" else videoTitle,
                                fontSize = 16.sp,
                                fontWeight = FontWeight.Bold,
                                color = Color.White,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                text = "${currentIndex + 1}/${totalEps}$epUnit",
                                fontSize = 12.sp,
                                color = Color.White.copy(alpha = 0.78f)
                            )
                        }
                        Box(
                            modifier = Modifier
                                .size(34.dp)
                                .clip(CircleShape)
                                .background(Color.Black.copy(alpha = 0.32f))
                                .clickable { toggleRotation() },
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(
                                Icons.Filled.ScreenRotation,
                                contentDescription = if (isLandscape) "退出旋转" else "旋转屏幕",
                                tint = Color.White.copy(alpha = 0.9f),
                                modifier = Modifier.size(17.dp)
                            )
                        }
                    }

                    // 底部渐变底托（保证左下角信息与底部控制栏可读）
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(280.dp)
                            .align(Alignment.BottomCenter)
                            .background(
                                Brush.verticalGradient(
                                    0.0f to Color.Transparent,
                                    0.55f to Color.Black.copy(alpha = 0.58f),
                                    1.0f to Color.Black.copy(alpha = 0.90f)
                                )
                            )
                    )

                    // 短剧只保留真正会用到的功能：清屏 / 投屏 / 倍速 / 换源 / 缓存
                    val dramaActions: @Composable () -> Unit = {
                        DramaRightActionButton(
                            icon = Icons.Filled.VisibilityOff,
                            label = "清屏",
                            tint = Color.White,
                            onClick = { cleanScreen = true }
                        )
                        DramaRightActionButton(
                            icon = Icons.Filled.Cast,
                            label = if (activeCast != null) "遥控" else "投屏",
                            tint = if (activeCast != null) colors.accent else Color.White,
                            onClick = {
                                if (activeCast != null) castRemoteOpen = true else castOpen = true
                            }
                        )
                        DramaRightActionButton(
                            icon = Icons.Filled.Speed,
                            label = "${speed}x",
                            tint = if (speed != 1.0f) Color(0xFFA855F7) else Color.White,
                            onClick = { cyclePlaybackSpeed() }
                        )
                        DramaRightActionButton(
                            icon = Icons.Filled.SwapHoriz,
                            label = "换源",
                            tint = Color.White,
                            onClick = { switchOpen = true }
                        )
                        DramaRightActionButton(
                            icon = Icons.Filled.Download,
                            label = "缓存",
                            tint = Color.White,
                            onClick = {
                                if (playableUrl.isNotBlank()) {
                                    val epLabel = if (episodes.size > 1) " $currentEpLabel" else ""
                                    downloadManager.enqueueVideo(
                                        "$videoTitle$epLabel", playableUrl,
                                        category = "drama", pic = coverUrl,
                                        sourceKey = currentSourceKey, vodId = currentVodId,
                                        episodeIndex = currentIndex, totalEpisodes = episodes.size,
                                        typeName = videoInfo?.typeName ?: typeName
                                    )
                                    android.widget.Toast.makeText(context, "已加入下载队列", android.widget.Toast.LENGTH_SHORT).show()
                                } else {
                                    android.widget.Toast.makeText(context, "正在获取播放地址，请稍候", android.widget.Toast.LENGTH_SHORT).show()
                                }
                            }
                        )
                    }

                    if (landscape) {
                        // 横屏高度紧，功能改成底部横排，避免和顶部/底部控制条叠在一起
                        Row(
                            modifier = Modifier
                                .align(Alignment.BottomEnd)
                                .navigationBarsPadding()
                                .padding(end = 14.dp, bottom = 92.dp),
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            dramaActions()
                        }
                    } else {
                        Column(
                            modifier = Modifier
                                .align(Alignment.BottomEnd)
                                .navigationBarsPadding()
                                .padding(end = 12.dp, bottom = 114.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(13.dp)
                        ) {
                            dramaActions()
                        }
                    }

                    // 左下角剧集信息区（@剧名 / 简介 / 原声）；横屏空间小，只留功能按钮
                    if (!landscape) {
                    Column(
                        modifier = Modifier
                            .align(Alignment.BottomStart)
                            .navigationBarsPadding()
                            .padding(start = 14.dp, end = 78.dp, bottom = 114.dp),
                        verticalArrangement = Arrangement.spacedBy(5.dp)
                    ) {
                        Text(
                            text = "@$videoTitle",
                            fontSize = 15.5.sp,
                            fontWeight = FontWeight.Bold,
                            color = Color.White,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        val shortDesc = videoInfo?.desc?.replace(Regex("<[^>]+>"), "")?.trim()
                            ?.takeIf { it.isNotBlank() }
                            ?: videoInfo?.remarks?.takeIf { it.isNotBlank() }
                            ?: "精彩短剧正在播放，点击右侧可清屏或投屏"
                        Text(
                            text = shortDesc,
                            fontSize = 13.sp,
                            color = Color.White.copy(alpha = 0.90f),
                            lineHeight = 18.sp,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis
                        )
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(5.dp)
                        ) {
                            Icon(
                                Icons.Filled.MusicNote,
                                contentDescription = null,
                                tint = Color.White.copy(alpha = 0.85f),
                                modifier = Modifier.size(13.dp)
                            )
                            Text(
                                text = "原声 - $videoTitle $currentEpLabel 配乐",
                                fontSize = 12.sp,
                                color = Color.White.copy(alpha = 0.82f),
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                    }

                    // 底部沉浸式控制条：选集 + 进度条 + 时间 + 下一集
                    Column(
                        modifier = Modifier
                            .align(Alignment.BottomCenter)
                            .fillMaxWidth()
                            .background(Color.Black.copy(alpha = 0.72f))
                            .navigationBarsPadding()
                            .padding(horizontal = 14.dp, vertical = 10.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Row(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(6.dp))
                                    .clickable(enabled = episodes.isNotEmpty()) { episodeSheetOpen = true }
                                    .padding(vertical = 2.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Icon(
                                    Icons.Filled.Menu,
                                    contentDescription = "选集",
                                    tint = Color.White,
                                    modifier = Modifier.size(16.dp)
                                )
                                Text(
                                    text = "选集 (${currentIndex + 1}/${totalEps}$epUnit)",
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.Medium,
                                    color = Color.White
                                )
                                Icon(
                                    Icons.Filled.KeyboardArrowDown,
                                    contentDescription = null,
                                    tint = Color.White.copy(alpha = 0.8f),
                                    modifier = Modifier.size(16.dp)
                                )
                            }
                        }

                        SleekProgressBar(
                            positionMs = playerPosMs,
                            durationMs = effectiveDurMs,
                            onSeekToMs = { target ->
                                player.seekTo(target)
                                playerPosMs = target
                            },
                            activeColor = Color.White
                        )

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(
                                    text = formatDurationSec(posSec),
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Medium,
                                    color = Color.White
                                )
                                Text(
                                    text = " / ${formatDurationSec(durSec)}",
                                    fontSize = 12.sp,
                                    color = Color.White.copy(alpha = 0.58f)
                                )
                            }

                            val hasNext = currentIndex < episodes.size - 1
                            Row(
                                modifier = Modifier
                                    .clip(CircleShape)
                                    .background(Color.White.copy(alpha = if (hasNext) 0.14f else 0.06f))
                                    .border(
                                        1.dp,
                                        Color.White.copy(alpha = if (hasNext) 0.28f else 0.12f),
                                        CircleShape
                                    )
                                    .clickable(enabled = hasNext) { currentIndex++ }
                                    .padding(horizontal = 13.dp, vertical = 5.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(2.dp)
                            ) {
                                Text(
                                    text = if (hasNext) "下一集" else "已完结",
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Medium,
                                    color = Color.White.copy(alpha = if (hasNext) 0.95f else 0.45f)
                                )
                                if (hasNext) {
                                    Icon(
                                        Icons.AutoMirrored.Filled.KeyboardArrowRight,
                                        contentDescription = null,
                                        tint = Color.White,
                                        modifier = Modifier.size(15.dp)
                                    )
                                }
                            }
                        }
                    }
                }
            }

            // 清屏模式下仅保留右下角轻量"退出清屏"按钮
            AnimatedVisibility(
                visible = cleanScreen,
                enter = fadeIn(),
                exit = fadeOut(),
                modifier = Modifier
                    .align(Alignment.BottomEnd)
                    .navigationBarsPadding()
                    .padding(end = 16.dp, bottom = 24.dp)
            ) {
                Row(
                    modifier = Modifier
                        .clip(CircleShape)
                        .background(Color.Black.copy(alpha = 0.45f))
                        .border(0.8.dp, Color.White.copy(alpha = 0.28f), CircleShape)
                        .clickable { cleanScreen = false }
                        .padding(horizontal = 12.dp, vertical = 7.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(5.dp)
                ) {
                    Icon(
                        Icons.Filled.Visibility,
                        contentDescription = "退出清屏",
                        tint = Color.White.copy(alpha = 0.92f),
                        modifier = Modifier.size(16.dp)
                    )
                    Text(
                        text = "退出清屏",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Medium,
                        color = Color.White.copy(alpha = 0.92f)
                    )
                }
            }
        }

        if (episodeSheetOpen) {
            ModalBottomSheet(
                onDismissRequest = { episodeSheetOpen = false },
                containerColor = colors.surface,
                sheetMaxWidth = if (TvSupport.isTvFlavor) 920.dp else 640.dp
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .navigationBarsPadding()
                        .padding(horizontal = 16.dp)
                        .padding(bottom = 20.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("选集（共 ${episodes.size}$epUnit）", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = colors.content)
                        if (episodes.size > 1) {
                            Text(
                                if (reversed) "正序" else "倒序",
                                fontSize = 12.5.sp,
                                color = colors.purple,
                                modifier = Modifier.clickable { reversed = !reversed }.padding(4.dp)
                            )
                        }
                    }
                    Spacer(Modifier.height(12.dp))
                    if (episodes.isEmpty()) {
                        Text("剧集信息加载中，请稍候…", fontSize = 13.sp, color = colors.muted)
                    }
                    val indices = if (reversed) episodes.indices.reversed().toList() else episodes.indices.toList()
                    // TV：弹窗打开后自动聚焦第一个集数，遥控器方向键即可在集数间移动、确认选择
                    val firstCellFocus = remember { FocusRequester() }
                    LaunchedEffect(Unit) {
                        delay(200)
                        runCatching { firstCellFocus.requestFocus() }
                    }
                    LazyVerticalGrid(
                        columns = if (TvSupport.isTvFlavor) GridCells.Adaptive(64.dp) else GridCells.Fixed(4),
                        modifier = Modifier.heightIn(max = if (TvSupport.isTvFlavor) 420.dp else 360.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        items(indices) { idx ->
                            val active = idx == currentIndex
                            // 名字太长就去掉“第/期”，再按长度缩字号，避免被裁掉
                            val cellLabel = compactEpisodeLabel(epLabelOf(idx))
                            val cellFont = when {
                                cellLabel.length <= 5 -> 12.5.sp
                                cellLabel.length <= 8 -> 11.sp
                                cellLabel.length <= 12 -> 9.5.sp
                                else -> 8.5.sp
                            }
                            Box(
                                modifier = Modifier
                                    .then(if (TvSupport.isTvFlavor && idx == indices.first()) Modifier.focusRequester(firstCellFocus) else Modifier)
                                    .height(40.dp)
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(
                                        if (active) colors.purplePinkBrush
                                        else Brush.horizontalGradient(listOf(colors.chip, colors.chip))
                                    )
                                    .clickable {
                                        currentIndex = idx
                                        episodeSheetOpen = false
                                    },
                                contentAlignment = Alignment.Center
                            ) {
                                Text(
                                    text = cellLabel,
                                    fontSize = cellFont,
                                    fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                                    color = if (active) Color.White else colors.content,
                                    maxLines = 1,
                                    textAlign = TextAlign.Center
                                )
                            }
                        }
                    }
                    if (episodes.size > 1) {
                        Spacer(Modifier.height(14.dp))
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(42.dp)
                                .clip(RoundedCornerShape(12.dp))
                                .background(colors.purplePinkBrush)
                                .clickable { cacheAllEpisodes("drama") },
                            horizontalArrangement = Arrangement.Center,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(Icons.Filled.Download, contentDescription = null, tint = Color.White, modifier = Modifier.size(17.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("缓存全集（共 ${episodes.size}$epUnit · 最多同时 5 集）", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = Color.White)
                        }
                    }
                }
            }
        }

        if (switchOpen) {
            SwitchSourceSheet(
                title = videoTitle,
                currentSourceKey = currentSourceKey,
                api = api,
                store = store,
                onPick = { newItem, newEps ->
                    currentSourceKey = newItem.sourceKey
                    currentSourceUrl = newItem.sourceUrl
                    currentVodId = newItem.vodId
                    episodes = newEps
                    if (currentIndex >= newEps.size) currentIndex = 0
                    switchOpen = false
                },
                onDismiss = { switchOpen = false }
            )
        }

        if (castOpen) {
            CastDeviceSheet(
                store = store,
                title = videoTitle,
                mediaUrl = playableUrl,
                getPositionSec = { (player.currentPosition / 1000L).coerceAtLeast(0L) },
                onPauseLocal = { player.pause() },
                onDismiss = { castOpen = false },
                castSourceKey = currentSourceKey,
                castSourceUrl = currentSourceUrl,
                castVodId = currentVodId,
                castEpisodeIndex = currentIndex,
                castTotalEpisodes = episodes.size,
                castEpisodes = episodes,
                castPic = coverUrl,
                castTypeName = videoInfo?.typeName ?: typeName,
                castPortrait = forcePortrait
            )
        }
        if (episodeSheetOpen) {
            ModalBottomSheet(
                onDismissRequest = { episodeSheetOpen = false },
                containerColor = colors.surface,
                sheetMaxWidth = if (TvSupport.isTvFlavor) 920.dp else 640.dp
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .navigationBarsPadding()
                        .padding(horizontal = 16.dp)
                        .padding(bottom = 20.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("选集（共 ${episodes.size}$epUnit）", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = colors.content)
                        if (episodes.size > 1) {
                            Text(
                                if (reversed) "正序" else "倒序",
                                fontSize = 12.5.sp,
                                color = colors.purple,
                                modifier = Modifier.clickable { reversed = !reversed }.padding(4.dp)
                            )
                        }
                    }
                    Spacer(Modifier.height(12.dp))
                    if (episodes.isEmpty()) {
                        Text("剧集信息加载中，请稍候…", fontSize = 13.sp, color = colors.muted)
                    }
                    val indices = if (reversed) episodes.indices.reversed().toList() else episodes.indices.toList()
                    // TV：弹窗打开后自动聚焦第一个集数，遥控器方向键即可在集数间移动、确认选择
                    val firstCellFocus = remember { FocusRequester() }
                    LaunchedEffect(Unit) {
                        delay(200)
                        runCatching { firstCellFocus.requestFocus() }
                    }
                    LazyVerticalGrid(
                        columns = if (TvSupport.isTvFlavor) GridCells.Adaptive(64.dp) else GridCells.Fixed(4),
                        modifier = Modifier.heightIn(max = if (TvSupport.isTvFlavor) 420.dp else 360.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        items(indices) { idx ->
                            val active = idx == currentIndex
                            // 名字太长就去掉“第/期”，再按长度缩字号，避免被裁掉
                            val cellLabel = compactEpisodeLabel(epLabelOf(idx))
                            val cellFont = when {
                                cellLabel.length <= 5 -> 12.5.sp
                                cellLabel.length <= 8 -> 11.sp
                                cellLabel.length <= 12 -> 9.5.sp
                                else -> 8.5.sp
                            }
                            Box(
                                modifier = Modifier
                                    .then(if (TvSupport.isTvFlavor && idx == indices.first()) Modifier.focusRequester(firstCellFocus) else Modifier)
                                    .height(40.dp)
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(
                                        if (active) colors.purplePinkBrush
                                        else Brush.horizontalGradient(listOf(colors.chip, colors.chip))
                                    )
                                    .clickable {
                                        currentIndex = idx
                                        episodeSheetOpen = false
                                    },
                                contentAlignment = Alignment.Center
                            ) {
                                Text(
                                    text = cellLabel,
                                    fontSize = cellFont,
                                    fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                                    color = if (active) Color.White else colors.content,
                                    maxLines = 1,
                                    textAlign = TextAlign.Center
                                )
                            }
                        }
                    }
                    if (episodes.size > 1) {
                        Spacer(Modifier.height(14.dp))
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(42.dp)
                                .clip(RoundedCornerShape(12.dp))
                                .background(colors.purplePinkBrush)
                                .clickable { cacheAllEpisodes("drama") },
                            horizontalArrangement = Arrangement.Center,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(Icons.Filled.Download, contentDescription = null, tint = Color.White, modifier = Modifier.size(17.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("缓存全集（共 ${episodes.size}$epUnit · 最多同时 5 集）", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = Color.White)
                        }
                    }
                }
            }
        }

        if (switchOpen) {
            SwitchSourceSheet(
                title = videoTitle,
                currentSourceKey = currentSourceKey,
                api = api,
                store = store,
                onPick = { newItem, newEps ->
                    currentSourceKey = newItem.sourceKey
                    currentSourceUrl = newItem.sourceUrl
                    currentVodId = newItem.vodId
                    episodes = newEps
                    if (currentIndex >= newEps.size) currentIndex = 0
                    switchOpen = false
                },
                onDismiss = { switchOpen = false }
            )
        }

        return
    }

    if (isFullscreen) {
        Box(modifier = Modifier.fillMaxSize().background(Color.Black)) {
            SleekVideoPlayer(
                player = player,
                playableUrl = playableUrl,
                isPlaying = isPlayerPlaying,
                isBuffering = isPlayerBuffering,
                posMs = playerPosMs,
                durMs = effectiveDurMs,
                controlsVisible = playerControlsVisible,
                isFullscreen = true,
                speed = speed,
                qualityHeights = qualityHeights,
                selectedQualityHeight = selectedQualityHeight,
                episodeLabel = if (episodes.size > 1) currentEpLabel else null,
                title = videoTitle,
                isCastActive = activeCast != null,
                onToggleControls = {
                    playerControlsVisible = !playerControlsVisible
                    if (playerControlsVisible) {
                        controlsBrief = false
                        hideControlsTick++
                    }
                },
                onTogglePlayPause = { togglePlayPause() },
                onSeekToMs = { target ->
                    player.seekTo(target)
                    playerPosMs = target
                    hideControlsTick++
                },
                onToggleFullscreen = { toggleFullscreen() },
                onToggleRotation = { toggleRotation() },
                onCycleSpeed = { cyclePlaybackSpeed() },
                onSelectQuality = { selectQuality(it) },
                onOpenCast = { castOpen = true },
                // TV：播放器内提供「选集 / 播放源」合并面板，可边选集边切源；手机沿用原选集/换源按钮逻辑
                onOpenEpisodes = { episodeSheetOpen = true },
                onOpenSwitchSource = if (TvSupport.isTvFlavor) null else ({ switchOpen = true }),
                onShowControls = { playerControlsVisible = true; controlsBrief = false; hideControlsTick++ },
                onShowControlsBrief = { playerControlsVisible = true; controlsBrief = true; hideControlsTick++ },
                onSeekBy = { delta ->
                    val dur = player.duration
                    val target = (player.currentPosition + delta).coerceIn(0L, if (dur > 0L) dur else Long.MAX_VALUE)
                    player.seekTo(target)
                    playerPosMs = target
                },
                keysEnabled = !episodeSheetOpen && !switchOpen && !castOpen,
                onPrevEpisode = if (episodes.size > 1) ({ if (currentIndex > 0) currentIndex-- }) else null,
                onNextEpisode = if (episodes.size > 1) ({ if (currentIndex < episodes.size - 1) currentIndex++ }) else null,
                canPrevEpisode = currentIndex > 0,
                canNextEpisode = currentIndex < episodes.size - 1,
                onSelectSpeed = { newSpeed -> speed = newSpeed },
                modifier = Modifier.fillMaxSize()
            )
            if (TvSupport.isTvFlavor && episodeSheetOpen) {
                TvEpisodeSourceSheet(
                    title = videoTitle,
                    currentSourceKey = currentSourceKey,
                    currentSourceUrl = currentSourceUrl,
                    currentVodId = currentVodId,
                    currentEpisodeIndex = currentIndex,
                    currentEpisodes = episodes,
                    currentCover = coverUrl,
                    currentTypeName = videoInfo?.typeName ?: typeName,
                    currentVideoInfo = videoInfo,
                    api = api,
                    store = store,
                    onPick = { item, newEps, idx ->
                        episodeSheetOpen = false
                        if (item.sourceKey != currentSourceKey || item.vodId != currentVodId) {
                            currentSourceKey = item.sourceKey
                            currentSourceUrl = item.sourceUrl ?: currentSourceUrl
                            currentVodId = item.vodId
                        }
                        episodes = newEps
                        if (newEps.isNotEmpty()) {
                            currentIndex = idx.coerceIn(0, newEps.lastIndex)
                        }
                    },
                    onDismiss = { episodeSheetOpen = false }
                )
            }
        }
        if (castOpen) {
            CastDeviceSheet(
                store = store,
                title = videoTitle,
                mediaUrl = playableUrl,
                getPositionSec = { (player.currentPosition / 1000L).coerceAtLeast(0L) },
                onPauseLocal = { player.pause() },
                onDismiss = { castOpen = false },
                castSourceKey = currentSourceKey,
                castSourceUrl = currentSourceUrl,
                castVodId = currentVodId,
                castEpisodeIndex = currentIndex,
                castTotalEpisodes = episodes.size,
                castEpisodes = episodes,
                castPic = coverUrl,
                castTypeName = videoInfo?.typeName ?: typeName,
                castPortrait = forcePortrait
            )
        }
        return
    }

    // 竖屏影视详情页：02 影视详情页 UI（深色顶栏 + 自定义精致播放器 + 白色信息区）
    val cfg = LocalConfiguration.current
    val playerHeight = (cfg.screenWidthDp * 9f / 16f).dp
    val listState = rememberLazyListState()
    val headerDark = Color(0xFF0D0E14)
    val sheetBg = if (colors.isDark) colors.page else Color.White

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(headerDark)
            .statusBarsPadding()
            .navigationBarsPadding()
    ) {
        // 顶栏（深色）：返回 + 居中片名 + 收藏
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(50.dp)
                .background(headerDark)
                .padding(horizontal = 10.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Box(
                modifier = Modifier
                    .size(34.dp)
                    .clip(CircleShape)
                    .clickable(onClick = onBack),
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    Icons.AutoMirrored.Filled.ArrowBack,
                    contentDescription = "返回",
                    tint = Color.White,
                    modifier = Modifier.size(21.dp)
                )
            }
            Text(
                videoTitle.ifBlank { "未知视频" },
                modifier = Modifier.weight(1f).padding(horizontal = 8.dp),
                fontSize = 16.sp,
                fontWeight = FontWeight.SemiBold,
                color = Color.White,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                textAlign = TextAlign.Center
            )
            Box(
                modifier = Modifier
                    .size(34.dp)
                    .clip(CircleShape)
                    .clickable {
                        isBookmarked = !isBookmarked
                        android.widget.Toast.makeText(
                            context,
                            if (isBookmarked) "已加入想看" else "已取消想看",
                            android.widget.Toast.LENGTH_SHORT
                        ).show()
                    },
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    if (isBookmarked) Icons.Filled.Bookmark else Icons.Outlined.BookmarkBorder,
                    contentDescription = "收藏",
                    tint = if (isBookmarked) Color(0xFFA855F7) else Color.White,
                    modifier = Modifier.size(20.dp)
                )
            }
        }

        // 16:9 精致播放器
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(playerHeight)
                .background(Color.Black)
        ) {
            SleekVideoPlayer(
                player = player,
                playableUrl = playableUrl,
                isPlaying = isPlayerPlaying,
                isBuffering = isPlayerBuffering,
                posMs = playerPosMs,
                durMs = effectiveDurMs,
                controlsVisible = playerControlsVisible,
                isFullscreen = false,
                speed = speed,
                qualityHeights = qualityHeights,
                selectedQualityHeight = selectedQualityHeight,
                episodeLabel = if (episodes.size > 1) currentEpLabel else null,
                title = videoTitle,
                isCastActive = activeCast != null,
                onToggleControls = {
                    playerControlsVisible = !playerControlsVisible
                    if (playerControlsVisible) hideControlsTick++
                },
                onTogglePlayPause = { togglePlayPause() },
                onSeekToMs = { target ->
                    player.seekTo(target)
                    playerPosMs = target
                    hideControlsTick++
                },
                onToggleFullscreen = { toggleFullscreen() },
                onToggleRotation = { toggleRotation() },
                onCycleSpeed = { cyclePlaybackSpeed() },
                onSelectQuality = { selectQuality(it) },
                onOpenCast = { castOpen = true },
                onOpenEpisodes = if (episodes.size > 1) ({ episodeSheetOpen = true }) else null,
                onOpenSwitchSource = { switchOpen = true },
                onShowControls = { playerControlsVisible = true; hideControlsTick++ },
                onPrevEpisode = if (episodes.size > 1) ({ if (currentIndex > 0) currentIndex-- }) else null,
                onNextEpisode = if (episodes.size > 1) ({ if (currentIndex < episodes.size - 1) currentIndex++ }) else null,
                canPrevEpisode = currentIndex > 0,
                canNextEpisode = currentIndex < episodes.size - 1,
                onSelectSpeed = { newSpeed -> speed = newSpeed },
                modifier = Modifier.fillMaxSize()
            )
        }

        LazyColumn(
            state = listState,
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
                .background(sheetBg)
        ) {
            // 标题 + 评分/清晰度 + 元信息 + 演职员 + 4个操作胶囊
            item {
                Column(modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 16.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            videoTitle.ifBlank { "未知视频" },
                            modifier = Modifier.weight(1f),
                            fontSize = 21.sp,
                            fontWeight = FontWeight.Bold,
                            color = colors.content,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                            lineHeight = 27.sp
                        )
                        val remark = videoInfo?.remarks?.trim().orEmpty()
                        if (remark.isNotBlank()) {
                            Spacer(Modifier.width(8.dp))
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(3.dp)
                            ) {
                                Icon(
                                    Icons.Filled.Star,
                                    contentDescription = null,
                                    tint = Color(0xFFF59E0B),
                                    modifier = Modifier.size(16.dp)
                                )
                                Text(
                                    remark,
                                    fontSize = 13.5.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = Color(0xFFF59E0B),
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                        }
                    }

                    val metaLine = listOfNotNull(
                        videoInfo?.typeName?.takeIf { it.isNotBlank() } ?: typeName.takeIf { it.isNotBlank() },
                        videoInfo?.year?.takeIf { it.isNotBlank() },
                        videoInfo?.area?.takeIf { it.isNotBlank() }
                    ).joinToString(" · ")
                    Spacer(Modifier.height(6.dp))
                    if (metaLine.isNotBlank()) {
                        Text(metaLine, fontSize = 12.5.sp, color = colors.muted, maxLines = 1)
                        Spacer(Modifier.height(3.dp))
                    }
                    val staff = buildList {
                        videoInfo?.director?.takeIf { it.isNotBlank() }?.let { add("导演：$it") }
                        videoInfo?.actor?.takeIf { it.isNotBlank() }?.let { add("主演：$it") }
                    }.joinToString("  |  ")
                    if (staff.isNotBlank()) {
                        Text(
                            staff,
                            fontSize = 12.5.sp,
                            color = colors.muted,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }

                    Spacer(Modifier.height(16.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Row(
                            modifier = Modifier
                                .weight(1.35f)
                                .height(42.dp)
                                .clip(CircleShape)
                                .background(
                                    Brush.horizontalGradient(
                                        listOf(Color(0xFF6366F1), Color(0xFF8B5CF6), Color(0xFFA855F7))
                                    )
                                )
                                .clickable { togglePlayPause() }
                                .padding(horizontal = 10.dp),
                            horizontalArrangement = Arrangement.Center,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(
                                if (isPlayerPlaying) Icons.Filled.Pause else Icons.Filled.PlayArrow,
                                contentDescription = null,
                                tint = Color.White,
                                modifier = Modifier.size(18.dp)
                            )
                            Spacer(Modifier.width(4.dp))
                            Text(
                                if (isPlayerPlaying) "暂停播放" else "立即播放",
                                fontSize = 13.5.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = Color.White,
                                maxLines = 1
                            )
                        }
                        WatchActionPill(Icons.Filled.Download, "缓存") {
                            if (playableUrl.isNotBlank()) {
                                val epLabel = if (episodes.size > 1) " $currentEpLabel" else ""
                                downloadManager.enqueueVideo(
                                    "$videoTitle$epLabel", playableUrl,
                                    category = "video", pic = coverUrl,
                                    sourceKey = currentSourceKey, vodId = currentVodId,
                                    episodeIndex = currentIndex, totalEpisodes = episodes.size,
                                    typeName = videoInfo?.typeName ?: typeName
                                )
                                android.widget.Toast.makeText(context, "已加入下载队列", android.widget.Toast.LENGTH_SHORT).show()
                            } else {
                                android.widget.Toast.makeText(context, "正在获取播放地址，请稍候", android.widget.Toast.LENGTH_SHORT).show()
                            }
                        }
                        WatchActionPill(
                            icon = Icons.Filled.Cast,
                            label = if (activeCast != null) "遥控" else "投屏",
                            highlight = activeCast != null
                        ) {
                            if (activeCast != null) castRemoteOpen = true else castOpen = true
                        }
                        WatchActionPill(Icons.Filled.SwapHoriz, "换源") { switchOpen = true }
                    }
                }
            }

            // 选集 / 播放源
            item {
                Column(modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 22.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("选集 / 播放源", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = colors.content)
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Text(
                                "跳过片头尾",
                                fontSize = 12.sp,
                                color = colors.muted,
                                modifier = Modifier
                                    .clip(CircleShape)
                                    .background(colors.chip)
                                    .clickable { skipPanelOpen = true }
                                    .padding(horizontal = 9.dp, vertical = 4.dp)
                            )
                            if (episodes.size > 1) {
                                Text(
                                    if (reversed) "正序" else "倒序",
                                    fontSize = 12.sp,
                                    color = Color(0xFF7C3AED),
                                    fontWeight = FontWeight.Medium,
                                    modifier = Modifier.clickable { reversed = !reversed }.padding(4.dp)
                                )
                            }
                        }
                    }

                    Spacer(Modifier.height(6.dp))
                    val sourceLabel = videoInfo?.sourceName?.takeIf { it.isNotBlank() } ?: currentSourceKey
                    Text(
                        text = if (episodes.size <= 1) "选集 (正片 · $sourceLabel)" else "选集 (共 ${episodes.size}$epUnit · $sourceLabel)",
                        fontSize = 12.sp,
                        color = colors.muted
                    )
                    Spacer(Modifier.height(10.dp))

                    if (episodes.size <= 1) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Box(
                                modifier = Modifier
                                    .height(34.dp)
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(Color(0xFF7C3AED).copy(alpha = 0.08f))
                                    .border(1.2.dp, Color(0xFF7C3AED), RoundedCornerShape(8.dp))
                                    .padding(horizontal = 16.dp),
                                contentAlignment = Alignment.Center
                            ) {
                                Text(
                                    "正片",
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = Color(0xFF7C3AED)
                                )
                            }
                        }
                    } else {
                        val indices = if (reversed) episodes.indices.reversed().toList() else episodes.indices.toList()
                        indices.chunked(5).forEach { rowIndices ->
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                rowIndices.forEach { idx ->
                                    WatchEpisodeChip(
                                        label = "${idx + 1}",
                                        active = idx == currentIndex,
                                        onClick = { currentIndex = idx }
                                    )
                                }
                                repeat(5 - rowIndices.size) { Spacer(Modifier.weight(1f)) }
                            }
                            Spacer(Modifier.height(8.dp))
                        }
                        Spacer(Modifier.height(4.dp))
                        Row(
                            modifier = Modifier
                                .clip(CircleShape)
                                .background(colors.chip)
                                .clickable { cacheAllEpisodes("video") }
                                .padding(horizontal = 12.dp, vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(5.dp)
                        ) {
                            Icon(Icons.Filled.Download, contentDescription = null, tint = Color(0xFF7C3AED), modifier = Modifier.size(15.dp))
                            Text("缓存全集（最多同时 5 集）", fontSize = 12.sp, fontWeight = FontWeight.Medium, color = Color(0xFF7C3AED))
                        }
                    }
                }
            }

            // 简介
            val desc = videoInfo?.desc?.replace(Regex("<[^>]+>"), "")?.trim().orEmpty()
            if (desc.isNotBlank()) {
                item {
                    Column(modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 18.dp)) {
                        Text("简介", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = colors.content)
                        Spacer(Modifier.height(6.dp))
                        Text(
                            desc,
                            fontSize = 12.5.sp,
                            color = colors.muted,
                            lineHeight = 19.sp,
                            maxLines = if (descExpanded) Int.MAX_VALUE else 2,
                            overflow = TextOverflow.Ellipsis
                        )
                        if (desc.length > 38) {
                            Spacer(Modifier.height(4.dp))
                            Text(
                                if (descExpanded) "收起" else "展开",
                                fontSize = 12.5.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = Color(0xFF7C3AED),
                                modifier = Modifier.clickable { descExpanded = !descExpanded }.padding(vertical = 2.dp)
                            )
                        }
                    }
                }
            }

            // 相关推荐（横向圆角卡片，贴合图1比例）
            if (related.isNotEmpty()) {
                item {
                    Column(modifier = Modifier.padding(top = 20.dp)) {
                        Text(
                            "相关推荐",
                            modifier = Modifier.padding(horizontal = 16.dp),
                            fontSize = 16.sp,
                            fontWeight = FontWeight.Bold,
                            color = colors.content
                        )
                        Spacer(Modifier.height(10.dp))
                        LazyRow(
                            contentPadding = PaddingValues(horizontal = 16.dp),
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            items(related) { rec ->
                                Column(
                                    modifier = Modifier.width(136.dp).clickable { onSearch(rec.title) }
                                ) {
                                    Box(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .height(86.dp)
                                            .clip(RoundedCornerShape(10.dp))
                                            .background(colors.chip)
                                    ) {
                                        SmartImage(rec.cover, api, rec.title, Modifier.fillMaxSize(), fallbackText = rec.title)
                                    }
                                    Spacer(Modifier.height(6.dp))
                                    Text(
                                        rec.title,
                                        fontSize = 12.5.sp,
                                        fontWeight = FontWeight.Medium,
                                        color = colors.content,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                            }
                        }
                    }
                }
            }

            item { Spacer(Modifier.height(28.dp)) }
        }
    }

    if (switchOpen) {
        SwitchSourceSheet(
            title = videoTitle,
            currentSourceKey = currentSourceKey,
            api = api,
            store = store,
            onPick = { newItem, newEps ->
                currentSourceKey = newItem.sourceKey
                currentSourceUrl = newItem.sourceUrl
                currentVodId = newItem.vodId
                episodes = newEps
                if (currentIndex >= newEps.size) currentIndex = 0
                switchOpen = false
            },
            onDismiss = { switchOpen = false }
        )
    }

    if (skipPanelOpen) {
        SkipMarkSheet(
            markKey = markKey,
            currentPosSec = player.currentPosition / 1000L,
            durationSec = (player.duration / 1000L).coerceAtLeast(0L),
            store = store,
            onDismiss = { skipPanelOpen = false }
        )
    }

    if (castOpen) {
        CastDeviceSheet(
            store = store,
            title = videoTitle,
            mediaUrl = playableUrl,
            getPositionSec = { (player.currentPosition / 1000L).coerceAtLeast(0L) },
            onPauseLocal = { player.pause() },
            onDismiss = { castOpen = false },
            castSourceKey = currentSourceKey,
            castSourceUrl = currentSourceUrl,
            castVodId = currentVodId,
            castEpisodeIndex = currentIndex,
            castTotalEpisodes = episodes.size,
            castEpisodes = episodes,
            castPic = coverUrl,
            castTypeName = videoInfo?.typeName ?: typeName,
            castPortrait = forcePortrait
        )
    }

    activeCast?.let { cast ->
        if (castRemoteOpen) {
            CastRemoteSheet(cast = cast, onDismiss = { castRemoteOpen = false })
        }
    }
}

@androidx.annotation.OptIn(UnstableApi::class)
@Composable
private fun SleekVideoPlayer(
    player: ExoPlayer,
    playableUrl: String,
    isPlaying: Boolean,
    isBuffering: Boolean,
    posMs: Long,
    durMs: Long,
    controlsVisible: Boolean,
    isFullscreen: Boolean,
    speed: Float,
    qualityHeights: List<Int>,
    selectedQualityHeight: Int,
    episodeLabel: String?,
    title: String,
    isCastActive: Boolean,
    onToggleControls: () -> Unit,
    onTogglePlayPause: () -> Unit,
    onSeekToMs: (Long) -> Unit,
    onToggleFullscreen: () -> Unit,
    onToggleRotation: () -> Unit,
    onCycleSpeed: () -> Unit,
    onSelectQuality: (Int) -> Unit,
    onOpenCast: () -> Unit,
    onOpenEpisodes: (() -> Unit)? = null,
    onOpenSwitchSource: (() -> Unit)? = null,
    onPrevEpisode: (() -> Unit)? = null,
    onNextEpisode: (() -> Unit)? = null,
    canPrevEpisode: Boolean = false,
    canNextEpisode: Boolean = false,
    onSelectSpeed: (Float) -> Unit = {},
    onShowControls: () -> Unit = {},
    onShowControlsBrief: (() -> Unit)? = null,
    keysEnabled: Boolean = true,
    onSeekBy: ((Long) -> Unit)? = null,
    modifier: Modifier = Modifier
) {
    val isTv = TvSupport.isTvFlavor
    val posSec = posMs / 1000L
    val durSec = durMs / 1000L
    var qualityMenuOpen by remember { mutableStateOf(false) }
    var speedMenuOpen by remember { mutableStateOf(false) }
    val qualityLabel = when {
        selectedQualityHeight > 0 -> "${selectedQualityHeight}P"
        qualityHeights.size > 1 -> "自动"
        qualityHeights.size == 1 -> "${qualityHeights.first()}P"
        else -> "清晰度"
    }
    val speedOptions = listOf(0.5f, 0.75f, 1.0f, 1.25f, 1.5f, 2.0f)
    val uiShown = controlsVisible || !isPlaying

    fun seekToRelative(deltaMs: Long) {
        val by = onSeekBy
        if (by != null) {
            by(deltaMs)
            return
        }
        val dur = if (durMs > 0L) durMs else Long.MAX_VALUE
        onSeekToMs((posMs + deltaMs).coerceIn(0L, dur))
    }

    // TV 遥控器：
    // · 默认（焦点不在控制栏按钮上）：左右键始终快退/快进 10 秒（控制栏显示时同样有效），确认键暂停/播放，上键唤出控制栏；
    // · 按上键后焦点进入控制栏按钮：左右键在 上一集/下一集/清晰度/倍速/退出全屏 之间移动焦点，确认键触发按钮；
    //   按一下键把焦点退出控制栏，回到“左右快进快退”模式。
    val focusManager = LocalFocusManager.current
    var tvControlsFocused by remember { mutableStateOf(false) }
    var tvFocusTick by remember { mutableIntStateOf(0) }
    val showControlsState = rememberUpdatedState(onShowControls)
    val showBriefState = rememberUpdatedState(onShowControlsBrief ?: onShowControls)
    val togglePlayState = rememberUpdatedState(onTogglePlayPause)
    val isPlayingState = rememberUpdatedState(isPlaying)
    val uiShownState = rememberUpdatedState(uiShown)
    val controlsFocusedState = rememberUpdatedState(tvControlsFocused)
    val seekByState = rememberUpdatedState<(Long) -> Unit> { delta -> seekToRelative(delta) }
    val tvQualityFocus = remember { FocusRequester() }
    var lastHoldSeekAt by remember { mutableLongStateOf(0L) }
    // 让遥控器立刻退出控制栏焦点，左右键恢复快进/快退
    fun clearTvControlFocus() {
        if (!isTv) return
        tvControlsFocused = false
        focusManager.clearFocus()
    }
    // 单次按：快进/快退 10 秒；长按：每约 160ms 再跳 10 秒（连续快进/快退）
    fun holdSeek(deltaMs: Long, repeatCount: Int): Boolean {
        if (repeatCount == 0) {
            lastHoldSeekAt = android.os.SystemClock.elapsedRealtime()
            seekByState.value(deltaMs)
            showBriefState.value()
            return true
        }
        val now = android.os.SystemClock.elapsedRealtime()
        if (now - lastHoldSeekAt >= 160L) {
            lastHoldSeekAt = now
            seekByState.value(deltaMs)
            showBriefState.value()
        }
        return true
    }
    DisposableEffect(isTv, isFullscreen, keysEnabled, qualityMenuOpen, speedMenuOpen) {
        val active = isTv && isFullscreen && keysEnabled && !qualityMenuOpen && !speedMenuOpen
        if (active) {
            TvPlaybackKeys.handler = handler@{ keyCode, repeatCount ->
                val controlsInteractive = controlsFocusedState.value && uiShownState.value
                when (keyCode) {
                    KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> {
                        if (repeatCount == 0) { togglePlayState.value(); showControlsState.value() }
                        true
                    }
                    KeyEvent.KEYCODE_MEDIA_PLAY -> {
                        if (repeatCount == 0) { if (!isPlayingState.value) togglePlayState.value(); showControlsState.value() }
                        true
                    }
                    KeyEvent.KEYCODE_MEDIA_PAUSE -> {
                        if (repeatCount == 0) { if (isPlayingState.value) togglePlayState.value(); showControlsState.value() }
                        true
                    }
                    KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> holdSeek(10_000L, repeatCount)
                    KeyEvent.KEYCODE_MEDIA_REWIND -> holdSeek(-10_000L, repeatCount)
                    KeyEvent.KEYCODE_DPAD_LEFT -> {
                        if (controlsInteractive) false
                        else holdSeek(-10_000L, repeatCount)
                    }
                    KeyEvent.KEYCODE_DPAD_RIGHT -> {
                        if (controlsInteractive) false
                        else holdSeek(10_000L, repeatCount)
                    }
                    KeyEvent.KEYCODE_DPAD_UP -> {
                        if (repeatCount == 0) {
                            showControlsState.value()
                            tvFocusTick++
                        }
                        true
                    }
                    KeyEvent.KEYCODE_DPAD_DOWN -> {
                        if (controlsInteractive) {
                            if (repeatCount == 0) {
                                focusManager.clearFocus()
                                tvControlsFocused = false
                            }
                            true
                        } else false
                    }
                    KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER -> {
                        if (controlsInteractive) false
                        else {
                            if (repeatCount == 0) { togglePlayState.value(); showControlsState.value() }
                            true
                        }
                    }
                    else -> false
                }
            }
        }
        onDispose {
            if (active) TvPlaybackKeys.handler = null
        }
    }

    // 控制栏隐藏后清理焦点状态，保证左右键立刻回到快进快退模式
    LaunchedEffect(uiShown) {
        if (!uiShown) tvControlsFocused = false
    }

    // TV：按上键唤出控制栏后把焦点放到“清晰度”按钮，方便左右键切换按钮
    LaunchedEffect(isTv, isFullscreen, tvFocusTick) {
        if (isTv && isFullscreen && tvFocusTick > 0) {
            delay(200)
            runCatching { tvQualityFocus.requestFocus() }
        }
    }

    // 选完倍速/清晰度（或关闭选择弹窗）后立即释放焦点，避免影响遥控器快进快退
    var tvPickerWasOpen by remember { mutableStateOf(false) }
    LaunchedEffect(isTv, qualityMenuOpen, speedMenuOpen) {
        val open = qualityMenuOpen || speedMenuOpen
        if (open) {
            tvPickerWasOpen = true
        } else if (isTv && tvPickerWasOpen) {
            tvPickerWasOpen = false
            delay(50)
            clearTvControlFocus()
        }
    }

    // 选集/换源/投屏等面板关闭后同样释放控制栏焦点
    LaunchedEffect(isTv, keysEnabled) {
        if (isTv) {
            if (!keysEnabled) {
                clearTvControlFocus()
            } else {
                delay(70)
                clearTvControlFocus()
            }
        }
    }

    Box(modifier = modifier.background(Color.Black)) {
        if (playableUrl.isNotBlank()) {
            AndroidView(
                factory = { ctx ->
                    PlayerView(ctx).apply {
                        this.player = player
                        useController = false
                        resizeMode = AspectRatioFrameLayout.RESIZE_MODE_FIT
                    }
                },
                modifier = Modifier
                    .fillMaxSize()
                    .pointerInput(Unit) {
                        detectTapGestures(
                            onTap = { onToggleControls() },
                            onDoubleTap = { onTogglePlayPause() }
                        )
                    }
            )
        }

        if (playableUrl.isBlank() || isBuffering) {
            CircularProgressIndicator(
                modifier = Modifier.align(Alignment.Center).size(34.dp),
                color = Color.White,
                strokeWidth = 2.6.dp
            )
        }

        AnimatedVisibility(
            visible = controlsVisible || !isPlaying,
            enter = fadeIn(),
            exit = fadeOut(),
            modifier = Modifier.fillMaxSize()
        ) {
            Box(modifier = Modifier.fillMaxSize().onFocusChanged {
                    tvControlsFocused = it.hasFocus
                    if (it.hasFocus) onShowControls()
                }) {
                // 顶部栏（全屏显示完整标题/返回/投屏；竖屏仅显示简洁集数角标与旋转）
                if (isFullscreen) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .align(Alignment.TopCenter)
                            .background(
                                Brush.verticalGradient(
                                    listOf(Color.Black.copy(alpha = 0.72f), Color.Transparent)
                                )
                            )
                            .statusBarsPadding()
                            .padding(horizontal = 14.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Box(
                            modifier = Modifier
                                .size(34.dp)
                                .clip(CircleShape)
                                .background(Color.Black.copy(alpha = 0.4f))
                                .clickable { onToggleFullscreen() },
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "退出全屏", tint = Color.White, modifier = Modifier.size(20.dp))
                        }
                        Text(
                            text = if (episodeLabel != null) "$title · $episodeLabel" else title,
                            color = Color.White,
                            fontSize = 15.sp,
                            fontWeight = FontWeight.SemiBold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f)
                        )
                        Box(
                            modifier = Modifier
                                .size(34.dp)
                                .clip(CircleShape)
                                .background(Color.Black.copy(alpha = 0.4f))
                                .clickable { onToggleRotation() },
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(Icons.Filled.ScreenRotation, contentDescription = "旋转", tint = Color.White, modifier = Modifier.size(18.dp))
                        }
                        Box(
                            modifier = Modifier
                                .size(34.dp)
                                .clip(CircleShape)
                                .background(Color.Black.copy(alpha = 0.4f))
                                .clickable { onOpenCast() },
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(
                                Icons.Filled.Cast,
                                contentDescription = "投屏",
                                tint = if (isCastActive) Color(0xFF38BDF8) else Color.White,
                                modifier = Modifier.size(18.dp)
                            )
                        }
                    }
                } else {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .align(Alignment.TopCenter)
                            .padding(horizontal = 10.dp, vertical = 8.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        if (episodeLabel != null) {
                            Text(
                                episodeLabel,
                                color = Color.White,
                                fontSize = 11.sp,
                                modifier = Modifier
                                    .clip(RoundedCornerShape(50))
                                    .background(Color.Black.copy(alpha = 0.48f))
                                    .padding(horizontal = 9.dp, vertical = 3.dp)
                            )
                        } else {
                            Spacer(Modifier.width(1.dp))
                        }
                        Box(
                            modifier = Modifier
                                .size(30.dp)
                                .clip(CircleShape)
                                .background(Color.Black.copy(alpha = 0.42f))
                                .clickable { onToggleRotation() },
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(Icons.Filled.ScreenRotation, contentDescription = "旋转屏幕", tint = Color.White, modifier = Modifier.size(15.dp))
                        }
                    }
                }

                // 中央播放/暂停按钮（图1风格：干净的大号白色三角/暂停）
                if (playableUrl.isNotBlank() && !isBuffering) {
                    Box(
                        modifier = Modifier
                            .align(Alignment.Center)
                            .size(56.dp)
                            .clip(CircleShape)
                            .background(Color.Black.copy(alpha = 0.28f))
                            .clickable(
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null
                            ) { onTogglePlayPause() },
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            imageVector = if (isPlaying) Icons.Filled.Pause else Icons.Filled.PlayArrow,
                            contentDescription = if (isPlaying) "暂停" else "播放",
                            tint = Color.White.copy(alpha = 0.95f),
                            modifier = Modifier.size(38.dp)
                        )
                    }
                }

                // 底部进度条 + 时间 + 清晰度/倍速角标 + 全屏图标
                Column(
                    modifier = Modifier
                        .align(Alignment.BottomCenter)
                        .fillMaxWidth()
                        .background(
                            Brush.verticalGradient(
                                listOf(Color.Transparent, Color.Black.copy(alpha = 0.72f))
                            )
                        )
                        .let { if (isFullscreen) it.navigationBarsPadding() else it }
                        .padding(horizontal = 12.dp, vertical = 8.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    SleekProgressBar(
                        positionMs = posMs,
                        durationMs = durMs,
                        onSeekToMs = onSeekToMs,
                        activeColor = Color.White
                    )
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(
                                text = formatDurationSec(posSec),
                                fontSize = 11.5.sp,
                                fontWeight = FontWeight.Medium,
                                color = Color.White
                            )
                            Text(
                                text = " / ${formatDurationSec(durSec)}",
                                fontSize = 11.5.sp,
                                color = Color.White.copy(alpha = 0.65f)
                            )
                            // TV：播放页内打开「选集 / 播放源」面板，选集时可切换片源
                            if (isTv && onOpenEpisodes != null) {
                                Box(
                                    modifier = Modifier
                                        .padding(start = 10.dp)
                                        .tvFocusHighlight(RoundedCornerShape(6.dp), focusedScale = 1.12f, focusBorderWidth = 2.dp)
                                        .clip(RoundedCornerShape(4.dp))
                                        .border(1.dp, Color.White.copy(alpha = 0.75f), RoundedCornerShape(4.dp))
                                        .clickable {
                                            clearTvControlFocus()
                                            onOpenEpisodes?.invoke()
                                        }
                                        .padding(horizontal = 8.dp, vertical = 3.dp),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Text(
                                        text = "选集",
                                        fontSize = 10.5.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = Color.White
                                    )
                                }
                            }
                            // 播放时间后面：快速上一集 / 下一集
                            if (onPrevEpisode != null) {
                                Box(
                                    modifier = Modifier
                                        .padding(start = 8.dp)
                                        .size(30.dp)
                                        .then(
                                            if (isTv) Modifier.tvFocusHighlight(CircleShape, focusedScale = 1.16f, focusBorderWidth = 2.dp)
                                            else Modifier
                                        )
                                        .clip(CircleShape)
                                        .clickable(enabled = canPrevEpisode) {
                                            clearTvControlFocus()
                                            onPrevEpisode?.invoke()
                                        },
                                    contentAlignment = Alignment.Center
                                ) {
                                    Icon(
                                        Icons.Filled.SkipPrevious,
                                        contentDescription = "上一集",
                                        tint = Color.White.copy(alpha = if (canPrevEpisode) 0.95f else 0.3f),
                                        modifier = Modifier.size(22.dp)
                                    )
                                }
                            }
                            if (onNextEpisode != null) {
                                Box(
                                    modifier = Modifier
                                        .padding(start = 2.dp)
                                        .size(30.dp)
                                        .then(
                                            if (isTv) Modifier.tvFocusHighlight(CircleShape, focusedScale = 1.16f, focusBorderWidth = 2.dp)
                                            else Modifier
                                        )
                                        .clip(CircleShape)
                                        .clickable(enabled = canNextEpisode) {
                                            clearTvControlFocus()
                                            onNextEpisode?.invoke()
                                        },
                                    contentAlignment = Alignment.Center
                                ) {
                                    Icon(
                                        Icons.Filled.SkipNext,
                                        contentDescription = "下一集",
                                        tint = Color.White.copy(alpha = if (canNextEpisode) 0.95f else 0.3f),
                                        modifier = Modifier.size(22.dp)
                                    )
                                }
                            }
                        }
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Box {
                                Box(
                                    modifier = Modifier
                                        .then(if (isTv) Modifier.focusRequester(tvQualityFocus) else Modifier)
                                        .then(
                                            if (isTv) Modifier.tvFocusHighlight(RoundedCornerShape(6.dp), focusedScale = 1.16f, focusBorderWidth = 2.dp)
                                            else Modifier
                                        )
                                        .clip(RoundedCornerShape(4.dp))
                                        .border(1.dp, Color.White.copy(alpha = 0.75f), RoundedCornerShape(4.dp))
                                        .clickable { qualityMenuOpen = true }
                                        .padding(horizontal = 7.dp, vertical = 2.dp),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Text(
                                        text = qualityLabel,
                                        fontSize = 10.5.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = Color.White
                                    )
                                }
                                if (isTv) {
                                    if (qualityMenuOpen) {
                                        TvPickerDialog(
                                            title = "选择清晰度",
                                            options = listOf("自动（按网络自适应）") + qualityHeights.map { "${it}P" },
                                            selectedIndex = if (selectedQualityHeight == 0) 0 else (qualityHeights.indexOf(selectedQualityHeight) + 1).coerceAtLeast(0),
                                            onSelect = { idx ->
                                                qualityMenuOpen = false
                                                clearTvControlFocus()
                                                val h = if (idx <= 0) 0 else qualityHeights.getOrNull(idx - 1) ?: 0
                                                onSelectQuality(h)
                                            },
                                            onDismiss = { qualityMenuOpen = false }
                                        )
                                    }
                                } else {
                                    DropdownMenu(
                                        expanded = qualityMenuOpen,
                                        onDismissRequest = { qualityMenuOpen = false },
                                        modifier = Modifier.background(Color(0xF21A1A1E))
                                    ) {
                                        DropdownMenuItem(
                                            text = {
                                                Text(
                                                    "自动",
                                                    fontSize = 12.sp,
                                                    color = if (selectedQualityHeight == 0) Color(0xFFA855F7) else Color.White
                                                )
                                            },
                                            onClick = {
                                                qualityMenuOpen = false
                                                onSelectQuality(0)
                                            }
                                        )
                                        qualityHeights.forEach { height ->
                                            DropdownMenuItem(
                                                text = {
                                                    Text(
                                                        "${height}P",
                                                        fontSize = 12.sp,
                                                        color = if (selectedQualityHeight == height) Color(0xFFA855F7) else Color.White
                                                    )
                                                },
                                                onClick = {
                                                    qualityMenuOpen = false
                                                    onSelectQuality(height)
                                                }
                                            )
                                        }
                                    }
                                }
                            }
                            Box {
                                Box(
                                    modifier = Modifier
                                        .then(
                                            if (isTv) Modifier.tvFocusHighlight(RoundedCornerShape(6.dp), focusedScale = 1.16f, focusBorderWidth = 2.dp)
                                            else Modifier
                                        )
                                        .clip(RoundedCornerShape(4.dp))
                                        .border(1.dp, Color.White.copy(alpha = 0.75f), RoundedCornerShape(4.dp))
                                        .clickable { speedMenuOpen = true }
                                        .padding(horizontal = 7.dp, vertical = 2.dp),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Text(
                                        text = "${speed}x",
                                        fontSize = 10.5.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = if (speed != 1.0f) Color(0xFFA855F7) else Color.White
                                    )
                                }
                                val curSpeedIdx = speedOptions.indexOfFirst { kotlin.math.abs(it - speed) < 0.05f }.let { if (it < 0) 2 else it }
                                if (isTv) {
                                    if (speedMenuOpen) {
                                        TvPickerDialog(
                                            title = "选择倍速",
                                            options = speedOptions.map { "${it}x" },
                                            selectedIndex = curSpeedIdx,
                                            onSelect = { idx ->
                                                speedMenuOpen = false
                                                clearTvControlFocus()
                                                speedOptions.getOrNull(idx)?.let(onSelectSpeed)
                                            },
                                            onDismiss = { speedMenuOpen = false }
                                        )
                                    }
                                } else {
                                    DropdownMenu(
                                        expanded = speedMenuOpen,
                                        onDismissRequest = { speedMenuOpen = false },
                                        modifier = Modifier.background(Color(0xF21A1A1E))
                                    ) {
                                        speedOptions.forEachIndexed { idx, sp ->
                                            DropdownMenuItem(
                                                text = {
                                                    Text(
                                                        "${sp}x",
                                                        fontSize = 12.sp,
                                                        color = if (idx == curSpeedIdx) Color(0xFFA855F7) else Color.White
                                                    )
                                                },
                                                onClick = {
                                                    speedMenuOpen = false
                                                    onSelectSpeed(sp)
                                                }
                                            )
                                        }
                                    }
                                }
                            }
                            Box(
                                modifier = Modifier
                                    .size(26.dp)
                                    .then(
                                        if (isTv) Modifier.tvFocusHighlight(CircleShape, focusedScale = 1.18f, focusBorderWidth = 2.dp)
                                        else Modifier
                                    )
                                    .clip(CircleShape)
                                    .clickable { onToggleFullscreen() },
                                contentAlignment = Alignment.Center
                            ) {
                                Icon(
                                    imageVector = if (isFullscreen) Icons.Filled.FullscreenExit else Icons.Filled.Fullscreen,
                                    contentDescription = if (isFullscreen) "退出全屏" else "全屏",
                                    tint = Color.White,
                                    modifier = Modifier.size(21.dp)
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

/**
 * TV 遥控器选择弹窗：清晰度 / 倍速 列表。
 * 自动聚焦当前选中项，遥控器上下移动、确认选择、返回关闭。
 */
@Composable
private fun TvPickerDialog(
    title: String,
    options: List<String>,
    selectedIndex: Int,
    onSelect: (Int) -> Unit,
    onDismiss: () -> Unit
) {
    if (options.isEmpty()) return
    androidx.compose.ui.window.Dialog(onDismissRequest = onDismiss) {
        val focusRequester = remember { FocusRequester() }
        val firstIdx = selectedIndex.coerceIn(0, options.lastIndex)
        LaunchedEffect(options.size, selectedIndex) {
            delay(180)
            runCatching { focusRequester.requestFocus() }
        }
        Column(
            modifier = Modifier
                .width(380.dp)
                .clip(RoundedCornerShape(16.dp))
                .background(Color(0xF21A1A22))
                .border(1.dp, Color.White.copy(alpha = 0.14f), RoundedCornerShape(16.dp))
                .padding(horizontal = 18.dp, vertical = 16.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Text(title, color = Color.White, fontSize = 16.sp, fontWeight = FontWeight.Bold)
            options.forEachIndexed { idx, label ->
                val selected = idx == firstIdx
                Box(
                    modifier = Modifier
                        .then(if (idx == firstIdx) Modifier.focusRequester(focusRequester) else Modifier)
                        .tvFocusHighlight(RoundedCornerShape(10.dp), focusedScale = 1.04f, focusBorderWidth = 2.dp)
                        .fillMaxWidth()
                        .height(44.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .background(
                            if (selected) Brush.horizontalGradient(listOf(Color(0xFF8B5CF6), Color(0xFFEC4899)))
                            else Brush.horizontalGradient(
                                listOf(Color.White.copy(alpha = 0.08f), Color.White.copy(alpha = 0.08f))
                            )
                        )
                        .clickable { onSelect(idx) },
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        text = label,
                        color = Color.White,
                        fontSize = 15.sp,
                        fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                        maxLines = 1,
                        textAlign = TextAlign.Center
                    )
                }
            }
        }
    }
}

/** 播放器控制栏上的文字小按钮（换源 / 选集） */
@Composable
private fun PlayerTextChip(label: String, onClick: () -> Unit) {
    Box(
        modifier = Modifier
            .clip(RoundedCornerShape(50))
            .background(Color.Black.copy(alpha = 0.45f))
            .clickable(onClick = onClick)
            .padding(horizontal = 13.dp, vertical = 7.dp),
        contentAlignment = Alignment.Center
    ) {
        Text(label, color = Color.White, fontSize = 13.5.sp, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
private fun SleekProgressBar(
    positionMs: Long,
    durationMs: Long,
    onSeekToMs: (Long) -> Unit,
    activeColor: Color = Color.White
) {
    var dragging by remember { mutableStateOf(false) }
    var dragFraction by remember { mutableFloatStateOf(0f) }
    var trackWidthPx by remember { mutableIntStateOf(1) }

    val progress = if (dragging) {
        dragFraction
    } else if (durationMs > 0L) {
        (positionMs.toFloat() / durationMs.toFloat()).coerceIn(0f, 1f)
    } else {
        0f
    }

    Box(
        modifier = Modifier
            .fillMaxWidth()
            .height(22.dp)
            .onSizeChanged { trackWidthPx = it.width.coerceAtLeast(1) }
            .pointerInput(durationMs) {
                detectTapGestures { offset ->
                    if (durationMs > 0L) {
                        val frac = (offset.x / trackWidthPx.toFloat()).coerceIn(0f, 1f)
                        onSeekToMs((durationMs * frac).toLong())
                    }
                }
            }
            .pointerInput(durationMs) {
                detectHorizontalDragGestures(
                    onDragStart = { offset ->
                        dragging = true
                        dragFraction = (offset.x / trackWidthPx.toFloat()).coerceIn(0f, 1f)
                    },
                    onHorizontalDrag = { change, _ ->
                        change.consume()
                        dragFraction = (change.position.x / trackWidthPx.toFloat()).coerceIn(0f, 1f)
                    },
                    onDragEnd = {
                        if (durationMs > 0L) {
                            onSeekToMs((durationMs * dragFraction).toLong())
                        }
                        dragging = false
                    },
                    onDragCancel = { dragging = false }
                )
            },
        contentAlignment = Alignment.CenterStart
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(3.dp)
                .clip(CircleShape)
                .background(Color.White.copy(alpha = 0.28f))
        ) {
            Box(
                modifier = Modifier
                    .fillMaxWidth(progress)
                    .fillMaxHeight()
                    .clip(CircleShape)
                    .background(activeColor)
            )
        }
        val thumbSize = if (dragging) 15.dp else 12.dp
        Box(
            modifier = Modifier
                .fillMaxWidth(progress)
        ) {
            Box(
                modifier = Modifier
                    .align(Alignment.CenterEnd)
                    .offset(x = thumbSize / 2)
                    .size(thumbSize)
                    .shadow(3.dp, CircleShape)
                    .clip(CircleShape)
                    .background(Color.White)
            )
        }
    }
}

@Composable
private fun DramaRightActionButton(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    label: String,
    tint: Color,
    onClick: () -> Unit
) {
    Column(
        modifier = Modifier
            .clip(RoundedCornerShape(10.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 4.dp, vertical = 2.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(3.dp)
    ) {
        Icon(
            imageVector = icon,
            contentDescription = label,
            tint = tint,
            modifier = Modifier.size(27.dp)
        )
        Text(
            text = label,
            fontSize = 11.5.sp,
            fontWeight = FontWeight.Medium,
            color = Color.White.copy(alpha = 0.92f),
            maxLines = 1
        )
    }
}

@Composable
private fun SmallPillButton(label: String, enabled: Boolean = true, onClick: () -> Unit) {
    val colors = LocalYxjColors.current
    Box(
        modifier = Modifier
            .clip(CircleShape)
            .background(colors.surface)
            .border(1.dp, colors.line, CircleShape)
            .clickable(enabled = enabled, onClick = onClick)
            .padding(horizontal = 10.dp, vertical = 6.dp)
    ) {
        Text(label, fontSize = 12.sp, color = if (enabled) colors.content else colors.faint.copy(alpha = 0.4f))
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SwitchSourceSheet(
    title: String,
    currentSourceKey: String,
    api: ApiClient,
    store: AppStore,
    onPick: (SearchResultItem, List<String>) -> Unit,
    onDismiss: () -> Unit
) {
    val colors = LocalYxjColors.current
    val scope = rememberCoroutineScope()
    val activeSources = store.getActiveSources()
    var candidates by remember { mutableStateOf<List<Pair<SearchResultItem, Int>>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    val firstSourceFocus = remember { FocusRequester() }
    LaunchedEffect(candidates.size) {
        if (candidates.isNotEmpty()) {
            delay(180)
            runCatching { firstSourceFocus.requestFocus() }
        }
    }

    LaunchedEffect(title) {
        loading = true
        val found = mutableListOf<Pair<SearchResultItem, Int>>()
        runCatching {
            api.searchStream(title, activeSources, store.settings.value.yellowFilter) { outcome ->
                outcome.list.firstOrNull { it.name.contains(title, ignoreCase = true) || title.contains(it.name, ignoreCase = true) }?.let {
                    found.add(it to (outcome.ms ?: 0))
                    candidates = found.toList()
                }
            }
        }
        loading = false
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = colors.surface,
        sheetMaxWidth = if (TvSupport.isTvFlavor) 920.dp else 640.dp
    ) {
        Column(Modifier.fillMaxWidth().padding(16.dp)) {
            Text("切换资源：$title", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = colors.content)
            Spacer(Modifier.height(10.dp))
            if (loading && candidates.isEmpty()) {
                Box(Modifier.fillMaxWidth().height(120.dp), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(color = colors.purple)
                }
            } else {
                LazyColumn(modifier = Modifier.heightIn(max = if (TvSupport.isTvFlavor) 420.dp else 340.dp)) {
                    itemsIndexed(candidates) { index, pair ->
                        val item = pair.first
                        val ms = pair.second
                        val isCur = item.sourceKey == currentSourceKey
                        var fetching by remember { mutableStateOf(false) }
                        ListItem(
                            headlineContent = { Text(item.sourceName, fontWeight = if (isCur) FontWeight.Bold else FontWeight.Normal) },
                            supportingContent = { Text("${item.remarks ?: "在线"} · ${ms}ms") },
                            trailingContent = {
                                if (fetching) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                                else if (isCur) Text("当前", color = colors.purple, fontSize = 12.sp)
                            },
                            modifier = Modifier
                                .then(if (TvSupport.isTvFlavor && index == 0) Modifier.focusRequester(firstSourceFocus) else Modifier)
                                .clickable(enabled = !fetching) {
                                fetching = true
                                val src = store.resolveSource(item.sourceKey, item.sourceUrl)
                                    ?: SourceConfig(item.sourceKey, item.sourceName, item.sourceUrl ?: "")
                                scope.launch {
                                    runCatching { api.fetchDetail(item.vodId, src) }.onSuccess { detail ->
                                        onPick(item, detail.episodes)
                                    }
                                    fetching = false
                                }
                            }
                        )
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SkipMarkSheet(
    markKey: String,
    currentPosSec: Long,
    durationSec: Long,
    store: AppStore,
    onDismiss: () -> Unit
) {
    val colors = LocalYxjColors.current
    val marks by store.skipMarks.collectAsState()
    val currentMark = marks[markKey] ?: SkipMark(markKey, true, emptyList())

    ModalBottomSheet(onDismissRequest = onDismiss, containerColor = colors.surface) {
        Column(
            modifier = Modifier.fillMaxWidth().padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text("跳过片段标记", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = colors.content)
                Switch(
                    checked = currentMark.enabled,
                    onCheckedChange = { en -> store.setSkipMark(markKey, currentMark.copy(enabled = en)) }
                )
            }
            Text("当前时间：${formatDurationSec(currentPosSec)}", fontSize = 12.5.sp, color = colors.muted)
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                GradientPillButton(
                    text = "设为片头结束",
                    onClick = {
                        val seg = SkipSegment("op_${System.currentTimeMillis()}", "opening", 0, currentPosSec)
                        val nextSegs = currentMark.segments.filterNot { it.type == "opening" } + seg
                        store.setSkipMark(markKey, currentMark.copy(segments = nextSegs))
                    },
                    modifier = Modifier.weight(1f)
                )

                GradientPillButton(
                    text = "设为片尾开始",
                    onClick = {
                        val tail = (durationSec - currentPosSec).coerceAtLeast(10L)
                        val seg = SkipSegment("ed_${System.currentTimeMillis()}", "ending", currentPosSec, durationSec, tail)
                        val nextSegs = currentMark.segments.filterNot { it.type == "ending" } + seg
                        store.setSkipMark(markKey, currentMark.copy(segments = nextSegs))
                    },
                    modifier = Modifier.weight(1f)
                )
            }
            currentMark.segments.forEach { seg ->
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    val label = when (seg.type) {
                        "opening" -> "片头：00:00 -> ${formatDurationSec(seg.end)}"
                        "ending" -> "片尾：最后 ${formatDurationSec(seg.tailSeconds ?: 0L)}"
                        else -> "中段：${formatDurationSec(seg.start)} -> ${formatDurationSec(seg.end)}"
                    }
                    Text(label, fontSize = 13.sp, color = colors.content)
                    GradientPillButton(
                        text = "删除",
                        onClick = {
                            store.setSkipMark(markKey, currentMark.copy(segments = currentMark.segments.filterNot { it.id == seg.id }))
                        },
                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 4.dp)
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CastDeviceSheet(
    store: AppStore,
    title: String,
    mediaUrl: String,
    getPositionSec: () -> Long,
    onPauseLocal: () -> Unit,
    onDismiss: () -> Unit,
    castSourceKey: String = "",
    castSourceUrl: String? = null,
    castVodId: String = "",
    castEpisodeIndex: Int = 0,
    castTotalEpisodes: Int = 0,
    castEpisodes: List<String> = emptyList(),
    castPic: String? = null,
    castTypeName: String = "",
    castPortrait: Boolean = false
) {
    val context = LocalContext.current
    val colors = LocalYxjColors.current
    val scope = rememberCoroutineScope()
    val active by CastSession.active.collectAsState()
    val settings by store.settings.collectAsState()
    val castMode = CastMode.from(settings.castMode)
    var scanning by remember { mutableStateOf(true) }
    var devices by remember { mutableStateOf<List<DlnaDevice>>(emptyList()) }
    var busyId by remember { mutableStateOf<String?>(null) }
    var statusMsg by remember { mutableStateOf<String?>(null) }
    var statusIsError by remember { mutableStateOf(false) }
    var batteryTick by remember { mutableIntStateOf(0) }
    val pm = remember(context) {
        context.getSystemService(android.content.Context.POWER_SERVICE) as android.os.PowerManager
    }
    val batteryOk = remember(batteryTick, context) {
        runCatching { pm.isIgnoringBatteryOptimizations(context.packageName) }.getOrDefault(true)
    }

    LaunchedEffect(Unit) {
        while (true) {
            delay(1500)
            batteryTick++
        }
    }

    fun startScan() {
        scope.launch {
            scanning = true
            statusMsg = null
            statusIsError = false
            devices = DlnaCastManager.discoverDevices(context)
            scanning = false
        }
    }

    LaunchedEffect(Unit) { startScan() }

    ModalBottomSheet(onDismissRequest = onDismiss, containerColor = colors.surface) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp)
                .padding(bottom = 26.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("投屏到电视", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = colors.content)
                    Text("需连接同一 Wi-Fi", fontSize = 11.5.sp, color = colors.muted)
                }
                Row(
                    modifier = Modifier
                        .clip(CircleShape)
                        .background(colors.purple.copy(alpha = 0.12f))
                        .border(1.dp, colors.purple.copy(alpha = 0.3f), CircleShape)
                        .clickable(enabled = !scanning) { startScan() }
                        .padding(horizontal = 12.dp, vertical = 7.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(5.dp)
                ) {
                    if (scanning) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(13.dp),
                            strokeWidth = 1.8.dp,
                            color = colors.purple
                        )
                    } else {
                        Icon(
                            Icons.Filled.Refresh,
                            contentDescription = null,
                            tint = colors.purple,
                            modifier = Modifier.size(15.dp)
                        )
                    }
                    Text(
                        if (scanning) "搜索中" else "重新搜索",
                        color = colors.purple,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                }
            }

            active?.let { cast ->
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(colors.purple.copy(alpha = 0.12f))
                        .padding(12.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(Modifier.weight(1f)) {
                        Text("正在投屏：${cast.deviceName}", fontSize = 13.5.sp, fontWeight = FontWeight.SemiBold, color = colors.purple)
                        Text(
                            "${cast.title} · ${when {
                                cast.viaCloudProxy -> "云端代理 · 熄屏不影响"
                                cast.relay -> "手机中转${cast.fallbackReason?.let { " · $it" } ?: ""}"
                                else -> "直连播放"
                            }}",
                            fontSize = 11.5.sp,
                            color = colors.muted,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        Text("可退出 App，电视会继续播放", fontSize = 10.5.sp, color = colors.faint)
                    }
                    GradientPillButton(
                        text = "停止",
                        onClick = {
                            scope.launch {
                                busyId = cast.deviceId
                                CastController.stop(context)
                                busyId = null
                                statusMsg = "已停止投屏"
                                statusIsError = false
                            }
                        },
                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 5.dp)
                    )
                }
            }

            active?.let { cast -> CastRemotePanel(cast) }

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(colors.chip.copy(alpha = 0.65f))
                    .padding(horizontal = 12.dp, vertical = 10.dp),
                verticalArrangement = Arrangement.spacedBy(7.dp)
            ) {
                Text("投屏方式", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = colors.content)
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    CastMode.entries.forEach { mode ->
                        val selected = castMode == mode
                        val label = when (mode) {
                            CastMode.AUTO -> "自动"
                            CastMode.DIRECT -> "强制直连"
                            CastMode.DIRECT_CLOUD -> "直连+云端"
                            CastMode.RELAY -> "手机中转"
                        }
                        Column(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(9.dp))
                                .background(if (selected) colors.purple.copy(alpha = 0.16f) else colors.surface.copy(alpha = 0.7f))
                                .border(
                                    1.dp,
                                    if (selected) colors.purple.copy(alpha = 0.55f) else Color.Transparent,
                                    RoundedCornerShape(9.dp)
                                )
                                .clickable {
                                    store.updateSettings { it.copy(castMode = mode.value) }
                                }
                                .padding(horizontal = 3.dp, vertical = 8.dp),
                            horizontalAlignment = Alignment.CenterHorizontally
                        ) {
                            Text(
                                label,
                                fontSize = 11.sp,
                                fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
                                color = if (selected) colors.purple else colors.content,
                                maxLines = 1
                            )
                        }
                    }
                }
                if (active != null) {
                    Text("切换后需停止当前投屏，再重新投一次才会生效", fontSize = 10.sp, color = colors.faint)
                }
            }

            if (!batteryOk) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(Color(0xFFF59E0B).copy(alpha = 0.14f))
                        .border(1.dp, Color(0xFFF59E0B).copy(alpha = 0.35f), RoundedCornerShape(12.dp))
                        .padding(horizontal = 12.dp, vertical = 9.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(Modifier.weight(1f).padding(end = 8.dp)) {
                        Text("防后台断流：未放行电池优化", fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold, color = Color(0xFFD97706))
                        Text("锁屏或切后台时系统可能掐断手机中转网络", fontSize = 10.5.sp, color = colors.muted)
                    }
                    GradientPillButton(
                        text = "立即放行",
                        onClick = {
                            com.yingxiaoji.app.player.HuaweiCastHelper.openBatteryOptimization(context)
                        },
                        contentPadding = PaddingValues(horizontal = 11.dp, vertical = 5.dp)
                    )
                }
            }

            statusMsg?.let { msg ->
                Text(
                    msg,
                    fontSize = 12.sp,
                    color = if (statusIsError) Color(0xFFEF4444) else colors.accent
                )
            }

            if (scanning && devices.isEmpty()) {
                Box(Modifier.fillMaxWidth().height(120.dp), contentAlignment = Alignment.Center) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        CircularProgressIndicator(color = colors.purple, modifier = Modifier.size(28.dp))
                        Text("正在扫描局域网 DLNA 设备...", fontSize = 12.sp, color = colors.faint)
                    }
                }
            } else if (devices.isEmpty()) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(colors.chip)
                        .padding(16.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Text("未发现局域网 DLNA 电视设备", fontSize = 13.sp, color = colors.muted)
                }
            } else {
                LazyColumn(modifier = Modifier.heightIn(max = 240.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    items(devices) { dev ->
                        val isCurrent = active?.deviceId == dev.id
                        val isBusy = busyId == dev.id
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(12.dp))
                                .background(if (isCurrent) colors.purple.copy(alpha = 0.1f) else colors.chip)
                                .clickable(enabled = !isBusy && mediaUrl.isNotBlank()) {
                                    scope.launch {
                                        busyId = dev.id
                                        statusMsg = null
                                        statusIsError = false
                                        if (isCurrent) {
                                            CastController.stop(context)
                                            statusMsg = "已结束投屏"
                                        } else {
                                            val res = CastController.start(
                                                context = context,
                                                device = dev,
                                                mediaUrl = mediaUrl,
                                                title = title,
                                                mode = castMode,
                                                startPositionSec = getPositionSec(),
                                                sourceKey = castSourceKey,
                                                sourceUrl = castSourceUrl,
                                                vodId = castVodId,
                                                episodeIndex = castEpisodeIndex,
                                                totalEpisodes = castTotalEpisodes,
                                                episodes = castEpisodes,
                                                pic = castPic,
                                                typeName = castTypeName,
                                                portrait = castPortrait
                                            )
                                            if (res.isSuccess) {
                                                onPauseLocal()
                                                val cast = res.getOrNull()
                                                val mode = when {
                                                    cast == null -> ""
                                                    cast.viaCloudProxy -> "（云端代理 · 熄屏不影响）"
                                                    cast.relay -> "（手机中转${cast.fallbackReason?.let { " · $it" } ?: ""}）"
                                                    else -> "（直连）"
                                                }
                                                statusMsg = "已投屏到 ${dev.name}$mode"
                                            } else {
                                                statusMsg = res.exceptionOrNull()?.message ?: "投屏失败"
                                                statusIsError = true
                                            }
                                        }
                                        busyId = null
                                    }
                                }
                                .padding(horizontal = 14.dp, vertical = 12.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.weight(1f)) {
                                Icon(Icons.Filled.Tv, contentDescription = null, tint = if (isCurrent) colors.purple else colors.content, modifier = Modifier.size(20.dp))
                                Text(dev.name, fontSize = 14.sp, fontWeight = FontWeight.Medium, color = colors.content, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                            if (isBusy) {
                                CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp, color = colors.purple)
                            } else {
                                Text(if (isCurrent) "停止" else "投屏", fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold, color = if (isCurrent) Color(0xFFEF4444) else colors.purple)
                            }
                        }
                    }
                }
            }

            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                GradientPillButton(
                    text = "系统无线投屏",
                    onClick = {
                        runCatching { context.startActivity(Intent(Settings.ACTION_CAST_SETTINGS)) }
                    },
                    modifier = Modifier.weight(1f)
                )
                GradientPillButton(
                    text = "外部播放器",
                    onClick = {
                        if (mediaUrl.isNotBlank()) {
                            runCatching {
                                val intent = Intent(Intent.ACTION_VIEW).apply {
                                    setDataAndType(Uri.parse(mediaUrl), "video/*")
                                }
                                context.startActivity(Intent.createChooser(intent, "选择播放器"))
                            }
                        }
                    },
                    modifier = Modifier.weight(1f)
                )
            }
        }
    }
}

/** 详情页操作胶囊（缓存 / 投屏 / 换源） */
@Composable
private fun RowScope.WatchActionPill(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    label: String,
    highlight: Boolean = false,
    onClick: () -> Unit
) {
    val colors = LocalYxjColors.current
    Row(
        modifier = Modifier
            .weight(1f)
            .height(42.dp)
            .clip(CircleShape)
            .background(if (highlight) Color(0xFF7C3AED).copy(alpha = 0.12f) else colors.chip)
            .clickable(onClick = onClick),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Icon(
            icon,
            contentDescription = null,
            tint = if (highlight) Color(0xFF7C3AED) else colors.content,
            modifier = Modifier.size(15.dp)
        )
        Spacer(Modifier.width(4.dp))
        Text(
            label,
            fontSize = 12.sp,
            fontWeight = FontWeight.Medium,
            color = if (highlight) Color(0xFF7C3AED) else colors.content,
            maxLines = 1
        )
    }
}

/** 选集数字胶囊 */
@Composable
private fun RowScope.WatchEpisodeChip(
    label: String,
    active: Boolean,
    onClick: () -> Unit
) {
    val colors = LocalYxjColors.current
    Box(
        modifier = Modifier
            .weight(1f)
            .height(34.dp)
            .clip(RoundedCornerShape(8.dp))
            .background(if (active) Color(0xFF7C3AED).copy(alpha = 0.08f) else colors.surface)
            .border(if (active) 1.2.dp else 1.dp, if (active) Color(0xFF7C3AED) else colors.line, RoundedCornerShape(8.dp))
            .clickable(onClick = onClick),
        contentAlignment = Alignment.Center
    ) {
        Text(
            label,
            fontSize = 13.sp,
            fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
            color = if (active) Color(0xFF7C3AED) else colors.content,
            maxLines = 1
        )
    }
}

/** 已经是可直接下载的媒体地址（m3u8/mp4 等）就不必再走一次播放地址解析。 */
private fun isDirectMediaUrl(url: String): Boolean {
    if (url.isBlank()) return false
    if (url.startsWith("file:") || url.startsWith("content:")) return true
    val lower = url.lowercase()
    return listOf(".m3u8", ".mp4", ".flv", ".ts", ".mkv").any { lower.contains(it) }
}

/**
 * 轻量投屏遥控面板：只保留电视播放/暂停、进度、±10 秒、音量、停止，
 * 不再重复扫描设备和投屏方式设置，方便从悬浮球回来直接操作。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CastRemoteSheet(cast: ActiveCast, onDismiss: () -> Unit) {
    val colors = LocalYxjColors.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    ModalBottomSheet(onDismissRequest = onDismiss, containerColor = colors.surface) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp)
                .padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("投屏遥控", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = colors.content)
                    Text(
                        "正在投屏：${cast.deviceName} · ${when {
                            cast.viaCloudProxy -> "云端代理"
                            cast.relay -> "手机中转"
                            else -> "直连播放"
                        }}",
                        fontSize = 11.5.sp,
                        color = colors.purple,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
                Text(
                    "关闭",
                    fontSize = 12.5.sp,
                    color = colors.muted,
                    modifier = Modifier
                        .clip(CircleShape)
                        .background(colors.chip)
                        .clickable(onClick = onDismiss)
                        .padding(horizontal = 10.dp, vertical = 5.dp)
                )
            }
            Text(
                buildString {
                    append(cast.title)
                    if (cast.totalEpisodes > 1) append(" · 第${cast.episodeIndex + 1}${episodeUnitOf(cast.typeName, cast.title)}")
                },
                fontSize = 12.5.sp,
                color = colors.muted,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )

            CastRemotePanel(cast)

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                GradientPillButton(
                    text = "停止投屏",
                    onClick = {
                        scope.launch {
                            CastController.stop(context)
                            onDismiss()
                        }
                    },
                    contentPadding = PaddingValues(horizontal = 16.dp, vertical = 7.dp)
                )
                Text("可退出 App，电视继续播放", fontSize = 10.5.sp, color = colors.faint)
            }
        }
    }
}

/**
 * 电视遥控面板：播放/暂停、拖进度、±10 秒、电视音量。
 * 指令都走 DLNA 直接发给电视，手机退到后台也照常生效。
 */
@Composable
private fun CastRemotePanel(cast: ActiveCast) {
    val colors = LocalYxjColors.current
    val scope = rememberCoroutineScope()
    val playback by CastSession.playback.collectAsState()
    var seeking by remember { mutableStateOf(false) }
    var sliderPos by remember(cast.deviceId) { mutableFloatStateOf(playback.positionSec.toFloat()) }
    var volumeDrag by remember { mutableStateOf(false) }
    var volumeValue by remember(cast.deviceId) {
        mutableFloatStateOf(if (playback.volume >= 0) playback.volume.toFloat() else 30f)
    }
    var err by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(playback.positionSec, seeking) {
        if (!seeking) sliderPos = playback.positionSec.toFloat()
    }
    LaunchedEffect(playback.volume, volumeDrag) {
        if (!volumeDrag && playback.volume >= 0) volumeValue = playback.volume.toFloat()
    }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(colors.chip.copy(alpha = 0.65f))
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text("遥控电视", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = colors.content)
            Text(
                if (playback.isPlaying) "电视正在播放" else "电视已暂停",
                fontSize = 11.sp,
                color = if (playback.isPlaying) colors.accent else colors.muted
            )
        }

        if (playback.durationSec > 0L) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text(formatDurationSec(sliderPos.toLong()), fontSize = 10.5.sp, color = colors.muted)
                Text(formatDurationSec(playback.durationSec), fontSize = 10.5.sp, color = colors.muted)
            }
            Slider(
                value = sliderPos.coerceIn(0f, playback.durationSec.toFloat()),
                onValueChange = {
                    seeking = true
                    sliderPos = it
                },
                valueRange = 0f..playback.durationSec.toFloat(),
                onValueChangeFinished = {
                    seeking = false
                    scope.launch {
                        CastRemote.seekTo(cast, sliderPos.toLong())
                            .onFailure { err = it.message ?: "电视不支持拖动进度" }
                    }
                },
                colors = SliderDefaults.colors(
                    thumbColor = colors.purple,
                    activeTrackColor = colors.purple
                ),
                modifier = Modifier.fillMaxWidth().height(28.dp)
            )
        } else {
            Text("等电视回报时长后可拖动进度", fontSize = 10.5.sp, color = colors.faint)
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.Center,
            verticalAlignment = Alignment.CenterVertically
        ) {
            IconButton(onClick = {
                val target = (playback.positionSec - 10L).coerceAtLeast(0L)
                scope.launch {
                    CastRemote.seekTo(cast, target).onFailure { err = it.message ?: "电视不支持快退" }
                }
            }) {
                Icon(Icons.Filled.Replay10, contentDescription = "快退10秒", tint = colors.content, modifier = Modifier.size(26.dp))
            }
            Box(
                modifier = Modifier
                    .padding(horizontal = 14.dp)
                    .size(44.dp)
                    .clip(CircleShape)
                    .background(colors.purple)
                    .clickable {
                        scope.launch {
                            CastRemote.setPlaying(cast, !playback.isPlaying)
                                .onFailure { err = it.message ?: "电视没有响应" }
                        }
                    },
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    if (playback.isPlaying) Icons.Filled.Pause else Icons.Filled.PlayArrow,
                    contentDescription = if (playback.isPlaying) "暂停电视" else "继续播放",
                    tint = Color.White,
                    modifier = Modifier.size(24.dp)
                )
            }
            IconButton(onClick = {
                val target = playback.positionSec + 10L
                scope.launch {
                    CastRemote.seekTo(cast, target).onFailure { err = it.message ?: "电视不支持快进" }
                }
            }) {
                Icon(Icons.Filled.Forward10, contentDescription = "快进10秒", tint = colors.content, modifier = Modifier.size(26.dp))
            }
        }

        if (cast.renderingControlUrl != null) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Icon(Icons.Filled.VolumeUp, contentDescription = null, tint = colors.muted, modifier = Modifier.size(18.dp))
                Slider(
                    value = volumeValue,
                    onValueChange = {
                        volumeDrag = true
                        volumeValue = it
                    },
                    valueRange = 0f..100f,
                    onValueChangeFinished = {
                        volumeDrag = false
                        scope.launch {
                            CastRemote.setVolume(cast, volumeValue.toInt())
                                .onFailure { err = it.message ?: "电视不支持音量调节" }
                        }
                    },
                    colors = SliderDefaults.colors(
                        thumbColor = colors.purple,
                        activeTrackColor = colors.purple
                    ),
                    modifier = Modifier.weight(1f).height(28.dp)
                )
                Text("${volumeValue.toInt()}", fontSize = 10.5.sp, color = colors.muted, modifier = Modifier.width(26.dp))
            }
        } else {
            Text("这台电视未开放音量接口，请用电视遥控器调音量", fontSize = 10.5.sp, color = colors.faint)
        }

        err?.let { Text(it, fontSize = 10.5.sp, color = Color(0xFFEF4444)) }
        Text("遥控指令直接发给电视，手机退到后台也生效", fontSize = 10.sp, color = colors.faint)
    }
}
