package com.yingxiaoji.app.player

import android.content.ComponentName
import android.content.Context
import android.graphics.Bitmap
import android.net.Uri
import androidx.core.content.ContextCompat
import androidx.core.graphics.drawable.toBitmap
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import coil.imageLoader
import coil.request.ImageRequest
import coil.request.SuccessResult
import com.yingxiaoji.app.data.model.PlayMode
import com.yingxiaoji.app.data.model.Track
import com.yingxiaoji.app.data.network.ApiClient
import com.yingxiaoji.app.data.store.AppStore
import com.yingxiaoji.app.musicfree.MusicFreePluginEngine
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap

data class MusicPlayerUiState(
    val current: Track? = null,
    val queue: List<Track> = emptyList(),
    val playing: Boolean = false,
    val loading: Boolean = false,
    val positionMs: Long = 0L,
    val durationMs: Long = 0L,
    val playMode: PlayMode = PlayMode.SEQUENCE,
    val lyrics: List<LrcLine> = emptyList(),
    val playerExpanded: Boolean = false,
    val openPlaylistId: String? = null,
    val error: String? = null
)

class AudioPlayerManager(
    private val context: Context,
    private val api: ApiClient,
    private val store: AppStore,
    private val notchIsland: NotchIslandManager? = null,
    private val musicFreeEngine: MusicFreePluginEngine? = null
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private val _state = MutableStateFlow(MusicPlayerUiState())
    val state: StateFlow<MusicPlayerUiState> = _state.asStateFlow()

    private var controller: MediaController? = null
    private var controllerReady = CompletableDeferred<MediaController>()
    private var progressJob: Job? = null
    private var playJob: Job? = null
    private var prefetchJob: Job? = null
    /** 预解析好的下一首（歌曲、直链），后台自动切歌时避免重新走网络解析卡住 */
    private val prefetched = ConcurrentHashMap<String, Pair<Track, String>>()
    private var endingGuardKey: String? = null
    private val _unavailableTrackKeys = MutableStateFlow<Set<String>>(emptySet())
    /** 本次进程内确认取不到音源的歌曲，推荐列表会据此隐藏，避免反复出现死链。 */
    val unavailableTrackKeys: StateFlow<Set<String>> = _unavailableTrackKeys.asStateFlow()

    private fun trackKey(track: Track): String = track.favoriteKey().lowercase()

    private fun markUnavailable(track: Track) {
        val key = trackKey(track)
        _unavailableTrackKeys.update { it + key }
        // 音源接口可能只是短暂限流；两分钟后重新允许尝试，避免整页歌被永久隐藏。
        scope.launch {
            delay(120_000L)
            _unavailableTrackKeys.update { it - key }
        }
    }

    private fun markPlayable(track: Track) {
        _unavailableTrackKeys.update { it - trackKey(track) }
    }

    init {
        PlaybackService.onSkipNext = { next() }
        PlaybackService.onSkipPrev = { prev() }
        PlaybackService.onTrackEnded = { onTrackEnded() }
        notchIsland?.setCallbacks(
            onToggle = { toggle() },
            onNext = { next() },
            onPrev = { prev() },
            onSeek = { pos -> seekTo(pos) },
            onFavorite = { _state.value.current?.let { store.toggleFavorite(it) } },
            onCyclePlayMode = { cyclePlayMode() }
        )
        scope.launch {
            var lastMode = _state.value.playMode
            _state.collect { st ->
                if (st.playMode != lastMode) {
                    lastMode = st.playMode
                    notchIsland?.onPlayModeChanged(st.playMode)
                }
            }
        }
        scope.launch {
            store.favoriteTracks.collect {
                val cur = _state.value.current
                notchIsland?.onFavoriteChanged(cur != null && store.isFavorite(cur))
            }
        }
        scope.launch {
            store.settings.collect { settings ->
                notchIsland?.setHideSelfDrawnPill(settings.hideSelfDrawnPill)
                notchIsland?.setPillOffsetXDp(settings.pillOffsetX)
                notchIsland?.setPillOffsetYDp(settings.pillOffsetY)
            }
        }
        connectController()
    }

    private fun connectController() {
        val token = SessionToken(context, ComponentName(context, PlaybackService::class.java))
        val future = MediaController.Builder(context, token).buildAsync()
        future.addListener({
            runCatching {
                val ctrl = future.get()
                controller = ctrl
                if (!controllerReady.isCompleted) controllerReady.complete(ctrl)
                ctrl.addListener(object : Player.Listener {
                    override fun onIsPlayingChanged(isPlaying: Boolean) {
                        _state.update { it.copy(playing = isPlaying) }
                        if (isPlaying) {
                            _state.value.current?.let { markPlayable(it) }
                            startProgressLoop()
                        } else {
                            progressJob?.cancel()
                        }
                        notchIsland?.onPlaybackChanged(_state.value.current, isPlaying)
                    }

                    override fun onPlaybackStateChanged(playbackState: Int) {
                        if (playbackState == Player.STATE_READY) {
                            _state.update {
                                it.copy(
                                    loading = false,
                                    durationMs = ctrl.duration.coerceAtLeast(0L)
                                )
                            }
                        }
                    }

                    override fun onPlayerError(error: PlaybackException) {
                        val current = _state.value.current ?: return
                        val mediaId = ctrl.currentMediaItem?.mediaId
                        // 切换歌曲时旧媒体项的错误可能晚到，不能让它把新歌跳掉
                        if (!mediaId.isNullOrBlank() && mediaId != current.uniqueKey()) return
                        handlePlaybackFailure(current, "音频播放失败：${error.errorCodeName}")
                    }
                })
            }.onFailure { err ->
                if (!controllerReady.isCompleted) controllerReady.completeExceptionally(err)
            }
        }, ContextCompat.getMainExecutor(context))
    }

    private suspend fun awaitController(): MediaController? {
        controller?.let { return it }
        return runCatching {
            withTimeoutOrNull(4000L) { controllerReady.await() }
        }.getOrNull()
    }

    private fun startProgressLoop() {
        progressJob?.cancel()
        progressJob = scope.launch {
            while (isActive) {
                val ctrl = controller
                if (ctrl != null) {
                    val pos = ctrl.currentPosition.coerceAtLeast(0L)
                    val dur = ctrl.duration.coerceAtLeast(_state.value.current?.duration?.times(1000L) ?: 0L)
                    _state.update {
                        it.copy(
                            positionMs = pos,
                            durationMs = dur
                        )
                    }
                    notchIsland?.onProgressChanged(pos, dur)
                }
                delay(200)
            }
        }
    }

    private suspend fun resolvePlayableUrl(track: Track): Pair<Track, String?> {
        // 本地文件 / 已下载直链（非 http）直接用
        if (!track.previewUrl.isNullOrBlank() && !track.previewUrl.startsWith("http")) {
            return track to track.previewUrl
        }
        // 0. MusicFree 插件音源直连解析
        if (track.source.startsWith("mf:") && musicFreeEngine != null) {
            val mfUrl = runCatching { musicFreeEngine?.getMediaSource(track) }.getOrNull()
            if (!mfUrl.isNullOrBlank()) return track to mfUrl
        }
        // 1. If track already has an ID, try 320 -> 128
        // 注意：iTunes 曲目没有可用的完整音源 ID，先跳过，走下面的按歌名匹配完整源
        if (track.id.isNotBlank() && !track.source.startsWith("mf:") && !track.source.equals("itunes", ignoreCase = true)) {
            val u320 = runCatching { api.fetchMusicUrl(track, "320", allowPreview = false) }.getOrNull()
            if (!u320.isNullOrBlank()) return track to u320
            val u128 = runCatching { api.fetchMusicUrl(track, "128", allowPreview = false) }.getOrNull()
            if (!u128.isNullOrBlank()) return track to u128
        }

        // 2. Search across GD Studio sources and pick the first candidate that yields a playable stream URL
        val query = "${track.name} ${track.artist}".trim()
        val sourcesToTry = listOf(
            track.source.takeIf { it.isNotBlank() && !it.startsWith("mf:") } ?: "netease",
            "netease", "joox", "bilibili"
        ).distinct()
        for (src in sourcesToTry) {
            val candidates = runCatching { api.searchMusic(query, src, 6) }.getOrDefault(emptyList())
            for (cand in candidates) {
                val merged = track.copy(
                    id = cand.id,
                    picId = cand.picId.ifBlank { track.picId },
                    lyricId = cand.lyricId.ifBlank { track.lyricId },
                    source = cand.source,
                    cover = track.cover ?: cand.cover ?: com.yingxiaoji.app.data.catalog.MusicCatalog.trackCoverUrl(track),
                    previewUrl = cand.previewUrl
                )
                val u = runCatching { api.fetchMusicUrl(merged, "320") }.getOrNull()
                    ?: runCatching { api.fetchMusicUrl(merged, "128") }.getOrNull()
                if (!u.isNullOrBlank()) {
                    return merged to u
                }
            }
        }

        // 3. MusicFree 插件聚合兜底
        if (musicFreeEngine != null) {
            val mfCandidates = runCatching { musicFreeEngine?.search(query, 1, 5) }.getOrNull().orEmpty()
            for (cand in mfCandidates) {
                val u = runCatching { musicFreeEngine?.getMediaSource(cand) }.getOrNull()
                if (!u.isNullOrBlank()) {
                    val merged = track.copy(
                        id = cand.id,
                        source = cand.source,
                        cover = track.cover ?: cand.cover,
                        extraJson = cand.extraJson
                    )
                    return merged to u
                }
            }
        }

        // 3.5 曲目自带试听直链（例如搜索结果里的 Apple 试听项）作为倒数第二兜底
        if (!track.previewUrl.isNullOrBlank() && track.previewUrl.startsWith("http")) {
            return track.copy(preview = true, duration = 30) to track.previewUrl
        }

        // 4. Apple Music 30 秒试听兜底：所有完整音源都拿不到时，至少保证有声音可放。
        val apple = runCatching { api.searchAppleMusic(query, 5) }.getOrDefault(emptyList())
        val appleBest = apple.firstOrNull { cand ->
            !cand.previewUrl.isNullOrBlank() &&
                (cand.name.contains(track.name) || track.name.contains(cand.name))
        }
        if (appleBest?.previewUrl != null) {
            return track.copy(
                id = appleBest.id,
                source = "itunes",
                cover = track.cover ?: appleBest.cover,
                previewUrl = appleBest.previewUrl,
                preview = true,
                // 试听只有 30 秒，时长按 30 秒显示，和实际播放一致
                duration = 30
            ) to appleBest.previewUrl
        }
        return track to null
    }

    /** 通知栏封面：提前压成小图塞进 MediaMetadata，避免通知里只剩一个灰块 */
    private suspend fun loadArtwork(track: Track): ByteArray? = withContext(Dispatchers.IO) {
        val gdPic = if (track.cover.isNullOrBlank() && track.picId.isNotBlank()) {
            runCatching { api.fetchMusicPic(track) }.getOrNull()
        } else null
        val rawCover = gdPic ?: com.yingxiaoji.app.data.catalog.MusicCatalog.trackCoverUrl(track)
        val url = api.resolveCoverUrl(rawCover) ?: return@withContext null
        runCatching {
            val request = ImageRequest.Builder(context)
                .data(url)
                .size(512)
                .allowHardware(false)
                .build()
            val result = context.imageLoader.execute(request)
            val drawable = (result as? SuccessResult)?.drawable ?: return@withContext null
            val bitmap = drawable.toBitmap()
            ByteArrayOutputStream().use { out ->
                bitmap.compress(Bitmap.CompressFormat.JPEG, 85, out)
                out.toByteArray()
            }
        }.getOrNull()
    }

    /**
     * 只要有已下载完成的同曲文件，就优先本地播放，避免再从网络拉完整音频。
     * 歌单/收藏里的 Track 可能来自不同音源，source/id 会变，所以按歌名 + 歌手做归一化匹配。
     */
    private fun findLocalMusicPath(track: Track): String? {
        val targetId = "music_${track.name}_${track.artist}".hashCode().toString().let { "music_$it" }
        val targetName = normalizeMusicKey(track.name)
        val targetArtist = normalizeMusicKey(track.artist)
        val targetTitle = normalizeMusicKey("${track.name} - ${track.artist}")

        return store.downloads.value
            .asSequence()
            .filter { it.format == "MP3" && it.status == "completed" }
            .filter { !it.localPath.isNullOrBlank() && File(it.localPath).exists() }
            .sortedByDescending { it.createdAt }
            .firstOrNull { entry ->
                if (entry.id == targetId) return@firstOrNull true
                val title = normalizeMusicKey(entry.title)
                title == targetTitle ||
                    (targetName.isNotBlank() &&
                        title.contains(targetName) &&
                        (targetArtist.isBlank() || title.contains(targetArtist)))
            }
            ?.localPath
    }

    private fun normalizeMusicKey(value: String): String =
        value.lowercase(Locale.ROOT)
            .replace(Regex("[\\s\\-–—_·•，。、【】（）()《》]+"), "")
            .trim()

    fun play(track: Track, newQueue: List<Track>? = null) {
        val st = _state.value
        val ctrl = controller
        val sameTrack = st.current?.favoriteKey()
            ?.equals(track.favoriteKey(), ignoreCase = true) == true
        val loadedSame = ctrl?.currentMediaItem?.mediaId == st.current?.uniqueKey()
        if (sameTrack) {
            // 同一首歌再次点播放不应该重建 MediaItem，否则 ExoPlayer 会从 0 开始。
            if (newQueue != null) {
                _state.update { it.copy(queue = newQueue) }
            }
            // 之前是网络流、现在这首歌已经下载完成：切到本地文件，后续不再走流量。
            val localNow = findLocalMusicPath(track)
            val playingLocal = ctrl?.currentMediaItem?.localConfiguration?.uri?.scheme == "file"
            if (localNow != null && loadedSame && !playingLocal) {
                playInternal(
                    track,
                    newQueue,
                    resetFailures = true,
                    startPositionMs = st.positionMs
                )
                return
            }
            if (ctrl != null && loadedSame) {
                if (!ctrl.isPlaying && ctrl.playbackState != Player.STATE_ENDED) {
                    val resumeMs = st.positionMs.coerceAtLeast(0L)
                    if (resumeMs > 0L && ctrl.currentPosition <= 0L) {
                        ctrl.seekTo(resumeMs)
                    }
                    ctrl.play()
                }
                return
            }
            playInternal(
                track,
                newQueue,
                resetFailures = true,
                startPositionMs = st.positionMs
            )
            return
        }
        playInternal(track, newQueue, resetFailures = true)
    }

    private fun playInternal(
        track: Track,
        newQueue: List<Track>?,
        resetFailures: Boolean,
        startPositionMs: Long = 0L
    ) {
        val initialPosition = startPositionMs.coerceAtLeast(0L)
        val switchedTrack = _state.value.current?.favoriteKey()
            ?.equals(track.favoriteKey(), ignoreCase = true) != true
        if (switchedTrack) {
            notchIsland?.clearLyrics()
        }
        PlaybackService.startForeground(context)
        LegacyMediaBrowserService.start(context)
        if (resetFailures) {
            // 用户主动点播时允许重试之前失败的歌
            _unavailableTrackKeys.update { it - trackKey(track) }
        }
        val queue = newQueue?.takeIf { it.isNotEmpty() } ?: _state.value.queue.ifEmpty { listOf(track) }
        _state.update {
            it.copy(
                current = track,
                queue = queue,
                loading = true,
                error = if (resetFailures) null else it.error,
                lyrics = emptyList(),
                positionMs = initialPosition,
                durationMs = (track.duration ?: 0) * 1000L
            )
        }
        store.recordRecentTrack(track)
        endingGuardKey = null
        prefetchJob?.cancel()

        playJob?.cancel()
        playJob = scope.launch {
            val localFile = findLocalMusicPath(track)
            val key = trackKey(track)
            val cached = prefetched.remove(key)

            val (resolvedTrack, streamUrl) = if (localFile != null) {
                track to Uri.fromFile(File(localFile)).toString()
            } else if (cached != null && cached.first.favoriteKey().equals(track.favoriteKey(), ignoreCase = true)) {
                cached
            } else {
                resolvePlayableUrl(track)
            }

            if (streamUrl.isNullOrBlank()) {
                handlePlaybackFailure(track, "未找到《${track.name}》的可用音源")
                return@launch
            }

            // Fetch lyrics in parallel
            launch {
                val rawLrc = if (resolvedTrack.source.startsWith("mf:") && musicFreeEngine != null) {
                    runCatching { musicFreeEngine?.getLyric(resolvedTrack) }.getOrNull()
                        ?: runCatching { api.fetchMusicLyric(resolvedTrack) }.getOrNull()
                } else {
                    runCatching { api.fetchMusicLyric(resolvedTrack) }.getOrNull()
                }
                val parsed = LrcParser.parse(rawLrc)
                _state.update { it.copy(lyrics = parsed) }
                notchIsland?.onLyricsChanged(parsed)
            }

            val ctrl = awaitController()
            if (ctrl != null) {
                // 封面网络加载不能阻塞下一首起播：后台切歌时最多等 1.4 秒，拿不到就先用标题/歌手/封面 URL
                val artwork = runCatching {
                    withTimeoutOrNull(1400L) { loadArtwork(resolvedTrack) }
                }.getOrNull()
                val rawCover = com.yingxiaoji.app.data.catalog.MusicCatalog.trackCoverUrl(resolvedTrack)
                val coverUriStr = api.resolveCoverUrl(rawCover)
                val metaBuilder = MediaMetadata.Builder()
                    .setTitle(resolvedTrack.name)
                    .setDisplayTitle(resolvedTrack.name)
                    .setArtist(resolvedTrack.artist)
                    .setSubtitle(resolvedTrack.artist)
                    .setAlbumTitle(resolvedTrack.album)
                    .setMediaType(MediaMetadata.MEDIA_TYPE_MUSIC)
                    .setIsBrowsable(false)
                    .setIsPlayable(true)
                resolvedTrack.duration?.takeIf { it > 0 }?.let { sec ->
                    metaBuilder.setDurationMs(sec * 1000L)
                }
                coverUriStr?.let { metaBuilder.setArtworkUri(Uri.parse(it)) }
                artwork?.let { metaBuilder.setArtworkData(it, MediaMetadata.PICTURE_TYPE_FRONT_COVER) }
                val meta = metaBuilder.build()
                val item = MediaItem.Builder()
                    .setMediaId(resolvedTrack.uniqueKey())
                    .setUri(streamUrl)
                    .setMediaMetadata(meta)
                    .build()
                ctrl.setMediaItem(item)
                ctrl.prepare()
                if (initialPosition > 0L) {
                    ctrl.seekTo(initialPosition)
                }
                ctrl.play()
                _state.update { it.copy(current = resolvedTrack, loading = false) }
                prefetchNext(resolvedTrack)
                notchIsland?.onFavoriteChanged(store.isFavorite(resolvedTrack))
                notchIsland?.onProgressChanged(initialPosition, (resolvedTrack.duration ?: 0) * 1000L)
                notchIsland?.onPlaybackChanged(resolvedTrack, true)
            } else {
                _state.update { it.copy(loading = false, playing = false, error = "音频服务连接失败，请重试") }
            }
        }
    }

    fun toggle() {
        val ctrl = controller
        val st = _state.value
        if (ctrl == null) {
            // 控制器断开后重建时，用上次记录的位置恢复，不从头播。
            st.current?.let { play(it, st.queue) }
            return
        }
        if (ctrl.isPlaying) {
            ctrl.pause()
            return
        }
        if (ctrl.currentMediaItem == null || ctrl.mediaItemCount == 0) {
            st.current?.let { play(it, st.queue) }
            return
        }
        if (ctrl.playbackState == Player.STATE_ENDED) {
            ctrl.seekTo(0L)
        } else if (st.positionMs > 0L && ctrl.currentPosition <= 0L) {
            ctrl.seekTo(st.positionMs)
        }
        ctrl.play()
    }

    fun seekTo(positionMs: Long) {
        val target = positionMs.coerceAtLeast(0L)
        controller?.seekTo(target)
        _state.update { it.copy(positionMs = target) }
        notchIsland?.onProgressChanged(target, _state.value.durationMs)
    }

    fun next() {
        nextPlayable(_state.value.queue, _state.value.current, _state.value.playMode)?.let {
            play(it, _state.value.queue)
        }
    }

    fun prev() {
        val st = _state.value
        val q = st.queue
        if (q.isEmpty()) return
        val curKey = st.current?.favoriteKey()
        val idx = q.indexOfFirst { it.favoriteKey().equals(curKey, ignoreCase = true) }
        val prevIdx = if (idx <= 0) q.size - 1 else idx - 1
        play(q[prevIdx], q)
    }

    /** 队列里下一首可播放的歌；跳过已确认没音源的条目，避免按钮/自动切换原地打转。 */
    private fun nextPlayable(queue: List<Track>, current: Track?, mode: PlayMode): Track? {
        if (queue.isEmpty()) return null
        val curKey = current?.favoriteKey()
        val available = queue.filter { trackKey(it) !in _unavailableTrackKeys.value }
        if (available.isEmpty()) return null
        if (mode == PlayMode.SHUFFLE) {
            return available.filter { !it.favoriteKey().equals(curKey, ignoreCase = true) }.randomOrNull()
                ?: available.firstOrNull { !it.favoriteKey().equals(curKey, ignoreCase = true) }
        }
        val idx = queue.indexOfFirst { it.favoriteKey().equals(curKey, ignoreCase = true) }
        val ordered = queue.drop(idx + 1) + queue.take(idx + 1)
        return ordered.firstOrNull {
            !it.favoriteKey().equals(curKey, ignoreCase = true) && trackKey(it) !in _unavailableTrackKeys.value
        }
    }

    /** 当前歌曲起播后，后台顺手解析下一首直链，避免播完一首后再走网络解析导致鸿蒙/兼容环境中断 */
    private fun prefetchNext(current: Track) {
        prefetchJob?.cancel()
        val st = _state.value
        val nextTrack = nextPlayable(st.queue, current, st.playMode) ?: return
        if (nextTrack.favoriteKey().equals(current.favoriteKey(), ignoreCase = true)) return
        val key = trackKey(nextTrack)
        if (prefetched.containsKey(key)) return
        prefetchJob = scope.launch {
            val localPath = withContext(Dispatchers.IO) { findLocalMusicPath(nextTrack) }
            val pair = if (localPath != null) {
                nextTrack to Uri.fromFile(File(localPath)).toString()
            } else {
                resolvePlayableUrl(nextTrack)
            }
            val url = pair.second
            if (!url.isNullOrBlank()) {
                while (prefetched.size >= 8) {
                    val firstKey = prefetched.keys.firstOrNull() ?: break
                    prefetched.remove(firstKey)
                }
                prefetched[key] = pair.first to url
            }
        }
    }

    private fun handlePlaybackFailure(track: Track, reason: String) {
        markUnavailable(track)
        val queue = _state.value.queue
        val nextTrack = nextPlayable(queue, track, PlayMode.SEQUENCE)
        if (nextTrack != null) {
            _state.update {
                it.copy(
                    loading = true,
                    playing = false,
                    error = "《${track.name}》暂无可用音源，已自动切换下一首"
                )
            }
            // 等当前播放协程先退出，再启动下一首，避免 playJob 自己取消自己
            scope.launch {
                yield()
                playInternal(nextTrack, queue, resetFailures = false)
            }
        } else {
            _state.update { it.copy(loading = false, playing = false, error = reason) }
        }
    }

    private fun onTrackEnded() {
        val st = _state.value
        val cur = st.current
        if (cur != null && endingGuardKey == trackKey(cur)) return
        if (cur != null) endingGuardKey = trackKey(cur)
        if (st.playMode == PlayMode.REPEAT_ONE && cur != null) {
            endingGuardKey = null
            seekTo(0L)
            controller?.play()
            return
        }
        val nextTrack = nextPlayable(st.queue, cur, st.playMode)
        if (nextTrack == null) {
            endingGuardKey = null
            _state.update { it.copy(playing = false) }
            PlaybackService.stopForegroundService(context)
            return
        }
        play(nextTrack, st.queue)
    }

    fun cyclePlayMode() {
        _state.update {
            val modes = PlayMode.entries
            val next = modes[(modes.indexOf(it.playMode) + 1) % modes.size]
            it.copy(playMode = next)
        }
    }

    fun setPlayerExpanded(expanded: Boolean) {
        _state.update { it.copy(playerExpanded = expanded) }
        notchIsland?.setMusicPlayerExpanded(expanded)
    }

    fun openPlaylist(playlistId: String?) {
        _state.update { it.copy(openPlaylistId = playlistId) }
    }

    fun clearError() {
        _state.update { it.copy(error = null) }
    }

    fun dismiss() {
        playJob?.cancel()
        progressJob?.cancel()
        controller?.stop()
        controller?.clearMediaItems()
        PlaybackService.stopForegroundService(context)
        LegacyMediaBrowserService.stop(context)
        notchIsland?.setMusicPlayerExpanded(false)
        notchIsland?.onPlaybackChanged(null, false)
        _state.update {
            it.copy(
                current = null,
                playing = false,
                loading = false,
                positionMs = 0L,
                durationMs = 0L,
                lyrics = emptyList(),
                playerExpanded = false,
                error = null
            )
        }
    }
}
