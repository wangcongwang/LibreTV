package com.yingxiaoji.app.ui.screens

import android.content.Intent
import android.widget.Toast
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.*
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material.icons.outlined.FavoriteBorder
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.yingxiaoji.app.data.catalog.MusicCatalog
import com.yingxiaoji.app.data.download.NativeDownloadManager
import com.yingxiaoji.app.data.model.PlayMode
import com.yingxiaoji.app.data.network.ApiClient
import com.yingxiaoji.app.data.store.AppStore
import com.yingxiaoji.app.player.AudioPlayerManager
import com.yingxiaoji.app.player.LrcParser
import com.yingxiaoji.app.ui.components.SmartImage
import com.yingxiaoji.app.ui.components.formatDurationSec
import kotlinx.coroutines.delay

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MusicPlayerOverlay(
    api: ApiClient,
    store: AppStore,
    audioManager: AudioPlayerManager,
    downloadManager: NativeDownloadManager,
    onClose: () -> Unit
) {
    val context = LocalContext.current
    val state by audioManager.state.collectAsState()
    val favorites by store.favoriteTracks.collectAsState()
    val track = state.current ?: return

    var showFullLyrics by remember { mutableStateOf(false) }
    var showQueue by remember { mutableStateOf(false) }
    var showTimerSheet by remember { mutableStateOf(false) }
    var showTrackActions by remember { mutableStateOf(false) }
    var sleepRemainingSec by remember { mutableStateOf<Int?>(null) }
    val isFav = favorites.any { it.favoriteKey() == track.favoriteKey() }

    LaunchedEffect(sleepRemainingSec) {
        val rem = sleepRemainingSec ?: return@LaunchedEffect
        if (rem <= 0) {
            if (state.playing) audioManager.toggle()
            sleepRemainingSec = null
        } else {
            delay(1000)
            sleepRemainingSec = rem - 1
        }
    }
    val activeIdx = remember(state.lyrics, state.positionMs) {
        LrcParser.activeIndex(state.lyrics, state.positionMs)
    }

    val coverUrl = MusicCatalog.trackCoverUrl(track)
    val coverScale by animateFloatAsState(
        targetValue = if (state.playing) 1f else 0.93f,
        animationSpec = spring(dampingRatio = 0.72f, stiffness = Spring.StiffnessLow),
        label = "coverScale"
    )

    val ambientTrans = rememberInfiniteTransition(label = "ambientGlow")
    val glowPulse by ambientTrans.animateFloat(
        initialValue = 0.88f,
        targetValue = 1.08f,
        animationSpec = infiniteRepeatable(tween(3600, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "glowPulse"
    )

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color(0xFF0A0C16))
    ) {
        // 氛围背景：低透明度封面底图，不再使用全屏 blur，避免退出播放器后 GPU 图层残留。
        Box(modifier = Modifier.fillMaxSize().alpha(0.22f)) {
            SmartImage(
                url = coverUrl,
                api = api,
                contentDescription = null,
                modifier = Modifier.fillMaxSize(),
                fallbackText = ""
            )
        }
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(
                    Brush.verticalGradient(
                        0.0f to Color(0xCC0D1021),
                        0.45f to Color(0xD9121029),
                        1.0f to Color(0xFA080A12)
                    )
                )
        )
        Box(
            modifier = Modifier
                .align(Alignment.TopCenter)
                .offset(y = 90.dp)
                .size(320.dp)
                .scale(glowPulse)
                .background(
                    Brush.radialGradient(
                        listOf(
                            Color(0x4DA855F7),
                            Color(0x26EC4899),
                            Color.Transparent
                        )
                    ),
                    CircleShape
                )
        )

        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .padding(horizontal = 24.dp, vertical = 10.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            // 顶部极简导航：下拉收起 + 居中拖动指示条
            Box(
                modifier = Modifier
                    .padding(top = 2.dp, bottom = 6.dp)
                    .width(38.dp)
                    .height(4.dp)
                    .clip(CircleShape)
                    .background(Color.White.copy(alpha = 0.24f))
                    .clickable(onClick = onClose)
            )
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Box(
                    modifier = Modifier
                        .size(36.dp)
                        .clip(CircleShape)
                        .background(Color.White.copy(alpha = 0.08f))
                        .clickable(onClick = onClose),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        Icons.Filled.KeyboardArrowDown,
                        contentDescription = "收起",
                        tint = Color.White,
                        modifier = Modifier.size(22.dp)
                    )
                }
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier
                        .clip(CircleShape)
                        .background(Color.White.copy(alpha = 0.07f))
                        .border(0.6.dp, Color.White.copy(alpha = 0.12f), CircleShape)
                        .padding(horizontal = 12.dp, vertical = 5.dp)
                ) {
                    Box(
                        modifier = Modifier
                            .size(6.dp)
                            .clip(CircleShape)
                            .background(if (state.playing) Color(0xFF22D3EE) else Color.White.copy(alpha = 0.45f))
                    )
                    Text(
                        text = if (state.playing) "正在播放" else "已暂停",
                        color = Color.White.copy(alpha = 0.85f),
                        fontSize = 11.5.sp,
                        fontWeight = FontWeight.Medium
                    )
                }
                Spacer(Modifier.size(36.dp))
            }

            // 中央区域：大封面 / 全屏歌词平滑切换
            AnimatedContent(
                targetState = showFullLyrics,
                transitionSpec = { fadeIn(tween(240)) togetherWith fadeOut(tween(200)) },
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth(),
                label = "playerMainContent"
            ) { lyricsMode ->
                if (!lyricsMode) {
                    Column(
                        modifier = Modifier.fillMaxSize(),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center
                    ) {
                        Box(
                            modifier = Modifier
                                .size(272.dp)
                                .scale(coverScale)
                                .shadow(
                                    elevation = if (state.playing) 32.dp else 14.dp,
                                    shape = RoundedCornerShape(28.dp),
                                    ambientColor = Color(0xFFA855F7),
                                    spotColor = Color(0xFFEC4899)
                                )
                                .clip(RoundedCornerShape(28.dp))
                                .background(Color(0xFF14182B))
                                .border(
                                    width = 1.dp,
                                    brush = Brush.linearGradient(
                                        listOf(
                                            Color.White.copy(alpha = 0.28f),
                                            Color.White.copy(alpha = 0.05f),
                                            Color(0xFF22D3EE).copy(alpha = 0.22f)
                                        )
                                    ),
                                    shape = RoundedCornerShape(28.dp)
                                )
                                .clickable { showFullLyrics = true }
                        ) {
                            SmartImage(
                                url = coverUrl,
                                api = api,
                                contentDescription = track.name,
                                modifier = Modifier.fillMaxSize(),
                                fallbackText = track.name
                            )
                        }

                        Spacer(Modifier.height(26.dp))

                        // 歌名 + 收藏按钮并排
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    track.name,
                                    color = Color.White,
                                    fontSize = 22.sp,
                                    fontWeight = FontWeight.Bold,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                                Spacer(Modifier.height(4.dp))
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    Text(
                                        listOf(track.artist, track.album).filter { it.isNotBlank() }.joinToString(" · ")
                                            .ifBlank { "未知歌手" },
                                        color = Color.White.copy(alpha = 0.68f),
                                        fontSize = 13.5.sp,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.weight(1f, fill = false)
                                    )
                                    Box(
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(5.dp))
                                            .background(Color(0xFFF59E0B).copy(alpha = 0.16f))
                                            .border(0.6.dp, Color(0xFFF59E0B).copy(alpha = 0.45f), RoundedCornerShape(5.dp))
                                            .padding(horizontal = 5.dp, vertical = 1.dp)
                                    ) {
                                        Text("Hi-Res", color = Color(0xFFFBBF24), fontSize = 9.5.sp, fontWeight = FontWeight.Bold)
                                    }
                                }
                            }
                            Spacer(Modifier.width(12.dp))
                            Box(
                                modifier = Modifier
                                    .size(40.dp)
                                    .clip(CircleShape)
                                    .background(
                                        if (isFav) Color(0x28FF5F8F) else Color.White.copy(alpha = 0.08f)
                                    )
                                    .clickable { store.toggleFavorite(track) },
                                contentAlignment = Alignment.Center
                            ) {
                                Icon(
                                    if (isFav) Icons.Filled.Favorite else Icons.Outlined.FavoriteBorder,
                                    contentDescription = "收藏",
                                    tint = if (isFav) Color(0xFFFF5F8F) else Color.White.copy(alpha = 0.85f),
                                    modifier = Modifier.size(20.dp)
                                )
                            }
                        }

                        Spacer(Modifier.height(16.dp))

                        // 精简两行同步歌词预览卡片
                        val curLyric = when {
                            activeIdx in state.lyrics.indices -> state.lyrics[activeIdx].text
                            state.lyrics.isNotEmpty() -> state.lyrics.first().text
                            else -> "点击封面查看同步歌词"
                        }
                        val nextLyric = if (activeIdx in state.lyrics.indices && activeIdx + 1 < state.lyrics.size) {
                            state.lyrics[activeIdx + 1].text
                        } else if (activeIdx < 0 && state.lyrics.size > 1) {
                            state.lyrics[1].text
                        } else ""

                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(16.dp))
                                .background(Color.White.copy(alpha = 0.05f))
                                .clickable { showFullLyrics = true }
                                .padding(horizontal = 14.dp, vertical = 10.dp),
                            horizontalAlignment = Alignment.Start
                        ) {
                            Text(
                                curLyric,
                                color = Color(0xFFD8B4FE),
                                fontSize = 14.sp,
                                fontWeight = FontWeight.SemiBold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            if (nextLyric.isNotBlank()) {
                                Spacer(Modifier.height(3.dp))
                                Text(
                                    nextLyric,
                                    color = Color.White.copy(alpha = 0.42f),
                                    fontSize = 12.5.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                        }
                    }
                } else {
                    val listState = rememberLazyListState()
                    LaunchedEffect(activeIdx, state.lyrics.size, showFullLyrics) {
                        if (showFullLyrics && state.lyrics.isNotEmpty()) {
                            val targetIdx = activeIdx.coerceAtLeast(0)
                            val viewportH = listState.layoutInfo.viewportSize.height
                            val centerOffset = if (viewportH > 0) -(viewportH / 3) else 0
                            listState.animateScrollToItem(targetIdx, centerOffset)
                        }
                    }
                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .clickable { showFullLyrics = false }
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(42.dp)
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(Color(0xFF14182B))
                            ) {
                                SmartImage(coverUrl, api, track.name, Modifier.fillMaxSize(), fallbackText = track.name)
                            }
                            Column(modifier = Modifier.weight(1f)) {
                                Text(track.name, color = Color.White, fontSize = 15.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text(track.artist, color = Color.White.copy(alpha = 0.6f), fontSize = 12.sp, maxLines = 1)
                            }
                        }
                        if (state.lyrics.isEmpty()) {
                            Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
                                Text("暂无同步歌词，轻点切回封面", color = Color.White.copy(alpha = 0.55f), fontSize = 14.sp)
                            }
                        } else {
                            LazyColumn(
                                state = listState,
                                modifier = Modifier.weight(1f).fillMaxWidth(),
                                contentPadding = PaddingValues(vertical = 100.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(18.dp)
                            ) {
                                itemsIndexed(state.lyrics) { idx, line ->
                                    val isActive = idx == activeIdx
                                    Text(
                                        text = line.text,
                                        color = if (isActive) Color.White else Color.White.copy(alpha = 0.36f),
                                        fontSize = if (isActive) 19.sp else 14.5.sp,
                                        fontWeight = if (isActive) FontWeight.Bold else FontWeight.Normal,
                                        textAlign = TextAlign.Center,
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clickable { audioManager.seekTo(line.timeMs) }
                                            .padding(horizontal = 12.dp)
                                    )
                                }
                            }
                        }
                    }
                }
            }

            if (state.error != null) {
                Text(state.error ?: "", color = Color(0xFFFF6B6B), fontSize = 12.sp)
                Spacer(Modifier.height(6.dp))
            }

            // 纤细紫粉青渐变进度条
            val duration = state.durationMs.coerceAtLeast(1L)
            var draggingRatio by remember { mutableStateOf<Float?>(null) }
            val currentRatio = (draggingRatio ?: (state.positionMs.toFloat() / duration.toFloat())).coerceIn(0f, 1f)
            val displayPosMs = if (draggingRatio != null) (draggingRatio!! * duration).toLong() else state.positionMs

            SleekGradientSeekBar(
                ratio = currentRatio,
                isDragging = draggingRatio != null,
                onRatioChange = { draggingRatio = it },
                onRatioCommit = {
                    val target = ((draggingRatio ?: it) * duration).toLong()
                    audioManager.seekTo(target)
                    draggingRatio = null
                }
            )
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text(formatDurationSec(displayPosMs / 1000L), color = Color.White.copy(alpha = 0.55f), fontSize = 11.sp)
                Text(formatDurationSec(state.durationMs / 1000L), color = Color.White.copy(alpha = 0.55f), fontSize = 11.sp)
            }

            Spacer(Modifier.height(14.dp))

            // 主播放控制行
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                IconButton(onClick = { audioManager.cyclePlayMode() }) {
                    val icon = when (state.playMode) {
                        PlayMode.SEQUENCE -> Icons.Filled.Repeat
                        PlayMode.SHUFFLE -> Icons.Filled.Shuffle
                        PlayMode.REPEAT_ONE -> Icons.Filled.RepeatOne
                    }
                    Icon(icon, contentDescription = state.playMode.label, tint = Color.White.copy(alpha = 0.72f), modifier = Modifier.size(22.dp))
                }
                IconButton(onClick = { audioManager.prev() }, modifier = Modifier.size(48.dp)) {
                    Icon(Icons.Filled.SkipPrevious, contentDescription = "上一首", tint = Color.White, modifier = Modifier.size(34.dp))
                }
                Box(
                    modifier = Modifier
                        .size(68.dp)
                        .shadow(18.dp, CircleShape, ambientColor = Color(0xFFA855F7), spotColor = Color(0xFFEC4899))
                        .clip(CircleShape)
                        .background(Brush.linearGradient(listOf(Color(0xFFA855F7), Color(0xFFEC4899))))
                        .clickable { audioManager.toggle() },
                    contentAlignment = Alignment.Center
                ) {
                    if (state.loading) {
                        CircularProgressIndicator(color = Color.White, modifier = Modifier.size(28.dp), strokeWidth = 2.5.dp)
                    } else {
                        Icon(
                            if (state.playing) Icons.Filled.Pause else Icons.Filled.PlayArrow,
                            contentDescription = "播放/暂停",
                            tint = Color.White,
                            modifier = Modifier.size(36.dp)
                        )
                    }
                }
                IconButton(onClick = { audioManager.next() }, modifier = Modifier.size(48.dp)) {
                    Icon(Icons.Filled.SkipNext, contentDescription = "下一首", tint = Color.White, modifier = Modifier.size(34.dp))
                }
                IconButton(onClick = { showQueue = true }) {
                    Icon(Icons.Filled.PlaylistPlay, contentDescription = "队列", tint = Color.White.copy(alpha = 0.78f), modifier = Modifier.size(24.dp))
                }
            }

            Spacer(Modifier.height(14.dp))

            // 底部轻量胶囊工具栏：词 / 下载 / 定时 / 空间音效
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(18.dp))
                    .background(Color.White.copy(alpha = 0.05f))
                    .padding(horizontal = 12.dp, vertical = 8.dp),
                horizontalArrangement = Arrangement.SpaceAround,
                verticalAlignment = Alignment.CenterVertically
            ) {
                PlayerToolChip(
                    label = "歌词",
                    active = showFullLyrics,
                    icon = {
                        Icon(
                            Icons.Filled.Lyrics,
                            contentDescription = null,
                            tint = if (showFullLyrics) Color(0xFFC4B5FD) else Color.White.copy(alpha = 0.68f),
                            modifier = Modifier.size(16.dp)
                        )
                    },
                    onClick = { showFullLyrics = !showFullLyrics }
                )
                PlayerToolChip(
                    label = "下载",
                    active = false,
                    icon = {
                        Icon(
                            Icons.Filled.Download,
                            contentDescription = null,
                            tint = Color.White.copy(alpha = 0.68f),
                            modifier = Modifier.size(16.dp)
                        )
                    },
                    onClick = {
                        val added = downloadManager.enqueueTrack(track)
                        Toast.makeText(
                            context,
                            if (added) "已加入下载队列" else "已下载或已在下载队列",
                            Toast.LENGTH_SHORT
                        ).show()
                    }
                )
                PlayerToolChip(
                    label = if (sleepRemainingSec != null) formatDurationSec((sleepRemainingSec ?: 0).toLong()) else "定时",
                    active = sleepRemainingSec != null,
                    icon = {
                        Icon(
                            Icons.Filled.Timer,
                            contentDescription = null,
                            tint = if (sleepRemainingSec != null) Color(0xFFC4B5FD) else Color.White.copy(alpha = 0.68f),
                            modifier = Modifier.size(16.dp)
                        )
                    },
                    onClick = { showTimerSheet = true }
                )
                PlayerToolChip(
                    label = "歌单",
                    active = showTrackActions,
                    icon = {
                        Icon(
                            Icons.Filled.QueueMusic,
                            contentDescription = null,
                            tint = if (showTrackActions) Color(0xFFC4B5FD) else Color.White.copy(alpha = 0.68f),
                            modifier = Modifier.size(16.dp)
                        )
                    },
                    onClick = { showTrackActions = true }
                )
            }
        }
    }

    if (showQueue) {
        ModalBottomSheet(onDismissRequest = { showQueue = false }, containerColor = Color(0xFF141828)) {
            Column(Modifier.fillMaxWidth().padding(16.dp)) {
                Text("当前播放队列（${state.queue.size} 首）", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 16.sp)
                Spacer(Modifier.height(10.dp))
                LazyColumn(modifier = Modifier.heightIn(max = 360.dp)) {
                    itemsIndexed(state.queue) { idx, t ->
                        val isCur = state.current?.uniqueKey() == t.uniqueKey()
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .background(if (isCur) Color(0x22A855F7) else Color.Transparent)
                                .clickable {
                                    audioManager.play(t, state.queue)
                                    showQueue = false
                                }
                                .padding(horizontal = 10.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text("${idx + 1}. ", color = if (isCur) Color(0xFFC4B5FD) else Color.White.copy(alpha = 0.45f), fontSize = 12.sp)
                            Text(
                                "${t.name} - ${t.artist}",
                                color = if (isCur) Color(0xFFC4B5FD) else Color.White,
                                fontSize = 13.5.sp,
                                fontWeight = if (isCur) FontWeight.SemiBold else FontWeight.Normal,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                }
            }
        }
    }

    if (showTimerSheet) {
        ModalBottomSheet(onDismissRequest = { showTimerSheet = false }, containerColor = Color(0xFF141828)) {
            Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    if (sleepRemainingSec != null) "定时关闭（剩余 ${formatDurationSec((sleepRemainingSec ?: 0).toLong())}）" else "定时关闭",
                    color = Color.White, fontWeight = FontWeight.Bold, fontSize = 16.sp
                )
                val options = listOf(0 to "不开启", 15 * 60 to "15 分钟", 30 * 60 to "30 分钟", 45 * 60 to "45 分钟", 60 * 60 to "60 分钟")
                options.forEach { (sec, label) ->
                    val selected = (sec == 0 && sleepRemainingSec == null) || (sec > 0 && sleepRemainingSec != null && kotlin.math.abs((sleepRemainingSec ?: 0) - sec) <= 60)
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(if (selected) Color(0xFF8B6BFF).copy(alpha = 0.22f) else Color.White.copy(alpha = 0.05f))
                            .clickable {
                                sleepRemainingSec = if (sec == 0) null else sec
                                showTimerSheet = false
                            }
                            .padding(horizontal = 14.dp, vertical = 12.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(label, color = Color.White, fontSize = 14.sp)
                        if (selected) Icon(Icons.Filled.Check, contentDescription = null, tint = Color(0xFFA78BFA), modifier = Modifier.size(18.dp))
                    }
                }
                Spacer(Modifier.height(10.dp))
            }
        }
    }

    if (showTrackActions) {
        TrackActionModal(
            track = track,
            store = store,
            downloadManager = downloadManager,
            onDismiss = { showTrackActions = false },
            audioManager = audioManager
        )
    }
}

@Composable
private fun SleekGradientSeekBar(
    ratio: Float,
    isDragging: Boolean,
    onRatioChange: (Float) -> Unit,
    onRatioCommit: (Float) -> Unit
) {
    val trackHeight by animateDpAsState(targetValue = if (isDragging) 6.dp else 4.dp, label = "seekH")
    val thumbSize by animateDpAsState(targetValue = if (isDragging) 14.dp else 10.dp, label = "thumbSz")
    BoxWithConstraints(
        modifier = Modifier
            .fillMaxWidth()
            .height(28.dp)
            .pointerInput(Unit) {
                detectTapGestures { offset ->
                    val r = (offset.x / size.width.toFloat()).coerceIn(0f, 1f)
                    onRatioCommit(r)
                }
            }
            .pointerInput(Unit) {
                var currentRatio = ratio
                detectHorizontalDragGestures(
                    onDragStart = { offset ->
                        currentRatio = (offset.x / size.width.toFloat()).coerceIn(0f, 1f)
                        onRatioChange(currentRatio)
                    },
                    onHorizontalDrag = { change, _ ->
                        change.consume()
                        currentRatio = (change.position.x / size.width.toFloat()).coerceIn(0f, 1f)
                        onRatioChange(currentRatio)
                    },
                    onDragEnd = { onRatioCommit(currentRatio) },
                    onDragCancel = { onRatioCommit(currentRatio) }
                )
            },
        contentAlignment = Alignment.CenterStart
    ) {
        val maxW = maxWidth
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(trackHeight)
                .clip(CircleShape)
                .background(Color.White.copy(alpha = 0.16f))
        ) {
            Box(
                modifier = Modifier
                    .fillMaxHeight()
                    .fillMaxWidth(ratio.coerceIn(0f, 1f))
                    .clip(CircleShape)
                    .background(
                        Brush.horizontalGradient(
                            listOf(Color(0xFFA855F7), Color(0xFFEC4899), Color(0xFF22D3EE))
                        )
                    )
            )
        }
        val thumbOffset = (maxW - thumbSize) * ratio.coerceIn(0f, 1f)
        Box(
            modifier = Modifier
                .offset(x = thumbOffset)
                .size(thumbSize)
                .shadow(6.dp, CircleShape, ambientColor = Color(0xFF22D3EE), spotColor = Color(0xFFA855F7))
                .clip(CircleShape)
                .background(Color.White)
        )
    }
}

@Composable
private fun PlayerToolChip(
    label: String,
    active: Boolean,
    icon: @Composable () -> Unit,
    onClick: () -> Unit
) {
    Row(
        modifier = Modifier
            .clip(CircleShape)
            .clickable(onClick = onClick)
            .padding(horizontal = 8.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(5.dp)
    ) {
        icon()
        Text(
            text = label,
            color = if (active) Color(0xFFC4B5FD) else Color.White.copy(alpha = 0.68f),
            fontSize = 11.5.sp,
            fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal
        )
    }
}
