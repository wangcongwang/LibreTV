package com.yingxiaoji.app.data.network

import android.net.Uri
import com.google.gson.Gson
import com.google.gson.JsonObject
import com.yingxiaoji.app.BuildConfig
import com.google.gson.JsonParser
import com.yingxiaoji.app.data.model.*
import com.yingxiaoji.app.data.store.AppConstants
import com.yingxiaoji.app.data.store.AppStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.BufferedReader
import java.io.File
import java.io.InputStreamReader
import java.net.URI
import java.net.URLDecoder
import java.net.URLEncoder
import java.util.Calendar
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import java.util.concurrent.locks.ReentrantLock

class ApiClient(private val store: AppStore) {
    private val gson = Gson()
    private val jsonMediaType = "application/json; charset=utf-8".toMediaType()
    private val cookieStore = ConcurrentHashMap<String, MutableList<Cookie>>()

    val okHttp: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(25, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .cookieJar(object : CookieJar {
            override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
                val host = url.host
                val list = cookieStore.getOrPut(host) { mutableListOf() }
                cookies.forEach { c ->
                    list.removeAll { it.name == c.name }
                    list.add(c)
                }
            }

            override fun loadForRequest(url: HttpUrl): List<Cookie> {
                val now = System.currentTimeMillis()
                return cookieStore[url.host]?.filter { it.expiresAt > now } ?: emptyList()
            }
        })
        .addInterceptor { chain ->
            val request = chain.request()
            val builder = request.newBuilder()
                .header("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/122.0.0.0 Safari/537.36")
            if (request.url.host.endsWith("doubanio.com")) {
                builder.header("Referer", "https://movie.douban.com/")
            }
            chain.proceed(builder.build())
        }
        .build()

    /** Apple 目录接口短超时，网络不可达时快速跳过，不拖慢其它音源搜索。 */
    private val appleHttp: OkHttpClient by lazy {
        okHttp.newBuilder().connectTimeout(4, TimeUnit.SECONDS).readTimeout(6, TimeUnit.SECONDS).build()
    }

    private val directApi: DirectApi by lazy { DirectApi(store, okHttp) }

    val isDirectMode: Boolean
        get() = store.settings.value.serverUrl == AppConstants.DIRECT_SITE_URL

    fun baseUrl(): String = store.settings.value.serverUrl.trimEnd('/')

    fun resolveImageUrl(raw: String?): String? {
        if (raw.isNullOrBlank()) return null
        if (raw.startsWith("data:")) return raw
        if (raw.startsWith("//")) return "https:$raw"
        if (isDirectMode) {
            // 直连模式没有图片代理接口，相对地址只能原样交给 Coil；
            // 豆瓣等防盗链站点由 CoverCache 按域名补 Referer。
            return raw
        }
        if (raw.startsWith("/")) return "${baseUrl()}$raw"
        val mode = store.settings.value.imageProxyMode
        return if (mode == "proxy" && !raw.contains("/api/proxy")) {
            "${baseUrl()}/api/proxy?url=${enc(raw)}"
        } else {
            raw
        }
    }

    private fun enc(v: String): String = URLEncoder.encode(v, "UTF-8")

    /** 直连模式兼容旧版 /api/cover 封面地址：按参数换成公开图床的真实地址。 */
    suspend fun resolveCoverUrl(raw: String?): String? {
        if (raw.isNullOrBlank()) return null
        if (!isDirectMode || !raw.startsWith("/api/cover")) return resolveImageUrl(raw)
        val query = runCatching {
            URI(raw).rawQuery.orEmpty().split("&").mapNotNull { part ->
                val index = part.indexOf('=')
                if (index <= 0) null else {
                    URLDecoder.decode(part.substring(0, index), "UTF-8") to
                        URLDecoder.decode(part.substring(index + 1), "UTF-8")
                }
            }.toMap()
        }.getOrDefault(emptyMap())
        val source = query["source"].orEmpty().ifBlank { "netease" }
        val picId = query["id"].orEmpty().ifBlank { query["sid"].orEmpty() }
        if (picId.isNotBlank()) {
            val track = Track(id = picId, name = query["name"].orEmpty(), artist = query["artist"].orEmpty(), picId = picId, source = source)
            fetchMusicPic(track, 500)?.let { return it }
        }
        val name = query["name"].orEmpty()
        if (name.isNotBlank()) {
            val candidates = runCatching { searchMusic(name, "netease", 3) }.getOrDefault(emptyList())
            val artist = query["artist"].orEmpty()
            val best = candidates.firstOrNull { artist.isBlank() || it.artist.contains(artist) } ?: candidates.firstOrNull()
            if (best != null) fetchMusicPic(best, 500)?.let { return it }
        }
        return null
    }

    suspend fun ensureAuth(): Boolean = withContext(Dispatchers.IO) {
        if (isDirectMode) {
            store.ensureDirectDefaults()
            return@withContext true
        }
        runCatching {
            val status = getStatus()
            if (status.defaultSources.isNotEmpty() && store.envSources.value.isEmpty()) {
                store.setEnvSources(status.defaultSources)
            }
            if (status.defaultLiveSources.isNotEmpty()) {
                store.setLiveSources(status.defaultLiveSources)
            }
            if (status.passwordRequired && !status.verified) {
                login(AppConstants.CLOUD_PASSWORD)
                val after = getStatus()
                if (after.defaultSources.isNotEmpty()) store.setEnvSources(after.defaultSources)
                if (after.defaultLiveSources.isNotEmpty()) store.setLiveSources(after.defaultLiveSources)
            }
            true
        }.getOrDefault(false)
    }

    suspend fun getStatus(): AuthStatusResponse = withContext(Dispatchers.IO) {
        if (isDirectMode) {
            store.ensureDirectDefaults()
            return@withContext AuthStatusResponse(
                passwordRequired = false,
                verified = true,
                version = BuildConfig.VERSION_NAME,
                defaultSources = store.envSources.value.ifEmpty { com.yingxiaoji.app.data.store.DirectDefaults.sources },
                defaultLiveSources = store.liveSources.value.ifEmpty { com.yingxiaoji.app.data.store.DirectDefaults.liveSources }
            )
        }
        val req = Request.Builder().url("${baseUrl()}/api/status").get().build()
        okHttp.newCall(req).execute().use { res ->
            val body = res.body?.string() ?: "{}"
            gson.fromJson(body, AuthStatusResponse::class.java)
        }
    }

    suspend fun login(password: String): Boolean = withContext(Dispatchers.IO) {
        if (isDirectMode) return@withContext true
        val payload = gson.toJson(mapOf("password" to password))
        val req = Request.Builder()
            .url("${baseUrl()}/api/auth")
            .post(payload.toRequestBody(jsonMediaType))
            .build()
        okHttp.newCall(req).execute().use { res -> res.isSuccessful }
    }

    suspend fun probeSite(url: String): Boolean = withContext(Dispatchers.IO) {
        if (isDirectMode) return@withContext true
        runCatching {
            val clean = url.trimEnd('/')
            val client = okHttp.newBuilder().connectTimeout(6, TimeUnit.SECONDS).readTimeout(6, TimeUnit.SECONDS).build()
            val req = Request.Builder().url("$clean/api/status").get().build()
            client.newCall(req).execute().use { it.code in 200..499 }
        }.getOrDefault(false)
    }

    suspend fun fetchDouban(
        type: String,
        tag: String,
        pageStart: Int = 0,
        pageSize: Int = 24,
        country: String = "",
        yearRange: String = "",
        genre: String = "",
        sort: String = "T",
        strictFilters: Boolean = false
    ): List<DoubanItem> = withContext(Dispatchers.IO) {
        if (isDirectMode) {
            return@withContext directApi.fetchDouban(
                type, tag, pageStart, pageSize, country, yearRange, genre, sort, strictFilters
            )
        }
        val sb = StringBuilder("${baseUrl()}/api/douban?type=${enc(type)}&tag=${enc(tag)}&pageStart=$pageStart&pageSize=$pageSize")
        if (country.isNotEmpty()) sb.append("&country=${enc(country)}")
        if (yearRange.isNotEmpty()) sb.append("&yearRange=${enc(yearRange)}")
        if (genre.isNotEmpty()) sb.append("&genre=${enc(genre)}")
        if (sort != "T") sb.append("&sort=${enc(sort)}")
        executeGetJson<DoubanResponse>(sb.toString()).items
    }

    suspend fun fetchShortDrama(
        sources: List<SourceConfig>,
        tag: String,
        page: Int = 1,
        filterAdult: Boolean = true
    ): List<DoubanItem> = withContext(Dispatchers.IO) {
        if (isDirectMode) {
            return@withContext directApi.fetchShortDrama(sources, tag, page, filterAdult)
        }
        val body = gson.toJson(
            mapOf(
                "sources" to sources,
                "tag" to tag,
                "page" to page,
                "filterAdult" to filterAdult
            )
        )
        executePostJson<DoubanResponse>("${baseUrl()}/api/short-drama", body).items
    }

    suspend fun fetchShortDramaProgressive(
        sources: List<SourceConfig>,
        tag: String,
        page: Int = 1,
        filterAdult: Boolean = true,
        timeoutMs: Long = 3_000L,
        onBatch: suspend (List<DoubanItem>) -> Unit
    ): List<DoubanItem> {
        if (isDirectMode) {
            return directApi.fetchShortDramaProgressive(sources, tag, page, filterAdult, timeoutMs, onBatch)
        }
        val list = fetchShortDrama(sources, tag, page, filterAdult)
        onBatch(list)
        return list
    }

    suspend fun fetchBangumiCalendar(): BangumiCalendarResponse = withContext(Dispatchers.IO) {
        if (isDirectMode) return@withContext directApi.fetchBangumi()
        executeGetJson("${baseUrl()}/api/bangumi/calendar")
    }

    suspend fun fetchHotList(id: String): List<DoubanItem> = withContext(Dispatchers.IO) {
        if (isDirectMode) return@withContext directApi.fetchHotList(id)
        executeGetJson<DoubanResponse>("${baseUrl()}/api/hot-list?id=${enc(id)}").items
    }

    suspend fun fetchSuggest(q: String): List<SuggestItem> = withContext(Dispatchers.IO) {
        if (isDirectMode) return@withContext directApi.fetchSuggest(q)
        val req = Request.Builder().url("${baseUrl()}/api/suggest?q=${enc(q)}").get().build()
        okHttp.newCall(req).execute().use { res ->
            if (!res.isSuccessful) return@withContext emptyList()
            val body = res.body?.string() ?: return@withContext emptyList()
            val obj = JsonParser.parseString(body).asJsonObject
            val arr = obj.getAsJsonArray("suggestions") ?: return@withContext emptyList()
            arr.mapNotNull { el ->
                runCatching { gson.fromJson(el, SuggestItem::class.java) }.getOrNull()
            }
        }
    }

    suspend fun searchStream(
        wd: String,
        sources: List<SourceConfig>,
        filterAdult: Boolean,
        onOutcome: (SourceSearchOutcome) -> Unit
    ): List<SearchResultItem> = withContext(Dispatchers.IO) {
        if (isDirectMode) {
            return@withContext directApi.search(wd, sources, filterAdult, onOutcome)
        }
        val payload = gson.toJson(
            mapOf(
                "wd" to wd,
                "sources" to sources,
                "filterAdult" to filterAdult
            )
        )
        val req = Request.Builder()
            .url("${baseUrl()}/api/search?stream=1")
            .post(payload.toRequestBody(jsonMediaType))
            .build()

        val allItems = mutableListOf<SearchResultItem>()
        okHttp.newCall(req).execute().use { res ->
            if (res.code == 401) {
                login(AppConstants.CLOUD_PASSWORD)
                return@use
            }
            val stream = res.body?.byteStream() ?: return@withContext emptyList()
            BufferedReader(InputStreamReader(stream, Charsets.UTF_8)).use { reader ->
                while (true) {
                    val line = reader.readLine() ?: break
                    val trimmed = line.trim()
                    if (trimmed.isEmpty()) continue
                    runCatching {
                        val obj = JsonParser.parseString(trimmed).asJsonObject
                        val type = obj.get("type")?.asString
                        if (type == "source") {
                            val outcome = gson.fromJson(obj, SourceSearchOutcome::class.java)
                            allItems.addAll(outcome.list)
                            onOutcome(outcome)
                        } else if (type == "done") {
                            val doneList = obj.getAsJsonArray("list")?.map {
                                gson.fromJson(it, SearchResultItem::class.java)
                            }
                            if (doneList != null && doneList.isNotEmpty()) {
                                allItems.clear()
                                allItems.addAll(doneList)
                            }
                        }
                    }
                }
            }
        }
        allItems
    }

    suspend fun fetchDetail(vodId: String, source: SourceConfig): VideoDetail = withContext(Dispatchers.IO) {
        if (isDirectMode) {
            return@withContext directApi.fetchDetail(vodId, source)
        }
        val srcJson = gson.toJson(source)
        executeGetJson("${baseUrl()}/api/detail?id=${enc(vodId)}&source=${enc(srcJson)}")
    }

    /** HH影视的 hh://vodId/nid 需要先换取带时效签名的真实播放地址。 */
    suspend fun resolvePlayUrl(url: String): String? {
        // 本地下载文件在任务里存的是绝对路径；裸路径交给 ExoPlayer 会被当成无 scheme 的 URL。
        if (url.startsWith("/") && File(url).exists()) return Uri.fromFile(File(url)).toString()
        if (isDirectMode) return directApi.resolvePlayableUrl(url)
        if (url.startsWith("hh://")) return directApi.resolveHhPlayUrl(url)
        return url
    }

    suspend fun testSource(url: String): Pair<Boolean, Int> = withContext(Dispatchers.IO) {
        if (isDirectMode) return@withContext directApi.testSource(url)
        val payload = gson.toJson(mapOf("url" to url))
        val req = Request.Builder()
            .url("${baseUrl()}/api/source/test")
            .post(payload.toRequestBody(jsonMediaType))
            .build()
        okHttp.newCall(req).execute().use { res ->
            val body = res.body?.string() ?: "{}"
            val obj = JsonParser.parseString(body).asJsonObject
            val ok = obj.get("ok")?.asBoolean ?: false
            val ms = obj.get("ms")?.asInt ?: 0
            ok to ms
        }
    }

    private val tvboxSyncGate = ReentrantLock()

    /** 本地自然日相同才跳过：每天第一次进入 App（含从后台回到前台）后台刷新一次。 */
    private fun isSameLocalDay(a: Long, b: Long): Boolean {
        if (a <= 0L) return false
        val ca = Calendar.getInstance().apply { timeInMillis = a }
        val cb = Calendar.getInstance().apply { timeInMillis = b }
        return ca.get(Calendar.YEAR) == cb.get(Calendar.YEAR) &&
            ca.get(Calendar.DAY_OF_YEAR) == cb.get(Calendar.DAY_OF_YEAR)
    }

    /** 同步 TVBox 多仓/单仓订阅里的 AppleCMS 点播源和直播源。 */
    suspend fun syncTvBoxSubscriptions(force: Boolean = false): Pair<Int, Int> = withContext(Dispatchers.IO) {
        val subs = store.vodSubscriptions.value
        if (subs.isEmpty()) return@withContext 0 to 0
        val now = System.currentTimeMillis()
        if (!force && isSameLocalDay(store.lastTvboxSyncAt(), now)) {
            return@withContext 0 to 0
        }
        // 启动/回到前台可能同时触发，避免重复请求上游
        if (force) tvboxSyncGate.lock() else if (!tvboxSyncGate.tryLock()) return@withContext 0 to 0
        try {
            val (vodSources, _) = directApi.syncTvBoxSubscriptions(subs)
            store.mergeSyncedVodSources(vodSources)
            // 没解析出任何源时不写同步时间，下次进入会自动重试
            if (vodSources.isNotEmpty()) store.markTvboxSynced()
            vodSources.size to 0
        } finally {
            tvboxSyncGate.unlock()
        }
    }

    // —— Music APIs (直连 GD Studio 音乐台可用音源：netease / joox / bilibili，并保留自建后端兜底) ——
    private val gdMusicBase = "https://music-api.gdstudio.xyz/api.php"
    private val MIN_FULL_AUDIO_BYTES = 320_000L
    private val neteaseEnhancedHosts = listOf(
        "https://api.2leo.top",
        "https://api.neteasemusic.davidblackcn.online"
    )
    private val musicUrlCache = ConcurrentHashMap<String, String>()
    private val musicMatchCache = ConcurrentHashMap<String, String>()
    private val musicPicCache = ConcurrentHashMap<String, String>()
    private val musicLyricCache = ConcurrentHashMap<String, String>()
    private data class NeteaseArtistMatch(val id: String, val names: List<String>)
    private val artistMatchCache = ConcurrentHashMap<String, NeteaseArtistMatch>()
    private val artistSongsCache = ConcurrentHashMap<String, List<Track>>()

    private fun artistMatchKey(value: String): String =
        value.lowercase().replace(Regex("[\\s\\-–—_·•，。、【】（）()《》&/,、]+"), "").trim()

    private suspend fun findNeteaseArtist(name: String): NeteaseArtistMatch? {
        val key = artistMatchKey(name)
        if (key.isEmpty()) return null
        artistMatchCache[key]?.let { return it }
        val target = key
        for (host in neteaseEnhancedHosts) {
            val match = runCatching {
                val url = "$host/cloudsearch?keywords=${enc(name)}&limit=5&type=100"
                val req = Request.Builder().url(url).header("User-Agent", "Mozilla/5.0").get().build()
                okHttp.newCall(req).execute().use { res ->
                    if (!res.isSuccessful) return@use null
                    val root = JsonParser.parseString(res.body?.string().orEmpty()).asJsonObject
                    val artists = root.getAsJsonObject("result")?.getAsJsonArray("artists") ?: return@use null
                    var best: NeteaseArtistMatch? = null
                    var bestScore = -1
                    for (el in artists) {
                        val o = runCatching { el.asJsonObject }.getOrNull() ?: continue
                        val id = o.get("id")?.asString.orEmpty()
                        val aname = o.get("name")?.asString.orEmpty()
                        if (id.isEmpty() || aname.isEmpty()) continue
                        val cn = artistMatchKey(aname)
                        var score = when {
                            cn == target -> 100
                            cn.contains(target) || target.contains(cn) -> 65
                            else -> 0
                        }
                        val names = ArrayList<String>()
                        names.add(aname)
                        val aliasArr = o.getAsJsonArray("alias")
                        if (aliasArr != null) {
                            for (al in aliasArr) {
                                val rawAlias = al.asString.orEmpty()
                                if (rawAlias.isNotBlank()) names.add(rawAlias)
                                val alias = artistMatchKey(rawAlias)
                                if (alias.isNotEmpty() && (alias == target || target.contains(alias) || alias.contains(target))) {
                                    score = maxOf(score, 85)
                                }
                            }
                        }
                        if (score <= 0) continue
                        val musicSize = o.get("musicSize")?.takeIf { it.isJsonPrimitive }?.asInt ?: 0
                        score += minOf(20, musicSize / 50)
                        if (score > bestScore) {
                            bestScore = score
                            best = NeteaseArtistMatch(id, names)
                        }
                    }
                    best
                }
            }.getOrNull()
            if (match != null && match.id.isNotBlank()) {
                artistMatchCache[key] = match
                return match
            }
        }
        return null
    }

    private fun songArtistAccepted(so: JsonObject, acceptedKeys: Set<String>): Boolean {
        val ar = so.getAsJsonArray("ar") ?: return false
        for (el in ar) {
            val an = runCatching { el.asJsonObject.get("name")?.asString.orEmpty() }.getOrDefault("")
            if (an.isNotEmpty() && acceptedKeys.contains(artistMatchKey(an))) return true
        }
        return false
    }

    private suspend fun fetchArtistSongsPage(
        host: String,
        artistId: String,
        offset: Int,
        acceptedKeys: Set<String>
    ): Pair<List<Track>, Int> {
        return runCatching {
            val url = "$host/artist/songs?id=${enc(artistId)}&limit=50&offset=$offset&_t=${System.currentTimeMillis()}$offset"
            val req = Request.Builder().url(url).header("User-Agent", "Mozilla/5.0").get().build()
            okHttp.newCall(req).execute().use { res ->
                if (!res.isSuccessful) return@use emptyList<Track>() to 0
                val root = JsonParser.parseString(res.body?.string().orEmpty()).asJsonObject
                val total = root.get("total")?.takeIf { it.isJsonPrimitive }?.asInt ?: 0
                val songs = root.getAsJsonArray("songs") ?: return@use emptyList<Track>() to total
                val parsed = songs.mapNotNull { el ->
                    runCatching {
                        val o = el.asJsonObject
                        val id = o.get("id")?.asString.orEmpty()
                        val title = o.get("name")?.asString.orEmpty()
                        if (id.isEmpty() || title.isEmpty()) return@runCatching null
                        // 镜像偶发分页串数据：只保留曲目歌手确实包含目标歌手的条目
                        if (!songArtistAccepted(o, acceptedKeys)) return@runCatching null
                        val artists = o.getAsJsonArray("ar")?.mapNotNull { a ->
                            a.asJsonObject.get("name")?.asString
                        }.orEmpty().joinToString(" / ")
                        val al = o.getAsJsonObject("al")
                        val album = al?.get("name")?.asString.orEmpty()
                        val pic = al?.get("picUrl")?.asString.orEmpty().replaceFirst("http://", "https://")
                        val dt = o.get("dt")?.takeIf { it.isJsonPrimitive }?.asLong ?: 0L
                        Track(
                            id = id,
                            name = title,
                            artist = artists,
                            album = album,
                            lyricId = id,
                            source = "netease",
                            duration = if (dt > 0) (dt / 1000).toInt() else null,
                            cover = pic.takeIf { it.startsWith("http") }
                        )
                    }.getOrNull()
                }
                parsed to total
            }
        }.getOrDefault(emptyList<Track>() to 0)
    }

    private suspend fun fetchArtistSongsRemote(name: String): List<Track> {
        val match = findNeteaseArtist(name) ?: return emptyList()
        val acceptedKeys = HashSet<String>()
        acceptedKeys.add(artistMatchKey(name))
        for (n in match.names) {
            val k = artistMatchKey(n)
            if (k.isNotEmpty()) acceptedKeys.add(k)
        }
        for (host in neteaseEnhancedHosts) {
            val (firstPage, total) = fetchArtistSongsPage(host, match.id, 0, acceptedKeys)
            if (firstPage.isEmpty()) continue
            val pageCount = when {
                total > 0 -> minOf(12, (minOf(total, 600) + 49) / 50)
                firstPage.size < 50 -> 1
                else -> 12
            }
            val restPages = coroutineScope {
                (1 until pageCount).map { page ->
                    async { fetchArtistSongsPage(host, match.id, page * 50, acceptedKeys).first }
                }.awaitAll()
            }
            val seen = HashSet<String>()
            val out = ArrayList<Track>()
            val allPages = ArrayList<List<Track>>()
            allPages.add(firstPage)
            allPages.addAll(restPages)
            for (page in allPages) {
                for (t in page) {
                    if (t.id.isNotEmpty() && seen.add(t.id)) {
                        out.add(t)
                        if (out.size >= 600) break
                    }
                }
                if (out.size >= 600) break
            }
            if (out.isNotEmpty()) return out
        }
        return emptyList()
    }

    private fun mergeArtistTracks(local: List<Track>, remote: List<Track>): List<Track> {
        if (remote.isEmpty()) return local
        val out = ArrayList<Track>()
        val seenIds = HashSet<String>()
        val seenNames = HashSet<String>()
        for (t in remote) {
            val nk = artistMatchKey(t.name)
            if (t.id.isNotEmpty() && !seenIds.add(t.id)) continue
            if (nk.isNotEmpty() && !seenNames.add(nk)) continue
            out.add(t)
        }
        for (t in local) {
            val nk = artistMatchKey(t.name)
            if (nk.isNotEmpty() && seenNames.contains(nk)) continue
            if (t.id.isNotEmpty() && seenIds.contains(t.id)) continue
            if (nk.isNotEmpty()) seenNames.add(nk)
            if (t.id.isNotEmpty()) seenIds.add(t.id)
            out.add(t)
        }
        return out
    }

    /** 歌手页扩容：联网拉取该歌手尽可能全的歌曲（最多 600 首）并与本地曲库合并缓存。 */
    suspend fun expandArtistPlaylist(playlist: MusicPlaylist): MusicPlaylist {
        if (!playlist.id.startsWith("artist-")) return playlist
        val key = artistMatchKey(playlist.name)
        val cached = artistSongsCache[key]
        val merged = if (cached != null) cached else {
            val remote = runCatching { fetchArtistSongsRemote(playlist.name) }.getOrDefault(emptyList())
            if (remote.isEmpty()) return playlist
            val m = mergeArtistTracks(playlist.tracks, remote)
            artistSongsCache[key] = m
            m
        }
        val albums = merged.map { it.album }.filter { it.isNotBlank() }.distinct().size
        return playlist.copy(
            desc = "歌手 · 共 ${merged.size} 首歌曲 / ${albums} 张专辑",
            plays = "${merged.size} 首",
            tracks = merged
        )
    }

    fun artistCachedTracks(name: String): List<Track>? = artistSongsCache[artistMatchKey(name)]

    fun artistCachedCount(name: String): Int = artistSongsCache[artistMatchKey(name)]?.size ?: 0

    suspend fun searchMusic(name: String, source: String = "netease", count: Int = 24): List<Track> =
        withContext(Dispatchers.IO) {
            val cleanSource = source.ifBlank { "netease" }
            val gdTracks = runCatching {
                val url = "$gdMusicBase?types=search&source=${enc(cleanSource)}&name=${enc(name)}&count=${count.coerceIn(1, 50)}&pages=1"
                val req = Request.Builder()
                    .url(url)
                    .header("User-Agent", "Mozilla/5.0")
                    .header("Referer", "https://music.gdstudio.xyz/")
                    .get()
                    .build()
                okHttp.newCall(req).execute().use { res ->
                    if (!res.isSuccessful) return@use emptyList()
                    val body = res.body?.string()?.trim().orEmpty()
                    if (body.isBlank() || !body.startsWith("[")) return@use emptyList()
                    val arr = JsonParser.parseString(body).asJsonArray
                    arr.mapNotNull { el ->
                        runCatching {
                            val o = el.asJsonObject
                            val id = o.get("id")?.let { if (it.isJsonPrimitive) it.asString else "" }.orEmpty()
                            val title = o.get("name")?.asString.orEmpty()
                            if (title.isBlank() || id.isBlank()) return@runCatching null
                            val artistEl = o.get("artist")
                            val artist = when {
                                artistEl == null || artistEl.isJsonNull -> ""
                                artistEl.isJsonArray -> artistEl.asJsonArray.mapNotNull { a ->
                                    if (a.isJsonPrimitive) a.asString else null
                                }.joinToString(" / ")
                                artistEl.isJsonPrimitive -> artistEl.asString
                                else -> ""
                            }
                            val album = o.get("album")?.takeIf { it.isJsonPrimitive }?.asString.orEmpty()
                            val picId = o.get("pic_id")?.takeIf { it.isJsonPrimitive }?.asString.orEmpty()
                            val lyricId = o.get("lyric_id")?.takeIf { it.isJsonPrimitive }?.asString.orEmpty()
                            val src = o.get("source")?.takeIf { it.isJsonPrimitive }?.asString?.ifBlank { cleanSource } ?: cleanSource
                            Track(
                                id = id,
                                name = title,
                                artist = artist,
                                album = album,
                                picId = picId,
                                lyricId = lyricId.ifBlank { id },
                                source = src
                            )
                        }.getOrNull()
                    }
                }
            }.getOrDefault(emptyList())
            if (gdTracks.isNotEmpty()) return@withContext gdTracks

            // GD 搜索被限流时，网易增强接口还能返回歌曲。
            if (cleanSource == "netease") {
                val enhanced = runCatching { searchNeteaseEnhanced(name, count) }.getOrDefault(emptyList())
                if (enhanced.isNotEmpty()) return@withContext enhanced
            }

            // 兜底：自建后端代理（直连模式下不再请求任何自建服务）
            if (isDirectMode) return@withContext emptyList()
            runCatching {
                val url = "${baseUrl()}/api/music?type=search&source=${enc(cleanSource)}&name=${enc(name)}&count=$count"
                val req = Request.Builder().url(url).get().build()
                okHttp.newCall(req).execute().use { res ->
                    val body = res.body?.string() ?: return@use emptyList()
                    val obj = JsonParser.parseString(body).asJsonObject
                    if (obj.get("ok")?.asBoolean != true) return@use emptyList()
                    val arr = obj.getAsJsonArray("list") ?: return@use emptyList()
                    arr.mapNotNull { runCatching { gson.fromJson(it, Track::class.java) }.getOrNull() }
                }
            }.getOrDefault(emptyList())
        }

    /** Go Music API：聚合网易、QQ、酷狗、酷我、咪咕、千千、汽水等平台的搜索与取流。 */
    suspend fun searchGoMusic(name: String, count: Int = 25): List<Track> = withContext(Dispatchers.IO) {
        if (isDirectMode) return@withContext emptyList()
        runCatching {
            val url = "${baseUrl().trimEnd('/')}/goapi/api/v1/music/search?q=${enc(name)}&type=song&limit=${count.coerceIn(1, 50)}"
            val req = Request.Builder().url(url).header("User-Agent", "Mozilla/5.0").get().build()
            okHttp.newCall(req).execute().use { res ->
                if (!res.isSuccessful) return@use emptyList()
                val root = JsonParser.parseString(res.body?.string().orEmpty()).asJsonObject
                val songs = root.getAsJsonObject("data")?.getAsJsonArray("songs") ?: return@use emptyList()
                songs.mapNotNull { el ->
                    runCatching {
                        val o = el.asJsonObject
                        val id = o.get("id")?.asString.orEmpty()
                        val title = o.get("name")?.asString.orEmpty()
                        if (id.isBlank() || title.isBlank()) return@runCatching null
                        val src = o.get("source")?.asString.orEmpty().ifBlank { "netease" }
                        Track(
                            id = id,
                            name = title,
                            artist = o.get("artist")?.asString.orEmpty(),
                            album = o.get("album")?.asString.orEmpty(),
                            source = "go:$src",
                            duration = o.get("duration")?.asInt,
                            cover = o.get("cover")?.asString?.takeIf { it.startsWith("http") }
                        )
                    }.getOrNull()
                }
            }
        }.getOrDefault(emptyList())
    }

    private suspend fun fetchGoMusicUrl(id: String, source: String, br: String): String? {
        val quality = when (br) { "999", "740" -> "lossless"; "320", "192" -> "high"; else -> "standard" }
        val url = "${baseUrl().trimEnd('/')}/goapi/api/v1/music/url?id=${enc(id)}&source=${enc(source)}&quality=$quality"
        return runCatching {
            val req = Request.Builder().url(url).header("User-Agent", "Mozilla/5.0").get().build()
            okHttp.newCall(req).execute().use { res ->
                if (!res.isSuccessful) return@use null
                val root = JsonParser.parseString(res.body?.string().orEmpty()).asJsonObject
                root.getAsJsonObject("data")?.get("url")?.takeIf { it.isJsonPrimitive && !it.isJsonNull }?.asString
            }
        }.getOrNull()?.takeIf { it.startsWith("http") }
    }

    /** 网易云音乐 API Enhanced：完整曲库搜索 + 封面 + 歌词 + 播放地址。 */
    suspend fun searchNeteaseEnhanced(name: String, count: Int = 25): List<Track> = withContext(Dispatchers.IO) {
        for (host in neteaseEnhancedHosts) {
            val result = runCatching {
                val url = "$host/search?keywords=${enc(name)}&limit=${count.coerceIn(1, 50)}&type=1"
                val req = Request.Builder().url(url).header("User-Agent", "Mozilla/5.0").get().build()
                okHttp.newCall(req).execute().use { res ->
                    if (!res.isSuccessful) return@use emptyList()
                    val root = JsonParser.parseString(res.body?.string().orEmpty()).asJsonObject
                    val songs = root.getAsJsonObject("result")?.getAsJsonArray("songs") ?: return@use emptyList()
                    val base = songs.mapNotNull { el ->
                        runCatching {
                            val o = el.asJsonObject
                            val id = o.get("id")?.asLong ?: return@runCatching null
                            val title = o.get("name")?.asString.orEmpty()
                            if (title.isBlank()) return@runCatching null
                            val artists = o.getAsJsonArray("artists")?.mapNotNull { a ->
                                a.asJsonObject.get("name")?.asString
                            }.orEmpty().joinToString(" / ")
                            val albumObj = o.getAsJsonObject("album")
                            Track(
                                id = id.toString(),
                                name = title,
                                artist = artists,
                                album = albumObj?.get("name")?.asString.orEmpty(),
                                source = "netease-enhanced",
                                duration = o.get("duration")?.asLong?.let { (it / 1000).toInt() },
                                picId = albumObj?.get("picId")?.asLong?.toString().orEmpty()
                            )
                        }.getOrNull()
                    }
                    if (base.isEmpty()) return@use emptyList()
                    // 搜索接口只给 picId，批量取详情换真实封面
                    val ids = base.map { it.id }.take(30).joinToString(",")
                    val coverById = runCatching {
                        val detailUrl = "$host/song/detail?ids=$ids"
                        val detailReq = Request.Builder().url(detailUrl).header("User-Agent", "Mozilla/5.0").get().build()
                        okHttp.newCall(detailReq).execute().use { dres ->
                            if (!dres.isSuccessful) return@use emptyMap<String, String>()
                            val arr = JsonParser.parseString(dres.body?.string().orEmpty()).asJsonObject
                                .getAsJsonArray("songs") ?: return@use emptyMap()
                            arr.mapNotNull { item ->
                                val so = item.asJsonObject
                                val sid = so.get("id")?.asLong?.toString() ?: return@mapNotNull null
                                val pic = so.getAsJsonObject("al")?.get("picUrl")?.asString.orEmpty()
                                if (pic.isBlank()) null else sid to pic
                            }.toMap()
                        }
                    }.getOrDefault(emptyMap())
                    base.map { if (coverById.containsKey(it.id)) it.copy(cover = coverById[it.id]) else it }
                }
            }.getOrDefault(emptyList())
            if (result.isNotEmpty()) return@withContext result
        }
        emptyList()
    }

    private suspend fun fetchNeteaseEnhancedUrl(id: String, br: String): String? {
        for (host in neteaseEnhancedHosts) {
            val level = when (br) { "999", "740" -> "lossless"; "192", "320" -> "exhigh"; else -> "standard" }
            val url = runCatching {
                val u = "$host/song/url/v1?id=${enc(id)}&level=$level"
                val req = Request.Builder().url(u).header("User-Agent", "Mozilla/5.0").get().build()
                okHttp.newCall(req).execute().use { res ->
                    if (!res.isSuccessful) return@use null
                    val root = JsonParser.parseString(res.body?.string().orEmpty()).asJsonObject
                    root.getAsJsonArray("data")?.firstOrNull()?.asJsonObject?.get("url")
                        ?.takeIf { it.isJsonPrimitive && !it.isJsonNull }?.asString
                        ?.replaceFirst("http://", "https://")
                }
            }.getOrNull()
            if (!url.isNullOrBlank()) return url
        }
        return null
    }

    /** Apple Music / iTunes 公共目录搜索：免 token，返回完整元数据、600px 封面与 30 秒试听。 */
    suspend fun searchAppleMusic(name: String, count: Int = 25): List<Track> = withContext(Dispatchers.IO) {
        val attempts = listOf("cn", "hk", "tw", "us")
        for (country in attempts) {
            val url = "https://itunes.apple.com/search?term=${enc(name)}&media=music&entity=song&limit=${count.coerceIn(1, 50)}&country=$country"
            val req = Request.Builder().url(url).header("User-Agent", "Mozilla/5.0").get().build()
            val list = runCatching {
                appleHttp.newCall(req).execute().use { res ->
                    val body = res.body?.string().orEmpty()
                    if (!res.isSuccessful || body.isBlank()) return@use emptyList()
                    val arr = JsonParser.parseString(body).asJsonObject.getAsJsonArray("results") ?: return@use emptyList()
                    arr.mapNotNull { el ->
                        runCatching {
                            val o = el.asJsonObject
                            val trackId = o.get("trackId")?.asLong ?: return@runCatching null
                            val trackName = o.get("trackName")?.asString.orEmpty()
                            if (trackName.isBlank()) return@runCatching null
                            val art = o.get("artworkUrl100")?.asString.orEmpty().replace("100x100", "600x600")
                            Track(
                                id = "itunes-$trackId",
                                name = trackName,
                                artist = o.get("artistName")?.asString.orEmpty(),
                                album = o.get("collectionName")?.asString.orEmpty(),
                                source = "itunes",
                                duration = o.get("trackTimeMillis")?.asLong?.let { (it / 1000).toInt() },
                                cover = art.ifBlank { null },
                                previewUrl = o.get("previewUrl")?.asString,
                                preview = true
                            )
                        }.getOrNull()
                    }
                }
            }.getOrDefault(emptyList())
            if (list.isNotEmpty()) return@withContext list
        }
        emptyList()
    }

    /**
     * 探测音频直链体积：VIP 曲目在部分音源只会给一段 10~30 秒的试听（约 100~200KB）。
     * 返回 true 表示这个链接明显是试听片段，不能当整曲播放。
     */
    fun isShortPreviewUrl(url: String): Boolean {
        if (!url.startsWith("http")) return false
        return runCatching {
            val req = Request.Builder().url(url).head().header("User-Agent", "Mozilla/5.0").build()
            okHttp.newCall(req).execute().use { res ->
                val len = res.header("Content-Length")?.toLongOrNull() ?: return@use false
                len in 1..MIN_FULL_AUDIO_BYTES
            }
        }.getOrDefault(false)
    }

    suspend fun fetchMusicUrl(
        track: Track,
        br: String = "320",
        allowPreview: Boolean = true
    ): String? = withContext(Dispatchers.IO) {
        val src = track.source.ifBlank { "netease" }
        val cacheKey = "$src:${track.id}:$br:${if (allowPreview) "preview_ok" else "full_only"}"
        musicUrlCache[cacheKey]?.let { return@withContext it }

        suspend fun accept(candidate: String?): String? {
            if (candidate.isNullOrBlank()) return null
            // 试听片段（十几秒）直接拒绝：继续找完整音源，避免列表写着 3 分钟实际只播 30 秒
            if (isShortPreviewUrl(candidate)) return null
            musicUrlCache[cacheKey] = candidate
            return candidate
        }

        val gdUrl = if (!isDirectMode && src.startsWith("go:") && track.id.isNotBlank()) {
            fetchGoMusicUrl(track.id, src.removePrefix("go:"), br)
        } else if (src == "netease-enhanced" && track.id.isNotBlank()) {
            fetchNeteaseEnhancedUrl(track.id, br)
        } else if (src != "itunes" && track.id.isNotBlank()) {
            fetchGdUrlById(src, track.id, br)
        } else null
        accept(gdUrl)?.let { return@withContext it }

        // GD 音乐台被 Cloudflare 限流（error code: 1015）时，网易直连接口通常还能取到流。
        if (src == "netease" && track.id.isNotBlank()) {
            accept(fetchNeteaseEnhancedUrl(track.id, br))?.let { return@withContext it }
        }

        // 综合源兜底：按“歌名 + 歌手”跨网易 / 酷我 / QQ / 酷狗 / 咪咕匹配最佳版本再取流
        val matchedUrl = if (track.name.isNotBlank()) fetchGdMatchedUrl(track, br) else null
        accept(matchedUrl)?.let { return@withContext it }

        if (track.id.isNotBlank() && !isDirectMode) {
            val fallback = runCatching {
                val url = "${baseUrl()}/api/music?type=url&source=${enc(src)}&id=${enc(track.id)}&br=$br"
                val req = Request.Builder().url(url).get().build()
                okHttp.newCall(req).execute().use { res ->
                    val body = res.body?.string() ?: return@use null
                    val obj = JsonParser.parseString(body).asJsonObject
                    if (obj.get("ok")?.asBoolean == true) {
                        obj.get("url")?.asString?.takeIf { it.isNotBlank() }
                    } else null
                }
            }.getOrNull()
            accept(fallback)?.let { return@withContext it }
        }

        // 所有完整音源都失败后，才允许退到 Apple Music 30 秒试听（下载时会传 allowPreview=false）
        if (allowPreview && !track.previewUrl.isNullOrBlank()) return@withContext track.previewUrl
        null
    }

    /** 直接按音源 + 曲目 ID 取播放地址。 */
    private fun fetchGdUrlById(source: String, id: String, br: String): String? = runCatching {
        val url = "$gdMusicBase?types=url&source=${enc(source)}&id=${enc(id)}&br=$br"
        val req = Request.Builder()
            .url(url)
            .header("User-Agent", "Mozilla/5.0")
            .header("Referer", "https://music.gdstudio.xyz/")
            .get()
            .build()
        okHttp.newCall(req).execute().use { res ->
            if (!res.isSuccessful) return@use null
            val body = res.body?.string().orEmpty()
            val obj = JsonParser.parseString(body).asJsonObject
            obj.get("url")?.takeIf { it.isJsonPrimitive }?.asString?.takeIf { it.startsWith("http") }
        }
    }.getOrNull()

    /** 洛雪“综合源”脚本的原生实现：脚本本身只是按歌名/歌手到 GD 音乐台匹配，再取 url。 */
    suspend fun fetchGdMatchedUrl(track: Track, br: String = "320"): String? = withContext(Dispatchers.IO) {
        val keyword = "${track.name} ${track.artist}".trim()
        if (keyword.isBlank()) return@withContext null
        val cacheKey = "match:${track.name.lowercase()}:${track.artist.lowercase()}:$br"
        musicMatchCache[cacheKey]?.let { return@withContext it }

        val sources = listOf("netease", "kuwo", "tencent")
        val candidates: List<Track> = coroutineScope {
            sources.map { source ->
                async {
                    runCatching { searchMusic(keyword, source, 5) }.getOrDefault(emptyList<Track>())
                }
            }.awaitAll().flatten()
        }
        if (candidates.isEmpty()) return@withContext null

        fun normalized(value: String): String = value.lowercase().replace(Regex("\\s+"), "")
        val targetName = normalized(track.name)
        val targetArtist = normalized(track.artist)

        fun score(candidate: Track): Int {
            val name = normalized(candidate.name)
            val artist = normalized(candidate.artist)
            var value = when {
                name == targetName -> 55
                name.contains(targetName) || targetName.contains(name) -> 38
                else -> 0
            }
            if (targetArtist.isNotBlank()) {
                if (artist.contains(targetArtist) || targetArtist.contains(artist)) value += 40
                else if (artist.split("、", "/", "&", ",").any { it.isNotBlank() && targetArtist.contains(it) }) value += 30
            }
            return value
        }

        val usable = candidates.filter { candidate -> candidate.name.isNotBlank() && candidate.id.isNotBlank() }
        val best: Track = usable.maxByOrNull { candidate -> score(candidate) } ?: return@withContext null
        if (score(best) < 45) return@withContext null
        val url = fetchGdUrlById(best.source.ifBlank { "netease" }, best.id, br)
        if (!url.isNullOrBlank()) musicMatchCache[cacheKey] = url
        url
    }

    suspend fun fetchMusicPic(track: Track, size: Int = 500): String? = withContext(Dispatchers.IO) {
        if (!track.cover.isNullOrBlank()) return@withContext track.cover
        val picId = track.picId.ifBlank { return@withContext null }
        val src = track.source.ifBlank { "netease" }
        val cacheKey = "$src:$picId:$size"
        musicPicCache[cacheKey]?.let { return@withContext it }

        val gdPic = runCatching {
            val url = "$gdMusicBase?types=pic&source=${enc(src)}&id=${enc(picId)}&size=$size"
            val req = Request.Builder()
                .url(url)
                .header("User-Agent", "Mozilla/5.0")
                .header("Referer", "https://music.gdstudio.xyz/")
                .get()
                .build()
            okHttp.newCall(req).execute().use { res ->
                if (!res.isSuccessful) return@use null
                val body = res.body?.string().orEmpty()
                val obj = JsonParser.parseString(body).asJsonObject
                obj.get("url")?.takeIf { it.isJsonPrimitive }?.asString?.takeIf { it.startsWith("http") }
            }
        }.getOrNull()
        if (!gdPic.isNullOrBlank()) musicPicCache[cacheKey] = gdPic
        gdPic
    }

    private fun isValidLyricId(raw: String): Boolean {
        val id = raw.trim()
        if (id.isEmpty()) return false
        if (id.startsWith("music_") || id.startsWith("local_") || id.startsWith("dl_")) return false
        return true
    }

    private fun cleanMatchText(value: String): String =
        value.lowercase().replace(Regex("[\\s\\-–—_·•，。、【】（）()《》]+"), "").trim()

    private fun pickBestLyricCandidate(name: String, artist: String, candidates: List<Track>): Track? {
        val targetName = cleanMatchText(name)
        if (targetName.isEmpty()) return null
        val targetArtist = cleanMatchText(artist)
        val hasArtist = targetArtist.isNotEmpty() && targetArtist != cleanMatchText("本地音乐")
        return candidates
            .filter { c ->
                val cn = cleanMatchText(c.name)
                cn.isNotEmpty() && (cn == targetName || cn.contains(targetName) || targetName.contains(cn))
            }
            .map { c ->
                val cn = cleanMatchText(c.name)
                val ca = cleanMatchText(c.artist)
                var score = 0
                if (cn == targetName) score += 4
                if (hasArtist && ca.isNotEmpty() && (ca.contains(targetArtist) || targetArtist.contains(ca))) score += 3
                if (Regex("cover|原唱|翻唱|翻自|女声|男声|伴奏|钢琴|dj|remix|片段").containsMatchIn("$cn$ca")) score -= 2
                c to score
            }
            .sortedByDescending { it.second }
            .firstOrNull()?.first
    }

    private fun fetchGdMusicLyricSync(src: String, id: String): String? = runCatching {
        val url = "$gdMusicBase?types=lyric&source=${enc(src)}&id=${enc(id)}"
        val req = Request.Builder()
            .url(url)
            .header("User-Agent", "Mozilla/5.0")
            .header("Referer", "https://music.gdstudio.xyz/")
            .get()
            .build()
        okHttp.newCall(req).execute().use { res ->
            if (!res.isSuccessful) return@use null
            val body = res.body?.string().orEmpty()
            val obj = JsonParser.parseString(body).asJsonObject
            obj.get("lyric")?.takeIf { it.isJsonPrimitive }?.asString?.takeIf { it.isNotBlank() }
        }
    }.getOrNull()

    private fun fetchNeteaseHostLyricSync(id: String): String? {
        for (host in neteaseEnhancedHosts) {
            val lyric = runCatching {
                val req = Request.Builder().url("$host/lyric?id=${enc(id)}").header("User-Agent", "Mozilla/5.0").get().build()
                okHttp.newCall(req).execute().use { res ->
                    if (!res.isSuccessful) return@use null
                    JsonParser.parseString(res.body?.string().orEmpty()).asJsonObject
                        .getAsJsonObject("lrc")?.get("lyric")?.asString?.takeIf { it.isNotBlank() }
                }
            }.getOrNull()
            if (!lyric.isNullOrBlank()) return lyric
        }
        return null
    }

    private fun fetchLrclibLyricSync(name: String, artist: String): String? {
        if (name.isBlank()) return null
        fun clean(value: String): String = value
            .replace(Regex("[（(【\\[].*?[)）】\\]]"), " ")
            .replace(Regex("\\s*-\\s*(Single|EP|Live|Remaster(ed)?)\\s*$", RegexOption.IGNORE_CASE), " ")
            .replace(Regex("\\s+"), " ")
            .trim()
        val trackName = clean(name)
        val cleanArtist = clean(artist)
        val hasArtist = cleanArtist.isNotEmpty() && cleanArtist != "本地音乐"
        val attempts = mutableListOf<List<Pair<String, String>>>()
        if (hasArtist) attempts.add(listOf("track_name" to trackName, "artist_name" to cleanArtist))
        attempts.add(listOf("track_name" to trackName))
        attempts.add(listOf("q" to "$trackName ${if (hasArtist) cleanArtist else ""}".trim()))
        var plainFallback: String? = null
        for (params in attempts) {
            val hit = runCatching {
                val qs = params.joinToString("&") { "${it.first}=${enc(it.second)}" }
                val req = Request.Builder().url("https://lrclib.net/api/search?$qs")
                    .header("User-Agent", "YXJ-Music/3.1.4 (https://github.com/)")
                    .get().build()
                okHttp.newCall(req).execute().use { res ->
                    if (!res.isSuccessful) return@use null
                    val arr = JsonParser.parseString(res.body?.string().orEmpty()).asJsonArray
                    var synced: String? = null
                    var plain: String? = null
                    for (el in arr) {
                        val o = el.asJsonObject
                        val s = o.get("syncedLyrics")?.takeIf { it.isJsonPrimitive && !it.isJsonNull }?.asString.orEmpty()
                        if (synced.isNullOrBlank() && s.isNotBlank() && s.contains("[00:")) synced = s
                        val p = o.get("plainLyrics")?.takeIf { it.isJsonPrimitive && !it.isJsonNull }?.asString.orEmpty()
                        if (plain.isNullOrBlank() && p.isNotBlank()) plain = p
                        if (!synced.isNullOrBlank()) break
                    }
                    synced ?: plain
                }
            }.getOrNull()
            if (!hit.isNullOrBlank()) {
                if (hit.contains("[00:")) return hit
                if (plainFallback.isNullOrBlank()) plainFallback = hit
            }
        }
        return plainFallback
    }

    suspend fun fetchMusicLyric(track: Track): String? = withContext(Dispatchers.IO) {
        val rawId = track.lyricId.ifBlank { track.id }.trim()
        val id = if (isValidLyricId(rawId)) rawId else ""
        val rawSrc = track.source.ifBlank { "netease" }
        val src = if (rawSrc == "meting") "netease" else rawSrc
        val cacheKey = if (id.isNotEmpty()) "$src:$id" else
            "name:${cleanMatchText(track.name)}:${cleanMatchText(track.artist)}"
        musicLyricCache[cacheKey]?.let { return@withContext it }

        if (!isDirectMode && src.startsWith("go:") && id.isNotEmpty()) {
            val goSource = src.removePrefix("go:")
            val lyric = runCatching {
                val u = "${baseUrl().trimEnd('/')}/goapi/api/v1/music/lyric?id=${enc(id)}&source=${enc(goSource)}"
                val req = Request.Builder().url(u).header("User-Agent", "Mozilla/5.0").get().build()
                okHttp.newCall(req).execute().use { res ->
                    if (!res.isSuccessful) return@use null
                    JsonParser.parseString(res.body?.string().orEmpty()).asJsonObject
                        .getAsJsonObject("data")?.get("lyric")?.asString?.takeIf { it.isNotBlank() }
                }
            }.getOrNull()
            if (!lyric.isNullOrBlank()) {
                musicLyricCache[cacheKey] = lyric
                return@withContext lyric
            }
        }

        if (id.isNotEmpty()) {
            if (src == "netease-enhanced") {
                val hostLyric = fetchNeteaseHostLyricSync(id)
                if (!hostLyric.isNullOrBlank()) {
                    musicLyricCache[cacheKey] = hostLyric
                    return@withContext hostLyric
                }
            }
            val gdLyric = fetchGdMusicLyricSync(if (src == "netease-enhanced") "netease" else src, id)
            if (!gdLyric.isNullOrBlank()) {
                musicLyricCache[cacheKey] = gdLyric
                return@withContext gdLyric
            }
        }

        // 本地/已下载歌曲的本地任务 ID（music_xxx）无法直接查歌词：按歌名+歌手反查真实曲目 ID
        if (rawSrc.startsWith("go:") && !isDirectMode) {
            val u = "${baseUrl()}/api/music?type=lyric&source=${enc(src)}&id=${enc(id)}&name=${enc(track.name)}&artist=${enc(track.artist)}"
            val fallback = runCatching {
                val req = Request.Builder().url(u).get().build()
                okHttp.newCall(req).execute().use { res ->
                    val body = res.body?.string() ?: return@use null
                    val obj = JsonParser.parseString(body).asJsonObject
                    if (obj.get("ok")?.asBoolean == true) obj.get("lyric")?.asString?.takeIf { it.isNotBlank() } else null
                }
            }.getOrNull()
            if (!fallback.isNullOrBlank()) {
                musicLyricCache[cacheKey] = fallback
                return@withContext fallback
            }
        }

        if (track.name.isNotBlank()) {
            val artist = track.artist.trim()
            val hasArtist = artist.isNotEmpty() && artist != "本地音乐"
            val query = if (hasArtist) "${track.name.trim()} $artist" else track.name.trim()

            // 1) 网易云按名搜索 → 用真实歌曲 ID 取歌词
            val neCandidates = runCatching { searchNeteaseEnhanced(query, 8) }.getOrDefault(emptyList())
            val neBest = pickBestLyricCandidate(track.name, artist, neCandidates)
            if (neBest != null) {
                val hostLyric = fetchNeteaseHostLyricSync(neBest.id)
                if (!hostLyric.isNullOrBlank()) {
                    musicLyricCache[cacheKey] = hostLyric
                    return@withContext hostLyric
                }
                val gd = fetchGdMusicLyricSync("netease", neBest.id)
                if (!gd.isNullOrBlank()) {
                    musicLyricCache[cacheKey] = gd
                    return@withContext gd
                }
            }

            // 2) GD 按名搜索 → 用候选 lyricId 取歌词
            val gdCandidates = runCatching { searchMusic(query, "netease", 8) }.getOrDefault(emptyList())
            val gdBest = pickBestLyricCandidate(track.name, artist, gdCandidates)
            if (gdBest != null) {
                val lyricId = gdBest.lyricId.ifBlank { gdBest.id }
                val gdSource = gdBest.source.ifBlank { "netease" }.let { if (it == "meting") "netease" else it }
                val gd = fetchGdMusicLyricSync(gdSource, lyricId)
                if (!gd.isNullOrBlank()) {
                    musicLyricCache[cacheKey] = gd
                    return@withContext gd
                }
            }

            // 3) LRCLIB 第三方歌词兜底
            val lrclib = fetchLrclibLyricSync(track.name, artist)
            if (!lrclib.isNullOrBlank()) {
                musicLyricCache[cacheKey] = lrclib
                return@withContext lrclib
            }
        }

        if (isDirectMode) return@withContext null
        val fallback = runCatching {
            val url = "${baseUrl()}/api/music?type=lyric&source=${enc(src)}&id=${enc(id)}&name=${enc(track.name)}&artist=${enc(track.artist)}"
            val req = Request.Builder().url(url).get().build()
            okHttp.newCall(req).execute().use { res ->
                val body = res.body?.string() ?: return@use null
                val obj = JsonParser.parseString(body).asJsonObject
                if (obj.get("ok")?.asBoolean == true) {
                    obj.get("lyric")?.asString?.takeIf { it.isNotBlank() }
                } else null
            }
        }.getOrNull()
        if (!fallback.isNullOrBlank()) musicLyricCache[cacheKey] = fallback
        fallback
    }

    // —— Live TV APIs ——
    suspend fun fetchLivePlaylist(url: String, force: Boolean = false): LivePlaylistResponse =
        withContext(Dispatchers.IO) {
            if (isDirectMode) return@withContext directApi.fetchLivePlaylist(url, force)
            val ep = "${baseUrl()}/api/live/playlist?url=${enc(url)}${if (force) "&force=1" else ""}"
            executeGetJson(ep)
        }

    suspend fun fetchLiveEpg(epgUrl: String, tvgId: String): LiveEpgResponse =
        withContext(Dispatchers.IO) {
            if (isDirectMode) return@withContext directApi.fetchLiveEpg(epgUrl, tvgId)
            executeGetJson("${baseUrl()}/api/live/epg?url=${enc(epgUrl)}&channel=${enc(tvgId)}")
        }

    suspend fun checkVersion(): VersionInfo = withContext(Dispatchers.IO) {
        if (isDirectMode) return@withContext directApi.checkVersion()
        executeGetJson("${baseUrl()}/api/version")
    }

    private inline fun <reified T> executeGetJson(url: String): T {
        val req = Request.Builder().url(url).get().build()
        okHttp.newCall(req).execute().use { res ->
            if (res.code == 401) {
                val payload = gson.toJson(mapOf("password" to AppConstants.CLOUD_PASSWORD))
                okHttp.newCall(
                    Request.Builder().url("${baseUrl()}/api/auth").post(payload.toRequestBody(jsonMediaType)).build()
                ).execute().close()
                okHttp.newCall(req).execute().use { retryRes ->
                    if (!retryRes.isSuccessful) throw IllegalStateException("HTTP ${retryRes.code}")
                    return gson.fromJson(retryRes.body?.string() ?: "{}", T::class.java)
                }
            }
            if (!res.isSuccessful) throw IllegalStateException("HTTP ${res.code}")
            return gson.fromJson(res.body?.string() ?: "{}", T::class.java)
        }
    }

    private inline fun <reified T> executePostJson(url: String, jsonBody: String): T {
        val req = Request.Builder().url(url).post(jsonBody.toRequestBody(jsonMediaType)).build()
        okHttp.newCall(req).execute().use { res ->
            if (res.code == 401) {
                val payload = gson.toJson(mapOf("password" to AppConstants.CLOUD_PASSWORD))
                okHttp.newCall(
                    Request.Builder().url("${baseUrl()}/api/auth").post(payload.toRequestBody(jsonMediaType)).build()
                ).execute().close()
                okHttp.newCall(req).execute().use { retryRes ->
                    if (!retryRes.isSuccessful) throw IllegalStateException("HTTP ${retryRes.code}")
                    return gson.fromJson(retryRes.body?.string() ?: "{}", T::class.java)
                }
            }
            if (!res.isSuccessful) throw IllegalStateException("HTTP ${res.code}")
            return gson.fromJson(res.body?.string() ?: "{}", T::class.java)
        }
    }
}
