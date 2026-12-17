package com.yingxiaoji.app.data.download

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.wifi.WifiManager
import android.os.PowerManager
import com.yingxiaoji.app.data.model.DownloadTaskEntry
import com.yingxiaoji.app.data.model.Track
import com.yingxiaoji.app.data.network.ApiClient
import com.yingxiaoji.app.data.store.AppStore
import com.yingxiaoji.app.musicfree.MusicFreePluginEngine
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import okhttp3.ConnectionPool
import okhttp3.Dispatcher
import okhttp3.Request
import java.io.File
import java.io.FileOutputStream
import java.net.URI
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

class NativeDownloadManager(
    private val context: Context,
    private val api: ApiClient,
    private val store: AppStore,
    private val musicFreeEngine: MusicFreePluginEngine? = null
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val activeJobs = ConcurrentHashMap<String, Job>()
    private val powerManager = context.getSystemService(Context.POWER_SERVICE) as PowerManager
    private val wifiManager = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
    private var wakeLock: PowerManager.WakeLock? = null
    private var wifiLock: WifiManager.WifiLock? = null

    /**
     * 下载专用连接池：OkHttp 默认每个域名只放 5 个并发请求，
     * 分片下载会被硬生生卡在 5 条连接上。这里单独放大，
     * 不和接口请求抢连接池。
     */
    private val downloadClient = api.okHttp.newBuilder()
        .dispatcher(Dispatcher().apply {
            maxRequests = 64
            maxRequestsPerHost = 16
        })
        .connectionPool(ConnectionPool(24, 5, TimeUnit.MINUTES))
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(20, TimeUnit.SECONDS)
        .build()

    private val connectivityManager =
        context.applicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager

    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            scope.launch { resumeWaitingForWifi() }
        }

        override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
            if (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
                caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)
            ) {
                scope.launch { resumeWaitingForWifi() }
            }
        }

        override fun onLost(network: Network) {
            scope.launch {
                // 切换网络的瞬间先等一下，避免 Wi-Fi 短暂抖动就把任务全暂停
                delay(900)
                pauseActiveForWifiOnly()
            }
        }
    }

    init {
        runCatching { connectivityManager.registerDefaultNetworkCallback(networkCallback) }
        // 进程被杀后重启，之前停在 downloading/waiting 状态的任务并没有真实协程在跑，
        // 这里统一接回来，避免界面显示“正在下载”但进度不动。
        scope.launch {
            delay(450)
            restoreInterruptedDownloads()
        }
        scope.launch {
            store.settings
                .map { it.downloadNetwork }
                .distinctUntilChanged()
                .collect { mode ->
                    if (mode == "wifi_mobile") {
                        resumeWaitingForWifi()
                    } else {
                        pauseActiveForWifiOnly()
                    }
                }
        }
    }

    companion object {
        /** HLS 一次并行拉多少个分片；对应上面的每域名 16 条连接，留一点余量。 */
        private const val HLS_BATCH = 12
        /** 小于这个体积的 MP4 不值得开多连接，握手开销反而更大。 */
        private const val PARALLEL_MIN_BYTES = 8L * 1024 * 1024
        /** 单条连接负责的最小分块，切太碎会被 CDN 当异常流量。 */
        private const val PARALLEL_MIN_CHUNK = 4L * 1024 * 1024
        private const val PARALLEL_MAX_CONNECTIONS = 6
        /** 视频/短剧同时最多下 5 集，其余按集数顺序排队等位。 */
        const val VIDEO_CONCURRENT_LIMIT = 5
    }

    private val videoQueueLock = Any()

    /** 视频、短剧任务（音乐单曲不参与剧集排队限流）。 */
    private fun isEpisodeTask(entry: DownloadTaskEntry): Boolean = entry.format != "MP3"

    private fun episodeIndexOf(entry: DownloadTaskEntry): Int =
        Regex("""第\s*0*(\d+)\s*[集话期]""").find(entry.title)?.groupValues?.get(1)?.toIntOrNull()
            ?: entry.episodeIndex?.let { it + 1 }
            ?: Int.MAX_VALUE

    /** 去掉标题里的“第 N 集/期”后缀，作为剧集文件夹名 / 老数据的分组依据。 */
    private fun seriesTitleOf(title: String): String =
        title.replace(Regex("""\s*[·\-–—]?\s*第\s*0*\d+\s*[集话期](?:[·\-][^\s·\-]+)?\s*$"""), "").trim().ifBlank { title }

    private fun videoGroupKey(entry: DownloadTaskEntry): String {
        val source = entry.sourceKey?.takeIf { it.isNotBlank() }
        val vod = entry.vodId?.takeIf { it.isNotBlank() }
        if (source != null && vod != null) return "s:$source:$vod:${entry.category}"
        return "t:${seriesTitleOf(entry.title)}:${entry.category}"
    }

    /**
     * 视频/短剧排队调度：全局最多 5 集并行，按“剧集创建时间 + 集数序号”排序，
     * 一集结束后立刻把下一集接上，避免几十集一起抢带宽。
     */
    private fun pumpVideoQueue() {
        if (!canDownloadNow()) return
        synchronized(videoQueueLock) {
            val tasks = store.downloads.value
            val activeVideoCount = activeJobs.keys.count { id ->
                val t = tasks.firstOrNull { it.id == id }
                t != null && isEpisodeTask(t)
            }
            var slots = (VIDEO_CONCURRENT_LIMIT - activeVideoCount).coerceAtLeast(0)
            if (slots == 0) return

            val groupOrder = tasks.filter { isEpisodeTask(it) }
                .groupBy { videoGroupKey(it) }
                .mapValues { (_, list) -> list.minOf { it.createdAt } }

            val pending = tasks.filter {
                isEpisodeTask(it) && it.status == "waiting" && !activeJobs.containsKey(it.id)
            }.sortedWith(
                compareBy<DownloadTaskEntry>(
                    { groupOrder[videoGroupKey(it)] ?: it.createdAt },
                    { episodeIndexOf(it) },
                    { it.createdAt }
                )
            )

            for (task in pending) {
                if (slots <= 0) break
                if (activeJobs.containsKey(task.id)) continue
                startDownload(task, null)
                slots--
            }
        }
    }


    /** 息屏/切后台继续下载：持有 Partial WakeLock + 高性能 Wi-Fi 锁 */
    @Synchronized
    private fun acquireLocks() {
        if (wakeLock?.isHeld != true) {
            wakeLock = powerManager.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "yxj:download").apply {
                setReferenceCounted(false)
                acquire(12 * 60 * 60 * 1000L)
            }
        }
        if (wifiLock?.isHeld != true) {
            wifiLock = wifiManager?.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "yxj:download")?.apply {
                setReferenceCounted(false)
                acquire()
            }
        }
    }

    @Synchronized
    private fun releaseLocksIfIdle() {
        if (activeJobs.isNotEmpty()) return
        runCatching { if (wakeLock?.isHeld == true) wakeLock?.release() }
        runCatching { if (wifiLock?.isHeld == true) wifiLock?.release() }
        wakeLock = null
        wifiLock = null
    }

    private fun networkHasWifi(network: Network?): Boolean {
        if (network == null) return false
        return runCatching {
            val caps = connectivityManager.getNetworkCapabilities(network) ?: return@runCatching false
            caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
                caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)
        }.getOrDefault(false)
    }

    /** 当前是否在 Wi-Fi / 有线网络下；VPN 挂在 Wi-Fi 上时也算。 */
    private fun isWifiConnected(): Boolean {
        if (networkHasWifi(connectivityManager.activeNetwork)) return true
        return runCatching {
            connectivityManager.allNetworks.any { networkHasWifi(it) }
        }.getOrDefault(false)
    }

    private fun canDownloadNow(): Boolean {
        return store.settings.value.downloadNetwork != "wifi_only" || isWifiConnected()
    }

    /**
     * App 重启后把上次进程留下的 downloading/waiting 任务重新接回下载队列。
     * 这些任务只有状态落盘，没有真实协程，不接回来就会一直显示“正在下载”但进度不动。
     */
    private fun restoreInterruptedDownloads() {
        val pending = store.downloads.value.filter {
            it.status in listOf("downloading", "waiting", "waiting_wifi")
        }
        if (pending.isEmpty()) return
        if (!canDownloadNow()) {
            pending.forEach { store.upsertDownload(it.copy(status = "waiting_wifi", speed = 0)) }
            return
        }
        pending.forEach { task ->
            if (!activeJobs.containsKey(task.id)) {
                if (isEpisodeTask(task)) {
                    store.upsertDownload(task.copy(status = "waiting", speed = 0))
                } else {
                    startDownload(task.copy(status = "waiting"), null)
                }
            }
        }
        pumpVideoQueue()
    }

    /** Wi-Fi 恢复或用户改成“WLAN + 流量”后，自动接回等待网络的任务。 */
    private fun resumeWaitingForWifi() {
        if (!canDownloadNow()) return
        store.downloads.value
            .filter { it.status == "waiting_wifi" && !activeJobs.containsKey(it.id) }
            .forEach {
                if (isEpisodeTask(it)) {
                    store.upsertDownload(it.copy(status = "waiting", speed = 0))
                } else {
                    startDownload(it.copy(status = "waiting"), null)
                }
            }
        pumpVideoQueue()
    }

    /** 仅 WLAN 模式下 Wi-Fi 断了：把正在跑的任务停下来，等网络恢复自动续。 */
    private fun pauseActiveForWifiOnly() {
        if (store.settings.value.downloadNetwork != "wifi_only" || isWifiConnected()) return
        store.downloads.value
            .filter { it.status == "downloading" && activeJobs.containsKey(it.id) }
            .forEach { task ->
                activeJobs.remove(task.id)?.cancel()
                store.upsertDownload(task.copy(status = "waiting_wifi", speed = 0))
            }
    }

    private fun downloadDir(): File {
        val dir = File(context.getExternalFilesDir(null) ?: context.filesDir, "downloads")
        if (!dir.exists()) dir.mkdirs()
        return dir
    }

    private fun safeFileName(title: String): String =
        title.replace(Regex("""[\\/:*?"<>|]"""), "_").take(60)

    /**
     * HLS 按分片落盘，断点续传时只补缺失的分片；已下完的分片不会再请求。
     * 目录里同时保存清单签名，片源换集/换线路时自动清掉旧分片，避免拼错。
     */
    private fun hlsPartsDir(entry: DownloadTaskEntry, safeName: String): File =
        File(downloadDir(), ".hls_${Integer.toHexString(entry.id.hashCode())}_${safeName.take(24)}")

    private fun hlsSegmentFile(dir: File, index: Int): File =
        File(dir, "seg_${index.toString().padStart(5, '0')}.bin")

    private fun hasBytes(file: File): Boolean = file.exists() && file.length() > 0L

    private fun writeBytesAtomically(target: File, bytes: ByteArray) {
        val tmp = File(target.parentFile, target.name + ".tmp")
        tmp.writeBytes(bytes)
        if (target.exists()) target.delete()
        if (!tmp.renameTo(target)) {
            tmp.copyTo(target, overwrite = true)
            tmp.delete()
        }
    }

    private fun ensureHlsPartsDir(
        entry: DownloadTaskEntry,
        safeName: String,
        signature: String
    ): File {
        val dir = hlsPartsDir(entry, safeName)
        val manifest = File(dir, "manifest.txt")
        if (dir.exists()) {
            val old = if (manifest.exists()) runCatching { manifest.readText() }.getOrNull() else null
            if (old != signature) dir.deleteRecursively()
        }
        if (!dir.exists()) dir.mkdirs()
        manifest.writeText(signature)
        return dir
    }

    private fun clearHlsParts(entry: DownloadTaskEntry) {
        runCatching { hlsPartsDir(entry, safeFileName(entry.title)).deleteRecursively() }
    }

    private fun musicTrackId(track: Track): String =
        "music_${track.name}_${track.artist}".hashCode().toString().let { "music_$it" }

    private fun looksLikePreviewTask(entry: DownloadTaskEntry): Boolean =
        entry.url.isBlank() ||
            entry.url.contains("preview", ignoreCase = true) ||
            entry.url.contains("itunes", ignoreCase = true) ||
            entry.url.contains("apple", ignoreCase = true)

    /** 已完成且文件还在、不是旧版 30 秒试听，才算真正下载过。 */
    fun isTrackDownloaded(track: Track): Boolean {
        val id = musicTrackId(track)
        return store.downloads.value.any {
            it.id == id && it.format == "MP3" && it.status == "completed" &&
                !it.localPath.isNullOrBlank() && File(it.localPath).exists() &&
                !looksLikePreviewTask(it)
        }
    }

    /**
     * 返回 false 表示这首歌已经在下载队列里或已经下载完成，不再创建重复任务。
     * 旧版本留下的 30 秒试听文件会先清掉，再按完整音源重新下载。
     */
    fun enqueueTrack(track: Track): Boolean {
        val id = musicTrackId(track)
        val existing = store.downloads.value.firstOrNull { it.id == id }
        if (existing != null) {
            val fileExists = !existing.localPath.isNullOrBlank() && File(existing.localPath).exists()
            val looksPreview = looksLikePreviewTask(existing)
            if (existing.status == "completed" && fileExists && !looksPreview) return false
            if (existing.status in listOf("waiting", "downloading", "waiting_wifi", "paused")) return false
            // completed 的旧试听 / 文件丢失 / error 任务：移除后重新下载
            store.removeDownload(existing.id)
            existing.localPath?.let { runCatching { File(it).delete() } }
        }

        val isPreviewOnly = track.preview || (track.source == "itunes" && !track.previewUrl.isNullOrBlank())
        val entry = DownloadTaskEntry(
            id = id,
            title = "${track.name} - ${track.artist}",
            // Apple Music 的 previewUrl 只有 30 秒，不能直接当完整歌曲下载。
            // 试听曲目先留空，startDownload 会跨源重新匹配完整音源。
            url = if (isPreviewOnly) "" else track.previewUrl.orEmpty(),
            format = "MP3",
            category = "music",
            pic = com.yingxiaoji.app.data.catalog.MusicCatalog.trackCoverUrl(track),
            status = "waiting"
        )
        store.upsertDownload(entry)
        startDownload(entry, track)
        return true
    }

    fun enqueueVideo(
        title: String,
        url: String,
        format: String = "MP4",
        category: String = "video",
        pic: String? = null,
        sourceKey: String? = null,
        vodId: String? = null,
        episodeIndex: Int? = null,
        totalEpisodes: Int? = null,
        typeName: String = ""
    ) {
        val id = "vid_${title}_${url}".hashCode().toString().let { "vid_$it" }
        val existing = store.downloads.value.firstOrNull { it.id == id }
        if (existing != null) {
            // 已下完且文件还在：不重复下载；已在队列里也不重复创建任务
            if (existing.status == "completed" && !existing.localPath.isNullOrBlank() && File(existing.localPath).exists()) return
            if (existing.status in listOf("waiting", "downloading", "waiting_wifi")) {
                pumpVideoQueue()
                return
            }
            store.removeDownload(existing.id)
        }
        val entry = DownloadTaskEntry(
            id = id,
            title = title,
            url = url,
            format = format,
            category = category,
            pic = pic,
            sourceKey = sourceKey,
            vodId = vodId,
            episodeIndex = episodeIndex,
            totalEpisodes = totalEpisodes,
            typeName = typeName,
            status = "waiting"
        )
        store.upsertDownload(entry)
        // 不直接开跑，交给剧集队列：同一时间最多 5 集，按集数顺序接着下
        pumpVideoQueue()
    }

    fun pauseOrResume(entry: DownloadTaskEntry) {
        val hasLiveJob = activeJobs.containsKey(entry.id)
        if (entry.status == "downloading" && hasLiveJob) {
            activeJobs.remove(entry.id)?.cancel()
            store.upsertDownload(entry.copy(status = "paused", speed = 0))
            pumpVideoQueue()
        } else if (entry.status in listOf("paused", "waiting", "waiting_wifi", "error", "downloading")) {
            // downloading 但没有真实协程：属于 App 被杀后残留的状态，直接重新排队
            store.upsertDownload(entry.copy(status = "waiting", speed = 0))
            pumpVideoQueue()
        }
    }

    fun cancel(entry: DownloadTaskEntry) {
        activeJobs[entry.id]?.cancel()
        activeJobs.remove(entry.id)
        entry.localPath?.let { runCatching { File(it).delete() } }
        val safeName = safeFileName(entry.title)
        listOf("mp3", "mp4", "ts").forEach { ext ->
            runCatching { File(downloadDir(), "$safeName.$ext.part").delete() }.getOrNull()
        }
        clearHlsParts(entry)
        store.removeDownload(entry.id)
        pumpVideoQueue()
    }

    private fun buildRequest(
        url: String,
        extraHeaders: Map<String, String> = emptyMap(),
        refererOverride: String? = null
    ): Request {
        val origin = runCatching { URI(url).let { "${it.scheme}://${it.host}/" } }.getOrDefault("")
        val builder = Request.Builder()
            .url(url)
            .header(
                "User-Agent",
                "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36"
            )
            .header("Accept", "*/*")
            .header("Accept-Encoding", "identity")
        // 采集站/CDN 普遍校验来源，缺 Referer 会被 403 或直接挂住不回包。
        // HH 影视的 CDN 只认 https://m.hhduc.com/，用片源域名当 Referer 会 403。
        if (!refererOverride.isNullOrBlank()) {
            builder.header("Referer", refererOverride)
            builder.header("Origin", "https://m.hhduc.com")
        } else if (origin.isNotBlank()) {
            builder.header("Referer", origin)
            builder.header("Origin", origin.trimEnd('/'))
        }
        extraHeaders.forEach { (k, v) -> builder.header(k, v) }
        return builder.get().build()
    }

    private fun refererOverrideFor(entry: DownloadTaskEntry): String? =
        if (entry.sourceKey == "hhduc" ||
            entry.url.contains("hhduc", ignoreCase = true) ||
            entry.url.contains("blbtgg", ignoreCase = true)
        ) "https://m.hhduc.com/" else null

    /** 总长度：Content-Range 的 total 优先，其次 Content-Length + 已下载偏移 */
    private fun totalBytesOf(res: okhttp3.Response, startOffset: Long): Long {
        val fromRange = res.header("Content-Range")
            ?.substringAfterLast('/')
            ?.toLongOrNull()
            ?: 0L
        if (fromRange > 0) return fromRange
        val len = res.body?.contentLength() ?: -1L
        return if (len > 0) startOffset + len else 0L
    }

    private data class RangeProbe(val total: Long, val contentType: String)

    /**
     * 用 1 字节的 Range 请求探测源站是否支持分段。
     * 只有明确返回 206 + Content-Range 才认为能多连接；返回 200 的老源站不碰。
     */
    private fun probeRange(url: String, referer: String? = null): RangeProbe? = runCatching {
        downloadClient.newCall(buildRequest(url, mapOf("Range" to "bytes=0-0"), referer)).execute().use { res ->
            val type = res.header("Content-Type").orEmpty()
            if (type.contains("mpegurl", ignoreCase = true) ||
                type.contains("m3u8", ignoreCase = true) ||
                type.contains("text/", ignoreCase = true) ||
                type.contains("json", ignoreCase = true)
            ) {
                return@runCatching RangeProbe(0L, type)
            }
            if (res.code != 206) return@runCatching null
            val total = res.header("Content-Range")
                ?.substringAfterLast('/')
                ?.toLongOrNull()
                ?.takeIf { it > 0L }
                ?: return@runCatching null
            RangeProbe(total, type)
        }
    }.getOrNull()

    /**
     * 单条连接的区间下载；断线后按已落盘长度继续补，不整块重下。
     * 返回 false 代表源站其实不支持 Range，调用方要退回单流下载。
     */
    private suspend fun downloadRangeChunk(
        url: String,
        start: Long,
        end: Long,
        file: File,
        referer: String? = null
    ): Boolean = withContext(Dispatchers.IO) {
        val expected = end - start + 1L
        var attempt = 0
        while (attempt < 3) {
            val existing = if (file.exists()) file.length() else 0L
            if (existing >= expected) return@withContext true
            if (existing > expected) file.delete()
            val from = start + (if (file.exists()) file.length() else 0L)
            try {
                downloadClient.newCall(
                    buildRequest(url, mapOf("Range" to "bytes=$from-$end"), referer)
                ).execute().use { res ->
                    if (res.code != 206) throw IllegalStateException("range_unsupported")
                    val rangeStart = res.header("Content-Range")
                        ?.substringAfter("bytes", "")
                        ?.substringBefore("-")
                        ?.trim()
                        ?.toLongOrNull()
                    if (rangeStart != null && rangeStart != from) {
                        throw IllegalStateException("range_mismatch")
                    }
                    val input = res.body?.byteStream() ?: throw IllegalStateException("empty_body")
                    FileOutputStream(file, true).use { output ->
                        val buf = ByteArray(64 * 1024)
                        while (currentCoroutineContext().isActive) {
                            val read = input.read(buf)
                            if (read == -1) break
                            output.write(buf, 0, read)
                        }
                    }
                }
                if (file.length() >= expected) return@withContext true
                throw IllegalStateException("short_read")
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (e.message == "range_unsupported" || e.message == "range_mismatch") {
                    return@withContext false
                }
                attempt++
                if (attempt >= 3) return@withContext false
                delay(350L * attempt)
            }
        }
        false
    }

    /**
     * 大文件多连接下载：把文件切成若干区间并发拉取，最后按顺序合并。
     * 单条 TCP 在跨境/限速 CDN 上经常只跑几百 KB/s，多连接通常能明显提速。
     */
    private suspend fun downloadParallel(
        entry: DownloadTaskEntry,
        url: String,
        partFile: File,
        total: Long,
        referer: String? = null
    ): Boolean = withContext(Dispatchers.IO) {
        val chunkSize = maxOf(PARALLEL_MIN_CHUNK, total / PARALLEL_MAX_CONNECTIONS)
        val count = ((total + chunkSize - 1) / chunkSize).toInt()
            .coerceIn(2, PARALLEL_MAX_CONNECTIONS)
        val chunks = (0 until count).map { index ->
            val start = index.toLong() * chunkSize
            val end = minOf(total - 1, start + chunkSize - 1)
            val file = File(partFile.parentFile, "${partFile.name}.p$index")
            Triple(start, end, file)
        }
        chunks.forEach { it.third.delete() }
        partFile.delete()
        val startedAt = System.currentTimeMillis()
        try {
            coroutineScope {
                val progress = launch {
                    while (isActive) {
                        delay(500L)
                        val done = chunks.sumOf { it.third.length() }
                        val elapsed = (System.currentTimeMillis() - startedAt).coerceAtLeast(1L)
                        store.upsertDownload(
                            entry.copy(
                                url = url,
                                status = "downloading",
                                finished = done,
                                total = total,
                                unit = "byte",
                                speed = done * 1000L / elapsed
                            )
                        )
                    }
                }
                try {
                    chunks.map { (start, end, file) ->
                        async { downloadRangeChunk(url, start, end, file, referer) }
                    }.awaitAll()
                } finally {
                    progress.cancel()
                }
            }
            if (chunks.any { (start, end, file) -> file.length() != end - start + 1L }) {
                return@withContext false
            }
            FileOutputStream(partFile, false).use { output ->
                chunks.forEach { (_, _, file) ->
                    file.inputStream().use { input -> input.copyTo(output) }
                }
            }
            true
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            false
        } finally {
            chunks.forEach { runCatching { it.third.delete() } }
        }
    }

    private fun resolveUrl(base: String, ref: String): String {
        return runCatching { URI(base).resolve(ref).toString() }.getOrDefault(ref)
    }

    /**
     * 下载音乐与在线播放共用同一套取流链路：
     * 先走 MusicFree 插件音源，再走自带曲目 ID / 跨源匹配 / 插件聚合兜底。
     * 旧逻辑只调 api.fetchMusicUrl，导致插件音源（如自定义音频源）能播却下载不了。
     */
    private suspend fun resolveMusicDownloadUrl(track: Track): String {
        val source = track.source
        val query = "${track.name} ${track.artist}".trim()
        val engine = musicFreeEngine

        // 0. MusicFree 插件音源：直接向插件要播放地址（和在线播放一致）
        if (source.startsWith("mf:", ignoreCase = true) && engine != null) {
            val u = runCatching { engine.getMediaSource(track) }.getOrNull()
            if (!u.isNullOrBlank()) return u
        }

        // 1. 曲目自带 ID 的标准音源
        var resolvedTrack = track
        if (resolvedTrack.id.isBlank() && query.isNotBlank()) {
            val searchSource = if (source.startsWith("mf:", ignoreCase = true) || source.isBlank()) "netease" else source
            resolvedTrack = runCatching { api.searchMusic(query, searchSource, 3) }
                .getOrDefault(emptyList())
                .firstOrNull() ?: track
        }
        if (resolvedTrack.id.isNotBlank() && !resolvedTrack.source.equals("itunes", ignoreCase = true)) {
            val u = runCatching { api.fetchMusicUrl(resolvedTrack, "320", allowPreview = false) }.getOrNull()
                ?: runCatching { api.fetchMusicUrl(resolvedTrack, "128", allowPreview = false) }.getOrNull()
            if (!u.isNullOrBlank()) return u
        }

        // 2. 按歌名 + 歌手跨源匹配完整音源
        if (query.isNotBlank()) {
            val sourcesToTry = listOf(
                track.source.takeIf { it.isNotBlank() && !it.startsWith("mf:", ignoreCase = true) } ?: "netease",
                "netease", "joox", "bilibili"
            ).distinct()
            for (src in sourcesToTry) {
                val candidates = runCatching { api.searchMusic(query, src, 5) }.getOrDefault(emptyList())
                for (cand in candidates) {
                    val merged = track.copy(
                        id = cand.id,
                        source = cand.source,
                        picId = cand.picId.ifBlank { track.picId },
                        lyricId = cand.lyricId.ifBlank { track.lyricId },
                        cover = track.cover ?: cand.cover,
                        previewUrl = cand.previewUrl
                    )
                    val u = runCatching { api.fetchMusicUrl(merged, "320", allowPreview = false) }.getOrNull()
                        ?: runCatching { api.fetchMusicUrl(merged, "128", allowPreview = false) }.getOrNull()
                    if (!u.isNullOrBlank()) return u
                }
            }
        }

        // 3. MusicFree 插件聚合兜底：用歌名歌手搜所有已启用插件
        if (engine != null && query.isNotBlank()) {
            val candidates = runCatching { engine.search(query, 1, 5) }.getOrDefault(emptyList())
            for (cand in candidates) {
                val u = runCatching { engine.getMediaSource(cand) }.getOrNull()
                if (!u.isNullOrBlank()) return u
            }
        }

        // 4. 最后才退回到曲目自带直链（例如搜索接口直接返回的音频地址）
        if (!track.previewUrl.isNullOrBlank() && track.previewUrl.startsWith("http")) return track.previewUrl
        return ""
    }

    private fun startDownload(entry: DownloadTaskEntry, track: Track?) {
        // 仅 WLAN 模式：不在 Wi-Fi 上就先挂起，等网络恢复自动续，不偷偷跑流量
        if (!canDownloadNow()) {
            store.upsertDownload(entry.copy(status = "waiting_wifi", speed = 0))
            return
        }
        activeJobs[entry.id]?.cancel()
        acquireLocks()
        val job = scope.launch(start = CoroutineStart.LAZY) {
            val self = coroutineContext[Job]
            try {
                store.upsertDownload(entry.copy(status = "downloading"))
                var targetUrl = entry.url
                if (targetUrl.isBlank() && track != null) {
                    targetUrl = resolveMusicDownloadUrl(track)
                }
                if (targetUrl.startsWith("hh://")) {
                    targetUrl = api.resolvePlayUrl(targetUrl).orEmpty()
                }
                if (targetUrl.isBlank()) {
                    store.upsertDownload(entry.copy(status = "error"))
                    return@launch
                }

                val safeName = safeFileName(entry.title)
                val isHlsHint = targetUrl.contains(".m3u8", ignoreCase = true)

                if (isHlsHint) {
                    downloadHlsPlaylist(entry, targetUrl, safeName)
                    return@launch
                }

                val ext = if (entry.format == "MP3") "mp3" else "mp4"
                val outFile = File(downloadDir(), "$safeName.$ext")
                val partFile = File(downloadDir(), "$safeName.$ext.part")
                val resumeFrom = if (partFile.exists()) partFile.length() else 0L
                val headers = if (resumeFrom > 0) mapOf("Range" to "bytes=$resumeFrom-") else emptyMap()

                // 没有历史进度的大视频先探一次 Range：支持就开 6 条连接并行拉。
                // 有 .part 的继续走单流续传，避免打断已有进度。
                val refererOverride = refererOverrideFor(entry)
                if (resumeFrom == 0L && entry.format != "MP3") {
                    val probe = probeRange(targetUrl, refererOverride)
                    if (probe != null && probe.total >= PARALLEL_MIN_BYTES) {
                        if (downloadParallel(entry, targetUrl, partFile, probe.total, refererOverride)) {
                            if (outFile.exists()) outFile.delete()
                            if (!partFile.renameTo(outFile)) {
                                partFile.copyTo(outFile, overwrite = true)
                                partFile.delete()
                            }
                            store.upsertDownload(
                                entry.copy(
                                    url = targetUrl,
                                    localPath = outFile.absolutePath,
                                    status = "completed",
                                    finished = probe.total,
                                    total = probe.total,
                                    unit = "byte",
                                    finishedBytes = probe.total,
                                    totalBytes = probe.total,
                                    speed = 0L
                                )
                            )
                            return@launch
                        }
                    }
                }

                downloadClient.newCall(buildRequest(targetUrl, headers, refererOverride)).execute().use { res ->
                    if (!res.isSuccessful) {
                        store.upsertDownload(entry.copy(status = "error"))
                        return@launch
                    }
                    val contentType = res.header("Content-Type").orEmpty()
                    if (contentType.contains("mpegurl", ignoreCase = true) || contentType.contains("m3u8", ignoreCase = true)) {
                        val playlistText = res.body?.string().orEmpty()
                        downloadHlsFromContent(entry, targetUrl, playlistText, safeName)
                        return@launch
                    }

                    // 只有 206 且起点与 .part 长度一致才能续写；源站忽略 Range 返回 200 时只能从头写
                    val rangeStart = res.header("Content-Range")
                        ?.substringAfter("bytes", "")
                        ?.substringBefore("-")
                        ?.trim()
                        ?.toLongOrNull()
                    val append = resumeFrom > 0 &&
                        res.code == 206 &&
                        (rangeStart == null || rangeStart == resumeFrom)
                    val startOffset = if (append) resumeFrom else 0L
                    if (!append) partFile.delete()
                    val totalBytes = totalBytesOf(res, startOffset)
                    val input = res.body?.byteStream() ?: run {
                        store.upsertDownload(entry.copy(status = "error"))
                        return@launch
                    }
                    var downloaded = startOffset
                    var lastEmit = 0L
                    var lastSpeedBytes = startOffset
                    var lastSpeedAt = System.currentTimeMillis()
                    var checkedHeader = !append
                    FileOutputStream(partFile, append).use { output ->
                        val buf = ByteArray(32 * 1024)
                        while (isActive) {
                            val read = input.read(buf)
                            if (read == -1) break
                            if (!checkedHeader) {
                                checkedHeader = true
                                val head = String(buf, 0, minOf(read, 16), Charsets.UTF_8)
                                if (head.startsWith("#EXTM3U")) {
                                    // 伪装成 mp4 的清单：读全后改走 HLS 拼接
                                    val rest = input.readBytes()
                                    val fullText = String(buf, 0, read, Charsets.UTF_8) + String(rest, Charsets.UTF_8)
                                    partFile.delete()
                                    downloadHlsFromContent(entry, targetUrl, fullText, safeName)
                                    return@launch
                                }
                            }
                            output.write(buf, 0, read)
                            downloaded += read
                            val now = System.currentTimeMillis()
                            if (now - lastEmit > 400) {
                                val elapsed = (now - lastSpeedAt).coerceAtLeast(1L)
                                val speed = ((downloaded - lastSpeedBytes) * 1000L / elapsed).coerceAtLeast(0L)
                                lastSpeedBytes = downloaded
                                lastSpeedAt = now
                                lastEmit = now
                                store.upsertDownload(
                                    entry.copy(
                                        url = targetUrl,
                                        status = "downloading",
                                        finished = downloaded,
                                        total = totalBytes,
                                        unit = "byte",
                                        finishedBytes = downloaded,
                                        totalBytes = totalBytes,
                                        speed = speed
                                    )
                                )
                            }
                        }
                        output.flush()
                    }
                    if (!isActive) return@launch
                    if (outFile.exists()) outFile.delete()
                    if (!partFile.renameTo(outFile)) {
                        partFile.copyTo(outFile, overwrite = true)
                        partFile.delete()
                    }
                    val finalBytes = if (totalBytes > 0) totalBytes else downloaded
                    store.upsertDownload(
                        entry.copy(
                            url = targetUrl,
                            localPath = outFile.absolutePath,
                            status = "completed",
                            finished = downloaded,
                            total = finalBytes,
                            unit = "byte",
                            finishedBytes = downloaded,
                            totalBytes = finalBytes
                        )
                    )
                }
            } catch (_: CancellationException) {
                // paused or cancelled
            } catch (_: Exception) {
                store.upsertDownload(entry.copy(status = "error"))
            } finally {
                // 同一任务被重新入队时，旧协程不能把新句柄从 map 里删掉
                if (self == null || activeJobs[entry.id] === self) activeJobs.remove(entry.id)
                if (activeJobs.isEmpty()) DownloadForegroundService.stop(context)
                releaseLocksIfIdle()
                // 腾出并发位后，按集数顺序接上排队的下一集
                pumpVideoQueue()
            }
        }
        activeJobs[entry.id] = job
        // 先把任务登记好并抬到前台，再真正开跑，避免秒传完时前台服务残留
        DownloadForegroundService.start(context, activeJobs.size)
        job.start()
    }

    private suspend fun fetchText(url: String, referer: String? = null): String? = withContext(Dispatchers.IO) {
        runCatching {
            downloadClient.newCall(buildRequest(url, refererOverride = referer)).execute().use { res ->
                if (res.isSuccessful) res.body?.string() else null
            }
        }.getOrNull()
    }

    /** 单个分片：3 次退避重试，仍失败返回 null（跳过该片，避免整集失败） */
    private suspend fun fetchSegmentBytes(url: String, referer: String? = null): ByteArray? = withContext(Dispatchers.IO) {
        repeat(3) { attempt ->
            val bytes = runCatching {
                downloadClient.newCall(buildRequest(url, refererOverride = referer)).execute().use { res ->
                    if (res.isSuccessful) res.body?.bytes() else null
                }
            }.getOrNull()
            if (bytes != null && bytes.isNotEmpty()) return@withContext bytes
            delay(350L * (attempt + 1))
        }
        null
    }

    private fun decryptAes128(data: ByteArray, key: ByteArray, iv: ByteArray): ByteArray? = runCatching {
        val cipher = javax.crypto.Cipher.getInstance("AES/CBC/PKCS5Padding")
        cipher.init(
            javax.crypto.Cipher.DECRYPT_MODE,
            javax.crypto.spec.SecretKeySpec(key, "AES"),
            javax.crypto.spec.IvParameterSpec(iv)
        )
        cipher.doFinal(data)
    }.getOrNull()

    private fun sequenceIv(seq: Long): ByteArray {
        val iv = ByteArray(16)
        for (i in 0 until 8) iv[15 - i] = ((seq ushr (8 * i)) and 0xFF).toByte()
        return iv
    }

    private suspend fun downloadHlsPlaylist(entry: DownloadTaskEntry, m3u8Url: String, safeName: String) {
        val text = fetchText(m3u8Url, refererOverrideFor(entry))
        if (text.isNullOrBlank()) {
            store.upsertDownload(entry.copy(status = "error"))
            return
        }
        downloadHlsFromContent(entry, m3u8Url, text, safeName)
    }

    private suspend fun downloadHlsFromContent(
        entry: DownloadTaskEntry,
        baseUrl: String,
        playlistText: String,
        safeName: String
    ) = withContext(Dispatchers.IO) {
        val mediaReferer = refererOverrideFor(entry)
        val lines = playlistText.lines().map { it.trim() }.filter { it.isNotEmpty() }

        // 主清单：挑码率最高的一路，避免下到 360P
        if (lines.any { it.startsWith("#EXT-X-STREAM-INF", ignoreCase = true) }) {
            var bestBw = -1L
            var bestUri: String? = null
            lines.forEachIndexed { i, line ->
                if (!line.startsWith("#EXT-X-STREAM-INF", ignoreCase = true)) return@forEachIndexed
                val bw = Regex("BANDWIDTH=(\\d+)", RegexOption.IGNORE_CASE)
                    .find(line)?.groupValues?.get(1)?.toLongOrNull() ?: 0L
                val next = lines.drop(i + 1).firstOrNull { !it.startsWith("#") }
                if (next != null && bw >= bestBw) {
                    bestBw = bw
                    bestUri = next
                }
            }
            val sub = bestUri
            if (!sub.isNullOrBlank()) {
                downloadHlsPlaylist(entry, resolveUrl(baseUrl, sub), safeName)
                return@withContext
            }
        }

        val mapUri = lines.firstOrNull { it.startsWith("#EXT-X-MAP:", ignoreCase = true) }
            ?.let { Regex("URI=\"([^\"]+)\"", RegexOption.IGNORE_CASE).find(it)?.groupValues?.get(1) }
            ?.let { resolveUrl(baseUrl, it) }
        val isFmp4 = mapUri != null

        // AES-128：取密钥，后续按序号逐片解密
        val keyLine = lines.firstOrNull { it.startsWith("#EXT-X-KEY:", ignoreCase = true) }
        val keyMethod = keyLine
            ?.let { Regex("METHOD=([A-Za-z0-9-]+)", RegexOption.IGNORE_CASE).find(it)?.groupValues?.get(1) }
        val keyUri = keyLine
            ?.let { Regex("URI=\"([^\"]+)\"", RegexOption.IGNORE_CASE).find(it)?.groupValues?.get(1) }
            ?.let { resolveUrl(baseUrl, it) }
        val declaredIv = keyLine
            ?.let { Regex("IV=0x([0-9A-Fa-f]+)", RegexOption.IGNORE_CASE).find(it)?.groupValues?.get(1) }
            ?.let { hex -> ByteArray(16).also { arr -> hex.chunked(2).take(16).forEachIndexed { i, h -> arr[i] = h.toInt(16).toByte() } } }
        val mediaSeq = lines.firstOrNull { it.startsWith("#EXT-X-MEDIA-SEQUENCE:", ignoreCase = true) }
            ?.substringAfter(':')?.trim()?.toLongOrNull() ?: 0L

        var aesKey: ByteArray? = null
        if (keyMethod != null && keyMethod.equals("AES-128", ignoreCase = true)) {
            aesKey = keyUri?.let { fetchSegmentBytes(it, mediaReferer) }
            if (aesKey == null) {
                store.upsertDownload(entry.copy(status = "error"))
                return@withContext
            }
        }

        val segmentUrls = lines.filter { !it.startsWith("#") }.map { resolveUrl(baseUrl, it) }
        // 按分片 EXTINF 累计整片时长：合并后的本地文件元数据偏短时，播放器用它兜底
        val totalDurationSec = lines
            .filter { it.startsWith("#EXTINF:") }
            .map { Regex("#EXTINF:([0-9.]+)").find(it)?.groupValues?.get(1)?.toDoubleOrNull() ?: 0.0 }
            .sum()
        if (segmentUrls.isEmpty()) {
            store.upsertDownload(entry.copy(status = "error"))
            return@withContext
        }

        val outExt = if (isFmp4) "mp4" else "ts"
        val outFile = File(downloadDir(), "$safeName.$outExt")
        val partFile = File(downloadDir(), "$safeName.$outExt.part")
        val ivHex = declaredIv?.joinToString("") {
            (it.toInt() and 0xFF).toString(16).padStart(2, '0')
        }.orEmpty()
        val signature = buildString {
            append("base=").append(baseUrl).append('\n')
            append("map=").append(mapUri.orEmpty()).append('\n')
            append("keyMethod=").append(keyMethod.orEmpty()).append('\n')
            append("keyUri=").append(keyUri.orEmpty()).append('\n')
            append("iv=").append(ivHex).append('\n')
            append("seq=").append(mediaSeq).append('\n')
            segmentUrls.forEach { append(it).append('\n') }
        }
        val partsDir = ensureHlsPartsDir(entry, safeName, signature)
        val initFile = File(partsDir, "init.bin")

        if (mapUri != null && !hasBytes(initFile)) {
            val initBytes = fetchSegmentBytes(mapUri, mediaReferer)
            if (initBytes == null || initBytes.isEmpty()) {
                store.upsertDownload(entry.copy(status = "error"))
                return@withContext
            }
            writeBytesAtomically(initFile, initBytes)
        }

        val indexed = segmentUrls.indices.toList()
        val totalSegments = indexed.size
        val segmentFiles = indexed.associateWith { hlsSegmentFile(partsDir, it) }
        var finished = indexed.count { hasBytes(segmentFiles.getValue(it)) }
        var lastEmit = 0L
        var runBytes = 0L
        var lastEmittedRunBytes = 0L
        val startedAt = System.currentTimeMillis()

        var downloadedBytes = finished.toLong()
        entry.localPath?.let { _ -> }
        store.upsertDownload(
            entry.copy(
                url = baseUrl,
                status = "downloading",
                finished = finished.toLong(),
                total = totalSegments.toLong(),
                unit = "segment",
                finishedBytes = downloadedBytes,
                totalBytes = 0L,
                speed = 0L
            )
        )

        // 只补缺失分片；已存在的分片直接跳过，暂停/重启后不会从第 1 片重下。
        val pending = indexed.filter { !hasBytes(segmentFiles.getValue(it)) }
        for (batch in pending.chunked(HLS_BATCH)) {
            if (!isActive) return@withContext
            val datas = coroutineScope {
                batch.map { idx ->
                    async {
                        val raw = fetchSegmentBytes(segmentUrls[idx], mediaReferer) ?: return@async null
                        if (aesKey != null) {
                            val iv = declaredIv ?: sequenceIv(mediaSeq + idx)
                            decryptAes128(raw, aesKey, iv)
                        } else raw
                    }
                }.awaitAll()
            }
            datas.forEachIndexed { i, bytes ->
                if (bytes != null && bytes.isNotEmpty()) {
                    writeBytesAtomically(segmentFiles.getValue(batch[i]), bytes)
                    finished += 1
                    runBytes += bytes.size
                }
            }
            downloadedBytes += runBytes - lastEmittedRunBytes
            lastEmittedRunBytes = runBytes
            val estTotal = if (finished > 0 && totalSegments > 0) downloadedBytes * totalSegments / finished else 0L
            val now = System.currentTimeMillis()
            if (now - lastEmit > 300 || finished >= totalSegments) {
                lastEmit = now
                val elapsed = (now - startedAt).coerceAtLeast(1L)
                val speed = if (runBytes > 0) runBytes * 1000L / elapsed else 0L
                store.upsertDownload(
                    entry.copy(
                        url = baseUrl,
                        status = "downloading",
                        finished = finished.toLong(),
                        total = totalSegments.toLong(),
                        unit = "segment",
                        finishedBytes = downloadedBytes,
                        totalBytes = estTotal,
                        speed = speed
                    )
                )
            }
        }
        if (!isActive) return@withContext

        val missing = indexed.count { !hasBytes(segmentFiles.getValue(it)) }
        if (missing > 0) {
            // 缺片说明本次没下完整；保留已下分片，恢复时只补缺的，不重头来。
            store.upsertDownload(
                entry.copy(
                    url = baseUrl,
                    status = "error",
                    finished = (totalSegments - missing).toLong(),
                    total = totalSegments.toLong(),
                    unit = "segment",
                    speed = 0L
                )
            )
            return@withContext
        }

        var totalBytes = 0L
        FileOutputStream(partFile, false).use { output ->
            if (mapUri != null) {
                initFile.inputStream().use { input -> totalBytes += input.copyTo(output) }
            }
            indexed.forEach { idx ->
                segmentFiles.getValue(idx).inputStream().use { input ->
                    totalBytes += input.copyTo(output)
                }
            }
            output.flush()
        }
        if (!isActive) return@withContext
        if (outFile.exists()) outFile.delete()
        if (!partFile.renameTo(outFile)) {
            partFile.copyTo(outFile, overwrite = true)
            partFile.delete()
        }
        store.upsertDownload(
            entry.copy(
                url = baseUrl,
                localPath = outFile.absolutePath,
                format = if (isFmp4) "MP4" else "TS",
                status = "completed",
                finished = totalBytes,
                total = totalBytes,
                unit = "byte",
                finishedBytes = totalBytes,
                totalBytes = totalBytes,
                totalDuration = totalDurationSec.toLong(),
                speed = 0L
            )
        )
        partsDir.deleteRecursively()
    }
}
