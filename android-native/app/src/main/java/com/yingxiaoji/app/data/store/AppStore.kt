package com.yingxiaoji.app.data.store

import android.content.Context
import android.content.SharedPreferences
import com.google.gson.Gson
import com.google.gson.reflect.TypeToken
import com.yingxiaoji.app.data.catalog.MusicCatalog
import com.yingxiaoji.app.data.model.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import java.io.File

object AppConstants {
    const val CLOUD_PASSWORD = "ltv-20314d2da63d67a20f9460ac"

    /** 直连模式：不请求任何自建后端，内容由 App 内直连公开源。 */
    const val DIRECT_SITE_URL = "direct://local"
    const val DEFAULT_SITE_URL = DIRECT_SITE_URL
    const val LEGACY_SITE_URL = "http://59.80.20.98:8081/"
    const val BACKUP_SITE_URL = "https://libretv-alyq.onrender.com/"
    const val MAX_USER_PLAYLISTS = 10

    val SITE_OPTIONS = listOf(
        SiteOption("direct", "直连", DIRECT_SITE_URL),
        SiteOption("recommended", "自建服务", LEGACY_SITE_URL),
        SiteOption("proxy", "备用", BACKUP_SITE_URL)
    )

    val DEFAULT_VOD_SUBSCRIPTIONS = DirectDefaults.tvboxInterfaces.map { it.url }

    val DEFAULT_MUSICFREE_SUBSCRIPTIONS = listOf(
        "https://musicfreepluginshub.2020818.xyz/plugins.json",
        "https://fastly.jsdelivr.net/gh/Huibq/keep-alive/Music_Free/myPlugins.json"
    )

    /** 这两个音频插件是重复/失效源，列表里直接隐藏。 */
    val HIDDEN_AUDIO_PLUGIN_NAMES = setOf("w电台_1", "酷我_1")
}

data class AppSettingsState(
    val serverUrl: String = AppConstants.DEFAULT_SITE_URL,
    val theme: ThemeChoice = ThemeChoice.SYSTEM,
    val adFilter: Boolean = true,
    val autoplayNext: Boolean = true,
    val autoSkipSegments: Boolean = true,
    val volumeBoost: Boolean = false,
    val miniProgressBar: Boolean = true,
    val yellowFilter: Boolean = true,
    val doubanEnabled: Boolean = true,
    val recommendSource: String = "douban", // "douban", "bangumi", "hot-list"
    val imageProxyMode: String = "proxy", // "direct", "proxy"
    val castMode: String = "auto", // "auto", "direct", "direct_cloud", "relay"
    val cacheEnabled: Boolean = true,
    val downloadNetwork: String = "wifi_only", // "wifi_only", "wifi_mobile"
    val hideSelfDrawnPill: Boolean = true, // 使用系统自带媒体胶囊，不再显示自绘胶囊
    val pillOffsetX: Int = 0, // 胶囊水平微调，单位 dp
    val pillOffsetY: Int = 0 // 胶囊垂直微调，单位 dp
)

class AppStore(private val context: Context) {
    private val prefs: SharedPreferences =
        context.getSharedPreferences("yingxiaoji_native_prefs", Context.MODE_PRIVATE).also { p ->
            // 2.25.113 起胶囊按真实挖孔联合矩形自动居中，旧的 -28dp 等手动补偿会反而带偏，
            // 首次升级时清零一次。
            if (!p.getBoolean("notch_center_v2", false)) {
                p.edit()
                    .putInt("pill_offset_x_dp", 0)
                    .putInt("pill_offset_y_dp", 0)
                    .putBoolean("notch_center_v2", true)
                    .apply()
            }
        }
    private val gson = Gson()

    private val _settings = MutableStateFlow(loadSettings())
    val settings: StateFlow<AppSettingsState> = _settings.asStateFlow()

    private val _customSources = MutableStateFlow(loadList<SourceConfig>("custom_sources"))
    val customSources: StateFlow<List<SourceConfig>> = _customSources.asStateFlow()

    private val _envSources = MutableStateFlow(loadList<SourceConfig>("env_sources"))
    val envSources: StateFlow<List<SourceConfig>> = _envSources.asStateFlow()

    /** 一键测速确认不通的 tvbox_ 源地址，避免下次同步又被加回来。 */
    private val _blockedVodUrls = MutableStateFlow(loadStringList("blocked_vod_urls"))
    val blockedVodUrls: StateFlow<List<String>> = _blockedVodUrls.asStateFlow()

    private val _selectedKeys = MutableStateFlow(loadStringList("selected_keys"))
    val selectedKeys: StateFlow<List<String>> = _selectedKeys.asStateFlow()

    private val _liveSources = MutableStateFlow(loadList<LiveSourceConfig>("live_sources"))
    val liveSources: StateFlow<List<LiveSourceConfig>> = _liveSources.asStateFlow()

    private val _selectedLiveKey = MutableStateFlow(prefs.getString("selected_live_key", "") ?: "")
    val selectedLiveKey: StateFlow<String> = _selectedLiveKey.asStateFlow()

    private val _history = MutableStateFlow(loadList<HistoryEntry>("watch_history"))
    val history: StateFlow<List<HistoryEntry>> = _history.asStateFlow()

    private val _progressMap = MutableStateFlow(loadMap<Long>("episode_progress"))
    val progressMap: StateFlow<Map<String, Long>> = _progressMap.asStateFlow()

    private val _skipMarks = MutableStateFlow(loadMap<SkipMark>("skip_marks"))
    val skipMarks: StateFlow<Map<String, SkipMark>> = _skipMarks.asStateFlow()

    private val _videoSearchHistory = MutableStateFlow(loadStringList("video_search_history"))
    val videoSearchHistory: StateFlow<List<String>> = _videoSearchHistory.asStateFlow()

    private val _dramaSearchHistory = MutableStateFlow(loadStringList("drama_search_history"))
    val dramaSearchHistory: StateFlow<List<String>> = _dramaSearchHistory.asStateFlow()

    private val _musicSearchHistory = MutableStateFlow(loadStringList("music_search_history"))
    val musicSearchHistory: StateFlow<List<String>> = _musicSearchHistory.asStateFlow()

    private val _favoriteTracks = MutableStateFlow(loadList<Track>("favorite_tracks"))
    val favoriteTracks: StateFlow<List<Track>> = _favoriteTracks.asStateFlow()

    private val _recentTracks = MutableStateFlow(loadList<Track>("recent_tracks"))
    val recentTracks: StateFlow<List<Track>> = _recentTracks.asStateFlow()

    /** 每首歌的累计播放次数，key = Track.favoriteKey() */
    private val _playCounts = MutableStateFlow(loadMap<Long>("track_play_counts"))
    val playCounts: StateFlow<Map<String, Long>> = _playCounts.asStateFlow()

    private val _userPlaylists = MutableStateFlow(loadList<UserPlaylist>("user_playlists"))
    val userPlaylists: StateFlow<List<UserPlaylist>> = _userPlaylists.asStateFlow()

    private val _downloads = MutableStateFlow(loadList<DownloadTaskEntry>("download_tasks"))
    val downloads: StateFlow<List<DownloadTaskEntry>> = _downloads.asStateFlow()

    private val _musicFreeSubscriptions = MutableStateFlow(
        normalizeMusicFreeSubscriptions(loadStringList("musicfree_subscriptions")).ifEmpty {
            normalizeMusicFreeSubscriptions(AppConstants.DEFAULT_MUSICFREE_SUBSCRIPTIONS)
        }
    )
    val musicFreeSubscriptions: StateFlow<List<String>> = _musicFreeSubscriptions.asStateFlow()

    private val _musicFreePlugins = MutableStateFlow(loadList<MusicFreePluginItem>("musicfree_plugins"))
    val musicFreePlugins: StateFlow<List<MusicFreePluginItem>> = _musicFreePlugins.asStateFlow()

    private val _vodSubscriptions = MutableStateFlow(
        normalizeUrlSubscriptions(loadStringList("vod_subscriptions")).ifEmpty {
            normalizeUrlSubscriptions(AppConstants.DEFAULT_VOD_SUBSCRIPTIONS)
        }
    )
    val vodSubscriptions: StateFlow<List<String>> = _vodSubscriptions.asStateFlow()

    init {
        // HH影视账号入口已移除，顺手清掉旧版本可能残留的登录 token。
        runCatching { prefs.edit().remove("hh_token").apply() }
        if (_settings.value.serverUrl == AppConstants.DIRECT_SITE_URL) {
            ensureDirectDefaults()
            removeDeadVodSourcesOnce()
        }
        normalizeAudioPluginsOnce()
        // 旧版本可能把同一条音频订阅存了多遍，启动时顺手清掉重复项。
        if (loadStringList("musicfree_subscriptions") != _musicFreeSubscriptions.value) {
            saveJson("musicfree_subscriptions", _musicFreeSubscriptions.value)
        }
        if (loadStringList("vod_subscriptions") != _vodSubscriptions.value) {
            saveJson("vod_subscriptions", _vodSubscriptions.value)
        }
        // 老版本创建的歌单没有存自动封面，启动时按“最早加入的那首歌”补齐一次；
        // 歌里自带真实图床地址的，优先落真实的 http 封面，避免 /api/cover 解析失败时空白。
        val fixed = _userPlaylists.value.map { pl ->
            if (!pl.coverUri.isNullOrBlank()) {
                pl
            } else {
                val realCover = pl.tracks.firstOrNull { !it.cover.isNullOrBlank() }?.cover
                when {
                    !realCover.isNullOrBlank() && (pl.coverTrackUrl.isNullOrBlank() || !pl.coverTrackUrl!!.startsWith("http")) ->
                        pl.copy(coverTrackUrl = realCover)
                    pl.coverTrackUrl.isNullOrBlank() && pl.tracks.isNotEmpty() ->
                        pl.copy(coverTrackUrl = MusicCatalog.trackCoverUrl(pl.tracks.last()))
                    else -> pl
                }
            }
        }
        if (fixed != _userPlaylists.value) {
            _userPlaylists.value = fixed
            saveJson("user_playlists", fixed)
        }
    }

    private fun loadSettings(): AppSettingsState {
        return AppSettingsState(
            // 老版本默认指向自建服务器，升级后无感切到直连；用户手动填过的地址保留。
            serverUrl = run {
                val saved = prefs.getString("server_url", null)
                when {
                    saved.isNullOrBlank() -> AppConstants.DIRECT_SITE_URL
                    saved == AppConstants.LEGACY_SITE_URL || saved == AppConstants.BACKUP_SITE_URL -> AppConstants.DIRECT_SITE_URL
                    saved.contains("59.80.20.98") -> AppConstants.DIRECT_SITE_URL
                    else -> normalizeServerUrl(saved)
                }
            },
            theme = ThemeChoice.entries.find {
                it.value == prefs.getString("theme", ThemeChoice.SYSTEM.value)
            } ?: ThemeChoice.SYSTEM,
            adFilter = prefs.getBoolean("ad_filter", true),
            autoplayNext = prefs.getBoolean("autoplay_next", true),
            autoSkipSegments = prefs.getBoolean("auto_skip_segments", true),
            volumeBoost = prefs.getBoolean("volume_boost", false),
            miniProgressBar = prefs.getBoolean("mini_progress_bar", true),
            yellowFilter = prefs.getBoolean("yellow_filter", true),
            doubanEnabled = prefs.getBoolean("douban_enabled", true),
            recommendSource = prefs.getString("recommend_source", "douban") ?: "douban",
            imageProxyMode = prefs.getString("image_proxy_mode", "proxy") ?: "proxy",
            castMode = prefs.getString("cast_mode", "auto") ?: "auto",
            cacheEnabled = prefs.getBoolean("cache_enabled", true),
            downloadNetwork = prefs.getString("download_network", "wifi_only") ?: "wifi_only",
            hideSelfDrawnPill = true, // 固定使用系统媒体胶囊，忽略旧版本保存的自绘胶囊开关
            pillOffsetX = prefs.getInt("pill_offset_x_dp", 0),
            pillOffsetY = prefs.getInt("pill_offset_y_dp", 0)
        )
    }

    fun updateSettings(transform: (AppSettingsState) -> AppSettingsState) {
        _settings.update { current ->
            val next = transform(current)
            prefs.edit()
                .putString("server_url", normalizeServerUrl(next.serverUrl))
                .putString("theme", next.theme.value)
                .putBoolean("ad_filter", next.adFilter)
                .putBoolean("autoplay_next", next.autoplayNext)
                .putBoolean("auto_skip_segments", next.autoSkipSegments)
                .putBoolean("volume_boost", next.volumeBoost)
                .putBoolean("mini_progress_bar", next.miniProgressBar)
                .putBoolean("yellow_filter", next.yellowFilter)
                .putBoolean("douban_enabled", next.doubanEnabled)
                .putString("recommend_source", next.recommendSource)
                .putString("image_proxy_mode", next.imageProxyMode)
                .putString("cast_mode", next.castMode)
                .putBoolean("cache_enabled", next.cacheEnabled)
                .putString("download_network", next.downloadNetwork)
                .putBoolean("hide_self_drawn_pill", next.hideSelfDrawnPill)
                .putInt("pill_offset_x_dp", next.pillOffsetX)
                .putInt("pill_offset_y_dp", next.pillOffsetY)
                .apply()
            next.copy(serverUrl = normalizeServerUrl(next.serverUrl))
        }
    }

    private fun normalizeServerUrl(raw: String): String {
        var u = raw.trim()
        if (u.isEmpty()) return AppConstants.DIRECT_SITE_URL
        if (u.startsWith("direct://") || u.equals("direct", ignoreCase = true)) {
            return AppConstants.DIRECT_SITE_URL
        }
        if (!u.startsWith("http://") && !u.startsWith("https://")) {
            u = "http://$u"
        }
        if (!u.endsWith("/")) u += "/"
        return u
    }

    /** 直连模式启动时补齐内置点播源 / 直播源；已有用户配置不覆盖。 */
    fun ensureDirectDefaults() {
        if (_envSources.value.isEmpty()) {
            val blocked = _blockedVodUrls.value.map { it.trim().trimEnd('/').lowercase() }.toHashSet()
            setEnvSources(
                DirectDefaults.sources.filterNot {
                    it.url.trim().trimEnd('/').lowercase() in blocked
                }
            )
        } else if (!prefs.getBoolean("hh_source_added", false)) {
            // 2.25.24 新增 HH影视：老用户升级时只补一次，之后删掉不会再被强行加回来。
            val hh = DirectDefaults.sources.filter { it.key == "hhduc" }
            val existing = _envSources.value.map { it.key }.toSet()
            val missing = hh.filterNot { it.key in existing }
            if (missing.isNotEmpty()) {
                setEnvSources(_envSources.value + missing)
                val nextSel = (_selectedKeys.value + missing.map { it.key }).distinct()
                _selectedKeys.value = nextSel
                saveJson("selected_keys", nextSel)
            }
        }
        prefs.edit().putBoolean("hh_source_added", true).apply()
        // 2.25.200 即刻短剧（uuuka）彻底下架：老版本补过的源、勾选、观看记录一并清掉。
        if (!prefs.getBoolean("uuuka_source_removed_v1", false)) {
            val removedKeys = _envSources.value.filter {
                it.key == "uuuka" ||
                    it.url.contains("uuuka.com", ignoreCase = true) ||
                    it.name.contains("即刻短剧")
            }.map { it.key }.toSet() + setOf("uuuka")
            val nextEnv = _envSources.value.filterNot { it.key in removedKeys }
            if (nextEnv.size != _envSources.value.size) setEnvSources(nextEnv)
            val nextSel = _selectedKeys.value.filterNot { it in removedKeys }
            if (nextSel != _selectedKeys.value) {
                _selectedKeys.value = nextSel
                saveJson("selected_keys", nextSel)
            }
            val nextHistory = _history.value.filterNot {
                it.sourceKey == "uuuka" ||
                    it.sourceUrl?.contains("uuuka.com", ignoreCase = true) == true
            }
            if (nextHistory.size != _history.value.size) {
                _history.value = nextHistory
                saveJson("watch_history", nextHistory)
            }
            prefs.edit().putBoolean("uuuka_source_removed_v1", true).apply()
        }
        // 2.25.146 红果源不可用：移除内置/旧版补过的红果完整版及其本机解密缓存。
        if (!prefs.getBoolean("ogu_source_removed_v1", false)) {
            val removedKeys = _envSources.value.filter {
                it.key == "ogu" ||
                    it.key == "hongguo" ||
                    it.url.contains("hongguoduanju.com", ignoreCase = true) ||
                    it.url.contains("cenguigui.cn", ignoreCase = true) ||
                    it.detail == "openhongguo"
            }.map { it.key }.toSet()
            if (removedKeys.isNotEmpty()) {
                setEnvSources(_envSources.value.filterNot { it.key in removedKeys })
                val nextSel = _selectedKeys.value.filterNot { it in removedKeys }
                if (nextSel != _selectedKeys.value) {
                    _selectedKeys.value = nextSel
                    saveJson("selected_keys", nextSel)
                }
            }
            val nextHistory = _history.value.filterNot {
                it.sourceKey == "ogu" ||
                    it.sourceKey == "hongguo" ||
                    it.sourceUrl?.contains("hongguoduanju.com", ignoreCase = true) == true ||
                    it.sourceUrl?.contains("cenguigui.cn", ignoreCase = true) == true
            }
            if (nextHistory.size != _history.value.size) {
                _history.value = nextHistory
                saveJson("watch_history", nextHistory)
            }
            runCatching { File(context.cacheDir, "hongguo").deleteRecursively() }
            prefs.edit().putBoolean("ogu_source_removed_v1", true).apply()
        }
        // 2.25.141 移除红果短剧：老版本可能已经补过，升级时清掉一次。
        if (!prefs.getBoolean("hongguo_source_removed_v1", false)) {
            val removedKeys = _envSources.value
                .filter { it.key == "hongguo" }
                .map { it.key }
                .toSet()
            if (removedKeys.isNotEmpty()) {
                setEnvSources(_envSources.value.filterNot { it.key in removedKeys })
                val nextSel = _selectedKeys.value.filterNot { it in removedKeys }
                if (nextSel != _selectedKeys.value) {
                    _selectedKeys.value = nextSel
                    saveJson("selected_keys", nextSel)
                }
            }
            prefs.edit().putBoolean("hongguo_source_removed_v1", true).apply()
        }
        // 2.25.47 曾内置五个失效 TVBox 接口；升级后一次性清掉，不再放回内置。
        if (!prefs.getBoolean("dead_tvbox_interfaces_removed_v1", false)) {
            val dead = setOf(
                "http://xn--t75a.eu.org/tv",
                "http://xn--ihqu10cn4c.xn--z7x900a.live",
                "https://agit.ai/Yoursmile7/TVBox/raw/branch/master/XC.json",
                "https://pastebin.com/raw/5NHaxyGR",
                "https://pandown.pro/tvbox/tvbox.json"
            )
            var next = _vodSubscriptions.value
                .filterNot { it.trim().trimEnd('/').lowercase() in dead }
            if (next.isEmpty()) next = DirectDefaults.tvboxInterfaces.map { it.url }
            if (next != _vodSubscriptions.value) {
                _vodSubscriptions.value = next
                saveJson("vod_subscriptions", next)
            }
            prefs.edit().putBoolean("dead_tvbox_interfaces_removed_v1", true).apply()
        }
        if (_liveSources.value.isEmpty()) {
            setLiveSources(DirectDefaults.liveSources)
        }
        // 2.25.51 直播源固定只保留最初的三条，清掉额外内置、TVBox 同步和用户追加的源。
        if (!prefs.getBoolean("only_three_live_sources_v1", false)) {
            replaceLiveSources(DirectDefaults.liveSources)
            prefs.edit().putBoolean("only_three_live_sources_v1", true).apply()
        }
        val allKeys = getAllSources().map { it.key }
        if (allKeys.isNotEmpty() && _selectedKeys.value.none { it in allKeys }) {
            _selectedKeys.value = allKeys
            saveJson("selected_keys", allKeys)
        }
    }

    // —— Sources ——
    /** 去掉几个已经返回 404/403/连接重置的旧内置点播源，老用户本地配置也一起清掉。 */
    private fun removeDeadVodSourcesOnce() {
        if (prefs.getBoolean("dead_vod_sources_removed_v1", false)) return
        val deadKeys = setOf("env_2", "env_3", "env_5", "env_6")
        val nextSources = _envSources.value.filterNot { it.key in deadKeys }
        if (nextSources.size != _envSources.value.size) {
            setEnvSources(nextSources)
        }
        var nextSelected = _selectedKeys.value.filterNot { it in deadKeys }
        if (nextSelected.isEmpty() && nextSources.isNotEmpty()) {
            nextSelected = nextSources.map { it.key }
        }
        if (nextSelected != _selectedKeys.value) {
            _selectedKeys.value = nextSelected
            saveJson("selected_keys", nextSelected)
        }
        prefs.edit().putBoolean("dead_vod_sources_removed_v1", true).apply()
    }

    /** 源站失效或用户误删后，恢复安装包内置的点播源；测速确认不通的不再放回。 */
    fun restoreDefaultSources() {
        val blocked = _blockedVodUrls.value.map { it.trim().trimEnd('/').lowercase() }.toHashSet()
        val available = DirectDefaults.sources.filterNot {
            it.url.trim().trimEnd('/').lowercase() in blocked
        }
        setEnvSources(available)
        val keys = available.map { it.key }
        _selectedKeys.value = keys
        saveJson("selected_keys", keys)
    }

    /** 恢复内置直播订阅：只保留最初的三条。 */
    fun restoreDefaultLiveSources() {
        replaceLiveSources(DirectDefaults.liveSources)
    }

    fun lastTvboxSyncAt(): Long = prefs.getLong("tvbox_last_sync_at", 0L)

    fun markTvboxSynced() {
        prefs.edit().putLong("tvbox_last_sync_at", System.currentTimeMillis()).apply()
    }

    fun lastMusicFreeSyncAt(): Long = prefs.getLong("musicfree_last_sync_at", 0L)

    fun markMusicFreeSynced() {
        prefs.edit().putLong("musicfree_last_sync_at", System.currentTimeMillis()).apply()
    }

    fun addVodSubscription(url: String) {
        val clean = url.trim().trimEnd('/')
        if (!clean.startsWith("http://") && !clean.startsWith("https://")) return
        if (_vodSubscriptions.value.any { it.equals(clean, ignoreCase = true) }) return
        val next = _vodSubscriptions.value + clean
        _vodSubscriptions.value = next
        saveJson("vod_subscriptions", next)
    }

    fun removeVodSubscription(url: String) {
        val next = _vodSubscriptions.value.filterNot { it.equals(url, ignoreCase = true) }
        _vodSubscriptions.value = next
        saveJson("vod_subscriptions", next)
    }

    fun blockVodUrls(urls: List<String>) {
        if (urls.isEmpty()) return
        val next = (_blockedVodUrls.value + urls)
            .map { it.trim().trimEnd('/') }
            .filter { it.startsWith("http://") || it.startsWith("https://") }
            .distinctBy { it.lowercase() }
        _blockedVodUrls.value = next
        saveJson("blocked_vod_urls", next)
    }

    fun restoreDefaultVodSubscriptions() {
        val next = normalizeUrlSubscriptions(AppConstants.DEFAULT_VOD_SUBSCRIPTIONS)
        _vodSubscriptions.value = next
        saveJson("vod_subscriptions", next)
    }

    /** 合并 TVBox 多仓解析出的 AppleCMS 点播源（以 tvbox_ 为前缀，不覆盖用户自定义与内置源）。 */
    fun mergeSyncedVodSources(synced: List<SourceConfig>) {
        if (synced.isEmpty()) return
        val base = _envSources.value.filterNot { it.key.startsWith("tvbox_") }
        val blocked = _blockedVodUrls.value.map { it.trim().trimEnd('/').lowercase() }.toHashSet()
        val knownUrls = (base + _customSources.value).map { it.url.trim().trimEnd('/').lowercase() }.toHashSet()
        val fresh = synced.filter { src ->
            val norm = src.url.trim().trimEnd('/').lowercase()
            norm.startsWith("http") && norm !in blocked && knownUrls.add(norm)
        }
        val oldTvBoxKeys = _envSources.value.filter { it.key.startsWith("tvbox_") }.map { it.key }.toSet()
        val nextEnv = base + fresh
        _envSources.value = nextEnv
        saveJson("env_sources", nextEnv)
        val newKeys = fresh.map { it.key }.filterNot { it in oldTvBoxKeys }
        if (newKeys.isNotEmpty()) {
            val nextSel = (_selectedKeys.value + newKeys).distinct()
            _selectedKeys.value = nextSel
            saveJson("selected_keys", nextSel)
        }
    }

    /** 直播源固定为内置三条，TVBox 里的直播配置不再合并进来。 */
    fun mergeSyncedLiveSources(synced: List<LiveSourceConfig>) {
        // Intentionally left empty: only the three built-in live sources are kept.
    }

    private fun normalizeUrlSubscriptions(values: List<String>): List<String> =
        values.asSequence()
            .map { it.trim().trimEnd('/') }
            .filter { it.startsWith("http://") || it.startsWith("https://") }
            .distinctBy { it.lowercase() }
            .toList()

    fun setEnvSources(sources: List<SourceConfig>) {
        _envSources.value = sources
        saveJson("env_sources", sources)
        if (_selectedKeys.value.isEmpty() && sources.isNotEmpty()) {
            val keys = sources.map { it.key }
            _selectedKeys.value = keys
            saveJson("selected_keys", keys)
        }
    }

    /** 一键测速后清掉确认不可用的内置源。 */
    fun removeEnvSources(keys: Set<String>) {
        if (keys.isEmpty()) return
        val next = _envSources.value.filterNot { it.key in keys }
        setEnvSources(next)
        val nextSelected = _selectedKeys.value.filterNot { it in keys }
        _selectedKeys.value = nextSelected
        saveJson("selected_keys", nextSelected)
    }

    fun addCustomSource(name: String, url: String, detail: String? = null) {
        val key = "custom_${System.currentTimeMillis()}"
        val next = _customSources.value + SourceConfig(key, name.trim(), url.trim(), detail?.trim()?.ifEmpty { null })
        _customSources.value = next
        saveJson("custom_sources", next)
        val nextSel = (_selectedKeys.value + key).distinct()
        _selectedKeys.value = nextSel
        saveJson("selected_keys", nextSel)
    }

    fun removeCustomSource(key: String) {
        val next = _customSources.value.filterNot { it.key == key }
        _customSources.value = next
        saveJson("custom_sources", next)
        val nextSel = _selectedKeys.value.filterNot { it == key }
        _selectedKeys.value = nextSel
        saveJson("selected_keys", nextSel)
    }

    fun toggleSourceSelected(key: String) {
        val current = _selectedKeys.value
        val next = if (key in current) current.filterNot { it == key } else current + key
        _selectedKeys.value = next
        saveJson("selected_keys", next)
    }

    fun getAllSources(): List<SourceConfig> {
        val map = LinkedHashMap<String, SourceConfig>()
        _envSources.value.forEach { map[it.key] = it }
        _customSources.value.forEach { map[it.key] = it }
        return map.values.toList()
    }

    fun getActiveSources(): List<SourceConfig> {
        val all = getAllSources()
        val sel = _selectedKeys.value.toSet()
        return if (sel.isEmpty()) all else all.filter { it.key in sel }
    }

    fun resolveSource(key: String, fallbackUrl: String? = null): SourceConfig? {
        return getAllSources().find { it.key == key }
            ?: fallbackUrl?.let { SourceConfig(key, key, it) }
    }

    // —— Live Sources ——
    fun replaceLiveSources(sources: List<LiveSourceConfig>) {
        val next = sources.distinctBy { it.url }
        _liveSources.value = next
        saveJson("live_sources", next)
        val keys = next.map { it.key }.toSet()
        if (_selectedLiveKey.value !in keys) {
            if (next.isNotEmpty()) selectLiveSource(next.first().key)
        }
    }

    fun setLiveSources(sources: List<LiveSourceConfig>) {
        val merged = (sources + _liveSources.value).distinctBy { it.url }
        _liveSources.value = merged
        saveJson("live_sources", merged)
        if (_selectedLiveKey.value.isEmpty() && merged.isNotEmpty()) {
            selectLiveSource(merged.first().key)
        }
    }

    fun addLiveSource(name: String, url: String, epg: String? = null) {
        val key = "live_${System.currentTimeMillis()}"
        val next = _liveSources.value + LiveSourceConfig(key, name.trim(), url.trim(), epg?.trim()?.ifEmpty { null })
        _liveSources.value = next
        saveJson("live_sources", next)
        if (_selectedLiveKey.value.isEmpty()) selectLiveSource(key)
    }

    fun removeLiveSource(key: String) {
        val next = _liveSources.value.filterNot { it.key == key }
        _liveSources.value = next
        saveJson("live_sources", next)
        if (_selectedLiveKey.value == key) {
            selectLiveSource(next.firstOrNull()?.key ?: "")
        }
    }

    fun selectLiveSource(key: String) {
        _selectedLiveKey.value = key
        prefs.edit().putString("selected_live_key", key).apply()
    }

    // —— Watch History & Progress ——
    fun upsertHistory(entry: HistoryEntry) {
        val next = (listOf(entry) + _history.value.filterNot { it.id == entry.id }).take(100)
        _history.value = next
        saveJson("watch_history", next)
    }

    fun updateProgress(sourceKey: String, vodId: String, episodeIndex: Int, positionSec: Long, durationSec: Long) {
        val pKey = "${sourceKey}_${vodId}_$episodeIndex"
        val nextMap = _progressMap.value.toMutableMap()
        nextMap[pKey] = positionSec
        _progressMap.value = nextMap
        saveJson("episode_progress", nextMap)

        val hId = "${sourceKey}_$vodId"
        val existing = _history.value.find { it.id == hId }
        if (existing != null) {
            upsertHistory(
                existing.copy(
                    episodeIndex = episodeIndex,
                    playbackPosition = positionSec,
                    duration = durationSec,
                    timestamp = System.currentTimeMillis()
                )
            )
        }
    }

    fun getProgress(sourceKey: String, vodId: String, episodeIndex: Int): Long {
        val pKey = "${sourceKey}_${vodId}_$episodeIndex"
        return _progressMap.value[pKey] ?: 0L
    }

    /** 切换集数/片源后从头播放时清掉该集残留进度，避免下次仍从旧位置续播。 */
    fun clearProgress(sourceKey: String, vodId: String, episodeIndex: Int) {
        val pKey = "${sourceKey}_${vodId}_$episodeIndex"
        if (_progressMap.value.containsKey(pKey)) {
            val nextMap = _progressMap.value.toMutableMap()
            nextMap.remove(pKey)
            _progressMap.value = nextMap
            saveJson("episode_progress", nextMap)
        }
        val hId = "${sourceKey}_$vodId"
        val existing = _history.value.find { it.id == hId }
        if (existing != null && existing.episodeIndex == episodeIndex && existing.playbackPosition > 0L) {
            upsertHistory(existing.copy(playbackPosition = 0L, timestamp = System.currentTimeMillis()))
        }
    }

    fun removeHistory(id: String) {
        val next = _history.value.filterNot { it.id == id }
        _history.value = next
        saveJson("watch_history", next)
    }

    fun clearHistory() {
        _history.value = emptyList()
        saveJson("watch_history", emptyList<HistoryEntry>())
    }

    // —— Skip Marks ——
    fun setSkipMark(key: String, mark: SkipMark) {
        val next = _skipMarks.value.toMutableMap()
        next[key] = mark
        _skipMarks.value = next
        saveJson("skip_marks", next)
    }

    fun clearAllSkipMarks() {
        _skipMarks.value = emptyMap()
        saveJson("skip_marks", emptyMap<String, SkipMark>())
    }

    // —— Search History ——
    fun addVideoSearch(term: String) = addSearchTerm("video_search_history", _videoSearchHistory, term)
    fun removeVideoSearch(term: String) = removeSearchTerm("video_search_history", _videoSearchHistory, term)
    fun clearVideoSearch() = clearSearchTerms("video_search_history", _videoSearchHistory)

    fun addDramaSearch(term: String) = addSearchTerm("drama_search_history", _dramaSearchHistory, term)
    fun clearDramaSearch() = clearSearchTerms("drama_search_history", _dramaSearchHistory)

    fun addMusicSearch(term: String) = addSearchTerm("music_search_history", _musicSearchHistory, term)
    fun clearMusicSearch() = clearSearchTerms("music_search_history", _musicSearchHistory)

    private fun addSearchTerm(key: String, flow: MutableStateFlow<List<String>>, term: String) {
        val t = term.trim()
        if (t.isEmpty()) return
        val next = (listOf(t) + flow.value.filterNot { it == t }).take(12)
        flow.value = next
        saveJson(key, next)
    }

    private fun removeSearchTerm(key: String, flow: MutableStateFlow<List<String>>, term: String) {
        val next = flow.value.filterNot { it == term }
        flow.value = next
        saveJson(key, next)
    }

    private fun clearSearchTerms(key: String, flow: MutableStateFlow<List<String>>) {
        flow.value = emptyList()
        saveJson(key, emptyList<String>())
    }

    // —— Music Favorites & Recent & Playlists ——
    fun isFavorite(track: Track): Boolean {
        val fk = track.favoriteKey()
        return _favoriteTracks.value.any { it.favoriteKey() == fk }
    }

    fun toggleFavorite(track: Track) {
        val fk = track.favoriteKey()
        val exists = _favoriteTracks.value.any { it.favoriteKey() == fk }
        val next = if (exists) {
            _favoriteTracks.value.filterNot { it.favoriteKey() == fk }
        } else {
            listOf(track) + _favoriteTracks.value
        }
        _favoriteTracks.value = next
        saveJson("favorite_tracks", next)
    }

    fun recordRecentTrack(track: Track) {
        val fk = track.favoriteKey()
        val next = (listOf(track) + _recentTracks.value.filterNot { it.favoriteKey() == fk }).take(30)
        _recentTracks.value = next
        saveJson("recent_tracks", next)

        val counts = _playCounts.value.toMutableMap()
        counts[fk] = (counts[fk] ?: 0L) + 1L
        _playCounts.value = counts
        saveJson("track_play_counts", counts)
    }

    fun clearRecentTracks() {
        _recentTracks.value = emptyList()
        saveJson("recent_tracks", emptyList<Track>())
    }

    fun createUserPlaylist(
        name: String,
        desc: String,
        coverPreset: String = "purple",
        coverUri: String? = null,
        isPrivate: Boolean = false,
        tags: List<String> = emptyList()
    ): Result<UserPlaylist> {
        val trimmed = name.trim()
        if (trimmed.isEmpty()) return Result.failure(IllegalArgumentException("请输入歌单名称"))
        if (_userPlaylists.value.size >= AppConstants.MAX_USER_PLAYLISTS) {
            return Result.failure(IllegalStateException("最多创建 ${AppConstants.MAX_USER_PLAYLISTS} 个歌单"))
        }
        val pl = UserPlaylist(
            id = "upl_${System.currentTimeMillis()}",
            name = trimmed.take(20),
            desc = desc.trim().take(80),
            coverPreset = coverPreset,
            coverUri = coverUri,
            isPrivate = isPrivate,
            tags = tags
        )
        val next = listOf(pl) + _userPlaylists.value
        _userPlaylists.value = next
        saveJson("user_playlists", next)
        return Result.success(pl)
    }

    /** 导入别人分享过来的歌单：歌曲随链接一起落地，接收端可直接播放 */
    fun importSharedPlaylist(name: String, desc: String, tracks: List<Track>): UserPlaylist {
        val clean = tracks.filter { it.name.isNotBlank() }.distinctBy { it.favoriteKey() }.take(200)
        val pl = UserPlaylist(
            id = "upl_${System.currentTimeMillis()}",
            name = name.trim().ifBlank { "分享歌单" }.take(20),
            desc = desc.trim().take(80),
            tracks = clean,
            coverTrackUrl = clean.firstOrNull()?.let { MusicCatalog.trackCoverUrl(it) }
        )
        val next = listOf(pl) + _userPlaylists.value
        _userPlaylists.value = next
        saveJson("user_playlists", next)
        return pl
    }

    fun updateUserPlaylist(
        id: String,
        name: String,
        desc: String,
        coverPreset: String? = null,
        coverUri: String? = null,
        isPrivate: Boolean? = null,
        tags: List<String>? = null
    ) {
        val trimmed = name.trim()
        if (trimmed.isEmpty()) return
        val next = _userPlaylists.value.map { pl ->
            if (pl.id == id) {
                pl.copy(
                    name = trimmed.take(20),
                    desc = desc.trim().take(80),
                    coverPreset = coverPreset ?: pl.coverPreset,
                    coverUri = coverUri ?: pl.coverUri,
                    isPrivate = isPrivate ?: pl.isPrivate,
                    tags = tags ?: pl.tags
                )
            } else pl
        }
        _userPlaylists.value = next
        saveJson("user_playlists", next)
    }

    fun deleteUserPlaylist(id: String) {
        val next = _userPlaylists.value.filterNot { it.id == id }
        _userPlaylists.value = next
        saveJson("user_playlists", next)
    }

    fun addTrackToPlaylist(playlistId: String, track: Track) {
        val fk = track.favoriteKey()
        val next = _userPlaylists.value.map { pl ->
            if (pl.id == playlistId) {
                if (pl.tracks.any { it.favoriteKey() == fk }) pl
                else {
                    // 歌单封面默认取加入的第一首歌的封面：列表是往前插入，
                    // 所以空歌单取当前这首，已有歌单补历史数据时取最早加入的那首（列表末尾）
                    val autoCover = pl.coverTrackUrl
                        ?: pl.tracks.lastOrNull()?.let { MusicCatalog.trackCoverUrl(it) }
                        ?: MusicCatalog.trackCoverUrl(track)
                    pl.copy(tracks = listOf(track) + pl.tracks, coverTrackUrl = autoCover)
                }
            } else pl
        }
        _userPlaylists.value = next
        saveJson("user_playlists", next)
    }

    fun removeTrackFromPlaylist(playlistId: String, track: Track) {
        val fk = track.favoriteKey()
        val next = _userPlaylists.value.map { pl ->
            if (pl.id == playlistId) {
                pl.copy(tracks = pl.tracks.filterNot { it.favoriteKey() == fk })
            } else pl
        }
        _userPlaylists.value = next
        saveJson("user_playlists", next)
    }

    // —— Downloads ——
    fun upsertDownload(task: DownloadTaskEntry) {
        val exists = _downloads.value.any { it.id == task.id }
        val next = if (exists) {
            _downloads.value.map { if (it.id == task.id) task else it }
        } else {
            listOf(task) + _downloads.value
        }
        _downloads.value = next
        saveJson("download_tasks", next)
    }

    fun removeDownload(id: String) {
        val task = _downloads.value.find { it.id == id }
        task?.localPath?.let { path ->
            runCatching { File(path).delete() }
        }
        val next = _downloads.value.filterNot { it.id == id }
        _downloads.value = next
        saveJson("download_tasks", next)
    }

    // —— 豆瓣推荐磁盘缓存：冷启动和重复进页面直接命中，避免每次都打豆瓣 ——
    private val doubanCacheDir: File by lazy {
        File(context.cacheDir, "douban_cache").apply { runCatching { mkdirs() } }
    }

    fun readDoubanCache(key: String, maxAgeMs: Long): String? {
        val file = File(doubanCacheDir, doubanCacheFileName(key))
        if (!file.isFile) return null
        if (System.currentTimeMillis() - file.lastModified() > maxAgeMs) {
            runCatching { file.delete() }
            return null
        }
        return runCatching { file.readText() }.getOrNull()
    }

    fun writeDoubanCache(key: String, json: String) {
        runCatching {
            File(doubanCacheDir, doubanCacheFileName(key)).writeText(json)
        }
    }

    private fun doubanCacheFileName(key: String): String {
        val digest = java.security.MessageDigest.getInstance("MD5").digest(key.toByteArray())
        return digest.joinToString("") { "%02x".format(it) } + ".json"
    }

    fun clearLocalCache(): Long {
        var freed = 0L
        context.cacheDir?.let { dir ->
            dir.walkBottomUp().forEach { f ->
                if (f.isFile) {
                    freed += f.length()
                    f.delete()
                }
            }
        }
        return freed
    }

    fun getCacheSizeBytes(): Long {
        var total = 0L
        context.cacheDir?.walkTopDown()?.forEach { f ->
            if (f.isFile) total += f.length()
        }
        return total
    }

    // —— MusicFree 订阅与插件 ——
    /** 升级到这一版时：隐藏两个重复插件，并把其余插件默认全部打开。 */
    private fun normalizeAudioPluginsOnce() {
        if (prefs.getBoolean("audio_plugins_normalized_v1", false)) return
        val next = _musicFreePlugins.value
            .filterNot { it.name.trim().lowercase() in AppConstants.HIDDEN_AUDIO_PLUGIN_NAMES }
            .map { if (it.enabled) it else it.copy(enabled = true) }
        if (next != _musicFreePlugins.value) {
            _musicFreePlugins.value = next
            saveJson("musicfree_plugins", next)
        }
        prefs.edit().putBoolean("audio_plugins_normalized_v1", true).apply()
    }

    fun restoreDefaultMusicFreeSubscriptions() {
        val next = normalizeMusicFreeSubscriptions(AppConstants.DEFAULT_MUSICFREE_SUBSCRIPTIONS)
        _musicFreeSubscriptions.value = next
        saveJson("musicfree_subscriptions", next)
    }

    fun setMusicFreePlugins(plugins: List<MusicFreePluginItem>) {
        _musicFreePlugins.value = plugins
        saveJson("musicfree_plugins", plugins)
    }

    fun toggleMusicFreePlugin(url: String) {
        val next = _musicFreePlugins.value.map {
            if (it.url == url) it.copy(enabled = !it.enabled) else it
        }
        _musicFreePlugins.value = next
        saveJson("musicfree_plugins", next)
    }

    fun addMusicFreeSubscription(url: String) {
        val clean = url.trim().trimEnd('/')
        if (!clean.startsWith("http://") && !clean.startsWith("https://")) return
        if (_musicFreeSubscriptions.value.any { it.equals(clean, ignoreCase = true) }) return
        val next = _musicFreeSubscriptions.value + clean
        _musicFreeSubscriptions.value = next
        saveJson("musicfree_subscriptions", next)
    }

    fun removeMusicFreeSubscription(url: String) {
        val next = _musicFreeSubscriptions.value.filterNot { it.equals(url, ignoreCase = true) }
        _musicFreeSubscriptions.value = next
        saveJson("musicfree_subscriptions", next)
    }

    private fun normalizeMusicFreeSubscriptions(values: List<String>): List<String> =
        values.asSequence()
            .map { it.trim().trimEnd('/') }
            .filter { it.startsWith("http://") || it.startsWith("https://") }
            .distinctBy { it.lowercase() }
            .toList()

    fun getEnabledMusicFreePlugins(): List<MusicFreePluginItem> =
        _musicFreePlugins.value.filter { it.enabled }

    // —— Serialization helpers ——
    private inline fun <reified T> loadList(key: String): List<T> {
        val raw = prefs.getString(key, null) ?: return emptyList()
        return runCatching {
            val type = TypeToken.getParameterized(List::class.java, T::class.java).type
            gson.fromJson<List<T>>(raw, type) ?: emptyList()
        }.getOrDefault(emptyList())
    }

    private fun loadStringList(key: String): List<String> = loadList(key)

    private inline fun <reified T> loadMap(key: String): Map<String, T> {
        val raw = prefs.getString(key, null) ?: return emptyMap()
        return runCatching {
            val type = TypeToken.getParameterized(Map::class.java, String::class.java, T::class.java).type
            gson.fromJson<Map<String, T>>(raw, type) ?: emptyMap()
        }.getOrDefault(emptyMap())
    }

    private fun saveJson(key: String, value: Any) {
        prefs.edit().putString(key, gson.toJson(value)).apply()
    }
}
