package com.yingxiaoji.app.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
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
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.yingxiaoji.app.data.download.NativeDownloadManager
import com.yingxiaoji.app.data.model.DownloadTaskEntry
import com.yingxiaoji.app.data.model.HistoryEntry
import com.yingxiaoji.app.data.model.Track
import com.yingxiaoji.app.data.network.ApiClient
import com.yingxiaoji.app.data.store.AppStore
import com.yingxiaoji.app.player.AudioPlayerManager
import com.yingxiaoji.app.ui.components.GradientPillButton
import com.yingxiaoji.app.ui.components.episodeUnitOf
import com.yingxiaoji.app.ui.components.compactEpisodeLabel
import com.yingxiaoji.app.ui.components.SmartImage
import com.yingxiaoji.app.ui.components.YxjTabChips
import com.yingxiaoji.app.ui.theme.LocalYxjColors
import java.io.File

/** 一批同剧集的下载任务，界面上按“文件夹”聚合展示。 */
private data class DownloadFolder(
    val key: String,
    val title: String,
    val category: String,
    val episodes: List<DownloadTaskEntry>,
    val newestAt: Long
) {
    val count: Int get() = episodes.size
    val downloadedCount: Int get() = episodes.count { it.status == "completed" }
    val activeCount: Int get() = episodes.count { it.status == "downloading" }
    val waitingCount: Int get() = episodes.count { it.status == "waiting" }
    val pausedCount: Int get() = episodes.count { it.status == "paused" }
}

@Composable
fun DownloadsScreen(
    api: ApiClient,
    store: AppStore,
    audioManager: AudioPlayerManager,
    downloadManager: NativeDownloadManager,
    onPlayLocalVideo: (String, String) -> Unit,
    showBack: Boolean = false,
    onBack: () -> Unit = {}
) {
    val colors = LocalYxjColors.current
    val tasks by store.downloads.collectAsState()
    val history by store.history.collectAsState()

    var category by remember { mutableStateOf("all") }
    var managing by remember { mutableStateOf(false) }
    var selectedIds by remember { mutableStateOf<Set<String>>(emptySet()) }
    var actionTrack by remember { mutableStateOf<Track?>(null) }
    var expandedKeys by remember { mutableStateOf<Set<String>>(emptySet()) }

    val filtered = remember(tasks, category) {
        if (category == "all") tasks else tasks.filter { it.category == category }
    }

    val folders = remember(tasks) { buildDownloadFolders(tasks) }
    val visibleFolders = remember(folders, category) {
        if (category == "all") folders else folders.filter { it.category == category }
    }

    val counts = remember(tasks) {
        mapOf(
            "all" to tasks.size,
            "video" to tasks.count { it.category == "video" },
            "music" to tasks.count { it.category == "music" },
            "drama" to tasks.count { it.category == "drama" }
        )
    }

    val playTask: (DownloadTaskEntry) -> Unit = { task ->
        if (task.format == "MP3") {
            musicTrackFromTask(task, history)?.let { tr -> audioManager.play(tr, listOf(tr)) }
        } else {
            val playTarget = task.localPath?.takeIf { File(it).exists() } ?: task.url
            if (playTarget.isNotBlank()) onPlayLocalVideo(task.title, playTarget)
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.homeBgBrush)
            .statusBarsPadding()
    ) {
        Column(modifier = Modifier.fillMaxSize()) {
            // 吸顶顶栏
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = if (showBack) 8.dp else 16.dp, vertical = 12.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    if (showBack) {
                        IconButton(onClick = onBack, modifier = Modifier.size(36.dp)) {
                            Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "返回", tint = colors.content)
                        }
                    }
                    Text("本地下载", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = colors.content)
                }
                IconButton(
                    onClick = {
                        managing = !managing
                        selectedIds = emptySet()
                    },
                    modifier = Modifier.size(34.dp)
                ) {
                    Icon(
                        if (managing) Icons.Filled.Check else Icons.Filled.Edit,
                        contentDescription = "管理",
                        tint = if (managing) colors.purple else colors.content,
                        modifier = Modifier.size(19.dp)
                    )
                }
            }

            // 分类筛选（统一胶囊 Tab）
            val pills = listOf("all" to "全部", "video" to "视频", "music" to "音乐", "drama" to "短剧")
                .map { (id, label) -> id to "$label (${counts[id] ?: 0})" }
            YxjTabChips(
                tabs = pills,
                selected = category,
                onSelect = { category = it },
                contentPadding = PaddingValues(horizontal = 16.dp, vertical = 4.dp)
            )

            if (filtered.isEmpty()) {
                Box(
                    modifier = Modifier.fillMaxSize().padding(32.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("暂无下载内容", fontSize = 15.sp, fontWeight = FontWeight.Medium, color = colors.content)
                        Text("在听歌或播放页点击下载，内容会分类显示在这里", fontSize = 12.sp, color = colors.faint)
                    }
                }
            } else {
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 10.dp, bottom = 160.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    if (managing) {
                        // 管理模式：平铺所有任务，方便逐条勾选删除
                        items(filtered.sortedByDescending { it.createdAt }, key = { it.id }) { task ->
                            DownloadTaskRow(
                                task = task,
                                managing = true,
                                selected = task.id in selectedIds,
                                api = api,
                                coverUrl = downloadCoverUrl(task, history),
                                onSelect = {
                                    selectedIds = if (task.id in selectedIds) selectedIds - task.id else selectedIds + task.id
                                },
                                onPlay = {},
                                onPauseResume = {},
                                onDelete = { downloadManager.cancel(task) }
                            )
                        }
                    } else {
                        val sections = if (category == "all") {
                            listOf(
                                Triple("视频", "video", visibleFolders.filter { it.category == "video" } to 3),
                                Triple("短剧", "drama", visibleFolders.filter { it.category == "drama" } to 3),
                                Triple("音乐", "music", visibleFolders.filter { it.category == "music" } to 5)
                            )
                        } else {
                            val label = when (category) {
                                "video" -> "视频"
                                "drama" -> "短剧"
                                else -> "音乐"
                            }
                            listOf(Triple(label, category, visibleFolders to Int.MAX_VALUE))
                        }

                        sections.forEach { (secTitle, secKey, pair) ->
                            val (secItems, limit) = pair
                            if (secItems.isNotEmpty()) {
                                item(key = "header_$secKey") {
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .padding(top = 4.dp, bottom = 2.dp),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Text(
                                            "$secTitle (${counts[secKey] ?: secItems.sumOf { it.count }})",
                                            fontSize = 15.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = colors.content
                                        )
                                        if (category == "all" && secItems.size > limit) {
                                            Row(
                                                modifier = Modifier.clickable { category = secKey },
                                                verticalAlignment = Alignment.CenterVertically
                                            ) {
                                                Text("查看全部", fontSize = 12.sp, color = colors.faint)
                                                Icon(
                                                    Icons.Filled.ChevronRight,
                                                    contentDescription = null,
                                                    tint = colors.faint,
                                                    modifier = Modifier.size(16.dp)
                                                )
                                            }
                                        }
                                    }
                                }
                                items(secItems.take(limit), key = { "folder_${it.key}" }) { folder ->
                                    if (folder.count > 1 || folder.title != folder.episodes.first().title) {
                                        DownloadFolderCard(
                                            folder = folder,
                                            api = api,
                                            history = history,
                                            expanded = folder.key in expandedKeys,
                                            onToggle = {
                                                expandedKeys = if (folder.key in expandedKeys) expandedKeys - folder.key else expandedKeys + folder.key
                                            },
                                            onPlay = playTask,
                                            onPauseResume = { downloadManager.pauseOrResume(it) },
                                            onDeleteEpisode = { downloadManager.cancel(it) },
                                            onDeleteFolder = { folder.episodes.forEach { downloadManager.cancel(it) } }
                                        )
                                    } else {
                                        val task = folder.episodes.first()
                                        DownloadTaskRow(
                                            task = task,
                                            managing = false,
                                            selected = false,
                                            api = api,
                                            coverUrl = downloadCoverUrl(task, history),
                                            onSelect = {},
                                            onPlay = { playTask(task) },
                                            onPauseResume = { downloadManager.pauseOrResume(task) },
                                            onDelete = { downloadManager.cancel(task) },
                                            onAddToPlaylist = if (task.format == "MP3" && task.status == "completed") {
                                                { musicTrackFromTask(task, history)?.let { actionTrack = it } }
                                            } else null
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        if (managing) {
            Row(
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .fillMaxWidth()
                    .background(colors.surface)
                    .border(1.dp, colors.line)
                    .padding(horizontal = 16.dp, vertical = 12.dp)
                    .padding(bottom = 64.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                GradientPillButton(
                    text = if (selectedIds.size == filtered.size && filtered.isNotEmpty()) "取消全选" else "全选",
                    onClick = {
                        selectedIds = if (selectedIds.size == filtered.size) emptySet() else filtered.map { it.id }.toSet()
                    },
                    contentPadding = PaddingValues(horizontal = 14.dp, vertical = 6.dp)
                )
                GradientPillButton(
                    text = "删除所选 (${selectedIds.size})",
                    enabled = selectedIds.isNotEmpty(),
                    onClick = {
                        filtered.filter { it.id in selectedIds }.forEach { downloadManager.cancel(it) }
                        selectedIds = emptySet()
                        managing = false
                    },
                    fontSize = 13.sp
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

/** 剧集文件夹卡片：折叠时显示整剧进度，展开后按集数顺序列出每一集。 */
@Composable
private fun DownloadFolderCard(
    folder: DownloadFolder,
    api: ApiClient,
    history: List<HistoryEntry>,
    expanded: Boolean,
    onToggle: () -> Unit,
    onPlay: (DownloadTaskEntry) -> Unit,
    onPauseResume: (DownloadTaskEntry) -> Unit,
    onDeleteEpisode: (DownloadTaskEntry) -> Unit,
    onDeleteFolder: () -> Unit
) {
    val colors = LocalYxjColors.current
    val cover = remember(folder.key) { folder.episodes.firstNotNullOfOrNull { downloadCoverUrl(it, history) } }
    // 综艺按“期”，其余按“集”
    val unit = episodeUnitOf(folder.episodes.firstOrNull()?.typeName, folder.title, false, folder.count)
    var folderMenuOpen by remember(folder.key) { mutableStateOf(false) }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(colors.surface)
            .border(1.dp, colors.line, RoundedCornerShape(16.dp))
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clickable(onClick = onToggle)
                .padding(10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Box(
                modifier = Modifier
                    .size(54.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(colors.chip)
            ) {
                SmartImage(cover, api, folder.title, Modifier.fillMaxSize(), fallbackText = folder.title)
                Box(
                    modifier = Modifier
                        .align(Alignment.BottomEnd)
                        .padding(4.dp)
                        .clip(RoundedCornerShape(6.dp))
                        .background(Color.Black.copy(alpha = 0.62f))
                        .padding(horizontal = 5.dp, vertical = 1.dp)
                ) {
                    Text("${folder.count}$unit", fontSize = 9.5.sp, color = Color.White, fontWeight = FontWeight.Medium)
                }
            }
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(folder.title, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = colors.content, maxLines = 1, overflow = TextOverflow.Ellipsis)
                val parts = buildList {
                    add("共 ${folder.count} $unit")
                    if (folder.downloadedCount > 0) add("已下载 ${folder.downloadedCount}")
                    if (folder.activeCount > 0) add("下载中 ${folder.activeCount}")
                    if (folder.waitingCount > 0) add("等待下载 ${folder.waitingCount}")
                    if (folder.pausedCount > 0) add("暂停 ${folder.pausedCount}")
                }
                Text(parts.joinToString(" · "), fontSize = 11.5.sp, color = colors.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            if (folder.waitingCount > 0) {
                Row(
                    modifier = Modifier
                        .clip(CircleShape)
                        .background(colors.chip)
                        .padding(horizontal = 7.dp, vertical = 3.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(3.dp)
                ) {
                    Icon(Icons.Filled.Schedule, contentDescription = null, tint = colors.faint, modifier = Modifier.size(11.dp))
                    Text("等待下载", fontSize = 10.sp, color = colors.muted)
                }
            }
            Box {
                IconButton(onClick = { folderMenuOpen = true }, modifier = Modifier.size(32.dp)) {
                    Icon(Icons.Filled.MoreHoriz, contentDescription = "更多", tint = colors.faint, modifier = Modifier.size(19.dp))
                }
                DropdownMenu(expanded = folderMenuOpen, onDismissRequest = { folderMenuOpen = false }) {
                    DropdownMenuItem(
                        text = { Text("删除整部（${folder.count} $unit）", fontSize = 13.sp, color = Color(0xFFF43F5E)) },
                        leadingIcon = {
                            Icon(Icons.Filled.DeleteOutline, contentDescription = null, tint = Color(0xFFF43F5E), modifier = Modifier.size(18.dp))
                        },
                        onClick = {
                            folderMenuOpen = false
                            onDeleteFolder()
                        }
                    )
                }
            }
            Icon(
                Icons.Filled.ExpandMore,
                contentDescription = if (expanded) "收起" else "展开",
                tint = colors.faint,
                modifier = Modifier.rotate(if (expanded) 180f else 0f).size(20.dp)
            )
        }

        if (expanded) {
            HorizontalDivider(color = colors.line, thickness = 0.5.dp)
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 10.dp, vertical = 6.dp),
                verticalArrangement = Arrangement.spacedBy(2.dp)
            ) {
                folder.episodes.forEach { task ->
                    DownloadEpisodeRow(
                        task = task,
                        api = api,
                        coverUrl = downloadCoverUrl(task, history),
                        onPlay = { onPlay(task) },
                        onPauseResume = { onPauseResume(task) },
                        onDelete = { onDeleteEpisode(task) }
                    )
                }
            }
        }
    }
}

/** 文件夹展开后的单集行：集号 + 标题 + 状态（含“等待下载”）+ 操作。 */
@Composable
private fun DownloadEpisodeRow(
    task: DownloadTaskEntry,
    api: ApiClient,
    coverUrl: String?,
    onPlay: () -> Unit,
    onPauseResume: () -> Unit,
    onDelete: () -> Unit
) {
    val colors = LocalYxjColors.current
    val pct = if (task.total > 0) ((task.finished * 100) / task.total).toInt().coerceIn(0, 100) else 0
    val label = episodeLabel(task)

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .clickable {
                if (task.status == "completed") onPlay()
                else if (task.status in listOf("downloading", "paused", "waiting", "waiting_wifi", "error")) onPauseResume()
            }
            .padding(horizontal = 6.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Box(
            modifier = Modifier
                .size(30.dp)
                .clip(RoundedCornerShape(8.dp))
                .background(colors.chip),
            contentAlignment = Alignment.Center
        ) {
            Text(compactEpisodeLabel(label), fontSize = 10.5.sp, fontWeight = FontWeight.SemiBold, color = colors.muted)
        }
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                task.title,
                fontSize = 12.5.sp,
                fontWeight = FontWeight.Medium,
                color = colors.content,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                if (task.status == "waiting") {
                    Icon(Icons.Filled.Schedule, contentDescription = null, tint = colors.faint, modifier = Modifier.size(11.dp))
                }
                Text(
                    downloadStatusText(task, pct),
                    fontSize = 10.5.sp,
                    color = if (task.status == "error") Color(0xFFF43F5E) else colors.faint,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
            if (task.status == "downloading" && task.total > 0) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(4.dp)
                        .clip(CircleShape)
                        .background(colors.chip)
                ) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth(pct / 100f)
                            .fillMaxHeight()
                            .clip(CircleShape)
                            .background(colors.purplePinkBrush)
                    )
                }
            }
        }
        if (task.status in listOf("downloading", "paused", "waiting", "waiting_wifi", "error")) {
            IconButton(onClick = onPauseResume, modifier = Modifier.size(30.dp)) {
                Icon(
                    if (task.status == "downloading") Icons.Filled.Pause else Icons.Filled.PlayArrow,
                    contentDescription = "暂停/继续",
                    tint = colors.purple,
                    modifier = Modifier.size(19.dp)
                )
            }
        }
        // 单集不单独放播放/删除按钮：点整行播放，删除收进“更多”
        var menuOpen by remember(task.id) { mutableStateOf(false) }
        Box {
            IconButton(onClick = { menuOpen = true }, modifier = Modifier.size(30.dp)) {
                Icon(Icons.Filled.MoreHoriz, contentDescription = "更多", tint = colors.faint, modifier = Modifier.size(19.dp))
            }
            DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                DropdownMenuItem(
                    text = { Text("删除", fontSize = 13.sp, color = Color(0xFFF43F5E)) },
                    leadingIcon = {
                        Icon(Icons.Filled.DeleteOutline, contentDescription = null, tint = Color(0xFFF43F5E), modifier = Modifier.size(18.dp))
                    },
                    onClick = {
                        menuOpen = false
                        onDelete()
                    }
                )
            }
        }
    }
}

@Composable
private fun DownloadTaskRow(
    task: DownloadTaskEntry,
    managing: Boolean,
    selected: Boolean,
    api: ApiClient,
    coverUrl: String?,
    onSelect: () -> Unit,
    onPlay: () -> Unit,
    onPauseResume: () -> Unit,
    onDelete: () -> Unit,
    onAddToPlaylist: (() -> Unit)? = null
) {
    val colors = LocalYxjColors.current
    val pct = if (task.total > 0) ((task.finished * 100) / task.total).toInt().coerceIn(0, 100) else 0

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(colors.surface)
            .border(1.dp, if (managing && selected) colors.purple else colors.line, RoundedCornerShape(16.dp))
            .clickable { if (managing) onSelect() else if (task.status == "completed") onPlay() else onPauseResume() }
            .padding(10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        if (managing) {
            Checkbox(checked = selected, onCheckedChange = { onSelect() })
        }
        Box(
            modifier = Modifier
                .size(54.dp)
                .clip(RoundedCornerShape(12.dp))
                .background(colors.chip)
        ) {
            SmartImage(coverUrl, api, task.title, Modifier.fillMaxSize(), fallbackText = task.title)
        }
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(task.title, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = colors.content, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                if (task.status == "waiting") {
                    Icon(Icons.Filled.Schedule, contentDescription = null, tint = colors.faint, modifier = Modifier.size(12.dp))
                }
                Text(
                    downloadStatusText(task, pct),
                    fontSize = 11.5.sp,
                    color = if (task.status == "error") Color(0xFFF43F5E) else colors.muted,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
            if (task.status == "downloading") {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(top = 2.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    if (task.total > 0) {
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .height(6.dp)
                                .clip(CircleShape)
                                .background(colors.chip)
                        ) {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth(pct / 100f)
                                    .fillMaxHeight()
                                    .clip(CircleShape)
                                    .background(colors.purplePinkBrush)
                            )
                        }
                        Text("$pct%", fontSize = 10.5.sp, fontWeight = FontWeight.SemiBold, color = colors.purple)
                    } else {
                        LinearProgressIndicator(
                            modifier = Modifier.weight(1f).height(6.dp).clip(CircleShape),
                            color = colors.purple,
                            trackColor = colors.chip
                        )
                        Text("连接中", fontSize = 10.5.sp, color = colors.faint)
                    }
                }
            }
        }
        if (!managing) {
            if (task.status in listOf("downloading", "paused", "waiting", "waiting_wifi", "error")) {
                IconButton(onClick = onPauseResume, modifier = Modifier.size(34.dp)) {
                    Icon(
                        if (task.status == "downloading") Icons.Filled.Pause else Icons.Filled.PlayArrow,
                        contentDescription = "暂停/继续",
                        tint = colors.purple
                    )
                }
            }
            // 播放靠点击整条触发；删除收进“更多”里，避免误触
            var menuOpen by remember(task.id) { mutableStateOf(false) }
            Box {
                IconButton(onClick = { menuOpen = true }, modifier = Modifier.size(34.dp)) {
                    Icon(Icons.Filled.MoreHoriz, contentDescription = "更多", tint = colors.faint)
                }
                DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                    if (onAddToPlaylist != null) {
                        DropdownMenuItem(
                            text = { Text("加入歌单", fontSize = 13.sp) },
                            leadingIcon = {
                                Icon(Icons.Filled.PlaylistAdd, contentDescription = null, tint = colors.purple, modifier = Modifier.size(18.dp))
                            },
                            onClick = {
                                menuOpen = false
                                onAddToPlaylist()
                            }
                        )
                    }
                    DropdownMenuItem(
                        text = { Text("删除", fontSize = 13.sp, color = Color(0xFFF43F5E)) },
                        leadingIcon = {
                            Icon(Icons.Filled.DeleteOutline, contentDescription = null, tint = Color(0xFFF43F5E), modifier = Modifier.size(18.dp))
                        },
                        onClick = {
                            menuOpen = false
                            onDelete()
                        }
                    )
                }
            }
        }
    }
}

private fun downloadStatusText(task: DownloadTaskEntry, pct: Int): String {
    val speedStr = if (task.speed > 0 && task.status == "downloading") " · ${formatSpeed(task.speed)}" else ""
    val totalBytes = when {
        task.totalBytes > 0 -> task.totalBytes
        task.unit == "byte" && task.total > 0 -> task.total
        else -> 0L
    }
    val doneBytes = when {
        task.finishedBytes > 0 -> task.finishedBytes
        task.unit == "byte" -> task.finished
        else -> 0L
    }
    val sizeLabel = if (totalBytes > 0) "原视频 ${formatSize(totalBytes)}" else "原视频大小统计中"
    return when (task.status) {
        "completed" -> "已下载 · $sizeLabel · 进度 100%"
        "error" -> "下载失败 · 点按重试"
        "paused" -> if (totalBytes > 0) "已暂停 · $sizeLabel · 进度 $pct%"
        else "已暂停 · 已获取 ${formatSize(if (doneBytes > 0) doneBytes else task.finished)}"
        "waiting_wifi" -> "等待 WLAN · 连上 Wi-Fi 后自动继续"
        "waiting" -> "等待下载 · 排队中（最多同时 5 个）${if (totalBytes > 0) " · $sizeLabel" else ""}"
        else -> when {
            task.unit == "segment" && task.total > 0 -> "正在下载 $pct% · $sizeLabel$speedStr"
            totalBytes > 0 -> {
                val doneLabel = if (doneBytes > 0) "${formatSize(doneBytes)}/" else ""
                "正在下载 $pct% · $doneLabel$sizeLabel$speedStr"
            }
            doneBytes > 0 -> "正在下载 · 已获取 ${formatSize(doneBytes)}$speedStr"
            else -> "正在连接源站…"
        }
    }
}

/** 把下载任务按“剧集文件夹”聚合：同片源同剧集为一组，组内按集数顺序排列。 */
private fun buildDownloadFolders(tasks: List<DownloadTaskEntry>): List<DownloadFolder> {
    val groups = tasks.groupBy { folderKeyOf(it) }
    return groups.map { (key, list) ->
        val isMusic = list.first().format == "MP3"
        val sorted = if (isMusic) list.sortedByDescending { it.createdAt }
        else list.sortedWith(compareBy({ episodeIndexOf(it) }, { it.createdAt }))
        DownloadFolder(
            key = key,
            title = if (isMusic) sorted.first().title else seriesTitleOf(sorted.first().title),
            category = sorted.first().category,
            episodes = sorted,
            newestAt = sorted.maxOf { it.createdAt }
        )
    }.sortedByDescending { it.newestAt }
}

private fun folderKeyOf(task: DownloadTaskEntry): String {
    if (task.format == "MP3") return "m:${task.id}"
    val source = task.sourceKey?.takeIf { it.isNotBlank() }
    val vod = task.vodId?.takeIf { it.isNotBlank() }
    if (source != null && vod != null) return "s:$source:$vod:${task.category}"
    return "t:${seriesTitleOf(task.title)}:${task.category}"
}

/**
 * 集/期序号统一为 1 起始：
 * 下载任务里 episodeIndex 是 0 起始的播放列表下标，旧数据或标题解析出来的“第 N 集”是 1 起始，
 * 直接混用会出现角标“第 0 集”而标题写“第 1 集”的错位。
 */
private fun episodeNumber(task: DownloadTaskEntry): Int? =
    Regex("""第\s*0*(\d+)\s*[集话期]""").find(task.title)?.groupValues?.get(1)?.toIntOrNull()
        ?: task.episodeIndex?.let { it + 1 }

private fun episodeIndexOf(task: DownloadTaskEntry): Int =
    episodeNumber(task) ?: Int.MAX_VALUE

private fun episodeLabel(task: DownloadTaskEntry): String {
    val unit = episodeUnitOf(task.typeName, task.title, false, task.totalEpisodes ?: 0)
    if (unit == "期") {
        val m = Regex("""第\s*(\d{6,8})\s*期(?:[·\-]([^\s·\-]+))?""").find(task.title)
        if (m != null) {
            val tail = m.groupValues.getOrNull(2).orEmpty()
            return if (tail.isBlank()) "第${m.groupValues[1]}期" else "第${m.groupValues[1]}期·$tail"
        }
    }
    val idx = episodeNumber(task)
    if (idx == null) return "整片"
    return "第${idx}$unit"
}

private fun seriesTitleOf(title: String): String =
    title.replace(Regex("""\s*[·\-–—]?\s*第\s*0*\d+\s*[集话期](?:[·\-][^\s·\-]+)?\s*$"""), "").trim().ifBlank { title }

/** 下载任务转成可播放的本地曲目；没有落盘文件时返回 null。 */
private fun musicTrackFromTask(task: DownloadTaskEntry, history: List<HistoryEntry>): Track? {
    if (task.category != "music" || task.format != "MP3" || task.status != "completed") return null
    val path = task.localPath?.takeIf { File(it).exists() } ?: return null
    val parts = task.title.split(" - ", limit = 2)
    return Track(
        id = task.id,
        name = parts.firstOrNull().orEmpty().ifBlank { task.title },
        artist = parts.getOrNull(1).orEmpty().ifBlank { "本地音乐" },
        cover = downloadCoverUrl(task, history),
        previewUrl = path
    )
}

private fun formatSpeed(bytesPerSec: Long): String {
    if (bytesPerSec <= 0L) return ""
    val kb = bytesPerSec / 1024.0
    return if (kb >= 1024) String.format("%.1f MB/s", kb / 1024.0) else String.format("%.0f KB/s", kb)
}

private fun formatSize(bytes: Long): String {
    if (bytes <= 0L) return "未知"
    val mb = bytes / (1024.0 * 1024.0)
    return if (mb >= 1.0) String.format("%.1f MB", mb) else "${bytes / 1024} KB"
}

/** 老下载任务没有存封面时，按标题回查观看历史或“歌名 - 歌手”重新推导封面。 */
private fun downloadCoverUrl(task: DownloadTaskEntry, history: List<HistoryEntry> = emptyList()): String? {
    if (!task.pic.isNullOrBlank()) return task.pic
    history.firstOrNull { h -> h.title.isNotBlank() && task.title.startsWith(h.title) && !h.pic.isNullOrBlank() }
        ?.pic?.let { return it }
    if (task.category != "music") return null
    val parts = task.title.split(" - ", limit = 2)
    return com.yingxiaoji.app.data.catalog.MusicCatalog.trackCoverUrl(
        Track(name = parts.firstOrNull().orEmpty(), artist = parts.getOrNull(1).orEmpty())
    )
}
