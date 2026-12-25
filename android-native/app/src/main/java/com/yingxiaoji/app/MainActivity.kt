package com.yingxiaoji.app

import android.Manifest
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.view.KeyEvent
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.lifecycle.lifecycleScope
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.google.gson.Gson
import com.google.gson.reflect.TypeToken
import com.yingxiaoji.app.data.model.HistoryEntry
import com.yingxiaoji.app.data.model.HomeFilters
import com.yingxiaoji.app.data.model.SearchResultItem
import com.yingxiaoji.app.data.model.VersionInfo
import com.yingxiaoji.app.data.model.VideoInfo
import com.yingxiaoji.app.player.CastController
import com.yingxiaoji.app.player.CastSession
import com.yingxiaoji.app.ui.components.ActiveCastBar
import com.yingxiaoji.app.ui.components.FloatingMusicBubbleOverlay
import com.yingxiaoji.app.ui.components.MiniMusicPlayerBar
import com.yingxiaoji.app.ui.components.UpdateAvailableDialog
import com.yingxiaoji.app.ui.components.YingxiaojiBottomBar
import com.yingxiaoji.app.ui.screens.*
import com.yingxiaoji.app.ui.theme.LocalYxjColors
import com.yingxiaoji.app.ui.theme.YingxiaojiTheme
import kotlinx.coroutines.launch
import java.net.URLDecoder
import java.net.URLEncoder
import kotlinx.coroutines.delay
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import com.yingxiaoji.app.ui.components.MyPlaylistsSheet

class MainActivity : ComponentActivity() {
    private val notificationPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { /* 拒绝也不影响播放，只是没有通知栏 */ }

    private val openMusicSignal = mutableIntStateOf(0)
    private val updateCheckSignal = mutableIntStateOf(0)

    override fun onResume() {
        super.onResume()
        // TV：应用在前台期间始终保持屏幕点亮，避免系统屏保/自动待机打断
        if (TvSupport.isTvFlavor) {
            window.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
        // 每天第一次进入 App（冷启动或从后台回到前台）在后台静默刷新订阅源
        // 审核要求：进入正式页面前不联网 —— 未解锁门控且非 TV 版时跳过启动期同步
        val yxjApp = application as YingxiaojiApp
        if (TvSupport.isTvFlavor || EntryGateStore.isUnlocked(this)) {
            updateCheckSignal.intValue++
            lifecycleScope.launch(kotlinx.coroutines.Dispatchers.IO) {
                runCatching { yxjApp.api.syncTvBoxSubscriptions(force = false) }
                runCatching { yxjApp.musicFreeEngine.syncSubscriptions(force = false) }
            }
        }
    }

    override fun onPause() {
        super.onPause()
        if (TvSupport.isTvFlavor) {
            window.clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
    }

    // 正在播放时被 TV 播放页消费的按键（用于吞掉长按产生的重复事件）
    private var tvConsumedKeyCode: Int = 0

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        val handler = TvPlaybackKeys.handler
        if (handler != null) {
            if (event.action == KeyEvent.ACTION_DOWN) {
                if (event.repeatCount == 0) {
                    if (handler.invoke(event.keyCode, 0)) {
                        tvConsumedKeyCode = event.keyCode
                        return true
                    }
                    tvConsumedKeyCode = 0
                } else if (event.keyCode == tvConsumedKeyCode) {
                    // 长按重复事件继续交给播放页处理（按住快进/快退键连续跳进度）
                    handler.invoke(event.keyCode, event.repeatCount)
                    return true
                }
            } else if (event.action == KeyEvent.ACTION_UP && event.keyCode == tvConsumedKeyCode) {
                tvConsumedKeyCode = 0
                return true
            }
        }
        return super.dispatchKeyEvent(event)
    }

    private fun showShareAppChooser() {
        runCatching {
            val send = Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_SUBJECT, "分享影小集")
                putExtra(Intent.EXTRA_TEXT, getString(R.string.share_app_text))
            }
            startActivity(Intent.createChooser(send, "分享影小集给朋友"))
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (intent?.action == "com.yingxiaoji.app.SHARE_APP") {
            showShareAppChooser()
        }
        setIntent(intent)
        if (intent.getBooleanExtra(com.yingxiaoji.app.player.NotchIslandManager.EXTRA_OPEN_MUSIC_PLAYER, false)) {
            openMusicSignal.intValue++
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (intent?.action == "com.yingxiaoji.app.SHARE_APP") {
            showShareAppChooser()
        }
        // 手机版固定竖屏，避免手机旋转后页面被拉成横屏；TV 版固定横屏铺满电视。
        requestedOrientation = if (TvSupport.isTvFlavor) {
            ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        } else {
            ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
        }
        if (intent?.getBooleanExtra(com.yingxiaoji.app.player.NotchIslandManager.EXTRA_OPEN_MUSIC_PLAYER, false) == true) {
            openMusicSignal.intValue++
        }
        enableEdgeToEdge()
        // 关闭系统导航栏的对比度蒙层，避免底部导航栏下面出现一条横线/色带。
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.isNavigationBarContrastEnforced = false
        }
        // Android 13+ 不申请 POST_NOTIFICATIONS 时，音乐/投屏的前台服务通知不会显示
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
        val app = application as YingxiaojiApp
        window.decorView.addOnLayoutChangeListener { v, _, _, _, _, _, _, _, _ ->
            val rootInsets = ViewCompat.getRootWindowInsets(v) ?: return@addOnLayoutChangeListener
            val statusTop = rootInsets.getInsets(WindowInsetsCompat.Type.statusBars()).top
            val maxTop = (80 * resources.displayMetrics.density).toInt()
            val topCutouts = rootInsets.displayCutout?.boundingRects
                ?.filter { it.width() > 0 && it.height() > 0 && it.top <= maxTop }
                ?.map { android.graphics.Rect(it) }
            val cutoutPathRect = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                v.rootWindowInsets?.displayCutout?.cutoutPath?.let { path ->
                    val bounds = android.graphics.RectF()
                    path.computeBounds(bounds, true)
                    android.graphics.Rect(
                        bounds.left.toInt(),
                        bounds.top.toInt(),
                        bounds.right.toInt(),
                        bounds.bottom.toInt()
                    )
                }
            } else {
                null
            }
            app.notchIslandManager.updateDisplayCutout(topCutouts, cutoutPathRect, statusTop)
        }

        setContent {
            val settings by app.store.settings.collectAsState()
            val musicState by app.audioManager.state.collectAsState()
            val userPlaylists by app.store.userPlaylists.collectAsState()
            val activeCast by CastSession.active.collectAsState()
            val uiContext = LocalContext.current
            val uiScope = rememberCoroutineScope()
            var homeFilters by remember { mutableStateOf(HomeFilters()) }
            var gateMode by rememberSaveable {
                mutableStateOf(
                    if (EntryGateStore.isUnlocked(uiContext)) EntryGateMode.MAIN else EntryGateMode.LOCK
                )
            }

            val effectiveGateMode = if (TvSupport.isTvFlavor) EntryGateMode.MAIN else gateMode
            when (effectiveGateMode) {
                EntryGateMode.LOCK -> {
                    AppLockScreen(onSuccess = { code ->
                        if (code == EntryGateStore.PASSWORD_MAIN) {
                            // 输入一次 258000 后持久解锁，后续启动直接进入正式视频页
                            EntryGateStore.setUnlocked(uiContext, true)
                            gateMode = EntryGateMode.MAIN
                        } else {
                            EntryGateStore.setUnlocked(uiContext, false)
                            gateMode = EntryGateMode.ALBUM
                        }
                    })
                }
                EntryGateMode.ALBUM -> {
                    BackHandler { gateMode = EntryGateMode.LOCK }
                    PhotoAlbumScreen(onBackToLock = { gateMode = EntryGateMode.LOCK })
                }
                EntryGateMode.MAIN -> {
            LaunchedEffect(settings.serverUrl) {
                app.api.ensureAuth()
                runCatching { app.api.syncTvBoxSubscriptions(force = false) }
            }

            val openMusicTick by openMusicSignal
            LaunchedEffect(openMusicTick) {
                if (openMusicTick > 0 && app.audioManager.state.value.current != null) {
                    app.audioManager.setPlayerExpanded(true)
                }
            }

            // 启动后 / 回到前台 / 后台周期检查新版本：发现更新弹窗，可在线下载 APK 安装
            var updateInfo by remember { mutableStateOf<VersionInfo?>(null) }
            var dismissedUpdateVersion by rememberSaveable { mutableStateOf("") }
            var lastUpdateCheckAt by remember { mutableLongStateOf(0L) }
            val updateCheckTick by updateCheckSignal

            suspend fun checkUpdateIfNeeded(minIntervalMs: Long, initialDelayMs: Long = 0L) {
                if (initialDelayMs > 0L) delay(initialDelayMs)
                val now = android.os.SystemClock.elapsedRealtime()
                if (lastUpdateCheckAt > 0L && now - lastUpdateCheckAt < minIntervalMs) return
                lastUpdateCheckAt = now
                runCatching { app.api.checkVersion() }.onSuccess { info ->
                    if (info.hasUpdate && info.latestVersion != dismissedUpdateVersion) {
                        updateInfo = info
                    }
                }
            }

            LaunchedEffect(updateCheckTick) {
                // 首次进入正式页延迟 2.2 秒；之后每次回前台至少间隔 1 分钟再查
                val initial = lastUpdateCheckAt == 0L
                checkUpdateIfNeeded(
                    minIntervalMs = if (initial) 0L else 60_000L,
                    initialDelayMs = if (initial) 2200L else 0L
                )
            }
            // 进程/前台音乐服务存活期间，每 30 分钟在后台静默检测一次
            LaunchedEffect(Unit) {
                while (true) {
                    delay(30 * 60 * 1000L)
                    checkUpdateIfNeeded(minIntervalMs = 25 * 60 * 1000L)
                }
            }

            val baseDensity = LocalDensity.current
            // TV 版 10-foot UI：字号整体放大 12%，3 米外更易读
            val tvDensity = remember(baseDensity) {
                if (TvSupport.isTvFlavor) Density(baseDensity.density, fontScale = baseDensity.fontScale * 1.12f) else baseDensity
            }
            CompositionLocalProvider(LocalDensity provides tvDensity) {
            YingxiaojiTheme(themeChoice = settings.theme) {
                val navController = rememberNavController()
                var splashVisible by remember { mutableStateOf(true) }
                var showMyPlaylists by remember { mutableStateOf(false) }
                var lastBackAt by remember { mutableStateOf(0L) }
                LaunchedEffect(Unit) {
                    delay(1100)
                    splashVisible = false
                }
                val backEntry by navController.currentBackStackEntryAsState()
                val currentRoute = backEntry?.destination?.route ?: "home"
                val gson = remember { Gson() }

                fun enc(s: String) = URLEncoder.encode(s, "UTF-8")
                fun dec(s: String?) = if (s.isNullOrBlank()) "" else URLDecoder.decode(s, "UTF-8")

                fun navigateToWatch(
                    sourceKey: String,
                    sourceUrl: String?,
                    vodId: String,
                    title: String,
                    index: Int,
                    episodes: List<String>,
                    pic: String?,
                    directUrl: String? = null,
                    portrait: Boolean = false,
                    typeName: String = "",
                    openCastRemote: Boolean = false
                ) {
                    val epsJson = enc(gson.toJson(episodes))
                    navController.navigate(
                        "watch?source=${enc(sourceKey)}&sourceUrl=${enc(sourceUrl ?: "")}&id=${enc(vodId)}&title=${enc(title)}&index=$index&eps=$epsJson&pic=${enc(pic ?: "")}&url=${enc(directUrl ?: "")}&portrait=$portrait&type=${enc(typeName)}&castremote=$openCastRemote"
                    )
                }

                fun openEpisode(item: SearchResultItem, idx: Int, eps: List<String>, info: VideoInfo, portrait: Boolean = false) {
                    navigateToWatch(
                        sourceKey = item.sourceKey,
                        sourceUrl = item.sourceUrl,
                        vodId = item.vodId,
                        title = info.title ?: item.name,
                        index = idx,
                        episodes = eps,
                        pic = info.cover ?: item.pic,
                        portrait = portrait,
                        typeName = info.typeName ?: item.typeName ?: ""
                    )
                }

                fun resumeHistory(h: HistoryEntry) {
                    navigateToWatch(
                        sourceKey = h.sourceKey,
                        sourceUrl = h.sourceUrl,
                        vodId = h.vodId,
                        title = h.title,
                        index = h.episodeIndex,
                        episodes = emptyList(),
                        pic = h.pic
                    )
                }

                // 仅 5 个主导航 Tab 显示底部导航栏；所有二级页面不显示底部导航栏
                // TV 版：首页即筛选页（不再用手机首页），没有底部导航
                val homeRoute = if (TvSupport.isTvFlavor) "filter" else "home"
                val showBottomBar = !TvSupport.isTvFlavor && currentRoute in listOf("home", "drama", "music", "downloads", "mine")
                var musicBarMinimized by rememberSaveable { mutableStateOf(false) }
                var floatingMusicBubbleHidden by rememberSaveable { mutableStateOf(false) }
                LaunchedEffect(musicState.current?.uniqueKey()) {
                    // 切换歌曲后重新允许悬浮球出现，避免一次关闭后整个会话都不再显示。
                    floatingMusicBubbleHidden = false
                }
                LaunchedEffect(musicState.playing) {
                    // 关闭悬浮球会停止并清空当前歌曲；再次开始播放时重新显示。
                    if (musicState.playing) floatingMusicBubbleHidden = false
                }

                Box(modifier = Modifier.fillMaxSize()) {
                    NavHost(navController = navController, startDestination = homeRoute) {
                        composable("home") {
                            HomeScreen(
                                api = app.api,
                                store = app.store,
                                filters = homeFilters,
                                onOpenSearch = { q -> navController.navigate("search?q=${enc(q)}") },
                                onOpenFilter = { navController.navigate("filter") },
                                onResumeHistory = ::resumeHistory,
                                hasActiveCast = activeCast != null
                            )
                        }
                        composable("filter") {
                            FilterScreen(
                                initialFilters = homeFilters,
                                api = app.api,
                                store = app.store,
                                onBack = { navController.popBackStack() },
                                onApplyToHome = { applied ->
                                    homeFilters = applied
                                    navController.popBackStack()
                                },
                                onOpenSearch = { q -> navController.navigate("search?q=${enc(q)}") },
                                onOpenHistory = { navController.navigate("history") },
                                onOpenMine = { navController.navigate("mine") }
                            )
                        }
                        composable("drama") {
                            DramaScreen(
                                api = app.api,
                                store = app.store,
                                onOpenSearch = { q -> navController.navigate("search?q=${enc(q)}") },
                                onOpenDetail = { item ->
                                    navController.navigate(
                                        "tvdetail?source=${enc(item.sourceKey)}&sourceUrl=${enc(item.sourceUrl ?: "")}&sourceName=${enc(item.sourceName)}&id=${enc(item.vodId)}&title=${enc(item.name)}&pic=${enc(item.pic ?: "")}&type=${enc(item.typeName ?: "")}"
                                    )
                                },
                                onPlayEpisode = { item, idx, eps, info -> openEpisode(item, idx, eps, info, portrait = true) }
                            )
                        }
                        composable("music") {
                            MusicScreen(
                                api = app.api,
                                store = app.store,
                                audioManager = app.audioManager,
                                downloadManager = app.downloadManager,
                                musicFreeEngine = app.musicFreeEngine
                            )
                        }
                        composable("downloads") {
                            DownloadsScreen(
                                api = app.api,
                                store = app.store,
                                audioManager = app.audioManager,
                                downloadManager = app.downloadManager,
                                onPlayLocalVideo = { title, url ->
                                    navigateToWatch("local", null, "", title, 0, listOf(url), null, directUrl = url)
                                }
                            )
                        }
                        composable("downloads_detail") {
                            DownloadsScreen(
                                api = app.api,
                                store = app.store,
                                audioManager = app.audioManager,
                                downloadManager = app.downloadManager,
                                onPlayLocalVideo = { title, url ->
                                    navigateToWatch("local", null, "", title, 0, listOf(url), null, directUrl = url)
                                },
                                showBack = true,
                                onBack = { navController.popBackStack() }
                            )
                        }
                        composable("mine") {
                            MineScreen(
                                api = app.api,
                                store = app.store,
                                audioManager = app.audioManager,
                                onOpenSettings = { navController.navigate("settings") },
                                onOpenDownloads = { navController.navigate("downloads_detail") },
                                onOpenFavorites = { navController.navigate("favorites") },
                                onOpenHistory = { navController.navigate("history") },
                                onOpenMusicRank = { navController.navigate("music_rank") },
                                onResumeHistory = ::resumeHistory
                            )
                        }
                        composable("music_rank") {
                            MusicRankScreen(
                                api = app.api,
                                store = app.store,
                                audioManager = app.audioManager,
                                downloadManager = app.downloadManager,
                                onBack = { navController.popBackStack() }
                            )
                        }
                        composable(
                            route = "search?q={q}",
                            arguments = listOf(navArgument("q") { type = NavType.StringType; defaultValue = "" })
                        ) { entry ->
                            val q = dec(entry.arguments?.getString("q"))
                            SearchScreen(
                                initialQuery = q,
                                api = app.api,
                                store = app.store,
                                onBack = { navController.popBackStack() },
                                onPlayEpisode = ::openEpisode,
                                onOpenItem = ({ item ->
                                    // 全端统一：点击搜索结果直接进入详情页，在详情页内切换片源和选集
                                    navController.navigate(
                                        "tvdetail?source=${enc(item.sourceKey)}&sourceUrl=${enc(item.sourceUrl ?: "")}&sourceName=${enc(item.sourceName)}&id=${enc(item.vodId)}&title=${enc(item.name)}&pic=${enc(item.pic ?: "")}&type=${enc(item.typeName ?: "")}"
                                    )
                                })
                            )
                        }
                        composable(
                            route = "tvdetail?source={source}&sourceUrl={sourceUrl}&sourceName={sourceName}&id={id}&title={title}&pic={pic}&type={type}",
                            arguments = listOf(
                                navArgument("source") { type = NavType.StringType; defaultValue = "" },
                                navArgument("sourceUrl") { type = NavType.StringType; defaultValue = "" },
                                navArgument("sourceName") { type = NavType.StringType; defaultValue = "" },
                                navArgument("id") { type = NavType.StringType; defaultValue = "" },
                                navArgument("title") { type = NavType.StringType; defaultValue = "" },
                                navArgument("pic") { type = NavType.StringType; defaultValue = "" },
                                navArgument("type") { type = NavType.StringType; defaultValue = "" }
                            )
                        ) { entry ->
                            val args = entry.arguments!!
                            val item = SearchResultItem(
                                sourceKey = dec(args.getString("source")),
                                sourceName = dec(args.getString("sourceName")),
                                vodId = dec(args.getString("id")),
                                name = dec(args.getString("title")),
                                pic = dec(args.getString("pic")).ifBlank { null },
                                typeName = dec(args.getString("type")).ifBlank { null },
                                sourceUrl = dec(args.getString("sourceUrl")).ifBlank { null }
                            )
                            TvDetailScreen(
                                initialItem = item,
                                api = app.api,
                                store = app.store,
                                onBack = { navController.popBackStack() },
                                onPlay = { chosen, idx, eps, info -> openEpisode(chosen, idx, eps, info) }
                            )
                        }
                        composable(
                            route = "watch?source={source}&sourceUrl={sourceUrl}&id={id}&title={title}&index={index}&eps={eps}&pic={pic}&url={url}&portrait={portrait}&type={type}&castremote={castremote}",
                            arguments = listOf(
                                navArgument("source") { type = NavType.StringType; defaultValue = "" },
                                navArgument("sourceUrl") { type = NavType.StringType; defaultValue = "" },
                                navArgument("id") { type = NavType.StringType; defaultValue = "" },
                                navArgument("title") { type = NavType.StringType; defaultValue = "" },
                                navArgument("index") { type = NavType.IntType; defaultValue = 0 },
                                navArgument("eps") { type = NavType.StringType; defaultValue = "[]" },
                                navArgument("pic") { type = NavType.StringType; defaultValue = "" },
                                navArgument("url") { type = NavType.StringType; defaultValue = "" },
                                navArgument("portrait") { type = NavType.BoolType; defaultValue = false },
                                navArgument("type") { type = NavType.StringType; defaultValue = "" },
                                navArgument("castremote") { type = NavType.BoolType; defaultValue = false }
                            )
                        ) { entry ->
                            val args = entry.arguments!!
                            val epsRaw = dec(args.getString("eps"))
                            val epsType = object : TypeToken<List<String>>() {}.type
                            val eps = runCatching { gson.fromJson<List<String>>(epsRaw, epsType) }.getOrDefault(emptyList())
                            WatchScreen(
                                sourceKey = dec(args.getString("source")),
                                sourceUrl = dec(args.getString("sourceUrl")).ifBlank { null },
                                vodId = dec(args.getString("id")),
                                title = dec(args.getString("title")),
                                initialIndex = args.getInt("index"),
                                initialEpisodes = eps,
                                pic = dec(args.getString("pic")).ifBlank { null },
                                directUrl = dec(args.getString("url")).ifBlank { null },
                                forcePortrait = args.getBoolean("portrait"),
                                typeName = dec(args.getString("type")),
                                openCastRemote = args.getBoolean("castremote"),
                                api = app.api,
                                store = app.store,
                                downloadManager = app.downloadManager,
                                onBack = { navController.popBackStack() },
                                onHome = {
                                    navController.navigate(homeRoute) {
                                        popUpTo(homeRoute) { inclusive = true }
                                    }
                                },
                                onSearch = { q -> navController.navigate("search?q=${enc(q)}") }
                            )
                        }
                        composable("settings") {
                            SettingsScreen(
                                api = app.api,
                                store = app.store,
                                onBack = { navController.popBackStack() },
                                onOpenSources = { navController.navigate("sources") },
                                onOpenAbout = { navController.navigate("about") }
                            )
                        }
                        composable("history") {
                            HistoryScreen(
                                api = app.api,
                                store = app.store,
                                audioManager = app.audioManager,
                                downloadManager = app.downloadManager,
                                onBack = { navController.popBackStack() },
                                onResumeHistory = ::resumeHistory
                            )
                        }
                        composable("favorites") {
                            FavoritesScreen(
                                api = app.api,
                                store = app.store,
                                audioManager = app.audioManager,
                                downloadManager = app.downloadManager,
                                onBack = { navController.popBackStack() }
                            )
                        }
                        composable("live") {
                            LiveScreen(
                                api = app.api,
                                store = app.store,
                                onBack = { navController.popBackStack() },
                                onOpenSources = { navController.navigate("sources") }
                            )
                        }
                        composable("sources") {
                            SourceManagerScreen(
                                api = app.api,
                                store = app.store,
                                musicFreeEngine = app.musicFreeEngine,
                                onBack = { navController.popBackStack() }
                            )
                        }
                        composable("about") {
                            AboutScreen(onBack = { navController.popBackStack() })
                        }
                    }

                    // 悬浮迷你音乐条 + 底部 5-Tab 导航栏（仅一级页面显示）
                    if (showBottomBar) {
                        Column(modifier = Modifier.align(Alignment.BottomCenter)) {
                            AnimatedVisibility(
                                visible = musicState.current != null && !musicState.playerExpanded && currentRoute == "music" && !musicBarMinimized,
                                enter = slideInVertically(initialOffsetY = { it }, animationSpec = tween(240)) +
                                    fadeIn(tween(180)) +
                                    scaleIn(initialScale = 0.9f, transformOrigin = TransformOrigin(0.5f, 1f), animationSpec = tween(240)),
                                exit = slideOutVertically(targetOffsetY = { it }, animationSpec = tween(200)) +
                                    fadeOut(tween(150)) +
                                    scaleOut(targetScale = 0.65f, transformOrigin = TransformOrigin(0.5f, 1f), animationSpec = tween(200))
                            ) {
                                MiniMusicPlayerBar(
                                    state = musicState,
                                    api = app.api,
                                    onToggle = { app.audioManager.toggle() },
                                    onNext = { app.audioManager.next() },
                                    onExpand = {
                                        musicBarMinimized = false
                                        app.audioManager.setPlayerExpanded(true)
                                    },
                                    onClose = {
                                        musicBarMinimized = false
                                        app.audioManager.dismiss()
                                    },
                                    onMinimize = { musicBarMinimized = true }
                                )
                            }
                            YingxiaojiBottomBar(
                                currentRoute = currentRoute,
                                musicState = musicState,
                                api = app.api,
                                onNavigate = { route ->
                                    if (route != currentRoute) {
                                        navController.navigate(route) {
                                            popUpTo("home") { saveState = true }
                                            launchSingleTop = true
                                            restoreState = true
                                        }
                                    }
                                },
                                onMusicDoubleTap = { showMyPlaylists = true },
                                tvMode = TvSupport.isTvFlavor,
                                musicBarMinimized = musicBarMinimized,
                                onMusicClick = {
                                    if (currentRoute == "music") {
                                        if (musicState.current != null) {
                                            musicBarMinimized = !musicBarMinimized
                                        }
                                    } else {
                                        musicBarMinimized = false
                                        navController.navigate("music") {
                                            popUpTo("home") { saveState = true }
                                            launchSingleTop = true
                                            restoreState = true
                                        }
                                    }
                                }
                            )
                        }
                    }

                    // 投屏悬浮按钮：除播放页/听歌页外全局显示，点一下直接回到正在投屏的视频
                    if (currentRoute != "music" && !currentRoute.startsWith("watch")) {
                        activeCast?.let { cast ->
                            Box(
                                modifier = Modifier
                                    .align(Alignment.BottomEnd)
                                    .padding(end = 12.dp, bottom = if (showBottomBar) 96.dp else 24.dp)
                            ) {
                                ActiveCastBar(
                                    cast = cast,
                                    onStop = {
                                        uiScope.launch {
                                            CastController.stop(uiContext)
                                        }
                                    },
                                    onOpenVideo = if (cast.vodId.isNotBlank()) {
                                        {
                                            navigateToWatch(
                                                sourceKey = cast.sourceKey,
                                                sourceUrl = cast.sourceUrl,
                                                vodId = cast.vodId,
                                                title = cast.title,
                                                index = cast.episodeIndex,
                                                episodes = cast.episodes,
                                                pic = cast.pic,
                                                portrait = cast.portrait,
                                                typeName = cast.typeName,
                                                openCastRemote = true
                                            )
                                        }
                                    } else null
                                )
                            }
                        }
                    }

                    // 播放时全局显示音乐悬浮球：
                    // 听歌页本身不显示；全屏播放器打开时也不显示。
                    // 首页有底部导航和投屏胶囊时上移避让，避免遮挡。
                    val floatingBubbleBottomPadding = when {
                        activeCast != null -> 148.dp
                        showBottomBar -> 86.dp
                        else -> 24.dp
                    }
                    if (!TvSupport.isTvFlavor && currentRoute != "music" &&
                        musicState.current != null && !musicState.playerExpanded &&
                        !floatingMusicBubbleHidden
                    ) {
                        FloatingMusicBubbleOverlay(
                            state = musicState,
                            api = app.api,
                            bottomPadding = floatingBubbleBottomPadding,
                            onTap = {
                                if (musicState.current != null) {
                                    app.audioManager.setPlayerExpanded(true)
                                } else {
                                    navController.navigate("music") {
                                        popUpTo("home") { saveState = true }
                                        launchSingleTop = true
                                        restoreState = true
                                    }
                                }
                            },
                            onClose = {
                                floatingMusicBubbleHidden = true
                                app.audioManager.dismiss()
                            }
                        )
                    }

                    // 歌单详情全屏遮罩（自建歌单与精选歌单均可从任意页面打开）
                    musicState.openPlaylistId?.let { plId ->
                        PlaylistDetailOverlay(
                            playlistId = plId,
                            api = app.api,
                            store = app.store,
                            audioManager = app.audioManager,
                            downloadManager = app.downloadManager,
                            onDismiss = { app.audioManager.openPlaylist(null) }
                        )
                    }

                    // 全屏音乐播放器遮罩：返回时立即移除整棵播放器视图。
                    // 不做淡出，避免部分机型把正在淡出的封面/歌词层留在上一层页面上形成残影。
                    if (!TvSupport.isTvFlavor && musicState.playerExpanded && musicState.current != null) {
                        MusicPlayerOverlay(
                            api = app.api,
                            store = app.store,
                            audioManager = app.audioManager,
                            downloadManager = app.downloadManager,
                            onClose = { app.audioManager.setPlayerExpanded(false) }
                        )
                    }

                    // 双击底部听歌球：从下方弹出我的歌单，选中即播放
                    if (showMyPlaylists) {
                        MyPlaylistsSheet(
                            playlists = userPlaylists,
                            api = app.api,
                            onPlay = { pl ->
                                pl.tracks.firstOrNull()?.let { app.audioManager.play(it, pl.tracks) }
                                showMyPlaylists = false
                            },
                            onOpenMusic = {
                                showMyPlaylists = false
                                if (currentRoute != "music") {
                                    navController.navigate("music") {
                                        popUpTo("home") { saveState = true }
                                        launchSingleTop = true
                                        restoreState = true
                                    }
                                }
                            },
                            onDismiss = { showMyPlaylists = false }
                        )
                    }

                    // 系统返回：最后注册，优先于 NavHost 默认返回
                    BackHandler {
                        when {
                            musicState.playerExpanded -> app.audioManager.setPlayerExpanded(false)
                            musicState.openPlaylistId != null -> app.audioManager.openPlaylist(null)
                            showMyPlaylists -> showMyPlaylists = false
                            currentRoute != homeRoute -> navController.popBackStack()
                            else -> {
                                val now = System.currentTimeMillis()
                                if (now - lastBackAt in 1..2000) {
                                    finish()
                                } else {
                                    lastBackAt = now
                                    Toast.makeText(this@MainActivity, "再按一次返回键退出影小集", Toast.LENGTH_SHORT).show()
                                }
                            }
                        }
                    }

                    // 发现新版本弹窗（手机版 / TV 版通用）
                    updateInfo?.let { info ->
                        UpdateAvailableDialog(
                            info = info,
                            api = app.api,
                            onDismiss = {
                                dismissedUpdateVersion = info.latestVersion
                                updateInfo = null
                            }
                        )
                    }

                    // 启动页：背景跟随当前主题色，中间 120×120 透明 Logo
                    AnimatedVisibility(
                        visible = splashVisible,
                        enter = fadeIn(tween(0)),
                        exit = fadeOut(tween(320))
                    ) {
                        Box(
                            modifier = Modifier
                                .fillMaxSize()
                                .background(LocalYxjColors.current.page),
                            contentAlignment = Alignment.Center
                        ) {
                            Image(
                                painter = painterResource(id = R.drawable.logo_mark),
                                contentDescription = "影小集",
                                contentScale = androidx.compose.ui.layout.ContentScale.Fit,
                                modifier = Modifier.size(60.dp)
                            )
                        }
                    }
                }
            }
            }
                }
            }
        }
    }
}
