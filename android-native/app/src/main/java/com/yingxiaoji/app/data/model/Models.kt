package com.yingxiaoji.app.data.model

import com.google.gson.annotations.SerializedName

data class SourceConfig(
    val key: String,
    val name: String,
    val url: String,
    val detail: String? = null,
    val isAdult: Boolean = false
)

/** TVBox 接口（单仓/多仓 JSON），用于提取里面的 AppleCMS 站点。 */
data class TvBoxInterfaceConfig(
    val key: String,
    val name: String,
    val url: String
)

data class SearchResultItem(
    val sourceKey: String,
    val sourceName: String,
    val vodId: String,
    val name: String,
    val pic: String? = null,
    val typeName: String? = null,
    val year: String? = null,
    val area: String? = null,
    val remarks: String? = null,
    val sourceUrl: String? = null,
    val isAdult: Boolean = false
)

data class AggregatedVideoGroup(
    val key: String,
    val title: String,
    val pic: String?,
    val year: String?,
    val area: String?,
    val typeName: String?,
    val items: List<SearchResultItem>
)

data class VideoInfo(
    val title: String? = null,
    val cover: String? = null,
    val desc: String? = null,
    val typeName: String? = null,
    val year: String? = null,
    val area: String? = null,
    val director: String? = null,
    val actor: String? = null,
    val remarks: String? = null,
    val sourceKey: String = "",
    val sourceName: String = "",
    val sourceUrl: String? = null,
    /** 每集在片源里的原始名（如“第20261212期”“第12集”），用来做期号/集号文案。 */
    val episodeNames: List<String> = emptyList()
)

data class VideoDetail(
    val episodes: List<String> = emptyList(),
    val videoInfo: VideoInfo = VideoInfo()
)

data class DoubanItem(
    val id: String = "",
    val title: String = "",
    val cover: String = "",
    val rating: String? = null,
    val remarks: String? = null,
    val isTv: Boolean? = null
)

data class DoubanResponse(
    val items: List<DoubanItem> = emptyList()
)

data class BangumiCalendarDay(
    val weekday: Int,
    val items: List<DoubanItem> = emptyList()
)

data class BangumiCalendarResponse(
    val days: List<BangumiCalendarDay> = emptyList()
)

data class SuggestItem(
    val title: String,
    val year: String? = null,
    val type: String? = null
)

data class SourceSearchOutcome(
    val sourceKey: String,
    val ok: Boolean,
    val list: List<SearchResultItem> = emptyList(),
    val error: String? = null,
    val timedOut: Boolean? = null,
    val ms: Int? = null
)

data class AuthStatusResponse(
    val passwordRequired: Boolean = false,
    val verified: Boolean = true,
    val version: String = "2.24.3",
    val defaultSources: List<SourceConfig> = emptyList(),
    val defaultLiveSources: List<LiveSourceConfig> = emptyList(),
    val defaultRecommendSource: String? = null,
    val defaultImageMode: String? = null
)

// —— 直播 / IPTV ——
data class LiveSourceConfig(
    val key: String,
    val name: String,
    val url: String,
    val epg: String? = null
)

data class LiveChannel(
    val id: String,
    val name: String,
    val url: String,
    val logo: String? = null,
    val group: String? = null,
    val tvgId: String? = null,
    val rawName: String? = null
)

data class LivePlaylistResponse(
    val name: String? = null,
    val channels: List<LiveChannel> = emptyList(),
    val groups: List<String> = emptyList()
)

data class EpgProgram(
    val channelId: String,
    val start: Long,
    val stop: Long,
    val title: String,
    val desc: String? = null
)

data class LiveEpgResponse(
    val channelId: String,
    val current: EpgProgram? = null,
    val next: EpgProgram? = null,
    val programs: List<EpgProgram> = emptyList()
)

// —— 音乐 ——
data class Track(
    val id: String = "",
    val name: String = "",
    val artist: String = "",
    val album: String = "",
    val picId: String = "",
    val lyricId: String = "",
    val source: String = "netease",
    val duration: Int? = null,
    val cover: String? = null,
    val previewUrl: String? = null,
    val preview: Boolean = false,
    val extraJson: String? = null
) {
    fun uniqueKey(): String = "${source}:${id.ifEmpty { "$name-$artist" }}"
    fun favoriteKey(): String = "${name.trim()}__${artist.trim()}"
}

data class MusicFreePluginItem(
    val name: String,
    val url: String,
    val version: String = "0.0.0",
    val subscriptionUrl: String = "",
    val enabled: Boolean = true
)

data class MusicPlaylist(
    val id: String,
    val name: String,
    val desc: String,
    val plays: String,
    val tags: List<String> = emptyList(),
    val tracks: List<Track> = emptyList(),
    val coverUrl: String? = null
)

data class UserPlaylist(
    val id: String,
    val name: String,
    val desc: String = "",
    val tracks: List<Track> = emptyList(),
    val createdAt: Long = System.currentTimeMillis(),
    val coverPreset: String = "purple",
    val coverUri: String? = null,
    /** 自动封面：建单后加入的第一首歌的封面，用户未手动设置封面时使用 */
    val coverTrackUrl: String? = null,
    val isPrivate: Boolean = false,
    val tags: List<String> = emptyList()
)

data class RankBoard(
    val id: String,
    val name: String,
    val hint: String,
    val playlistId: String,
    val trackNames: List<String>
)

data class MusicCategory(
    val id: String,
    val name: String,
    val playlistIds: List<String>
)

// —— 本地记录 ——
data class HistoryEntry(
    val id: String, // "${sourceKey}_${vodId}"
    val sourceKey: String,
    val sourceUrl: String? = null,
    val vodId: String,
    val title: String,
    val pic: String? = null,
    val episodeIndex: Int = 0,
    val totalEpisodes: Int = 0,
    val playbackPosition: Long = 0L, // seconds
    val duration: Long = 0L, // seconds
    val isShortDrama: Boolean = false, // 观看来源是短剧竖屏页
    val typeName: String = "", // 片源给的类型（综艺/动漫/电影…），用于统一标签
    val episodeName: String = "", // 当前这一期的原始名（综艺用来显示“第20261212期”）
    val timestamp: Long = System.currentTimeMillis()
)

data class DownloadTaskEntry(
    val id: String,
    val title: String,
    val url: String,
    val format: String = "MP4", // "MP4" or "MP3"
    val category: String = "video", // "video", "drama", "music"
    val pic: String? = null,
    val watchUrl: String? = null,
    /** 下载时记录的片源信息，用来在再次播放时精确命中本地文件。 */
    val sourceKey: String? = null,
    val vodId: String? = null,
    val episodeIndex: Int? = null,
    val totalEpisodes: Int? = null,
    /** 片源类型（综艺/动漫/电视剧…），用来决定“集/期”文案。 */
    val typeName: String = "",
    /** 本地文件总时长（秒），HLS 下载时按 EXTINF 累计；播放器元数据偏短时作为兜底 */
    val totalDuration: Long = 0L,
    val localPath: String? = null,
    val status: String = "waiting", // waiting, downloading, paused, completed, error
    val finished: Long = 0L,
    val total: Long = 0L,
    val unit: String = "byte", // byte or segment
    /** 已下载字节数（HLS 分段下载时用于预计原视频大小） */
    val finishedBytes: Long = 0L,
    /** 原视频字节大小（直接下载为精确值，HLS 下按已下分片均值估算，完成后为精确值） */
    val totalBytes: Long = 0L,
    val speed: Long = 0L, // bytes per second
    val createdAt: Long = System.currentTimeMillis()
)

// —— 跳过片段 ——
data class SkipSegment(
    val id: String,
    val type: String, // "opening", "middle", "ending"
    val start: Long, // seconds
    val end: Long, // seconds
    val tailSeconds: Long? = null
)

data class SkipMark(
    val key: String,
    val enabled: Boolean = true,
    val segments: List<SkipSegment> = emptyList()
)

// —— 筛选 ——
data class HomeFilters(
    val category: String = "", // "", "movie", "tv", "short", "anime", "variety"
    val genre: String = "",
    val year: String = "",
    val country: String = "",
    val language: String = "",
    val sort: String = "T" // "T", "R", "S", "U"
) {
    fun activeCount(): Int {
        var c = 0
        if (category.isNotEmpty()) c++
        if (genre.isNotEmpty()) c++
        if (year.isNotEmpty()) c++
        if (country.isNotEmpty()) c++
        if (language.isNotEmpty()) c++
        if (sort != "T") c++
        return c
    }
}

enum class ThemeChoice(val value: String, val label: String) {
    SYSTEM("system", "自动"),
    LIGHT("light", "浅色"),
    DARK("dark", "深色")
}

enum class PlayMode(val label: String) {
    SEQUENCE("顺序播放"),
    SHUFFLE("随机播放"),
    REPEAT_ONE("单曲循环")
}

data class SiteOption(
    val id: String,
    val label: String,
    val url: String
)

data class VersionInfo(
    val currentVersion: String = "2.24.3",
    val latestVersion: String = "2.24.3",
    val hasUpdate: Boolean = false,
    val releaseUrl: String = "",
    val apkUrl: String? = null,
    val notes: String = ""
)
