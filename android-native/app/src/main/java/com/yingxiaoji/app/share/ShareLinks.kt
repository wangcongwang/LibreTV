package com.yingxiaoji.app.share

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.util.Base64
import com.google.gson.Gson
import com.yingxiaoji.app.data.model.Track
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.util.zip.GZIPInputStream
import java.util.zip.GZIPOutputStream

/** 分享出去的视频：靠片源 + vodId 重新拉取剧集，接收端可直接进详情页播放 */
data class SharedVideo(
    val sourceKey: String = "",
    val sourceUrl: String? = null,
    val vodId: String = "",
    val title: String = "",
    val pic: String? = null,
    val typeName: String = "",
    val index: Int = 0
)

/** 分享出去的歌曲：只带播放必需的字段，体积更小 */
data class SharedTrack(
    val id: String = "",
    val name: String = "",
    val artist: String = "",
    val album: String = "",
    val source: String = "netease",
    val duration: Int? = null,
    val cover: String? = null,
    val previewUrl: String? = null
) {
    fun toTrack(): Track = Track(
        id = id,
        name = name,
        artist = artist,
        album = album,
        source = source,
        duration = duration,
        cover = cover,
        previewUrl = previewUrl
    )

    companion object {
        fun of(track: Track): SharedTrack = SharedTrack(
            id = track.id,
            name = track.name,
            artist = track.artist,
            album = track.album,
            source = track.source,
            duration = track.duration,
            cover = track.cover,
            previewUrl = track.previewUrl
        )
    }
}

/** 分享出去的歌单：自建歌单连歌曲一起带走，精选歌单优先按 id 还原 */
data class SharedPlaylist(
    val id: String = "",
    val name: String = "",
    val desc: String = "",
    val curated: Boolean = false,
    val tracks: List<SharedTrack> = emptyList()
)

sealed interface SharePayload
data class VideoPayload(val video: SharedVideo) : SharePayload
data class TrackPayload(val track: SharedTrack) : SharePayload
data class PlaylistPayload(val playlist: SharedPlaylist) : SharePayload

/**
 * 影小集自有分享协议：yingxiaoji://video|music|playlist?d=<gzip+base64url(json)>
 * 文本里同时给出可读描述和链接，接收端用影小集打开后直达对应内容。
 */
object ShareLinks {
    const val SCHEME = "yingxiaoji"
    private const val MAX_TRACKS = 120

    private val gson = Gson()

    private fun encode(payload: Any): String {
        val json = gson.toJson(payload).toByteArray(Charsets.UTF_8)
        val out = ByteArrayOutputStream()
        GZIPOutputStream(out).use { it.write(json) }
        return Base64.encodeToString(
            out.toByteArray(),
            Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING
        )
    }

    private fun decode(raw: String): String? = runCatching {
        val bytes = Base64.decode(raw, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
        GZIPInputStream(ByteArrayInputStream(bytes)).use { it.readBytes().toString(Charsets.UTF_8) }
    }.getOrNull()

    fun videoUrl(video: SharedVideo): String = "$SCHEME://video?d=${encode(video)}"
    fun trackUrl(track: SharedTrack): String = "$SCHEME://music?d=${encode(track)}"
    fun playlistUrl(playlist: SharedPlaylist): String = "$SCHEME://playlist?d=${encode(playlist)}"

    fun videoText(title: String, url: String): String =
        "我在影小集看《$title》，点开直接播放：\n$url"

    fun trackText(name: String, artist: String, url: String): String {
        val who = if (artist.isBlank()) "《$name》" else "《$name - $artist》"
        return "我在影小集听$who，点开直接播放：\n$url"
    }

    fun playlistText(name: String, count: Int, url: String): String =
        "影小集歌单《$name》（${count}首），点开直接播放：\n$url"

    fun share(context: Context, chooserTitle: String, text: String) {
        val intent = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_TEXT, text)
        }
        runCatching { context.startActivity(Intent.createChooser(intent, chooserTitle)) }
    }

    fun shareVideo(context: Context, video: SharedVideo) {
        share(context, "分享视频", videoText(video.title, videoUrl(video)))
    }

    fun shareTrack(context: Context, track: Track) {
        share(context, "分享歌曲", trackText(track.name, track.artist, trackUrl(SharedTrack.of(track))))
    }

    fun shareUserPlaylist(context: Context, name: String, desc: String, id: String, tracks: List<Track>) {
        val payload = SharedPlaylist(
            id = id,
            name = name,
            desc = desc,
            curated = false,
            tracks = tracks.take(MAX_TRACKS).map { SharedTrack.of(it) }
        )
        share(context, "分享歌单", playlistText(name, tracks.size, playlistUrl(payload)))
    }

    fun shareCuratedPlaylist(context: Context, id: String, name: String, desc: String, tracks: List<Track>) {
        val payload = SharedPlaylist(
            id = id,
            name = name,
            desc = desc,
            curated = true,
            tracks = tracks.take(MAX_TRACKS).map { SharedTrack.of(it) }
        )
        share(context, "分享歌单", playlistText(name, tracks.size, playlistUrl(payload)))
    }

    fun parse(uri: Uri?): SharePayload? {
        if (uri == null || !SCHEME.equals(uri.scheme, ignoreCase = true)) return null
        val raw = uri.getQueryParameter("d")?.takeIf { it.isNotBlank() } ?: return null
        val json = decode(raw) ?: return null
        return runCatching {
            when (uri.host?.lowercase()) {
                "video" -> VideoPayload(gson.fromJson(json, SharedVideo::class.java))
                "music" -> TrackPayload(gson.fromJson(json, SharedTrack::class.java))
                "playlist" -> PlaylistPayload(gson.fromJson(json, SharedPlaylist::class.java))
                else -> null
            }
        }.getOrNull()
    }
}
