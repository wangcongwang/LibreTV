package com.yingxiaoji.app.ui.screens

import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import com.yingxiaoji.app.data.catalog.MusicCatalog
import com.yingxiaoji.app.data.model.HistoryEntry
import com.yingxiaoji.app.data.model.UserPlaylist
import com.yingxiaoji.app.data.network.ApiClient
import com.yingxiaoji.app.data.store.AppConstants
import com.yingxiaoji.app.data.store.AppStore
import com.yingxiaoji.app.player.AudioPlayerManager
import com.yingxiaoji.app.ui.components.SmartImage
import com.yingxiaoji.app.ui.components.ContentType
import com.yingxiaoji.app.ui.components.TypeBadge
import com.yingxiaoji.app.ui.components.resolveContentType
import com.yingxiaoji.app.ui.theme.LocalYxjColors
import com.yingxiaoji.app.ui.components.GradientPillButton

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun MineScreen(
    api: ApiClient,
    store: AppStore,
    audioManager: AudioPlayerManager,
    onOpenSettings: () -> Unit,
    onOpenDownloads: () -> Unit,
    onOpenFavorites: () -> Unit,
    onOpenHistory: () -> Unit,
    onOpenMusicRank: () -> Unit,
    onResumeHistory: (HistoryEntry) -> Unit
) {
    val colors = LocalYxjColors.current
    val history by store.history.collectAsState()
    val downloads by store.downloads.collectAsState()
    val favorites by store.favoriteTracks.collectAsState()
    val recentTracks by store.recentTracks.collectAsState()
    val userPlaylists by store.userPlaylists.collectAsState()

    var createOpen by remember { mutableStateOf(false) }
    var newName by remember { mutableStateOf("") }
    var newDesc by remember { mutableStateOf("") }
    var formError by remember { mutableStateOf("") }
    var deleteTarget by remember { mutableStateOf<UserPlaylist?>(null) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.homeBgBrush)
            .statusBarsPadding()
    ) {
        // 顶栏
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 12.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text("我的", fontSize = 22.sp, fontWeight = FontWeight.Bold, color = colors.content)
            IconButton(onClick = onOpenSettings, modifier = Modifier.size(36.dp)) {
                Icon(Icons.Filled.Settings, contentDescription = "设置", tint = colors.content)
            }
        }

        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, bottom = 160.dp),
            verticalArrangement = Arrangement.spacedBy(20.dp)
        ) {
            // 2x2 快捷功能卡片（本地下载 / 最近播放 / 我的收藏 / 听歌排行）
            item {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        MineShortcutCard(
                            title = "本地下载",
                            subtitle = "${downloads.size} 个任务",
                            icon = Icons.Filled.Download,
                            tint = Color(0xFF8B5CF6),
                            modifier = Modifier.weight(1f),
                            onClick = onOpenDownloads
                        )
                        MineShortcutCard(
                            title = "最近播放",
                            subtitle = "${history.size + recentTracks.size} 条记录",
                            icon = Icons.Filled.History,
                            tint = Color(0xFF3B82F6),
                            modifier = Modifier.weight(1f),
                            onClick = onOpenHistory
                        )
                    }
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        MineShortcutCard(
                            title = "我的收藏",
                            subtitle = "${favorites.size} 首歌曲",
                            icon = Icons.Filled.Favorite,
                            tint = Color(0xFFEC4899),
                            modifier = Modifier.weight(1f),
                            onClick = onOpenFavorites
                        )
                        MineShortcutCard(
                            title = "听歌排行",
                            subtitle = "热门榜单",
                            icon = Icons.Filled.BarChart,
                            tint = Color(0xFFF59E0B),
                            modifier = Modifier.weight(1f),
                            onClick = onOpenMusicRank
                        )
                    }
                }
            }

            // 我创建的歌单
            item {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text("我创建的歌单", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = colors.content)
                        Text(
                            "+ 创建歌单",
                            fontSize = 12.5.sp,
                            fontWeight = FontWeight.Medium,
                            color = colors.purple,
                            modifier = Modifier.clickable {
                                newName = ""
                                newDesc = ""
                                formError = ""
                                createOpen = true
                            }
                        )
                    }

                    if (userPlaylists.isNotEmpty()) {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(16.dp))
                                .background(colors.surface)
                                .border(1.dp, colors.line, RoundedCornerShape(16.dp))
                        ) {
                            userPlaylists.forEachIndexed { i, pl ->
                                if (i > 0) HorizontalDivider(color = colors.line, thickness = 0.5.dp)
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .combinedClickable(
                                            onClick = { audioManager.openPlaylist(pl.id) },
                                            onLongClick = { deleteTarget = pl }
                                        )
                                        .padding(12.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                                ) {
                                    Box(
                                        modifier = Modifier
                                            .size(44.dp)
                                            .clip(RoundedCornerShape(10.dp))
                                            .background(playlistCoverBrush(pl.coverPreset))
                                    ) {
                                        val cov = MusicCatalog.playlistCoverUrl(pl)
                                        if (!cov.isNullOrBlank()) {
                                            SmartImage(cov, api, pl.name, Modifier.fillMaxSize(), fallbackText = pl.name)
                                        }
                                    }
                                    Column(modifier = Modifier.weight(1f)) {
                                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                            Text(pl.name, fontSize = 14.sp, fontWeight = FontWeight.Medium, color = colors.content, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                            if (pl.isPrivate) {
                                                Icon(Icons.Filled.Lock, contentDescription = "隐私", tint = colors.faint, modifier = Modifier.size(12.dp))
                                            }
                                        }
                                        Text("${pl.tracks.size} 首" + if (pl.desc.isNotBlank()) " · ${pl.desc}" else "", fontSize = 11.5.sp, color = colors.faint, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    }
                                    Icon(Icons.Filled.ChevronRight, contentDescription = null, tint = colors.faint)
                                }
                            }
                        }
                        Text("长按歌单可删除 · 已创建 ${userPlaylists.size}/${AppConstants.MAX_USER_PLAYLISTS}", fontSize = 11.sp, color = colors.faint)
                    } else {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(16.dp))
                                .background(colors.surface.copy(alpha = 0.7f))
                                .border(1.dp, colors.line, RoundedCornerShape(16.dp))
                                .clickable { createOpen = true }
                                .padding(vertical = 22.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                Text("还没有创建歌单", fontSize = 13.5.sp, fontWeight = FontWeight.Medium, color = colors.content)
                                Spacer(Modifier.height(2.dp))
                                Text("点这里新建，最多 ${AppConstants.MAX_USER_PLAYLISTS} 个", fontSize = 11.sp, color = colors.faint)
                            }
                        }
                    }
                }
            }

            // 最近观看/听过
            item {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text("最近观看/听过", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = colors.content)
                        Text("查看更多 >", fontSize = 12.sp, color = colors.faint, modifier = Modifier.clickable(onClick = onOpenHistory))
                    }

                    val recentItems = buildList {
                        history.take(2).forEach { h ->
                            add(
                                Triple(
                                    h.title,
                                    resolveContentType(h.typeName, h.title, h.isShortDrama, h.totalEpisodes),
                                    Triple(h.pic, if (h.duration > 0) (h.playbackPosition.toFloat() / h.duration).coerceIn(0.06f, 1f) else 0f) {
                                        onResumeHistory(h)
                                    }
                                )
                            )
                        }
                        recentTracks.take(3 - size).forEach { tr ->
                            add(
                                Triple(
                                    tr.name,
                                    ContentType.MUSIC,
                                    Triple(MusicCatalog.trackCoverUrl(tr), 0f) {
                                        audioManager.play(tr, recentTracks)
                                    }
                                )
                            )
                        }
                    }

                    if (recentItems.isEmpty()) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            MusicCatalog.PLAYLISTS.take(3).forEach { pl ->
                                Column(Modifier.weight(1f).clickable { audioManager.openPlaylist(pl.id) }) {
                                    Box(Modifier.fillMaxWidth().aspectRatio(0.75f).clip(RoundedCornerShape(12.dp)).background(colors.chip)) {
                                        val cov = pl.tracks.firstNotNullOfOrNull { MusicCatalog.trackCoverUrl(it) }
                                        SmartImage(cov, api, pl.name, Modifier.fillMaxSize(), fallbackText = pl.name)
                                        Box(Modifier.padding(6.dp).clip(RoundedCornerShape(4.dp)).background(colors.purple).padding(horizontal = 5.dp, vertical = 1.dp)) {
                                            Text("歌单", color = Color.White, fontSize = 9.5.sp)
                                        }
                                    }
                                    Spacer(Modifier.height(4.dp))
                                    Text(pl.name, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, color = colors.content)
                                }
                            }
                        }
                    } else {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            recentItems.forEach { (title, type, data) ->
                                val (pic, pct, action) = data
                                Column(Modifier.weight(1f).clickable(onClick = action)) {
                                    Box(Modifier.fillMaxWidth().aspectRatio(0.75f).clip(RoundedCornerShape(12.dp)).background(colors.chip)) {
                                        SmartImage(pic, api, title, Modifier.fillMaxSize(), fallbackText = title)
                                        TypeBadge(
                                            type = type,
                                            modifier = Modifier.align(Alignment.TopStart).padding(6.dp)
                                        )
                                        if (pct > 0f) {
                                            LinearProgressIndicator(
                                                progress = { pct },
                                                modifier = Modifier.align(Alignment.BottomCenter).fillMaxWidth().padding(6.dp).height(3.dp).clip(CircleShape),
                                                color = colors.pink
                                            )
                                        }
                                    }
                                    Spacer(Modifier.height(4.dp))
                                    Text(title, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, color = colors.content)
                                }
                            }
                            repeat(3 - recentItems.size) { Spacer(Modifier.weight(1f)) }
                        }
                    }
                }
            }
        }
    }

    if (createOpen) {
        CreatePlaylistModalSheet(
            onDismiss = { createOpen = false },
            onCreate = { title, desc, preset, coverUri, isPrivate, tags ->
                val res = store.createUserPlaylist(title, desc, preset, coverUri, isPrivate, tags)
                res.onSuccess { pl ->
                    createOpen = false
                    audioManager.openPlaylist(pl.id)
                }
                res.exceptionOrNull()?.message
            }
        )
    }

    deleteTarget?.let { target ->
        AlertDialog(
            onDismissRequest = { deleteTarget = null },
            title = { Text("删除「${target.name}」？") },
            text = { Text("删除后无法恢复，歌单内的歌曲不会从曲库移除。") },
            confirmButton = {
                GradientPillButton(
                    text = "删除",
                    onClick = {
                        store.deleteUserPlaylist(target.id)
                        deleteTarget = null
                    },
                    contentPadding = PaddingValues(horizontal = 20.dp, vertical = 8.dp)
                )
            },
            dismissButton = {
                GradientPillButton(
                    text = "取消",
                    onClick = { deleteTarget = null },
                    contentPadding = PaddingValues(horizontal = 20.dp, vertical = 8.dp)
                )
            }
        )
    }
}

@Composable
private fun MineShortcutCard(
    title: String,
    subtitle: String,
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    tint: Color,
    modifier: Modifier = Modifier,
    onClick: () -> Unit
) {
    val colors = LocalYxjColors.current
    Row(
        modifier = modifier
            .clip(RoundedCornerShape(16.dp))
            .background(colors.surface)
            .border(1.dp, colors.line, RoundedCornerShape(16.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Box(
            modifier = Modifier
                .size(38.dp)
                .clip(RoundedCornerShape(11.dp))
                .background(tint.copy(alpha = 0.14f)),
            contentAlignment = Alignment.Center
        ) {
            Icon(icon, contentDescription = title, tint = tint, modifier = Modifier.size(20.dp))
        }
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(title, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = colors.content)
            Text(subtitle, fontSize = 11.5.sp, color = colors.faint)
        }
    }
}

fun playlistCoverBrush(preset: String): Brush = when (preset) {
    "aurora" -> Brush.linearGradient(listOf(Color(0xFF0F292E), Color(0xFF10B981), Color(0xFF38BDF8)))
    "sunset" -> Brush.linearGradient(listOf(Color(0xFFF59E0B), Color(0xFFFB7185), Color(0xFFFDE68A)))
    "ocean" -> Brush.linearGradient(listOf(Color(0xFF3B82F6), Color(0xFF60A5FA), Color(0xFF93C5FD)))
    else -> Brush.linearGradient(listOf(Color(0xFF2E1065), Color(0xFF8B5CF6), Color(0xFFEC4899)))
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CreatePlaylistModalSheet(
    onDismiss: () -> Unit,
    onCreate: (title: String, desc: String, preset: String, coverUri: String?, isPrivate: Boolean, tags: List<String>) -> String?
) {
    val colors = LocalYxjColors.current
    var title by remember { mutableStateOf("") }
    var desc by remember { mutableStateOf("") }
    var selectedPreset by remember { mutableStateOf("purple") }
    var pickedUri by remember { mutableStateOf<String?>(null) }
    var isPrivate by remember { mutableStateOf(false) }
    var selectedTags by remember { mutableStateOf(listOf("学习", "放松")) }
    var errorText by remember { mutableStateOf<String?>(null) }

    val imagePicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri: Uri? ->
        if (uri != null) pickedUri = uri.toString()
    }

    val presets = listOf(
        Triple("purple", "星空紫", playlistCoverBrush("purple")),
        Triple("aurora", "极光绿", playlistCoverBrush("aurora")),
        Triple("sunset", "落日橘", playlistCoverBrush("sunset")),
        Triple("ocean", "海盐蓝", playlistCoverBrush("ocean"))
    )
    val allTags = listOf("学习", "睡前", "放松", "车载", "通勤", "复古")

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = colors.surface,
        contentColor = colors.content
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 18.dp)
                .padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                IconButton(onClick = onDismiss, modifier = Modifier.size(32.dp)) {
                    Icon(Icons.Filled.Close, contentDescription = "关闭", tint = colors.content)
                }
                Text("新建歌单", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = colors.content)
                Box(
                    modifier = Modifier
                        .clip(CircleShape)
                        .background(colors.purplePinkBrush)
                        .clickable {
                            val err = onCreate(title, desc, selectedPreset, pickedUri, isPrivate, selectedTags)
                            if (err != null) errorText = err
                        }
                        .padding(horizontal = 16.dp, vertical = 6.dp)
                ) {
                    Text("完成", color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                }
            }

            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("输入歌单标题...", fontSize = 13.sp, fontWeight = FontWeight.Medium, color = colors.content)
                OutlinedTextField(
                    value = title,
                    onValueChange = { if (it.length <= 20) { title = it; errorText = null } },
                    placeholder = { Text("我的深夜自习室", color = colors.faint, fontSize = 14.sp) },
                    singleLine = true,
                    shape = RoundedCornerShape(12.dp),
                    trailingIcon = {
                        if (title.isNotEmpty()) {
                            IconButton(onClick = { title = "" }) {
                                Icon(Icons.Filled.Cancel, contentDescription = "清除", tint = colors.faint, modifier = Modifier.size(18.dp))
                            }
                        }
                    },
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = colors.purple,
                        unfocusedBorderColor = colors.purple.copy(alpha = 0.45f)
                    ),
                    modifier = Modifier.fillMaxWidth()
                )
                Text(
                    "${title.length} / 20",
                    fontSize = 11.sp,
                    color = colors.faint,
                    modifier = Modifier.align(Alignment.End)
                )
            }

            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Box(
                    modifier = Modifier
                        .size(width = 92.dp, height = 96.dp)
                        .clip(RoundedCornerShape(14.dp))
                        .background(colors.chip.copy(alpha = 0.5f))
                        .clickable { imagePicker.launch("image/*") },
                    contentAlignment = Alignment.Center
                ) {
                    Canvas(modifier = Modifier.fillMaxSize()) {
                        drawRoundRect(
                            color = Color(0xFF94A3B8),
                            cornerRadius = CornerRadius(14.dp.toPx()),
                            style = Stroke(width = 1.2.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(12f, 8f)))
                        )
                    }
                    if (pickedUri != null) {
                        AsyncImage(
                            model = pickedUri,
                            contentDescription = "已选封面",
                            contentScale = ContentScale.Crop,
                            modifier = Modifier.fillMaxSize().clip(RoundedCornerShape(14.dp))
                        )
                    } else {
                        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Icon(Icons.Filled.CameraAlt, contentDescription = null, tint = colors.muted, modifier = Modifier.size(22.dp))
                            Text("+ 上传封面", fontSize = 11.sp, color = colors.muted)
                        }
                    }
                }

                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("默认选择", fontSize = 12.5.sp, fontWeight = FontWeight.Medium, color = colors.content)
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(presets) { (key, label, brush) ->
                            val sel = pickedUri == null && selectedPreset == key
                            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Box(
                                    modifier = Modifier
                                        .size(58.dp)
                                        .clip(RoundedCornerShape(12.dp))
                                        .background(brush)
                                        .then(if (sel) Modifier.border(2.dp, colors.purple, RoundedCornerShape(12.dp)) else Modifier)
                                        .clickable {
                                            pickedUri = null
                                            selectedPreset = key
                                        }
                                )
                                Text(label, fontSize = 10.5.sp, color = if (sel) colors.purple else colors.muted)
                            }
                        }
                    }
                }
            }

            OutlinedTextField(
                value = desc,
                onValueChange = { if (it.length <= 80) desc = it },
                placeholder = { Text("添加歌单描述（选填）...", color = colors.faint, fontSize = 13.sp) },
                minLines = 2,
                maxLines = 3,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth()
            )

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column {
                    Text("设置为隐私歌单", fontSize = 14.sp, fontWeight = FontWeight.Medium, color = colors.content)
                    Text("仅自己可见", fontSize = 11.5.sp, color = colors.faint)
                }
                Switch(checked = isPrivate, onCheckedChange = { isPrivate = it })
            }

            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("推荐标签", fontSize = 13.sp, fontWeight = FontWeight.Medium, color = colors.content)
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(allTags) { tag ->
                        val sel = tag in selectedTags
                        Box(
                            modifier = Modifier
                                .clip(CircleShape)
                                .background(if (sel) colors.purple.copy(alpha = 0.1f) else colors.chip.copy(alpha = 0.5f))
                                .border(1.dp, if (sel) colors.purple else colors.line, CircleShape)
                                .clickable {
                                    selectedTags = if (sel) selectedTags - tag else selectedTags + tag
                                }
                                .padding(horizontal = 14.dp, vertical = 6.dp)
                        ) {
                            Text(tag, fontSize = 12.sp, color = if (sel) colors.purple else colors.muted)
                        }
                    }
                }
            }

            errorText?.let { err ->
                Text(err, color = Color(0xFFEF4444), fontSize = 12.sp)
            }

            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                GradientPillButton(
                    text = "取消",
                    onClick = onDismiss,
                    modifier = Modifier.weight(1f).height(46.dp),
                    fontSize = 14.sp,
                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 0.dp)
                )
                GradientPillButton(
                    text = "立即创建",
                    onClick = {
                        val err = onCreate(title, desc, selectedPreset, pickedUri, isPrivate, selectedTags)
                        if (err != null) errorText = err
                    },
                    modifier = Modifier.weight(1.2f).height(46.dp),
                    fontSize = 14.5.sp,
                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 0.dp)
                )
            }
        }
    }
}
