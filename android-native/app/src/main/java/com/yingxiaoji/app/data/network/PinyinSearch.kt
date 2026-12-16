package com.yingxiaoji.app.data.network

import android.icu.text.Transliterator
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import java.net.URLEncoder
import java.nio.charset.Charset
import java.text.Normalizer
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

/**
 * TV 搜索增强：
 * 1) 拼音首字母/拼音查询（如 xyj、xizhi）→ 通过百度联想转成中文片名候选，再拿候选去搜片源；
 * 2) 本地匹配：包含、拼音首字母、全拼、隔字模糊（子序列）都能命中。
 */
object PinyinSearch {
    private val client: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(4, TimeUnit.SECONDS)
            .readTimeout(4, TimeUnit.SECONDS)
            .build()
    }
    private val latinQuery = Regex("^[a-z0-9]+$")
    private val stripRegex = Regex("[\\s·:：\\-—()（）《》\\[\\]【】.,，。!！?？、'\"“”‘’]")

    fun isPinyinQuery(q: String): Boolean {
        val s = q.trim().lowercase()
        if (s.length !in 2..30) return false
        return latinQuery.matches(s) && s.any { it in 'a'..'z' }
    }

    /** 拼音/首字母 → 中文片名候选（百度 suggest，GBK 解码） */
    suspend fun candidates(query: String): List<String> = withContext(Dispatchers.IO) {
        val q = query.trim()
        if (!isPinyinQuery(q)) return@withContext emptyList()
        runCatching {
            val url = "https://suggestion.baidu.com/su?wd=${URLEncoder.encode(q, "UTF-8")}&p=3&cb="
            val req = Request.Builder().url(url)
                .header("User-Agent", "Mozilla/5.0 (Linux; Android 12; TV) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36")
                .build()
            client.newCall(req).execute().use { res ->
                val bytes = res.body?.bytes() ?: return@use emptyList<String>()
                val text = String(bytes, Charset.forName("GBK"))
                val start = text.indexOf('[')
                val end = text.lastIndexOf(']')
                if (start < 0 || end <= start) return@use emptyList<String>()
                val arr = text.substring(start + 1, end)
                Regex("\"([^\"]+)\"").findAll(arr)
                    .map { it.groupValues[1] }
                    .filter { s ->
                        s.any { it.code in 0x4E00..0x9FFF } && s.length <= 12 &&
                            !s.contains("意思") && !s.contains("什么") && !s.contains("为什么") &&
                            !s.contains("怎么") && !s.contains("网站") && !s.contains("下载")
                    }
                    .distinct()
                    .take(4)
                    .toList()
            }
        }.getOrDefault(emptyList())
    }

    // ---------------- 本地匹配：拼音首字母 / 全拼 / 模糊 ----------------
    private val hanLatin: Transliterator? by lazy {
        runCatching { Transliterator.getInstance("Han-Latin") }.getOrNull()
    }
    private val initialsCache = ConcurrentHashMap<String, String>()
    private val pinyinCache = ConcurrentHashMap<String, String>()

    private fun syllables(text: String): List<String> {
        val t = hanLatin ?: return emptyList()
        val raw = runCatching { t.transliterate(text) }.getOrDefault("")
        if (raw.isEmpty()) return emptyList()
        val plain = Normalizer.normalize(raw.lowercase(), Normalizer.Form.NFD).replace(Regex("\\p{M}+"), "")
        return plain.split(Regex("[^a-z0-9]+")).filter { it.isNotEmpty() }
    }

    /** 中文片名的拼音首字母（西游记 → xyj） */
    fun initialsOf(text: String): String = initialsCache.getOrPut(text) {
        syllables(text).mapNotNull { syl -> syl.firstOrNull { it in 'a'..'z' || it in '0'..'9' } }.joinToString("")
    }

    /** 中文片名的全拼（西游记 → xiyouji） */
    fun pinyinOf(text: String): String = pinyinCache.getOrPut(text) {
        syllables(text).joinToString("")
    }

    private fun normalize(s: String): String = s.trim().lowercase().replace(stripRegex, "")

    private fun isSubsequence(q: String, t: String): Boolean {
        var i = 0
        for (c in t) {
            if (i < q.length && q[i] == c) i++
        }
        return i == q.length
    }

    /** 片名是否匹配关键词：包含 / 拼音首字母 / 全拼 / 隔字模糊 */
    fun matches(query: String, title: String): Boolean {
        val q = normalize(query)
        if (q.isEmpty()) return true
        val t = normalize(title)
        if (t.isEmpty()) return false
        if (t.contains(q)) return true
        val isLatin = q.all { it in 'a'..'z' || it in '0'..'9' }
        if (isLatin) {
            if (initialsOf(title).contains(q)) return true
            if (pinyinOf(title).contains(q)) return true
        } else if (q.length >= 2) {
            // 隔字模糊：如“庆年”能匹配“庆余年”
            if (isSubsequence(q, t)) return true
        }
        return false
    }
}