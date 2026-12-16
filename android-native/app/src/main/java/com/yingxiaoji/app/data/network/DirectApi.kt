package com.yingxiaoji.app.data.network

import android.net.Uri
import com.google.gson.Gson
import com.google.gson.JsonArray
import com.google.gson.JsonElement
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import com.google.gson.reflect.TypeToken
import com.google.gson.stream.JsonReader
import java.io.StringReader
import com.yingxiaoji.app.BuildConfig
import com.yingxiaoji.app.data.model.*
import com.yingxiaoji.app.data.store.AppStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.ByteArrayInputStream
import java.io.File
import java.net.URI
import java.net.URLEncoder
import java.net.URLDecoder
import java.security.MessageDigest
import java.util.UUID
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import java.util.zip.GZIPInputStream

/**
 * 直连模式的数据层。
 *
 * 原来的 Next.js 后端只做三件事：请求第三方、解析 CMS/豆瓣/直播数据、做短缓存。
 * 这里把同样的逻辑放在 App 进程内，不再经过 59.80.20.98。
 */
class DirectApi(
    private val store: AppStore,
    private val okHttp: OkHttpClient
) {
    private val gson = Gson()
    private val cache = ConcurrentHashMap<String, CacheEntry>()
    private val cmsClassCache = ConcurrentHashMap<String, ClassCacheEntry>()
    private val doubanGate = Semaphore(3)
    private data class CacheEntry(val at: Long, val value: Any)
    private data class CmsClass(val id: String, val name: String)
    private data class ClassCacheEntry(val at: Long, val classes: List<CmsClass>)
    private data class DoubanRaw(
        val id: String,
        val title: String,
        val cover: String,
        val rate: String?,
        val episodes: String?
    )

    private val ua =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
    private val mobileUa =
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"
    private fun enc(value: String): String = URLEncoder.encode(value, "UTF-8")

    private fun client(timeoutMs: Long): OkHttpClient = okHttp.newBuilder()
        .connectTimeout(minOf(timeoutMs, 10_000L), TimeUnit.MILLISECONDS)
        .readTimeout(timeoutMs, TimeUnit.MILLISECONDS)
        .callTimeout(timeoutMs + 2_000L, TimeUnit.MILLISECONDS)
        .build()

    private suspend fun getText(
        url: String,
        timeoutMs: Long = 12_000L,
        headers: Map<String, String> = emptyMap(),
        userAgent: String = ua
    ): String? = withContext(Dispatchers.IO) {
        runCatching {
            val builder = Request.Builder()
                .url(url)
                .header("User-Agent", userAgent)
                .header("Accept", "application/json, text/plain, */*")
            headers.forEach { (key, value) -> builder.header(key, value) }
            client(timeoutMs).newCall(builder.get().build()).execute().use { response ->
                if (!response.isSuccessful) return@use null
                response.body?.string()
            }
        }.getOrNull()
    }

    private suspend fun getJson(
        url: String,
        timeoutMs: Long = 12_000L,
        headers: Map<String, String> = emptyMap(),
        userAgent: String = ua
    ): JsonObject? {
        val body = getText(url, timeoutMs, headers, userAgent) ?: return null
        return runCatching { JsonParser.parseString(body).asJsonObject }.getOrNull()
    }

    private suspend fun postJson(
        url: String,
        body: String,
        timeoutMs: Long = 12_000L,
        headers: Map<String, String> = emptyMap(),
        userAgent: String = ua
    ): JsonObject? = withContext(Dispatchers.IO) {
        runCatching {
            val requestBody = body.toRequestBody("application/json; charset=utf-8".toMediaType())
            val builder = Request.Builder()
                .url(url)
                .header("User-Agent", userAgent)
                .header("Accept", "application/json, text/plain, */*")
                .post(requestBody)
            headers.forEach { (key, value) -> builder.header(key, value) }
            client(timeoutMs).newCall(builder.build()).execute().use { response ->
                if (!response.isSuccessful) return@use null
                val text = response.body?.string() ?: return@use null
                runCatching { JsonParser.parseString(text).asJsonObject }.getOrNull()
            }
        }.getOrNull()
    }

    private suspend fun getBytes(
        url: String,
        timeoutMs: Long = 25_000L
    ): ByteArray? = withContext(Dispatchers.IO) {
        runCatching {
            val request = Request.Builder()
                .url(url)
                .header("User-Agent", ua)
                .header("Accept", "*/*")
                .get()
                .build()
            client(timeoutMs).newCall(request).execute().use { response ->
                if (!response.isSuccessful) return@use null
                response.body?.bytes()
            }
        }.getOrNull()
    }

    @Suppress("UNCHECKED_CAST")
    private fun <T : Any> cacheGet(key: String, ttlMs: Long): T? {
        val hit = cache[key] ?: return null
        if (System.currentTimeMillis() - hit.at > ttlMs) {
            cache.remove(key)
            return null
        }
        return hit.value as? T
    }

    private fun cachePut(key: String, value: Any) {
        if (cache.size > 400) {
            val now = System.currentTimeMillis()
            cache.entries.removeIf { now - it.value.at > 30 * 60 * 1000L }
            if (cache.size > 500) cache.clear()
        }
        cache[key] = CacheEntry(System.currentTimeMillis(), value)
    }

    /** 豆瓣榜单/推荐的磁盘缓存，跨进程有效，进页面先出旧数据再静默刷新。 */
    private fun readDoubanDisk(key: String, maxAgeMs: Long): List<DoubanItem>? {
        val json = store.readDoubanCache(key, maxAgeMs) ?: return null
        return runCatching {
            val type = object : TypeToken<List<DoubanItem>>() {}.type
            gson.fromJson<List<DoubanItem>>(json, type)
        }.getOrNull()?.takeIf { list -> list.isNotEmpty() }
    }

    private fun writeDoubanDisk(key: String, items: List<DoubanItem>) {
        runCatching { store.writeDoubanCache(key, gson.toJson(items)) }
    }

    // —————————————————————————— 豆瓣 ——————————————————————————

    private val doubanOld = "https://movie.douban.com/j/search_subjects"
    private val doubanNew = "https://movie.douban.com/j/new_search_subjects"
    private val doubanHeaders = mapOf(
        "Referer" to "https://movie.douban.com/",
        "Accept" to "application/json"
    )

    private val newSearchTagParams = mapOf(
        "国产动画" to listOf("tags=动画&countries=中国大陆", "genres=动画&countries=中国大陆"),
        "真人秀" to listOf("tags=综艺&genres=真人秀", "genres=真人秀"),
        "脱口秀" to listOf("tags=综艺&genres=脱口秀", "genres=脱口秀"),
        "选秀" to listOf("tags=综艺&genres=音乐", "tags=选秀"),
        "访谈" to listOf("tags=综艺&genres=访谈", "tags=综艺&genres=脱口秀")
    )
    private val countryTagMap = mapOf(
        "美剧" to "美国",
        "欧美" to "美国",
        "英剧" to "英国",
        "韩剧" to "韩国",
        "韩国" to "韩国",
        "日剧" to "日本",
        "日本" to "日本",
        "日本动画" to "日本",
        "港剧" to "中国香港",
        "国产剧" to "中国大陆",
        "国产动画" to "中国大陆",
        "华语" to "CN_HK_TW"
    )
    private val genreTagMap = mapOf("选秀" to "音乐", "动画电影" to "动画")
    private val sortTagMap = mapOf("经典" to "S", "豆瓣高分" to "S", "最新" to "R")
    private val skipGenreTags = setOf(
        "热门", "最新", "经典", "豆瓣高分", "冷门佳片", "华语", "欧美", "韩国", "日本", "美剧",
        "英剧", "韩剧", "日剧", "国产剧", "港剧", "动画", "动漫", "日本动画", "国产动画",
        "动画电影", "综艺", "电影", "电视剧"
    )

    private suspend fun doubanJson(url: String): JsonObject? =
        getJson(url, 9_000L, doubanHeaders)

    private fun parseRawSubjects(array: JsonArray?): List<DoubanRaw> {
        if (array == null) return emptyList()
        return array.mapNotNull { element ->
            runCatching {
                val obj = element.asJsonObject
                val id = obj.string("id")
                val title = obj.string("title")
                if (id.isBlank() || title.isBlank()) return@runCatching null
                DoubanRaw(
                    id = id,
                    title = title,
                    cover = obj.string("cover"),
                    rate = obj.string("rate").takeIf { it.isNotBlank() },
                    episodes = obj.string("episodes_info").takeIf { it.isNotBlank() }
                )
            }.getOrNull()
        }
    }

    private suspend fun doubanOldSearch(
        type: String,
        tag: String,
        pageStart: Int,
        pageSize: Int
    ): List<DoubanRaw> {
        val url = "$doubanOld?type=$type&tag=${enc(tag)}&sort=recommend&page_limit=$pageSize&page_start=$pageStart"
        val obj = doubanJson(url) ?: return emptyList()
        return parseRawSubjects(obj.array("subjects"))
    }

    private suspend fun doubanNewSearch(
        queries: List<String>,
        pageStart: Int,
        sort: String
    ): List<DoubanRaw> {
        for (query in queries) {
            if (query.isBlank()) continue
            // 豆瓣新搜索接口单次最多返回 20 条，之前写 0,10 会让首页每个分类少一半内容。
            val url = "$doubanNew?sort=${enc(sort)}&range=0,20&$query&start=$pageStart"
            val obj = doubanJson(url) ?: continue
            val list = parseRawSubjects(obj.array("data"))
            if (list.isNotEmpty()) return list
        }
        return emptyList()
    }

    private fun interleave(groups: List<List<DoubanRaw>>, limit: Int): List<DoubanRaw> {
        val seen = HashSet<String>()
        val out = ArrayList<DoubanRaw>()
        val max = groups.maxOfOrNull { it.size } ?: 0
        for (index in 0 until max) {
            for (group in groups) {
                val item = group.getOrNull(index) ?: continue
                if (!seen.add(item.id)) continue
                out.add(item)
                if (out.size >= limit) return out
            }
        }
        return out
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
        /** 筛选页传 true：用户选的条件必须严格生效，查不到就返回空，不拿无关热门冒充。 */
        strictFilters: Boolean = false
    ): List<DoubanItem> = withContext(Dispatchers.IO) {
        val safeType = if (type == "tv") "tv" else "movie"
        val safeTag = tag.take(20)
        val safeSize = pageSize.coerceIn(1, 50)
        val baseSort = if (sort in listOf("T", "R", "S")) sort else "T"
        val effectiveSort = if (baseSort == "T") (sortTagMap[safeTag] ?: "T") else baseSort
        val key = "douban:$safeType:$safeTag:$pageStart:$safeSize:$country:$yearRange:$genre:$effectiveSort"
        cacheGet<List<DoubanItem>>(key, 10 * 60 * 1000L)?.let { return@withContext it }
        // 内存没命中再读磁盘：冷启动/重复进搜索页直接出结果，不重复打豆瓣
        readDoubanDisk(key, 6 * 60 * 60 * 1000L)?.let {
            cachePut(key, it)
            return@withContext it
        }

        val hasFilters = country.isNotBlank() || yearRange.isNotBlank() || genre.isNotBlank() || effectiveSort != "T"
        var raw: List<DoubanRaw> = emptyList()

        doubanGate.withPermit {
            if (hasFilters) {
                val isAnimeTag = safeTag in listOf("日本动画", "国产动画", "动画", "动画电影", "动漫")
                val baseTag = when {
                    safeTag == "动画电影" -> "电影"
                    isAnimeTag -> "动漫"
                    safeTag == "综艺" -> "综艺"
                    safeTag == "纪录片" -> "纪录片"
                    safeType == "tv" -> "电视剧"
                    else -> "电影"
                }
                val effectiveCountry = country.ifBlank { countryTagMap[safeTag] ?: "" }
                val effectiveGenre = genre.ifBlank {
                    // 大类标签本身已经限定了题材，不再叠加同义的 genres，否则会 tags/genres 互斥查空
                    genreTagMap[safeTag] ?: if (!skipGenreTags.contains(safeTag) && safeTag != "纪录片") safeTag else ""
                }

                fun buildCandidate(c: String, yr: String, g: String = effectiveGenre): String {
                    val parts = mutableListOf<String>()
                    if (baseTag.isNotBlank()) parts.add("tags=${enc(baseTag)}")
                    if (c.isNotBlank()) parts.add("countries=${enc(c)}")
                    if (g.isNotBlank()) parts.add("genres=${enc(g)}")
                    if (yr.isNotBlank()) parts.add("year_range=${enc(yr)}")
                    return parts.joinToString("&")
                }

                suspend fun runQuery(yr: String): List<DoubanRaw> {
                    if (effectiveCountry == "CN_HK_TW") {
                        val subStart = pageStart / 3
                        val groups = coroutineScope {
                            listOf("中国大陆", "中国香港", "中国台湾").map { c ->
                                async { doubanNewSearch(listOf(buildCandidate(c, yr)), subStart, effectiveSort) }
                            }.awaitAll()
                        }
                        return interleave(groups, safeSize)
                    }
                    val candidates = if (isAnimeTag && safeTag != "动画电影") {
                        listOf(
                            buildCandidate(effectiveCountry, yr, effectiveGenre),
                            buildCandidate(effectiveCountry, yr, effectiveGenre.ifBlank { "动画" }),
                            buildCandidate(effectiveCountry, yr, "动画")
                        )
                    } else {
                        listOf(buildCandidate(effectiveCountry, yr))
                    }
                    return doubanNewSearch(candidates, pageStart, effectiveSort)
                }

                raw = runQuery(yearRange)
                if (strictFilters) {
                    // 筛选页：用户选的条件严格生效，查不到就返回空，页面提示「暂无符合条件的影片」
                } else if (raw.isEmpty()) {
                    // 首页/搜索榜单：允许降级，宁可给相近内容也不能整页空白
                    if (yearRange.isNotBlank()) raw = runQuery("")
                    if (raw.isEmpty() && pageStart == 0) {
                        raw = doubanOldSearch(
                            safeType,
                            if (isAnimeTag && safeTag == "动画") "日本动画" else safeTag,
                            0,
                            safeSize
                        )
                    }
                    if (raw.isEmpty() && pageStart == 0) {
                        val broad = if (isAnimeTag) "动漫" else baseTag
                        raw = doubanNewSearch(listOf("tags=${enc(broad)}"), 0, effectiveSort)
                    }
                }
            } else {
                val mapped = newSearchTagParams[safeTag]
                if (mapped != null) {
                    raw = doubanNewSearch(mapped, pageStart, "T")
                }
                if (raw.isEmpty()) {
                    raw = doubanOldSearch(safeType, safeTag, pageStart, safeSize)
                }
                if (raw.isEmpty() && pageStart == 0) {
                    raw = doubanNewSearch(
                        listOf("tags=${enc(safeTag)}", "genres=${enc(safeTag)}"),
                        pageStart,
                        "T"
                    )
                }
            }
        }

        val items = raw.map {
            DoubanItem(
                id = it.id,
                title = it.title,
                cover = it.cover,
                rating = it.rate?.takeIf { rate -> rate != "0" },
                remarks = it.episodes?.trim()?.takeIf { e -> e.isNotEmpty() },
                isTv = safeType == "tv"
            )
        }.distinctBy { it.id }
        if (items.isNotEmpty()) {
            cachePut(key, items)
            writeDoubanDisk(key, items)
        }
        items
    }

    // —————————————————————————— 短剧 ——————————————————————————

    private val shortTypeRe = Regex("短剧|微短剧|爽剧|竖屏")
    private val shortHintRe = Regex("短剧|微短剧|爽剧|竖屏|爽文|言情|逆袭|霸总|穿越|甜宠|战神|赘婿|重生|神医|千金|豪门|复仇|虐恋|闪婚|悬疑|脑洞|漫剧|AI")
    private val longFormRe = Regex("综艺|纪录片|动漫|动画|日剧|韩剧|美剧|欧美|港剧|台剧|泰剧|英剧|海外")

    private fun cmsUrl(base: String, params: String): String {
        val clean = base.trimEnd('/')
        return "$clean${if (clean.contains("?")) "&" else "?"}$params"
    }

    private suspend fun cmsJson(url: String, timeoutMs: Long = 6_000L): JsonObject? =
        getJson(url, timeoutMs, mapOf("Accept" to "application/json"))

    private fun JsonObject.array(name: String): JsonArray? =
        get(name)?.takeIf { it.isJsonArray }?.asJsonArray

    private fun JsonObject.string(name: String): String {
        val element = get(name) ?: return ""
        return if (element.isJsonPrimitive) runCatching { element.asString }.getOrDefault("") else ""
    }

    private fun JsonObject.int(name: String): Int {
        val element = get(name) ?: return 0
        return if (element.isJsonPrimitive) runCatching { element.asInt }.getOrDefault(0) else 0
    }

    private fun parseSearchList(data: JsonObject, source: SourceConfig): List<SearchResultItem> {
        val array = data.array("list") ?: return emptyList()
        return array.mapNotNull { element ->
            runCatching {
                val obj = element.asJsonObject
                val id = obj.string("vod_id")
                val name = obj.string("vod_name")
                if (id.isBlank() || name.isBlank()) return@runCatching null
                SearchResultItem(
                    sourceKey = source.key,
                    sourceName = source.name,
                    vodId = id,
                    name = name,
                    pic = obj.string("vod_pic").takeIf { it.isNotBlank() },
                    typeName = obj.string("type_name").takeIf { it.isNotBlank() },
                    year = obj.string("vod_year").takeIf { it.isNotBlank() },
                    area = obj.string("vod_area").takeIf { it.isNotBlank() },
                    remarks = obj.string("vod_remarks").takeIf { it.isNotBlank() },
                    sourceUrl = source.url,
                    isAdult = source.isAdult
                )
            }.getOrNull()
        }
    }

    /** 一集的原始名 + 播放地址。片源里通常是“第20261212期$url”这种格式。 */
    private data class EpisodeEntry(val name: String, val url: String)

    private fun extractEpisodes(playUrl: String): List<String> =
        extractEpisodeEntries(playUrl).map { it.url }

    private fun extractEpisodeEntries(playUrl: String): List<EpisodeEntry> {
        if (playUrl.isBlank()) return emptyList()
        val groups = playUrl.split("\$\$\$").mapNotNull { group ->
            val entries = group.split("#").mapNotNull { episode ->
                val parts = episode.split("\$")
                if (parts.size <= 1) return@mapNotNull null
                val url = parts[1].trim()
                if (!url.startsWith("http://") && !url.startsWith("https://")) return@mapNotNull null
                EpisodeEntry(parts[0].trim(), url)
            }
            entries.takeIf { it.isNotEmpty() }
        }
        if (groups.isEmpty()) return emptyList()
        return groups.firstOrNull { group -> group.any { it.url.contains(".m3u8") } } ?: groups.first()
    }

    private fun extractM3u8(text: String): List<String> =
        Regex("\\\$https?://[^\"'\\s]+?\\.m3u8").findAll(text).mapNotNull { match ->
            match.value.removePrefix("\$").takeIf { it.startsWith("http") }
        }.toList()

    private fun parseDetail(data: JsonObject, source: SourceConfig): VideoDetail? {
        val list = data.array("list") ?: return null
        val vod = list.firstOrNull()?.asJsonObject ?: return null
        var entries = extractEpisodeEntries(vod.string("vod_play_url"))
        if (entries.isEmpty()) entries = extractM3u8(vod.string("vod_content")).map { EpisodeEntry("", it) }
        val episodes = entries.map { it.url }
        val episodeNames = entries.map { it.name }
        return VideoDetail(
            episodes = episodes,
            videoInfo = VideoInfo(
                title = vod.string("vod_name").takeIf { it.isNotBlank() },
                cover = vod.string("vod_pic").takeIf { it.isNotBlank() },
                desc = vod.string("vod_content").takeIf { it.isNotBlank() },
                typeName = vod.string("type_name").takeIf { it.isNotBlank() },
                year = vod.string("vod_year").takeIf { it.isNotBlank() },
                area = vod.string("vod_area").takeIf { it.isNotBlank() },
                director = vod.string("vod_director").takeIf { it.isNotBlank() },
                actor = vod.string("vod_actor").takeIf { it.isNotBlank() },
                remarks = vod.string("vod_remarks").takeIf { it.isNotBlank() },
                sourceKey = source.key,
                sourceName = source.name,
                sourceUrl = source.url,
                episodeNames = episodeNames
            )
        )
    }

    private fun parseDetailHtml(html: String, source: SourceConfig): VideoDetail {
        var matches = Regex("\\\$(https?://[^\"'\\s]+?\\.m3u8)").findAll(html).map { it.value }.toList()
        if (matches.isEmpty()) {
            matches = Regex("\\\$(https?://[^\"'\\s]+?/\\d{8}/\\d+_[a-f0-9]+/index\\.m3u8)")
                .findAll(html).map { it.value }.toList()
        }
        val episodes = matches.mapNotNull { link ->
            var value = link.removePrefix("\$")
            val paren = value.indexOf('(')
            if (paren > 0) value = value.substring(0, paren)
            value.takeIf { it.startsWith("http") }
        }.distinct()
        val title = Regex("<h1[^>]*>([^<]+)</h1>").find(html)?.groupValues?.getOrNull(1)?.trim()
        return VideoDetail(
            episodes = episodes,
            videoInfo = VideoInfo(
                title = title?.takeIf { it.isNotBlank() },
                sourceKey = source.key,
                sourceName = source.name,
                sourceUrl = source.url
            )
        )
    }

    private fun originOf(url: String): String = runCatching {
        val uri = URI(url)
        buildString {
            append(uri.scheme)
            append("://")
            append(uri.host)
            if (uri.port > 0) append(":").append(uri.port)
        }
    }.getOrDefault("")

    private suspend fun fetchClasses(base: String, timeoutMs: Long = 4_000L): List<CmsClass> {
        val cached = cmsClassCache[base]
        if (cached != null && System.currentTimeMillis() - cached.at < 30 * 60 * 1000L) return cached.classes
        val data = cmsJson(cmsUrl(base, "ac=list"), timeoutMs) ?: return emptyList()
        val classes = data.array("class") ?: return emptyList()
        val parsed = classes.mapNotNull { element ->
            runCatching {
                val obj = element.asJsonObject
                val name = obj.string("type_name")
                val id = obj.string("type_id")
                if (id.isNotBlank() && name.isNotBlank()) CmsClass(id, name) else null
            }.getOrNull()
        }
        cmsClassCache[base] = ClassCacheEntry(System.currentTimeMillis(), parsed)
        return parsed
    }

    /** 每个短剧 Tab 对应的片源分类；不再只靠关键词碰运气。 */
    private fun classIdsForTag(classes: List<CmsClass>, tag: String): List<String> {
        fun norm(value: String) = value.replace(" ", "").replace("　", "")
        val keys = when (tag) {
            "", "热门" -> listOf(
                "短剧", "反转爽剧", "反转爽文", "脑洞悬疑", "穿越年代", "重生民国",
                "现代言情", "女恋总裁", "闪婚离婚", "都市脑洞", "古装仙侠",
                "言情总裁", "现代都市", "AI漫剧"
            )
            "逆袭" -> listOf("反转爽剧", "反转爽文")
            "霸总" -> listOf("女恋总裁", "现代言情", "言情总裁", "现代都市")
            "穿越" -> listOf("穿越年代", "重生民国", "古装仙侠")
            "甜宠" -> listOf("闪婚离婚", "现代言情", "女恋总裁", "言情总裁", "现代都市")
            "悬疑" -> listOf("脑洞悬疑", "都市脑洞")
            "AI 漫剧" -> listOf("AI漫剧")
            "动漫漫剧" -> listOf("国产动漫", "中国动漫", "日韩动漫", "日本动漫", "欧美动漫", "港台动漫", "海外动漫")
            else -> emptyList()
        }
        if (keys.isEmpty()) return emptyList()
        val normalizedKeys = keys.map(::norm)
        var matched = classes.filter { c ->
            val n = norm(c.name)
            normalizedKeys.any { n.contains(it) } &&
                !(tag == "热门" && n.contains("擦边")) &&
                !(tag == "动漫漫剧" && n.contains("电影"))
        }
        // 「热门」优先短剧大类；分类源顺序不固定，按名称优先级稳定排序。
        if (tag == "" || tag == "热门") {
            matched = matched.sortedBy { c ->
                when {
                    norm(c.name).contains("短剧") -> 0
                    norm(c.name).contains("反转爽") -> 1
                    norm(c.name).contains("脑洞") -> 2
                    else -> 3
                }
            }
        }
        val limit = when (tag) {
            "AI 漫剧" -> 1
            "动漫漫剧" -> 3
            else -> 4
        }
        return matched.distinctBy { it.id }.take(limit).map { it.id }
    }

    private fun isUuukaSource(source: SourceConfig): Boolean =
        source.key == "uuuka" || source.url.contains("uuuka.com", ignoreCase = true)

    /** 短剧聚合最多取 6 个源；即刻短剧没有封面，只在搜索结果里出现，不进入短剧列表。 */
    private fun shortDramaSources(sources: List<SourceConfig>): List<SourceConfig> =
        sources.filterNot { isUuukaSource(it) }.distinctBy { it.key }.take(6)

    private fun uuukaTitle(raw: String): String {
        val noYear = raw.replace(Regex("""\s*\((?:19|20)\d{2}\)\s*$"""), "").trim()
        val noEpisodes = noYear.replace(Regex("""[（(]\d{1,4}集[）)]"""), "").trim()
        val first = noEpisodes.substringBefore("&").trim()
        return first.ifBlank { noEpisodes }
    }

    private fun uuukaResult(source: SourceConfig, obj: JsonObject): SearchResultItem? {
        val rawTitle = obj.string("title")
        val link = obj.string("source_link")
        if (rawTitle.isBlank() || link.isBlank()) return null
        val type = obj.string("type")
        val episodes = Regex("""[（(](\d{1,4})集[）)]""").find(rawTitle)
            ?.groupValues?.getOrNull(1)
        val year = Regex("""\((?:19|20)\d{2}\)""").find(rawTitle)?.value
            ?.trim('(', ')')
        return SearchResultItem(
            sourceKey = source.key,
            sourceName = source.name,
            // 详情页只有 source_link，把网盘地址编码进 id，避免额外改模型。
            vodId = "uuuka:${enc(link)}",
            name = uuukaTitle(rawTitle),
            pic = null,
            typeName = if (type == "dongman") "动漫漫剧" else "短剧",
            year = year,
            remarks = episodes?.let { "网盘·全${it}集" } ?: "网盘资源",
            sourceUrl = source.url,
            isAdult = source.isAdult
        )
    }

    private suspend fun uuukaShortDramas(
        source: SourceConfig,
        tag: String,
        page: Int,
        timeoutMs: Long
    ): List<DoubanItem> {
        val base = source.url.trimEnd('/')
        val contentType = if (tag == "动漫漫剧") "dongman" else "post"
        val keyword = when (tag) {
            "", "热门", "全部" -> null
            "AI 漫剧" -> "AI"
            "动漫漫剧" -> "漫剧"
            else -> tag
        }
        val url = buildString {
            append(base)
            append("/api/contents/")
            append(contentType)
            append("?page=")
            append(page.coerceIn(1, 1000))
            append("&limit=100")
            if (!keyword.isNullOrBlank()) {
                append("&keyword=")
                append(enc(keyword))
            }
        }
        val root = getJson(url, timeoutMs, mapOf("Accept" to "application/json")) ?: return emptyList()
        val payload = root.get("data")?.takeIf { it.isJsonObject }?.asJsonObject ?: return emptyList()
        val array = payload.array("items") ?: return emptyList()
        // 「全部/热门」只放一小段做补充，别让没有封面的网盘条目占满首屏。
        val limit = if (tag in setOf("", "热门", "全部")) 24 else 100
        return array.mapNotNull { element ->
            runCatching {
                val item = uuukaResult(source, element.asJsonObject) ?: return@runCatching null
                DoubanItem(
                    id = item.vodId,
                    title = item.name,
                    cover = "",
                    remarks = item.remarks,
                    isTv = true
                )
            }.getOrNull()
        }.take(limit)
    }

    private suspend fun uuukaSearch(source: SourceConfig, wd: String): List<SearchResultItem> {
        val base = source.url.trimEnd('/')
        val root = getJson(
            "$base/api/search?keyword=${enc(wd)}&limit=100",
            5_000L,
            mapOf("Accept" to "application/json")
        ) ?: return emptyList()
        val payload = root.get("data")?.takeIf { it.isJsonObject }?.asJsonObject ?: return emptyList()
        val array = payload.array("items") ?: return emptyList()
        return array.mapNotNull { element ->
            runCatching {
                val obj = element.asJsonObject
                val type = obj.string("type")
                if (type != "post" && type != "dongman") return@runCatching null
                uuukaResult(source, obj)
            }.getOrNull()
        }
    }

    private fun uuukaDetail(id: String, source: SourceConfig): VideoDetail {
        val encoded = id.removePrefix("uuuka:")
        val link = runCatching { URLDecoder.decode(encoded, "UTF-8") }.getOrDefault(encoded)
        return VideoDetail(
            episodes = emptyList(),
            videoInfo = VideoInfo(
                desc = "夸克网盘资源，打开后登录并保存到网盘即可播放。",
                remarks = "夸克网盘",
                sourceKey = source.key,
                sourceName = source.name,
                sourceUrl = link
            )
        )
    }

    private suspend fun cmsShortDramas(
        source: SourceConfig,
        tag: String,
        page: Int,
        timeoutMs: Long = 5_000L,
        fastHot: Boolean = false
    ): List<DoubanItem> {
        if (isUuukaSource(source)) return uuukaShortDramas(source, tag, page, timeoutMs)
        if (!source.url.startsWith("http")) return emptyList()
        val base = source.url.trimEnd('/')
        val isHot = tag.isBlank() || tag == "热门"
        fun toItems(list: List<SearchResultItem>): List<DoubanItem> = list.map {
            DoubanItem(
                id = "${source.key}:${it.vodId}",
                title = it.name,
                cover = it.pic.orEmpty(),
                remarks = it.remarks,
                isTv = true
            )
        }

        if (!fastHot) {
            val classIds = classIdsForTag(fetchClasses(base, timeoutMs), tag)
            if (classIds.isNotEmpty()) {
                val groups = coroutineScope {
                    classIds.map { id ->
                        async {
                            cmsJson(cmsUrl(base, "ac=videolist&t=${enc(id)}&pg=$page"), timeoutMs)
                                ?.let { parseSearchList(it, source) }
                                .orEmpty()
                        }
                    }.awaitAll()
                }
                // 分类本身的类型名就是「短剧/反转爽剧/脑洞悬疑/AI漫剧」，
                // 不能再拿短剧关键词过滤，否则 AI 漫剧、悬疑分类会被误杀。
                val list = groups.flatten()
                    .filter { it.name.isNotBlank() && !it.pic.isNullOrBlank() }
                    .distinctBy { it.vodId.ifBlank { it.name } }
                if (list.isNotEmpty()) return toItems(list.take(80))
            }
        }

        val keyword = if (isHot) "短剧" else tag
        val data = cmsJson(cmsUrl(base, "ac=videolist&wd=${enc(keyword)}&pg=$page"), timeoutMs)
            ?: return emptyList()
        val list = parseSearchList(data, source).filter { item ->
            val hay = "${item.name} ${item.typeName.orEmpty()} ${item.remarks.orEmpty()}"
            val isShort = shortTypeRe.containsMatchIn(hay) || shortHintRe.containsMatchIn(hay)
            val isLong = longFormRe.containsMatchIn(item.typeName.orEmpty()) && !item.name.contains("短剧")
            isShort && !isLong
        }
        return toItems(list)
    }

    private val adultKeywords = listOf(
        "伦理片", "福利", "倫理片", "福利片", "日本伦理", "日本福利", "擦边短剧", "擦边", "韩国伦理",
        "里番动漫", "门事件", "萝莉少女", "制服诱惑", "国产传媒", "cosplay", "黑丝诱惑", "无码",
        "有码", "SWAG", "网红主播", "色情片", "同性片", "福利视频", "91视频", "自拍偷拍", "mini传媒"
    )

    private fun isAdultText(text: String?): Boolean =
        !text.isNullOrBlank() && adultKeywords.any { text.contains(it, ignoreCase = true) }

    suspend fun fetchShortDrama(
        sources: List<SourceConfig>,
        tag: String,
        page: Int,
        filterAdult: Boolean
    ): List<DoubanItem> = withContext(Dispatchers.IO) {
        val selected = shortDramaSources(sources)
        if (selected.isEmpty()) return@withContext emptyList()
        val key = "short:${tag}:${page}:${filterAdult}:${selected.map { it.url }.sorted().joinToString("|")}"
        cacheGet<List<DoubanItem>>(key, 10 * 60 * 1000L)?.let { return@withContext it }

        val settled = selected.map { source ->
            async { runCatching { cmsShortDramas(source, tag, page) }.getOrDefault(emptyList()) }
        }.awaitAll().flatten()

        val seen = HashSet<String>()
        var items = settled.filter { item ->
            val title = item.title.trim().lowercase()
            if (title.isBlank() || (item.cover.isBlank() && !item.id.startsWith("uuuka:")) || !seen.add(title)) return@filter false
            true
        }
        if (filterAdult) items = items.filterNot { isAdultText(it.title) }
        val result = items.take(240)
        if (result.isNotEmpty()) cachePut(key, result)
        result
    }

    private fun cleanShortBatch(list: List<DoubanItem>, filterAdult: Boolean): List<DoubanItem> {
        val seen = HashSet<String>()
        var items = list.filter { item ->
            val title = item.title.trim().lowercase()
            if (title.isBlank() || (item.cover.isBlank() && !item.id.startsWith("uuuka:")) || !seen.add(title)) return@filter false
            true
        }
        if (filterAdult) items = items.filterNot { isAdultText(it.title) }
        return items.take(240)
    }

    /**
     * 短剧首屏流式加载：每个源单独超时，谁先回来就先回调给 UI。
     * 「热门」首屏跳过 ac=list 分类探测，直接用关键词拉一页，少一轮网络往返。
     */
    suspend fun fetchShortDramaProgressive(
        sources: List<SourceConfig>,
        tag: String,
        page: Int,
        filterAdult: Boolean,
        timeoutMs: Long = 3_000L,
        onBatch: suspend (List<DoubanItem>) -> Unit
    ): List<DoubanItem> = withContext(Dispatchers.IO) {
        val selected = shortDramaSources(sources)
        if (selected.isEmpty()) return@withContext emptyList()
        val key = "short:${tag}:${page}:${filterAdult}:${selected.map { it.url }.sorted().joinToString("|")}"
        cacheGet<List<DoubanItem>>(key, 10 * 60 * 1000L)?.let { cached ->
            withContext(Dispatchers.Main.immediate) { onBatch(cached) }
            return@withContext cached
        }

        val fastHot = page == 1 && (tag.isBlank() || tag == "热门")
        val batches = selected.map { source ->
            async {
                val raw = runCatching {
                    cmsShortDramas(source, tag, page, timeoutMs, fastHot)
                }.getOrDefault(emptyList())
                val batch = cleanShortBatch(raw, filterAdult)
                if (batch.isNotEmpty()) {
                    withContext(Dispatchers.Main.immediate) { onBatch(batch) }
                }
                batch
            }
        }.awaitAll()
        cleanShortBatch(batches.flatten(), filterAdult)
    }

    // —————————————————————————— 首页其它数据 ——————————————————————————

    suspend fun fetchBangumi(): BangumiCalendarResponse = withContext(Dispatchers.IO) {
        cacheGet<BangumiCalendarResponse>("bangumi", 30 * 60 * 1000L)?.let { return@withContext it }
        val body = getText(
            "https://api.bgm.tv/calendar",
            9_000L,
            userAgent = "LibreTV (+https://github.com/LibreSpark/LibreTV)"
        ) ?: return@withContext BangumiCalendarResponse()
        val array = runCatching { JsonParser.parseString(body).asJsonArray }.getOrNull()
            ?: return@withContext BangumiCalendarResponse()
        val days = array.mapNotNull { element ->
            runCatching {
                val day = element.asJsonObject
                val weekday = day.getAsJsonObject("weekday")?.int("id") ?: 0
                if (weekday !in 1..7) return@runCatching null
                val items = day.array("items")?.mapNotNull { itemEl ->
                    runCatching {
                        val item = itemEl.asJsonObject
                        val id = item.string("id")
                        val title = item.string("name_cn").ifBlank { item.string("name") }
                        val images = item.getAsJsonObject("images")
                        val cover = images?.string("large").orEmpty()
                            .ifBlank { images?.string("common").orEmpty() }
                            .ifBlank { images?.string("medium").orEmpty() }
                        if (id.isBlank() || title.isBlank() || cover.isBlank()) return@runCatching null
                        val rating = item.getAsJsonObject("rating")?.get("score")
                            ?.takeIf { it.isJsonPrimitive }?.asDouble ?: 0.0
                        DoubanItem(
                            id = id,
                            title = title,
                            cover = cover,
                            rating = if (rating > 0) String.format(Locale.US, "%.1f", rating) else null,
                            isTv = true
                        )
                    }.getOrNull()
                }.orEmpty()
                BangumiCalendarDay(weekday = weekday, items = items)
            }.getOrNull()
        }
        val response = BangumiCalendarResponse(days)
        if (days.isNotEmpty()) cachePut("bangumi", response)
        response
    }

    private val hotListPaths = mapOf(
        "douban_movie_weekly" to "/v2/douban/weekly/movie",
        "douban_tv_chinese" to "/v2/douban/weekly/tv_chinese",
        "douban_tv_global" to "/v2/douban/weekly/tv_global",
        "douban_show_chinese" to "/v2/douban/weekly/show_chinese",
        "douban_show_global" to "/v2/douban/weekly/show_global",
        "baidu_teleplay" to "/v2/baidu/teleplay"
    )

    suspend fun fetchHotList(id: String): List<DoubanItem> = withContext(Dispatchers.IO) {
        val path = hotListPaths[id] ?: return@withContext emptyList()
        cacheGet<List<DoubanItem>>("hot:$id", 60 * 60 * 1000L)?.let { return@withContext it }
        val bases = listOf("https://60s.crystelf.top", "https://60s.viki.moe")
        var data: JsonArray? = null
        for (base in bases) {
            val obj = getJson("$base$path", 9_000L, userAgent = "LibreTV (+https://github.com/LibreSpark/LibreTV)")
                ?: continue
            data = obj.array("data")
            if (data != null) break
        }
        val array = data ?: return@withContext emptyList()
        val isMovie = id == "douban_movie_weekly"
        val items = array.mapIndexedNotNull { index, element ->
            runCatching {
                val obj = element.asJsonObject
                val title = obj.string("title")
                if (title.isBlank()) return@runCatching null
                if (id == "baidu_teleplay") {
                    val cover = obj.string("cover")
                    if (cover.isBlank()) null else DoubanItem(
                        id = "baidu_$index",
                        title = title,
                        cover = cover,
                        isTv = true
                    )
                } else {
                    val cover = obj.string("cover").ifBlank { obj.string("cover_proxy") }
                    val itemId = obj.string("id")
                    if (cover.isBlank() || itemId.isBlank()) return@runCatching null
                    val rating = obj.get("rating")?.takeIf { it.isJsonPrimitive }?.asDouble ?: 0.0
                    DoubanItem(
                        id = itemId,
                        title = title,
                        cover = cover,
                        rating = if (rating > 0) String.format(Locale.US, "%.1f", rating) else null,
                        isTv = !isMovie
                    )
                }
            }.getOrNull()
        }
        if (items.isNotEmpty()) cachePut("hot:$id", items)
        items
    }

    suspend fun fetchSuggest(q: String): List<SuggestItem> = withContext(Dispatchers.IO) {
        val query = q.trim().take(50)
        if (query.isBlank()) return@withContext emptyList()
        cacheGet<List<SuggestItem>>("suggest:${query.lowercase()}", 5 * 60 * 1000L)?.let { return@withContext it }
        val body = getText(
            "https://movie.douban.com/j/subject_suggest?q=${enc(query)}",
            5_000L,
            doubanHeaders
        ) ?: return@withContext emptyList()
        // subject_suggest 直接返回数组，不是对象
        val array = runCatching { JsonParser.parseString(body).asJsonArray }.getOrNull()
            ?: return@withContext emptyList()
        val seen = HashSet<String>()
        val result = ArrayList<SuggestItem>()
        for (element in array) {
            val item = runCatching { element.asJsonObject }.getOrNull() ?: continue
            val title = item.string("title").trim()
            if (title.isBlank() || !seen.add(title.lowercase())) continue
            val type = when (item.string("type")) {
                "movie" -> "电影"
                "tv" -> "剧集"
                else -> null
            }
            result.add(SuggestItem(title = title, year = item.string("year").takeIf { it.isNotBlank() }, type = type))
            if (result.size >= 8) break
        }
        if (result.isNotEmpty()) cachePut("suggest:${query.lowercase()}", result)
        result
    }

    // —————————————————————————— CMS 搜索 / 详情 ——————————————————————————

    private fun aggregate(
        outcomes: List<SourceSearchOutcome>,
        wd: String,
        filterAdult: Boolean
    ): Pair<List<SearchResultItem>, List<Map<String, Any?>>> {
        val seen = HashSet<String>()
        var list = outcomes.flatMap { it.list }.filter { item ->
            seen.add("${item.sourceKey}_${item.vodId}")
        }
        if (filterAdult) {
            list = list.filterNot {
                it.isAdult || isAdultText(it.typeName) || isAdultText(it.name)
            }
        }
        list = list.filter { isRelevant(it.name, wd) }

        val exact = normalizeTitle(wd)
        list = list.sortedWith(compareBy(
            { if (normalizeTitle(it.name) == exact) 0 else 1 },
            { it.name },
            { it.sourceName }
        ))

        val failures = outcomes.filter { !it.ok }.map {
            mapOf<String, Any?>(
                "sourceKey" to it.sourceKey,
                "error" to (it.error ?: "请求失败"),
                "timedOut" to it.timedOut
            )
        }
        return list to failures
    }

    private fun normalizeTitle(value: String): String =
        value.lowercase().replace(Regex("[\\s\\p{P}\\p{S}]+"), "")

    private fun isRelevant(name: String, wd: String): Boolean {
        val query = normalizeTitle(wd)
        if (query.isBlank()) return true
        val title = normalizeTitle(name)
        if (title.contains(query)) return true
        val tokens = wd.trim().split(Regex("\\s+")).map { normalizeTitle(it) }.filter { it.isNotBlank() }
        return tokens.size > 1 && tokens.all { title.contains(it) }
    }

    private suspend fun searchOne(source: SourceConfig, wd: String): SourceSearchOutcome {
        val started = System.currentTimeMillis()
        if (isUuukaSource(source)) {
            val result = withTimeoutOrNull(6_000L) {
                runCatching { uuukaSearch(source, wd) }.fold(
                    onSuccess = { list ->
                        SourceSearchOutcome(
                            sourceKey = source.key,
                            ok = true,
                            list = list,
                            ms = (System.currentTimeMillis() - started).toInt()
                        )
                    },
                    onFailure = { error ->
                        SourceSearchOutcome(
                            sourceKey = source.key,
                            ok = false,
                            error = error.message ?: "即刻短剧请求失败",
                            ms = (System.currentTimeMillis() - started).toInt()
                        )
                    }
                )
            }
            return result ?: SourceSearchOutcome(
                sourceKey = source.key,
                ok = false,
                error = "即刻短剧请求超时（>6s）",
                timedOut = true,
                ms = (System.currentTimeMillis() - started).toInt()
            )
        }
        if (isHhSource(source)) {
            val hhResult = withTimeoutOrNull(7_000L) {
                runCatching { hhSearch(source, wd) }.fold(
                    onSuccess = { list ->
                        SourceSearchOutcome(
                            sourceKey = source.key,
                            ok = true,
                            list = list,
                            ms = (System.currentTimeMillis() - started).toInt()
                        )
                    },
                    onFailure = { error ->
                        SourceSearchOutcome(
                            sourceKey = source.key,
                            ok = false,
                            error = error.message ?: "HH影视请求失败",
                            ms = (System.currentTimeMillis() - started).toInt()
                        )
                    }
                )
            }
            return hhResult ?: SourceSearchOutcome(
                sourceKey = source.key,
                ok = false,
                error = "HH影视请求超时（>7s）",
                timedOut = true,
                ms = (System.currentTimeMillis() - started).toInt()
            )
        }
        // 只取第一页：首屏最快出结果，避免为了第 2~5 页多等数秒。
        val result = withTimeoutOrNull(6_000L) {
            runCatching {
                val base = source.url.trimEnd('/')
                val first = cmsJson(cmsUrl(base, "ac=videolist&wd=${enc(wd)}&pg=1"), 5_000L)
                    ?: error("请求失败")
                val list = parseSearchList(first, source).distinctBy { it.vodId }
                SourceSearchOutcome(
                    sourceKey = source.key,
                    ok = true,
                    list = list,
                    ms = (System.currentTimeMillis() - started).toInt()
                )
            }.getOrElse { error ->
                SourceSearchOutcome(
                    sourceKey = source.key,
                    ok = false,
                    error = error.message ?: "请求失败",
                    ms = (System.currentTimeMillis() - started).toInt()
                )
            }
        }
        return result ?: SourceSearchOutcome(
            sourceKey = source.key,
            ok = false,
            error = "请求超时（>6s）",
            timedOut = true,
            ms = (System.currentTimeMillis() - started).toInt()
        )
    }

    private suspend fun emitOutcome(
        callback: (SourceSearchOutcome) -> Unit,
        outcome: SourceSearchOutcome
    ) {
        // 多个源同时返回时串行回到主线程，避免并发写 Compose 状态丢结果。
        withContext(Dispatchers.Main.immediate) {
            runCatching { callback(outcome) }
        }
    }

    suspend fun search(
        wd: String,
        sources: List<SourceConfig>,
        filterAdult: Boolean,
        onOutcome: (SourceSearchOutcome) -> Unit
    ): List<SearchResultItem> = withContext(Dispatchers.IO) {
        if (wd.isBlank() || sources.isEmpty()) return@withContext emptyList()
        val key = "search:${wd.lowercase()}:${filterAdult}:${sources.map { it.url }.sorted().joinToString("|")}"
        cacheGet<List<SearchResultItem>>(key, 5 * 60 * 1000L)?.let { cached ->
            emitOutcome(
                onOutcome,
                SourceSearchOutcome(
                    sourceKey = "cache",
                    ok = true,
                    list = cached,
                    ms = 0
                )
            )
            return@withContext cached
        }

        val outcomes = arrayOfNulls<SourceSearchOutcome>(sources.size)
        coroutineScope {
            sources.forEachIndexed { index, source ->
                launch {
                    val outcome = searchOne(source, wd)
                    outcomes[index] = outcome
                    val visible = aggregate(listOf(outcome), wd, filterAdult).first
                    emitOutcome(onOutcome, outcome.copy(list = visible))
                }
            }
        }
        val settled = outcomes.filterNotNull()
        val (list, _) = aggregate(settled, wd, filterAdult)
        if (list.isNotEmpty()) cachePut(key, list)
        list
    }


    // —————————————————————————— HH影视（签名 API） ——————————————————————————

    /**
     * HH影视不是 AppleCMS，接口在 /api/mw-movie 下，带 sign/t/deviceId 签名。
     * 签名算法来自站点前端：sha1(md5("排序参数&key=...&t=..."))。
     * 该接口只接受客户端请求；App 直连时由本类在手机侧生成签名。
     */
    private val hhBase = "https://m.hhduc.com/api/mw-movie"
    private val hhSignKey = "cb808529bae6b6be45ecfab29a4889bc"
    private val hhDeviceId = UUID.randomUUID().toString()

    private data class HhPlay(val url: String, val needLogin: Boolean, val resolution: Int)

    private fun isHhSource(source: SourceConfig): Boolean =
        source.key == "hhduc" || source.url.contains("hhduc.com", ignoreCase = true)

    private fun hex(bytes: ByteArray): String = buildString {
        bytes.forEach { append("%02x".format(it.toInt() and 0xff)) }
    }

    private fun hhSign(params: Map<String, String>, t: Long): String {
        val joined = params.toSortedMap().entries
            .filter { it.value.isNotBlank() }
            .joinToString("&") { "${it.key}=${it.value}" }
        val raw = if (joined.isBlank()) {
            "key=$hhSignKey&t=$t"
        } else {
            "$joined&key=$hhSignKey&t=$t"
        }
        val md5 = MessageDigest.getInstance("MD5").digest(raw.toByteArray(Charsets.UTF_8))
        val sha1 = MessageDigest.getInstance("SHA-1").digest(hex(md5).toByteArray(Charsets.UTF_8))
        return hex(sha1)
    }

    private suspend fun hhGet(
        path: String,
        params: Map<String, String>,
        timeoutMs: Long = 12_000L
    ): JsonObject? = hhGetOnce(path, params, timeoutMs)

    private suspend fun hhGetOnce(
        path: String,
        params: Map<String, String>,
        timeoutMs: Long
    ): JsonObject? {
        val clean = params.filterValues { it.isNotBlank() }
        val t = System.currentTimeMillis()
        val sign = hhSign(clean, t)
        val query = clean.entries.joinToString("&") { "${it.key}=${enc(it.value)}" }
        val url = "$hhBase$path" + if (query.isBlank()) "" else "?$query"
        return getJson(
            url,
            timeoutMs,
            mapOf(
                "client-type" to "3",
                "sign" to sign,
                "t" to t.toString(),
                "deviceId" to hhDeviceId,
                "Referer" to "https://m.hhduc.com/"
            ),
            mobileUa
        )
    }

    private suspend fun hhSearchPage(
        source: SourceConfig,
        keyword: String,
        page: Int,
        pageSize: Int,
        timeoutMs: Long = 12_000L
    ): Pair<List<SearchResultItem>, Int> {
        val root = hhGet(
            "/anonymous/video/searchByWordPageable",
            mapOf(
                "keyword" to keyword,
                "pageNum" to page.toString(),
                "pageSize" to pageSize.toString()
            ),
            timeoutMs
        ) ?: return emptyList<SearchResultItem>() to 1
        if (root.int("code") != 200) return emptyList<SearchResultItem>() to 1
        val data = root.getAsJsonObject("data") ?: return emptyList<SearchResultItem>() to 1
        val array = data.array("list") ?: return emptyList<SearchResultItem>() to 1
        val items = array.mapNotNull { element ->
            runCatching {
                val obj = element.asJsonObject
                val id = obj.string("vodId")
                val name = obj.string("vodName")
                if (id.isBlank() || name.isBlank()) return@runCatching null
                val type = obj.string("vodClass")
                SearchResultItem(
                    sourceKey = source.key,
                    sourceName = source.name,
                    vodId = id,
                    name = name,
                    pic = obj.string("vodPic").takeIf { it.isNotBlank() },
                    typeName = type.takeIf { it.isNotBlank() },
                    year = obj.string("vodYear").takeIf { it.isNotBlank() },
                    area = obj.string("vodArea").takeIf { it.isNotBlank() },
                    remarks = obj.string("vodRemarks").takeIf { it.isNotBlank() },
                    sourceUrl = source.url,
                    isAdult = isAdultText("$name $type")
                )
            }.getOrNull()
        }
        return items to data.int("totalPage").coerceAtLeast(1)
    }

    private suspend fun hhSearch(source: SourceConfig, keyword: String): List<SearchResultItem> {
        // 搜索只取第一页；分页留给详情/选集，不再拖慢首屏。
        return hhSearchPage(source, keyword, 1, 20, 5_500L).first
    }

    private suspend fun hhDetail(id: String, source: SourceConfig): VideoDetail {
        val root = hhGet("/anonymous/video/detail", mapOf("id" to id), 15_000L)
            ?: throw IllegalStateException("HH影视详情请求失败")
        if (root.int("code") != 200) throw IllegalStateException(root.string("msg").ifBlank { "影片不存在或已下架" })
        val data = root.getAsJsonObject("data") ?: throw IllegalStateException("影片不存在或已下架")
        val episodes = data.array("episodeList")?.mapNotNull { element ->
            runCatching {
                val ep = element.asJsonObject
                val direct = ep.string("playUrl")
                if (direct.startsWith("http://") || direct.startsWith("https://")) {
                    direct
                } else {
                    val nid = ep.string("nid")
                    if (nid.isBlank()) null else "hh://$id/$nid"
                }
            }.getOrNull()
        }.orEmpty()
        if (episodes.isEmpty()) throw IllegalStateException("未找到播放资源")
        return VideoDetail(
            episodes = episodes,
            videoInfo = VideoInfo(
                title = data.string("vodName").takeIf { it.isNotBlank() },
                cover = data.string("vodPic").takeIf { it.isNotBlank() },
                desc = data.string("vodContent").takeIf { it.isNotBlank() },
                typeName = (data.string("typeName").ifBlank { data.string("vodClass") }).takeIf { it.isNotBlank() },
                year = data.string("vodYear").takeIf { it.isNotBlank() },
                area = data.string("vodArea").takeIf { it.isNotBlank() },
                director = data.string("vodDirector").takeIf { it.isNotBlank() },
                actor = data.string("vodActor").takeIf { it.isNotBlank() },
                remarks = data.string("vodRemarks").takeIf { it.isNotBlank() },
                sourceKey = source.key,
                sourceName = source.name,
                sourceUrl = source.url
            )
        )
    }

    /** 采集站有些线路给的是分享页而不是直链，这里把页面里的 m3u8 抽出来再播。 */
    suspend fun resolvePlayableUrl(url: String): String? = withContext(Dispatchers.IO) {
        if (url.startsWith("hh://")) return@withContext resolveHhPlayUrl(url)
        if (url.isBlank()) return@withContext null
        val lower = url.lowercase()
        if (listOf(".m3u8", ".mp4", ".flv", ".ts", ".mkv").any { lower.contains(it) }) {
            return@withContext url
        }
        val html = runCatching {
            getText(url, 12_000L, mapOf("Accept" to "text/html,application/xhtml+xml,image/avif,image/webp,*/*"))
        }.getOrNull()
        if (html.isNullOrBlank()) return@withContext url
        val raw = extractSharePlayUrl(html) ?: return@withContext url
        val absolute = if (raw.startsWith("http")) raw else runCatching {
            URI(url).resolve(raw).toString()
        }.getOrNull() ?: return@withContext url
        if (absolute.contains(".m3u8") || absolute.contains(".mp4")) absolute else url
    }

    private fun extractSharePlayUrl(html: String): String? {
        val patterns = listOf(
            Regex("""(?:const|let|var)\s+(?:url|vid)\s*=\s*["']([^"']+\.m3u8[^"']*)["']"""),
            Regex("""["'](https?://[^"']+?\.m3u8[^"']*)["']"""),
            Regex("""["'](/[^"']+?\.m3u8[^"']*)["']"""),
            Regex("""\$?(https?://[^"'\s<>]+?\.m3u8[^"'\s<>]*)""")
        )
        for (pattern in patterns) {
            val match = pattern.find(html) ?: continue
            return match.groupValues[1].trim()
        }
        return null
    }

    /** 把 hh://vodId/nid 解析成当前可播的 m3u8。优先免登录线路。 */
    suspend fun resolveHhPlayUrl(uri: String): String? = withContext(Dispatchers.IO) {
        val parts = uri.removePrefix("hh://").split("/")
        if (parts.size < 2) return@withContext null
        val id = parts[0]
        val nid = parts[1]
        if (id.isBlank() || nid.isBlank()) return@withContext null
        val root = hhGet(
            "/anonymous/v2/video/episode/url",
            mapOf("id" to id, "nid" to nid, "clientType" to "3"),
            15_000L
        ) ?: return@withContext null
        if (root.int("code") != 200) return@withContext null
        val data = root.getAsJsonObject("data") ?: return@withContext null
        val list = data.array("list") ?: return@withContext null
        val plays = list.mapNotNull { element ->
            runCatching {
                val obj = element.asJsonObject
                val url = obj.string("url")
                if (!url.startsWith("http://") && !url.startsWith("https://")) return@runCatching null
                val needLogin = obj.get("needLogin")?.takeIf { it.isJsonPrimitive }?.asBoolean ?: true
                val resolution = obj.int("resolution").takeIf { it > 0 } ?: 0
                HhPlay(url, needLogin, resolution)
            }.getOrNull()
        }
        // 只取站点允许当前账号播放的线路；登录后接口会把有权限的高清标成免登录。
        plays.filterNot { it.needLogin }.maxByOrNull { it.resolution }?.url
    }

    private suspend fun hhTest(): Boolean {
        val root = hhGet(
            "/anonymous/video/searchByWordPageable",
            mapOf("keyword" to "测试", "pageNum" to "1", "pageSize" to "1"),
            8_000L
        )
        return root?.int("code") == 200
    }

    suspend fun fetchDetail(id: String, source: SourceConfig): VideoDetail = withContext(Dispatchers.IO) {
        val key = "detail:${source.url}:$id"
        cacheGet<VideoDetail>(key, 60 * 1000L)?.let { return@withContext it }

        if (isUuukaSource(source)) {
            val parsed = uuukaDetail(id, source)
            cachePut(key, parsed)
            return@withContext parsed
        }

        if (isHhSource(source)) {
            val parsed = hhDetail(id, source)
            cachePut(key, parsed)
            return@withContext parsed
        }

        val base = source.url.trimEnd('/')
        val data = cmsJson(cmsUrl(base, "ac=videolist&ids=${enc(id)}"), 10_000L)
        if (data != null) {
            val parsed = runCatching { parseDetail(data, source) }.getOrNull()
            if (parsed != null && parsed.episodes.isNotEmpty()) {
                cachePut(key, parsed)
                return@withContext parsed
            }
        }

        val detailRoot = (source.detail?.trimEnd('/')?.takeIf { it.startsWith("http") }
            ?: originOf(source.url)).trimEnd('/')
        if (detailRoot.startsWith("http")) {
            val html = getText(
                "$detailRoot/index.php/vod/detail/id/$id.html",
                10_000L,
                mapOf("Accept" to "text/html,application/xhtml+xml")
            )
            if (!html.isNullOrBlank()) {
                val parsed = parseDetailHtml(html, source)
                if (parsed.episodes.isNotEmpty()) {
                    cachePut(key, parsed)
                    return@withContext parsed
                }
            }
        }
        throw IllegalStateException("未找到播放资源")
    }

    suspend fun testSource(url: String): Pair<Boolean, Int> = withContext(Dispatchers.IO) {
        val started = System.currentTimeMillis()
        val ok = runCatching {
            if (url.contains("uuuka.com", ignoreCase = true)) {
                getJson("${url.trimEnd('/')}/api/health", 8_000L)
                    ?.get("success")?.takeIf { it.isJsonPrimitive }?.asBoolean == true
            } else if (url.contains("hhduc.com", ignoreCase = true)) {
                hhTest()
            } else {
                val clean = url.trim().trimEnd('/')
                // 不只测首页：能返回视频列表才算真通，避免只有分类壳子的源被当成可用
                val text = getText(cmsUrl(clean, "ac=videolist&pg=1"), 8_000L)
                    ?: getText(cmsUrl(clean, "ac=list"), 8_000L)
                text != null && text.contains("\"list\"")
            }
        }.getOrDefault(false)
        ok to (System.currentTimeMillis() - started).toInt()
    }

    // —————————————————————————— 直播 ——————————————————————————

    suspend fun fetchLivePlaylist(url: String, force: Boolean): LivePlaylistResponse =
        withContext(Dispatchers.IO) {
            val key = "live:playlist:$url"
            if (!force) cacheGet<LivePlaylistResponse>(key, 10 * 60 * 1000L)?.let { return@withContext it }
            val text = getText(url, 20_000L, mapOf("Accept" to "audio/x-mpegurl,text/plain,*/*"))
                ?: throw IllegalStateException("订阅地址请求失败")
            val playlist = parseM3u(text, url)
            cachePut(key, playlist)
            playlist
        }

    private fun parseM3u(text: String, baseUrl: String): LivePlaylistResponse {
        val channels = ArrayList<LiveChannel>()
        val seenUrl = HashSet<String>()
        val seenId = HashSet<String>()
        var pendingName: String? = null
        var pendingAttrs: Map<String, String> = emptyMap()
        var pendingGroup: String? = null
        var txtGroup: String? = null
        var index = 0

        for (rawLine in text.lineSequence()) {
            val line = rawLine.trim()
            if (line.isEmpty()) continue
            if (line.startsWith("#EXTINF", ignoreCase = true)) {
                val meta = line.substringAfter(':', "")
                pendingName = meta.substringAfterLast(',', "").trim().takeIf { it.isNotBlank() }
                pendingAttrs = Regex("([\\w-]+)=\"([^\"]*)\"").findAll(meta).associate {
                    it.groupValues[1].lowercase() to it.groupValues[2]
                }
                continue
            }
            if (line.startsWith("#EXTGRP:", ignoreCase = true)) {
                pendingGroup = line.substringAfter(':', "").trim().takeIf { it.isNotBlank() }
                continue
            }
            if (line.startsWith("#")) continue
            if (pendingName == null && line.contains(',')) {
                val commaIdx = line.indexOf(',')
                val left = line.substring(0, commaIdx).trim()
                val right = line.substring(commaIdx + 1).trim()
                if (right.equals("#genre#", ignoreCase = true)) {
                    txtGroup = left.takeIf { it.isNotBlank() }
                    continue
                }
                if (left.isNotBlank() && right.isNotBlank()) {
                    val candidateUrl = right.split('#')
                        .map { it.trim() }
                        .firstOrNull { it.startsWith("http://") || it.startsWith("https://") }
                    if (candidateUrl != null && seenUrl.add(candidateUrl)) {
                        index++
                        val id = "txt_$index"
                        seenId.add(id)
                        channels.add(
                            LiveChannel(
                                id = id,
                                name = left,
                                url = candidateUrl,
                                logo = null,
                                group = txtGroup,
                                tvgId = id,
                                rawName = left
                            )
                        )
                    }
                    continue
                }
            }
            val name = pendingName ?: continue
            val playUrl = runCatching {
                if (line.startsWith("http://") || line.startsWith("https://")) line
                else URI(baseUrl).resolve(line).toString()
            }.getOrNull() ?: continue
            pendingName = null
            if (!seenUrl.add(playUrl)) continue
            index++
            val rawId = pendingAttrs["tvg-id"].orEmpty().ifBlank { "ch_$index" }
            val id = if (seenId.add(rawId)) rawId else "${rawId}_$index"
            channels.add(
                LiveChannel(
                    id = id,
                    name = name,
                    url = playUrl,
                    logo = pendingAttrs["tvg-logo"]?.takeIf { it.isNotBlank() },
                    group = pendingAttrs["group-title"]?.takeIf { it.isNotBlank() } ?: pendingGroup,
                    tvgId = pendingAttrs["tvg-id"]?.ifBlank { rawId },
                    rawName = pendingAttrs["tvg-name"]?.takeIf { it.isNotBlank() }
                )
            )
        }

        val name = Regex("^#PLAYLIST:(.+)$", RegexOption.MULTILINE).find(text)
            ?.groupValues?.getOrNull(1)?.trim()?.takeIf { it.isNotBlank() }
        val groups = channels.mapNotNull { it.group }.distinct().sorted()
        return LivePlaylistResponse(name = name, channels = channels, groups = groups)
    }

    // —————————————————————————— TVBox 多仓/单仓订阅 ——————————————————————————

    private fun parseLenientJsonObject(raw: String): JsonObject? = runCatching {
        val clean = raw.trimStart('\uFEFF')
        val reader = JsonReader(StringReader(clean)).apply { isLenient = true }
        JsonParser.parseReader(reader).takeIf { it.isJsonObject }?.asJsonObject
    }.getOrNull()

    private fun sha1Short(text: String): String {
        val digest = MessageDigest.getInstance("SHA-1").digest(text.toByteArray(Charsets.UTF_8))
        return hex(digest).take(10)
    }

    private fun extractTvBoxConfig(
        obj: JsonObject,
        outVod: MutableList<SourceConfig>,
        outLive: MutableList<LiveSourceConfig>
    ) {
        obj.array("sites")?.forEach { el ->
            runCatching {
                val site = el.asJsonObject
                val name = site.string("name").trim()
                val api = site.string("api").trim()
                val type = site.int("type")
                if (name.isBlank() || (!api.startsWith("http://") && !api.startsWith("https://"))) return@runCatching
                val lowerApi = api.lowercase()
                if (lowerApi.endsWith(".js") || lowerApi.contains("drpy")) return@runCatching
                val isAppleCms = type == 0 || type == 1 ||
                    lowerApi.contains("provide/vod") || lowerApi.contains("maccms")
                if (!isAppleCms) return@runCatching
                outVod.add(SourceConfig(key = "tvbox_${sha1Short(api)}", name = name, url = api))
            }
        }
        obj.array("lives")?.forEach { el ->
            runCatching {
                val live = el.asJsonObject
                val name = live.string("name").trim().ifBlank { "TVBox 直播源" }
                val url = live.string("url").trim()
                val epg = live.string("epg").trim().takeIf { it.startsWith("http") }
                if (url.startsWith("http://") || url.startsWith("https://")) {
                    outLive.add(LiveSourceConfig(key = "tvboxlive_${sha1Short(url)}", name = name, url = url, epg = epg))
                }
            }
        }
    }

    suspend fun syncTvBoxSubscriptions(
        urls: List<String>
    ): Pair<List<SourceConfig>, List<LiveSourceConfig>> = withContext(Dispatchers.IO) {
        if (urls.isEmpty()) return@withContext emptyList<SourceConfig>() to emptyList()
        val vodList = ArrayList<SourceConfig>()
        val liveList = ArrayList<LiveSourceConfig>()

        val roots = coroutineScope {
            urls.distinct().map { subUrl ->
                async {
                    withTimeoutOrNull(8_000L) {
                        getText(subUrl, 7_000L)?.let(::parseLenientJsonObject)
                    }
                }
            }.awaitAll().filterNotNull()
        }

        val subRepoUrls = ArrayList<String>()
        for (root in roots) {
            extractTvBoxConfig(root, vodList, liveList)
            root.array("urls")?.forEach { el ->
                val u = runCatching { el.asJsonObject.string("url").trim() }.getOrDefault("")
                if (u.startsWith("http://") || u.startsWith("https://")) {
                    subRepoUrls.add(u)
                }
            }
        }

        if (subRepoUrls.isNotEmpty()) {
            val subConfigs = coroutineScope {
                subRepoUrls.distinct().take(6).map { repoUrl ->
                    async {
                        withTimeoutOrNull(8_000L) {
                            getText(repoUrl, 7_000L)?.let(::parseLenientJsonObject)
                        }
                    }
                }.awaitAll().filterNotNull()
            }
            for (cfg in subConfigs) {
                extractTvBoxConfig(cfg, vodList, liveList)
            }
        }

        val dedupVod = vodList.distinctBy { it.url.trim().trimEnd('/').lowercase() }
        val dedupLive = liveList.distinctBy { it.url.trim().lowercase() }
        dedupVod to dedupLive
    }

    suspend fun fetchLiveEpg(epgUrl: String, channel: String): LiveEpgResponse =
        withContext(Dispatchers.IO) {
            val key = "live:epg:$epgUrl"
            var map = cacheGet<Map<String, List<EpgProgram>>>(key, 6 * 60 * 60 * 1000L)
            if (map == null) {
                val bytes = getBytes(epgUrl, 30_000L)
                    ?: return@withContext LiveEpgResponse(channelId = channel)
                val text = decodeMaybeGzip(bytes)
                map = parseXmltv(text)
                cachePut(key, map)
            }
            val programs = map[channel].orEmpty()
            val now = System.currentTimeMillis()
            LiveEpgResponse(
                channelId = channel,
                current = programs.firstOrNull { it.start <= now && it.stop > now },
                next = programs.firstOrNull { it.start > now },
                programs = programs
            )
        }

    private fun decodeMaybeGzip(bytes: ByteArray): String {
        val gzip = bytes.size > 2 && bytes[0] == 0x1f.toByte() && bytes[1] == 0x8b.toByte()
        return if (gzip) {
            GZIPInputStream(ByteArrayInputStream(bytes)).bufferedReader(Charsets.UTF_8).readText()
        } else {
            String(bytes, Charsets.UTF_8)
        }
    }

    private fun parseXmltv(text: String): Map<String, List<EpgProgram>> {
        val out = HashMap<String, MutableList<EpgProgram>>()
        val regex = Regex("<programme\\b([^>]*)>(.*?)</programme>", setOf(RegexOption.DOT_MATCHES_ALL))
        val attrsRegex = Regex("([\\w:-]+)=\"([^\"]*)\"")
        for (match in regex.findAll(text)) {
            val attrs = attrsRegex.findAll(match.groupValues[1]).associate {
                it.groupValues[1].lowercase() to it.groupValues[2]
            }
            val channel = attrs["channel"] ?: continue
            val start = parseXmlTime(attrs["start"]) ?: continue
            val stop = parseXmlTime(attrs["stop"]) ?: continue
            if (stop <= start) continue
            val body = match.groupValues[2]
            val title = Regex("<title[^>]*>(.*?)</title>", setOf(RegexOption.DOT_MATCHES_ALL))
                .find(body)?.groupValues?.getOrNull(1)?.let(::decodeXmlEntities)?.trim().orEmpty()
            if (title.isBlank()) continue
            val desc = Regex("<desc[^>]*>(.*?)</desc>", setOf(RegexOption.DOT_MATCHES_ALL))
                .find(body)?.groupValues?.getOrNull(1)?.let(::decodeXmlEntities)?.trim()?.takeIf { it.isNotBlank() }
            out.getOrPut(channel) { mutableListOf() }.add(
                EpgProgram(channelId = channel, start = start, stop = stop, title = title, desc = desc)
            )
        }
        val now = System.currentTimeMillis()
        return out.mapValues { (_, list) ->
            list.filter { it.stop >= now - 60 * 60 * 1000L && it.start <= now + 24 * 60 * 60 * 1000L }
                .sortedBy { it.start }
        }.filterValues { it.isNotEmpty() }
    }

    private fun parseXmlTime(raw: String?): Long? {
        if (raw.isNullOrBlank()) return null
        val value = raw.trim()
        val patterns = listOf("yyyyMMddHHmmss Z", "yyyyMMddHHmmss")
        for (pattern in patterns) {
            val parsed = runCatching {
                val format = SimpleDateFormat(pattern, Locale.US)
                format.timeZone = TimeZone.getTimeZone("UTC")
                format.parse(value)?.time
            }.getOrNull()
            if (parsed != null) return parsed
        }
        return null
    }

    private fun decodeXmlEntities(value: String): String = value
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")

    // —————————————————————————— 版本 ——————————————————————————

    suspend fun checkVersion(): VersionInfo = withContext(Dispatchers.IO) {
        val current = BuildConfig.VERSION_NAME
        val obj = runCatching {
            getJson(
                "https://api.github.com/repos/wangcongwang/LibreTV/releases/latest",
                6_000L,
                mapOf("Accept" to "application/vnd.github+json"),
                userAgent = "LibreTV-Updater"
            )
        }.getOrNull()
        val tag = obj?.string("tag_name")?.removePrefix("v").orEmpty()
        var latest = if (tag.isNotBlank() && compareVersion(tag, current) > 0) tag else current
        // 没有 GitHub Release 时看 main 分支 package.json 的版本号（bump-version.sh 会同步更新）
        if (compareVersion(latest, current) <= 0) {
            val pkgUrls = listOf(
                "https://raw.githubusercontent.com/wangcongwang/LibreTV/main/package.json",
                "https://ghfast.top/https://raw.githubusercontent.com/wangcongwang/LibreTV/main/package.json"
            )
            for (u in pkgUrls) {
                val pkg = runCatching { getJson(u, 6_000L) }.getOrNull()
                val v = pkg?.string("version")?.removePrefix("v").orEmpty()
                if (v.isNotBlank() && compareVersion(v, current) > 0) {
                    latest = v
                    break
                }
            }
        }
        val assets = obj?.array("assets")
        var apk = assets?.mapNotNull { element ->
            runCatching {
                val asset = element.asJsonObject
                val name = asset.string("name")
                if (name.endsWith(".apk", ignoreCase = true)) asset.string("browser_download_url") else null
            }.getOrNull()
        }?.firstOrNull()
        // 兜底：官方服务器上的静态 APK（deploy 时同步上传，在线更新直接下载）
        if (apk.isNullOrBlank()) {
            apk = "http://59.80.20.98:8081/downloads/" +
                (if (com.yingxiaoji.app.TvSupport.isTvFlavor) "yxj-android-tv.apk" else "yxj-android-phone.apk")
        }
        VersionInfo(
            currentVersion = current,
            latestVersion = latest,
            hasUpdate = compareVersion(latest, current) > 0,
            releaseUrl = obj?.string("html_url").orEmpty(),
            apkUrl = apk,
            notes = obj?.string("body").orEmpty().take(200)
        )
    }

    private fun compareVersion(a: String, b: String): Int {
        val pa = a.removePrefix("v").split("-").first().split(".").map { it.toIntOrNull() ?: 0 }
        val pb = b.removePrefix("v").split("-").first().split(".").map { it.toIntOrNull() ?: 0 }
        val len = maxOf(pa.size, pb.size)
        for (i in 0 until len) {
            val diff = (pa.getOrNull(i) ?: 0) - (pb.getOrNull(i) ?: 0)
            if (diff != 0) return diff
        }
        return 0
    }
}
