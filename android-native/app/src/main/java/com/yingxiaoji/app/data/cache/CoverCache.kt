package com.yingxiaoji.app.data.cache

import android.content.Context
import android.util.LruCache
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.util.concurrent.ConcurrentHashMap

/**
 * 封面图本地缓存（持久化）。
 *
 * 剧集海报、音乐/歌单封面等图片下载一次后落到 filesDir/cover_cache，
 * files 目录不会被系统当缓存清理，后续启动、切页、重新搜索都直接读本地文件。
 *
 * 另外持久缓存 "/api/cover?..." 这类“需要二次解析”的封面地址到真实图床 URL 的映射，
 * 避免每次进页面都对同一首歌重复请求解析接口，也保证离线/接口抖动时封面还在。
 */
object CoverCache {
    private const val DIR_NAME = "cover_cache"
    private const val MAX_BYTES = 400L * 1024L * 1024L
    private const val TRIM_TO_BYTES = 320L * 1024L * 1024L
    private const val PREFS_NAME = "cover_url_map"

    private val memory = object : LruCache<String, File>(200) {
        override fun sizeOf(key: String, value: File): Int = 1
    }
    private val locks = ConcurrentHashMap<String, Any>()

    private fun dir(context: Context): File {
        val target = File(context.filesDir, DIR_NAME)
        if (!target.exists()) {
            target.mkdirs()
            // 老版本缓存在 cacheDir 下，系统可能随时清掉；首次启动迁移过来，尽量保留已有封面
            runCatching {
                val legacy = File(context.cacheDir, DIR_NAME)
                legacy.listFiles()?.forEach { f ->
                    if (f.isFile && f.length() > 0) {
                        runCatching { f.copyTo(File(target, f.name), overwrite = true) }
                    }
                }
            }
        }
        return target
    }

    private fun keyOf(url: String): String = runCatching {
        val digest = java.security.MessageDigest.getInstance("MD5").digest(url.toByteArray())
        digest.joinToString("") { "%02x".format(it) }
    }.getOrElse { url.hashCode().toUInt().toString(16) }

    private fun fileOf(context: Context, url: String): File = File(dir(context), keyOf(url))

    /** 同步读取已缓存文件；只要有文件就一直用，避免过期后封面变空。 */
    fun peek(context: Context, url: String?): File? {
        if (url.isNullOrBlank()) return null
        if (!url.startsWith("http", ignoreCase = true)) return null
        val cached = memory.get(url)
        if (cached != null && cached.exists() && cached.length() > 0L) return cached
        val f = fileOf(context, url)
        if (!f.exists() || f.length() <= 0L) return null
        memory.put(url, f)
        return f
    }

    /** 读取缓存；未命中则下载并落盘。失败返回 null。 */
    suspend fun fetch(context: Context, client: OkHttpClient, url: String?): File? {
        if (url.isNullOrBlank()) return null
        if (!url.startsWith("http", ignoreCase = true)) return null

        peek(context, url)?.let { return it }

        val lock = locks.getOrPut(url) { Any() }
        return withContext(Dispatchers.IO) {
            try {
                synchronized(lock) {
                    val target = fileOf(context, url)
                    if (target.exists() && target.length() > 0L) {
                        memory.put(url, target)
                        return@synchronized target
                    }
                    download(client, url, target)
                }
            } finally {
                locks.remove(url, lock)
            }
        }
    }

    // —— “/api/cover?...” → 真实图床地址 的持久映射 ——

    private fun prefs(context: Context) = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun peekResolved(context: Context, raw: String?): String? {
        if (raw.isNullOrBlank()) return null
        return runCatching { prefs(context).getString(keyOf(raw), null)?.takeIf { it.startsWith("http") } }.getOrNull()
    }

    fun saveResolved(context: Context, raw: String, resolved: String) {
        if (raw.isBlank() || !resolved.startsWith("http", ignoreCase = true)) return
        runCatching { prefs(context).edit().putString(keyOf(raw), resolved).apply() }
    }

    private fun download(client: OkHttpClient, url: String, target: File): File? {
        val tmp = File(target.parentFile, target.name + ".tmp")
        return runCatching {
            val host = runCatching { java.net.URI(url).host.orEmpty() }.getOrDefault("")
            val builder = Request.Builder()
                .url(url)
                .header("Accept", "image/avif,image/webp,image/apng,image/*,*/*;q=0.8")
                .header("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/122.0.0.0 Safari/537.36")
            // 豆瓣图床没有 Referer 会直接 418，按域名补上；其它图床用自身站点做 Referer，兼容防盗链。
            when {
                host.endsWith("doubanio.com") -> builder.header("Referer", "https://movie.douban.com/")
                host.isNotBlank() -> builder.header("Referer", "https://$host/")
            }
            val request = builder.get().build()
            client.newCall(request).execute().use { res ->
                if (!res.isSuccessful) return null
                val body = res.body ?: return null
                val type = res.header("Content-Type").orEmpty()
                if (type.startsWith("text/") || type.contains("json")) return null
                body.byteStream().use { input ->
                    tmp.outputStream().use { output -> input.copyTo(output, 64 * 1024) }
                }
            }
            if (!tmp.exists() || tmp.length() <= 0L) {
                tmp.delete()
                return null
            }
            if (target.exists()) target.delete()
            if (!tmp.renameTo(target)) {
                tmp.copyTo(target, overwrite = true)
                tmp.delete()
            }
            memory.put(url, target)
            trim(target.parentFile)
            target
        }.getOrElse {
            tmp.delete()
            null
        }
    }

    private fun trim(folder: File?) {
        if (folder == null) return
        val files = folder.listFiles()?.filter { it.isFile } ?: return
        var total = files.sumOf { it.length() }
        if (total <= MAX_BYTES) return
        files.sortedBy { it.lastModified() }.forEach { f ->
            if (total <= TRIM_TO_BYTES) return@forEach
            total -= f.length()
            f.delete()
        }
    }
}
