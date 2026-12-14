package com.yingxiaoji.app.ui.screens

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.core.content.ContextCompat
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.filled.*
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.foundation.Canvas
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.yingxiaoji.app.BuildConfig
import com.yingxiaoji.app.data.model.ThemeChoice
import com.yingxiaoji.app.data.network.ApiClient
import com.yingxiaoji.app.data.store.AppStore
import com.yingxiaoji.app.ui.theme.LocalYxjColors
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@Composable
fun SettingsScreen(
    api: ApiClient,
    store: AppStore,
    onBack: () -> Unit,
    onOpenSources: () -> Unit,
    onOpenAbout: () -> Unit
) {
    val colors = LocalYxjColors.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val settings by store.settings.collectAsState()
    val downloads by store.downloads.collectAsState()
    val envSources by store.envSources.collectAsState()
    var cacheBytes by remember { mutableLongStateOf(store.getCacheSizeBytes()) }
    var statusMsg by remember { mutableStateOf<String?>(null) }
    var tick by remember { mutableIntStateOf(0) }

    // 从系统设置返回后刷新授权状态
    LaunchedEffect(Unit) {
        while (true) {
            delay(1200)
            tick++
        }
    }

    val pm = remember(context) { context.getSystemService(Context.POWER_SERVICE) as PowerManager }
    val batteryOk = remember(tick, context) {
        runCatching { pm.isIgnoringBatteryOptimizations(context.packageName) }.getOrDefault(false)
    }
    val overlayOk = remember(tick, context) {
        runCatching { Settings.canDrawOverlays(context) }.getOrDefault(false)
    }
    val notificationOk = remember(tick, context) {
        Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            ContextCompat.checkSelfPermission(context, android.Manifest.permission.POST_NOTIFICATIONS) ==
            PackageManager.PERMISSION_GRANTED
    }

    fun openBatterySettings() {
        val request = Intent(
            Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
            Uri.parse("package:${context.packageName}")
        )
        runCatching { context.startActivity(request) }.onFailure {
            runCatching { context.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)) }
        }
    }

    fun openOverlaySettings() {
        runCatching {
            context.startActivity(
                Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${context.packageName}"))
            )
        }
    }

    fun openAppDetails() {
        runCatching {
            context.startActivity(
                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}"))
            )
        }
    }

    fun openNotificationSettings() {
        runCatching {
            context.startActivity(
                Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                    putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
                }
            )
        }.onFailure { openAppDetails() }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.homeBgBrush)
            .statusBarsPadding()
    ) {
        // 顶栏：与首页一致的深色渐变背景 + 大标题
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 10.dp, end = 18.dp, top = 8.dp, bottom = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Box(
                modifier = Modifier
                    .size(38.dp)
                    .clip(CircleShape)
                    .background(colors.surface)
                    .border(1.dp, colors.line.copy(alpha = 0.8f), CircleShape)
                    .clickable(onClick = onBack),
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    Icons.AutoMirrored.Filled.KeyboardArrowLeft,
                    contentDescription = "返回",
                    tint = colors.content,
                    modifier = Modifier.size(26.dp)
                )
            }
            Column(modifier = Modifier.weight(1f)) {
                Text("设置", fontSize = 24.sp, fontWeight = FontWeight.Bold, color = colors.content)
                Text("播放、下载与通知", fontSize = 11.5.sp, color = colors.faint)
            }
        }

        if (statusMsg != null) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 4.dp)
                    .clip(RoundedCornerShape(14.dp))
                    .background(colors.purple.copy(alpha = 0.16f))
                    .border(1.dp, colors.purple.copy(alpha = 0.35f), RoundedCornerShape(14.dp))
                    .padding(horizontal = 14.dp, vertical = 10.dp)
            ) {
                Text(statusMsg ?: "", fontSize = 12.5.sp, color = colors.content)
            }
        }

        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 120.dp),
            verticalArrangement = Arrangement.spacedBy(20.dp)
        ) {
            item {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(24.dp))
                        .background(colors.purplePinkBrush)
                        .padding(horizontal = 18.dp, vertical = 17.dp)
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(13.dp)) {
                        Box(
                            modifier = Modifier
                                .size(46.dp)
                                .clip(RoundedCornerShape(15.dp))
                                .background(Color.White.copy(alpha = 0.22f)),
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(Icons.Filled.Tune, contentDescription = null, tint = Color.White, modifier = Modifier.size(25.dp))
                        }
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                            Text("影小集偏好设置", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = Color.White)
                            Text("所有设置只保存在本机，随时可以调整", fontSize = 11.5.sp, color = Color.White.copy(alpha = 0.82f))
                        }
                        Text("v${BuildConfig.VERSION_NAME}", fontSize = 11.sp, color = Color.White.copy(alpha = 0.9f))
                    }
                }
            }

            // 桌面胶囊：压在挖孔/屏幕顶边，点按展开，闲置时停在顶边不挡内容
            item {
                SettingsGroup("桌面胶囊", Icons.Filled.MusicNote) {
                    SettingSwitch(
                        "显示桌面胶囊",
                        "在挖孔屏顶部显示音乐胶囊；点按展开播放器，放在顶边不遮挡内容",
                        !settings.hideSelfDrawnPill
                    ) { v ->
                        store.updateSettings { it.copy(hideSelfDrawnPill = !v) }
                    }
                    SettingsDivider()
                    SettingAction(
                        title = "重置胶囊位置",
                        subtitle = "恢复水平/垂直微调为 0",
                        actionLabel = "重置"
                    ) {
                        (context.applicationContext as? com.yingxiaoji.app.YingxiaojiApp)
                            ?.notchIslandManager
                            ?.resetBubblePosition()
                    }
                }
            }

            item {
                SettingsGroup("播放体验", Icons.Filled.PlayCircleOutline) {
                    SettingAction(
                        title = "数据源",
                        subtitle = if (api.isDirectMode) {
                            "直连公开源 · ${envSources.size} 个采集源，不经过自建服务器"
                        } else {
                            "当前使用自建服务 · ${envSources.size} 个采集源"
                        },
                        actionLabel = "管理"
                    ) { onOpenSources() }
                    SettingsDivider()
                    SettingSwitch("广告切片过滤", "自动剔除片头及片中广告分片", settings.adFilter) { v ->
                        store.updateSettings { it.copy(adFilter = v) }
                    }
                    SettingsDivider()
                    SettingSwitch("自动连播", "单集结束后自动播放下一集", settings.autoplayNext) { v ->
                        store.updateSettings { it.copy(autoplayNext = v) }
                    }
                    SettingsDivider()
                    SettingSwitch("自动跳过片段", "命中片头、中段或片尾标记时自动跳过", settings.autoSkipSegments) { v ->
                        store.updateSettings { it.copy(autoSkipSegments = v) }
                    }
                    SettingsDivider()
                    SettingSwitch("音量增强", "输出音量放大约 1.8 倍并防破音", settings.volumeBoost) { v ->
                        store.updateSettings { it.copy(volumeBoost = v) }
                    }
                    SettingsDivider()
                    SettingSwitch("底部细进度条", "控制栏收起后保留底边进度线", settings.miniProgressBar) { v ->
                        store.updateSettings { it.copy(miniProgressBar = v) }
                    }
                }
            }

            item {
                SettingsGroup("下载与存储", Icons.Filled.DownloadForOffline) {
                    SettingSegmentRow(
                        title = "下载网络",
                        subtitle = "默认仅 WLAN，避免后台下载消耗流量",
                        options = listOf(
                            "wifi_only" to "仅 WLAN",
                            "wifi_mobile" to "WLAN+流量"
                        ),
                        selectedValue = settings.downloadNetwork
                    ) { value ->
                        store.updateSettings { it.copy(downloadNetwork = value) }
                    }
                    SettingsDivider()
                    SettingSwitch("片段本地缓存", "观看时缓存后续分片，二次播放更流畅", settings.cacheEnabled) { v ->
                        store.updateSettings { it.copy(cacheEnabled = v) }
                    }
                    SettingsDivider()
                    SettingAction(
                        title = "本地缓存占用",
                        subtitle = "${downloads.size} 个分片 · ${formatCacheSize(cacheBytes)} · ${downloads.count { it.status == "completed" }} 项",
                        actionLabel = "清理缓存"
                    ) {
                        store.clearLocalCache()
                        cacheBytes = store.getCacheSizeBytes()
                        statusMsg = "本地缓存已清理"
                    }
                }
            }

            item {
                SettingsGroup("通知与后台", Icons.Filled.NotificationsActive) {
                    SettingStatusRow(
                        title = "电池优化白名单",
                        subtitle = "防止省电策略中断后台投屏",
                        granted = batteryOk,
                        grantedText = "已放行",
                        actionText = if (batteryOk) "已放行" else "去设置",
                        primaryAction = true,
                        onAction = { openBatterySettings() }
                    )
                    SettingsDivider()
                    SettingStatusRow(
                        title = "控制中心媒体卡",
                        subtitle = "开启通知后，锁屏和下拉控制中心会显示歌曲、封面与播放按钮",
                        granted = notificationOk,
                        grantedText = "已开启",
                        actionText = if (notificationOk) "已开启" else "去开启",
                        primaryAction = true,
                        onAction = { openNotificationSettings() }
                    )
                    SettingsDivider()
                    SettingAction(
                        title = "应用详情与通知设置",
                        subtitle = "开启通知权限；多任务界面下滑卡片可加锁",
                        actionLabel = "去设置",
                        primary = true
                    ) { openAppDetails() }
                    SettingsDivider()
                    SettingStatusRow(
                        title = "悬浮窗权限",
                        subtitle = "后台听歌时显示桌面胶囊，并避免后台播放被系统冻结",
                        granted = overlayOk,
                        grantedText = "已授权",
                        actionText = if (overlayOk) "已授权" else "去授权",
                        primaryAction = true,
                        onAction = { openOverlaySettings() }
                    )
                }
            }

            item {
                SettingsGroup("外观与关于", Icons.Filled.Palette) {
                    SettingSegmentRow(
                        title = "外观主题",
                        subtitle = "切换浅色、深色或跟随系统",
                        options = ThemeChoice.entries.map { it.name to it.label },
                        selectedValue = settings.theme.name
                    ) { name ->
                        val choice = ThemeChoice.entries.firstOrNull { it.name == name } ?: return@SettingSegmentRow
                        store.updateSettings { it.copy(theme = choice) }
                    }
                    SettingsDivider()
                    SettingAction(
                        title = "版本更新",
                        subtitle = "当前版本 v${BuildConfig.VERSION_NAME}",
                        actionLabel = "检查更新"
                    ) {
                        scope.launch {
                            runCatching { api.checkVersion() }
                                .onSuccess { info ->
                                    if (info.hasUpdate) {
                                        statusMsg = "发现新版本 v${info.latestVersion}"
                                        val url = info.apkUrl?.takeIf { it.isNotBlank() } ?: info.releaseUrl
                                        if (!url.isNullOrBlank()) {
                                            runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
                                        }
                                    } else {
                                        statusMsg = "已是最新版本 v${BuildConfig.VERSION_NAME}"
                                    }
                                }
                                .onFailure { statusMsg = "检查更新失败，请稍后再试" }
                        }
                    }
                    SettingsDivider()
                    SettingAction(
                        title = "关于影小集",
                        subtitle = "版本信息、开源组件与反馈",
                        actionLabel = "查看"
                    ) { onOpenAbout() }
                }
            }

            item {
                Text(
                    "影小集 · 本地优先 · v${BuildConfig.VERSION_NAME}",
                    fontSize = 10.5.sp,
                    color = colors.faint,
                    modifier = Modifier.fillMaxWidth().padding(top = 2.dp),
                    textAlign = TextAlign.Center
                )
            }
        }
    }
}

private fun formatCacheSize(bytes: Long): String {
    if (bytes <= 0L) return "0 KB"
    val mb = bytes / (1024.0 * 1024.0)
    return if (mb >= 1.0) String.format("%.1f MB", mb) else "${bytes / 1024} KB"
}

@Composable
private fun SettingsGroup(title: String, icon: ImageVector, content: @Composable ColumnScope.() -> Unit) {
    val colors = LocalYxjColors.current
    Column {
        Row(
            modifier = Modifier.padding(start = 2.dp, bottom = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Box(
                modifier = Modifier
                    .size(26.dp)
                    .clip(RoundedCornerShape(9.dp))
                    .background(colors.purplePinkBrush),
                contentAlignment = Alignment.Center
            ) {
                Icon(icon, contentDescription = null, tint = Color.White, modifier = Modifier.size(15.dp))
            }
            Text(
                title,
                fontSize = 15.5.sp,
                fontWeight = FontWeight.Bold,
                color = colors.content
            )
        }
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(20.dp))
                .background(colors.surface)
                .border(1.dp, colors.line.copy(alpha = 0.8f), RoundedCornerShape(20.dp)),
            content = content
        )
    }
}

@Composable
private fun SettingsDivider() {
    val colors = LocalYxjColors.current
    HorizontalDivider(
        color = colors.line.copy(alpha = 0.75f),
        thickness = 0.5.dp,
        modifier = Modifier.padding(horizontal = 20.dp)
    )
}

/** 复刻设计图的 iOS 风格开关 */
@Composable
private fun IosSwitch(checked: Boolean, onChange: (Boolean) -> Unit) {
    val colors = LocalYxjColors.current
    val thumbOffset by androidx.compose.animation.core.animateDpAsState(
        targetValue = if (checked) 21.dp else 2.dp,
        animationSpec = androidx.compose.animation.core.tween(180),
        label = "switchThumb"
    )
    Box(
        modifier = Modifier
            .size(width = 50.dp, height = 30.dp)
            .clip(CircleShape)
            .then(if (checked) Modifier.background(colors.purplePinkBrush) else Modifier.background(colors.chip))
            .clickable { onChange(!checked) }
            .padding(2.dp)
    ) {
        Box(
            modifier = Modifier
                .offset(x = thumbOffset)
                .size(26.dp)
                .shadow(2.dp, CircleShape)
                .clip(CircleShape)
                .background(Color.White)
        )
    }
}

@Composable
private fun SettingSwitch(title: String, subtitle: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    val colors = LocalYxjColors.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable { onChange(!checked) }
            .padding(horizontal = 20.dp, vertical = 15.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column(modifier = Modifier.weight(1f).padding(end = 14.dp)) {
            Text(title, fontSize = 17.sp, fontWeight = FontWeight.SemiBold, color = colors.content)
            Spacer(Modifier.height(4.dp))
            Text(subtitle, fontSize = 13.5.sp, color = colors.muted, lineHeight = 19.sp)
        }
        IosSwitch(checked = checked, onChange = onChange)
    }
}

@Composable
private fun SettingAction(
    title: String,
    subtitle: String,
    actionLabel: String,
    danger: Boolean = false,
    primary: Boolean = false,
    onClick: () -> Unit
) {
    val colors = LocalYxjColors.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(horizontal = 20.dp, vertical = 15.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column(modifier = Modifier.weight(1f).padding(end = 12.dp)) {
            Text(title, fontSize = 17.sp, fontWeight = FontWeight.SemiBold, color = colors.content)
            Spacer(Modifier.height(4.dp))
            Text(subtitle, fontSize = 13.5.sp, color = colors.muted, lineHeight = 19.sp, maxLines = 2)
        }
        Box(
            modifier = Modifier
                .height(34.dp)
                .clip(CircleShape)
                .then(if (primary) Modifier.background(colors.purplePinkBrush) else Modifier.background(if (danger) Color(0xFFEF4444).copy(alpha = 0.12f) else colors.chip))
                .padding(horizontal = 14.dp),
            contentAlignment = Alignment.Center
        ) {
            Text(
                actionLabel,
                fontSize = 13.5.sp,
                fontWeight = FontWeight.Medium,
                color = when {
                    danger -> Color(0xFFEF4444)
                    primary -> Color.White
                    else -> colors.content
                }
            )
        }
    }
}

@Composable
private fun SettingStatusRow(
    title: String,
    subtitle: String,
    granted: Boolean,
    grantedText: String,
    actionText: String,
    primaryAction: Boolean = false,
    onAction: () -> Unit
) {
    val colors = LocalYxjColors.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onAction)
            .padding(horizontal = 20.dp, vertical = 15.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column(modifier = Modifier.weight(1f).padding(end = 12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                Text(title, fontSize = 17.sp, fontWeight = FontWeight.SemiBold, color = colors.content)
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(8.dp))
                        .background(
                            if (granted) Color(0xFF12B76A).copy(alpha = 0.16f) else colors.chip
                        )
                        .padding(horizontal = 8.dp, vertical = 3.dp)
                ) {
                    Text(
                        if (granted) grantedText else "未设置",
                        fontSize = 11.5.sp,
                        fontWeight = FontWeight.Medium,
                        color = if (granted) Color(0xFF12B76A) else colors.muted
                    )
                }
            }
            Spacer(Modifier.height(4.dp))
            Text(subtitle, fontSize = 13.5.sp, color = colors.muted, lineHeight = 19.sp)
        }
        Box(
            modifier = Modifier
                .height(36.dp)
                .clip(CircleShape)
                .then(
                    if (primaryAction && !granted) Modifier.background(colors.purplePinkBrush)
                    else Modifier.background(colors.chip)
                )
                .padding(horizontal = 15.dp),
            contentAlignment = Alignment.Center
        ) {
            Text(
                actionText,
                fontSize = 13.5.sp,
                fontWeight = FontWeight.Medium,
                color = if (primaryAction && !granted) Color.White else colors.content
            )
        }
    }
}

@Composable
private fun SettingSegmentRow(
    title: String,
    subtitle: String,
    options: List<Pair<String, String>>,
    selectedValue: String,
    onSelect: (String) -> Unit
) {
    val colors = LocalYxjColors.current
    Row(
        modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 14.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column(modifier = Modifier.weight(1f).padding(end = 10.dp)) {
            Text(title, fontSize = 17.sp, fontWeight = FontWeight.SemiBold, color = colors.content)
            Spacer(Modifier.height(4.dp))
            Text(subtitle, fontSize = 13.5.sp, color = colors.muted, lineHeight = 19.sp)
        }
        Row(
            modifier = Modifier
                .clip(CircleShape)
                .background(colors.chip)
                .padding(3.dp),
            horizontalArrangement = Arrangement.spacedBy(2.dp)
        ) {
            options.forEach { (value, label) ->
                val active = value == selectedValue
                Box(
                    modifier = Modifier
                        .clip(CircleShape)
                        .then(if (active) Modifier.background(colors.purplePinkBrush) else Modifier)
                        .clickable { onSelect(value) }
                        .padding(horizontal = 13.dp, vertical = 7.dp)
                ) {
                    Text(
                        label,
                        fontSize = 13.5.sp,
                        fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal,
                        color = if (active) Color.White else colors.muted
                    )
                }
            }
        }
    }
}
