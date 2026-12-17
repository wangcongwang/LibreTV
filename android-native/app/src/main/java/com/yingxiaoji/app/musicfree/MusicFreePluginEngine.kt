package com.yingxiaoji.app.musicfree

import android.annotation.SuppressLint
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.webkit.WebViewClient
import com.google.gson.Gson
import com.google.gson.JsonParser
import com.yingxiaoji.app.data.model.MusicFreePluginItem
import com.yingxiaoji.app.data.model.Track
import com.yingxiaoji.app.data.network.ApiClient
import com.yingxiaoji.app.data.store.AppConstants
import com.yingxiaoji.app.data.store.AppStore
import kotlinx.coroutines.*
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.File
import java.net.URLEncoder
import java.util.Calendar
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.locks.ReentrantLock

class MusicFreePluginEngine(
    private val context: Context,
    private val api: ApiClient,
    private val store: AppStore
) {
    private val gson = Gson()
    private val mainHandler = Handler(Looper.getMainLooper())
    private val ioScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val callSeq = AtomicLong(1L)
    private val pendingCalls = ConcurrentHashMap<String, CompletableDeferred<String>>()
    private val loadedPlugins = ConcurrentHashMap.newKeySet<String>()
    private val urlCache = ConcurrentHashMap<String, String>()
    private val lyricCache = ConcurrentHashMap<String, String>()
    private val pluginCacheDir: File by lazy {
        File(context.filesDir, "musicfree_plugins").apply { mkdirs() }
    }
    private val subscriptionSyncGate = ReentrantLock()

    private fun isSameLocalDay(a: Long, b: Long): Boolean {
        if (a <= 0L) return false
        val ca = Calendar.getInstance().apply { timeInMillis = a }
        val cb = Calendar.getInstance().apply { timeInMillis = b }
        return ca.get(Calendar.YEAR) == cb.get(Calendar.YEAR) &&
            ca.get(Calendar.DAY_OF_YEAR) == cb.get(Calendar.DAY_OF_YEAR)
    }

    @Volatile
    private var webView: WebView? = null
    @Volatile
    private var readyDeferred: CompletableDeferred<Boolean>? = null
    private val initLock = Any()

    private fun md5(input: String): String {
        val digest = MessageDigest.getInstance("MD5").digest(input.toByteArray(Charsets.UTF_8))
        return digest.joinToString("") { "%02x".format(it) }
    }

    private fun toB64(text: String): String =
        Base64.encodeToString(text.toByteArray(Charsets.UTF_8), Base64.NO_WRAP)

    private suspend fun ensureReady(): WebView = withContext(Dispatchers.Main) {
        webView?.let { wv ->
            val def = readyDeferred
            if (def != null && def.isCompleted) return@withContext wv
            def?.await()
            return@withContext wv
        }
        val def = synchronized(initLock) {
            readyDeferred ?: CompletableDeferred<Boolean>().also { readyDeferred = it }
        }
        if (webView == null) {
            @SuppressLint("SetJavaScriptEnabled")
            val wv = WebView(context.applicationContext).apply {
                settings.javaScriptEnabled = true
                settings.domStorageEnabled = true
                settings.allowFileAccess = false
                settings.allowContentAccess = false
                addJavascriptInterface(JsBridge(), "AndroidBridge")
                webViewClient = object : WebViewClient() {
                    override fun onPageFinished(view: WebView?, url: String?) {
                        def.complete(true)
                    }
                }
            }
            webView = wv
            val html = buildBootstrapHtml()
            wv.loadDataWithBaseURL("https://musicfree.local/", html, "text/html", "utf-8", null)
        }
        withTimeoutOrNull(10_000L) { def.await() }
        webView!!
    }

    private fun evalJs(script: String) {
        val wv = webView ?: return
        mainHandler.post {
            wv.evaluateJavascript(script, null)
        }
    }

    private inner class JsBridge {
        @JavascriptInterface
        fun httpRequest(callbackId: String, reqJson: String) {
            ioScope.launch {
                try {
                    val obj = JsonParser.parseString(reqJson).asJsonObject
                    val method = (obj.get("method")?.takeIf { it.isJsonPrimitive }?.asString ?: "GET").uppercase()
                    var url = obj.get("url")?.takeIf { it.isJsonPrimitive }?.asString.orEmpty()
                    val baseURL = obj.get("baseURL")?.takeIf { it.isJsonPrimitive }?.asString.orEmpty()
                    if (baseURL.isNotBlank() && !url.startsWith("http://") && !url.startsWith("https://")) {
                        url = baseURL.trimEnd('/') + "/" + url.trimStart('/')
                    }
                    if (!url.startsWith("http://") && !url.startsWith("https://")) {
                        val errB64 = toB64("Invalid URL: $url")
                        evalJs("window.__mfHttpReject('$callbackId', '$errB64')")
                        return@launch
                    }

                    // Append params
                    val paramsEl = obj.get("params")
                    if (paramsEl != null && paramsEl.isJsonObject) {
                        val sb = StringBuilder()
                        paramsEl.asJsonObject.entrySet().forEach { (k, v) ->
                            if (!v.isJsonNull) {
                                if (sb.isNotEmpty()) sb.append("&")
                                val vStr = if (v.isJsonPrimitive) v.asString else v.toString()
                                sb.append(URLEncoder.encode(k, "UTF-8")).append("=").append(URLEncoder.encode(vStr, "UTF-8"))
                            }
                        }
                        if (sb.isNotEmpty()) {
                            url += if (url.contains("?")) "&$sb" else "?$sb"
                        }
                    }

                    val reqBuilder = Request.Builder().url(url)
                    var contentType = "application/json; charset=utf-8"
                    var hasUa = false
                    val headersEl = obj.get("headers")
                    if (headersEl != null && headersEl.isJsonObject) {
                        headersEl.asJsonObject.entrySet().forEach { (k, v) ->
                            if (!v.isJsonNull) {
                                val valStr = if (v.isJsonPrimitive) v.asString else v.toString()
                                if (k.equals("Content-Type", ignoreCase = true)) contentType = valStr
                                if (k.equals("User-Agent", ignoreCase = true)) hasUa = true
                                reqBuilder.header(k, valStr)
                            }
                        }
                    }
                    if (!hasUa) {
                        reqBuilder.header(
                            "User-Agent",
                            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
                        )
                    }

                    if (method != "GET" && method != "HEAD") {
                        val dataEl = obj.get("data")
                        val bodyStr = when {
                            dataEl == null || dataEl.isJsonNull -> ""
                            dataEl.isJsonPrimitive -> dataEl.asString
                            dataEl.isJsonObject && contentType.contains("application/x-www-form-urlencoded", ignoreCase = true) -> {
                                dataEl.asJsonObject.entrySet().joinToString("&") { (k, v) ->
                                    val vs = if (v.isJsonNull) "" else if (v.isJsonPrimitive) v.asString else v.toString()
                                    "${URLEncoder.encode(k, "UTF-8")}=${URLEncoder.encode(vs, "UTF-8")}"
                                }
                            }
                            else -> dataEl.toString()
                        }
                        reqBuilder.method(method, bodyStr.toRequestBody(contentType.toMediaTypeOrNull()))
                    } else {
                        reqBuilder.get()
                    }

                    val timeoutMs = obj.get("timeout")?.takeIf { it.isJsonPrimitive }?.asLong ?: 15_000L
                    val client = if (timeoutMs in 2000..60_000) {
                        api.okHttp.newBuilder()
                            .connectTimeout(timeoutMs, java.util.concurrent.TimeUnit.MILLISECONDS)
                            .readTimeout(timeoutMs, java.util.concurrent.TimeUnit.MILLISECONDS)
                            .build()
                    } else api.okHttp

                    client.newCall(reqBuilder.build()).execute().use { res ->
                        val responseType = obj.get("responseType")?.takeIf { it.isJsonPrimitive }?.asString ?: ""
                        val rawBytes = res.body?.bytes() ?: ByteArray(0)
                        val respHeaders = mutableMapOf<String, String>()
                        res.headers.forEach { (k, v) ->
                            val lk = k.lowercase()
                            respHeaders[lk] = if (respHeaders.containsKey(lk)) "${respHeaders[lk]}; $v" else v
                        }
                        val payload = if (responseType == "arraybuffer") {
                            mapOf(
                                "status" to res.code,
                                "statusText" to res.message,
                                "headers" to respHeaders,
                                "dataBase64" to Base64.encodeToString(rawBytes, Base64.NO_WRAP)
                            )
                        } else {
                            mapOf(
                                "status" to res.code,
                                "statusText" to res.message,
                                "headers" to respHeaders,
                                "dataText" to String(rawBytes, Charsets.UTF_8)
                            )
                        }
                        val b64 = toB64(gson.toJson(payload))
                        evalJs("window.__mfHttpResolve('$callbackId', '$b64')")
                    }
                } catch (e: Throwable) {
                    val errB64 = toB64(e.message ?: "HTTP error")
                    evalJs("window.__mfHttpReject('$callbackId', '$errB64')")
                }
            }
        }

        @JavascriptInterface
        fun onCallResolve(callId: String, b64Result: String) {
            val decoded = runCatching { String(Base64.decode(b64Result, Base64.DEFAULT), Charsets.UTF_8) }
                .getOrDefault("{}")
            pendingCalls.remove(callId)?.complete(decoded)
        }

        @JavascriptInterface
        fun onCallReject(callId: String, b64Err: String) {
            val decoded = runCatching { String(Base64.decode(b64Err, Base64.DEFAULT), Charsets.UTF_8) }
                .getOrDefault("Plugin error")
            pendingCalls.remove(callId)?.completeExceptionally(IllegalStateException(decoded))
        }
    }

    suspend fun syncSubscriptions(force: Boolean = false): List<MusicFreePluginItem> = withContext(Dispatchers.IO) {
        val subs = store.musicFreeSubscriptions.value
        val existingMap = store.musicFreePlugins.value
            .filterNot { it.name.trim().lowercase() in AppConstants.HIDDEN_AUDIO_PLUGIN_NAMES }
            .associateBy { it.url }
        if (!force && existingMap.isNotEmpty() && isSameLocalDay(store.lastMusicFreeSyncAt(), System.currentTimeMillis())) {
            return@withContext existingMap.values.toList()
        }
        // 启动与回到前台可能同时触发，避免重复请求上游
        if (!subscriptionSyncGate.tryLock()) return@withContext store.musicFreePlugins.value
        try {
        val fetched = subs.map { subUrl ->
            async {
                runCatching {
                    val req = Request.Builder()
                        .url(subUrl)
                        .header("User-Agent", "Mozilla/5.0")
                        .get()
                        .build()
                    api.okHttp.newCall(req).execute().use { res ->
                        if (!res.isSuccessful) return@use emptyList<MusicFreePluginItem>()
                        val body = res.body?.string().orEmpty()
                        val obj = JsonParser.parseString(body).asJsonObject
                        val arr = obj.getAsJsonArray("plugins") ?: return@use emptyList<MusicFreePluginItem>()
                        arr.mapNotNull { el ->
                            runCatching {
                                val p = el.asJsonObject
                                val name = p.get("name")?.asString?.trim().orEmpty()
                                val url = p.get("url")?.asString?.trim().orEmpty()
                                val version = p.get("version")?.asString?.trim().orEmpty()
                                if (name.isBlank() || url.isBlank()) return@runCatching null
                                if (name.trim().lowercase() in AppConstants.HIDDEN_AUDIO_PLUGIN_NAMES) return@runCatching null
                                val prev = existingMap[url]
                                // 除了手动关掉的，新同步到的音频插件默认全部启用
                                val enabled = prev?.enabled ?: true
                                MusicFreePluginItem(
                                    name = name,
                                    url = url,
                                    version = version.ifBlank { "0.0.0" },
                                    subscriptionUrl = subUrl,
                                    enabled = enabled
                                )
                            }.getOrNull()
                        }
                    }
                }.getOrDefault(emptyList())
            }
        }.awaitAll().flatten()

        if (fetched.isEmpty()) return@withContext existingMap.values.toList()

        // 去重：优先保留 Huibq 源（较新版 0.3.0）或靠后的同名插件，同时保留所有不同 URL
        val dedupedByUrl = LinkedHashMap<String, MusicFreePluginItem>()
        fetched.forEach { item ->
            dedupedByUrl[item.url] = item
        }
        // 如果同一名称来自多个订阅源，默认只启用其中一个（优先 fastly.jsdelivr.net/gh/Huibq）
        val seenEnabledNames = HashSet<String>()
        val finalList = dedupedByUrl.values.sortedByDescending {
            it.url.contains("Huibq/keep-alive")
        }.map { item ->
            if (item.enabled && !seenEnabledNames.add(item.name)) {
                item.copy(enabled = false)
            } else {
                item
            }
        }
        store.setMusicFreePlugins(finalList)
        store.markMusicFreeSynced()
        finalList
        } finally {
            subscriptionSyncGate.unlock()
        }
    }

    private suspend fun fetchPluginScript(plugin: MusicFreePluginItem): String? = withContext(Dispatchers.IO) {
        val cacheFile = File(pluginCacheDir, "${md5(plugin.url)}_${plugin.version}.js")
        if (cacheFile.exists() && cacheFile.length() > 64) {
            return@withContext runCatching { cacheFile.readText(Charsets.UTF_8) }.getOrNull()
        }
        runCatching {
            val req = Request.Builder()
                .url(plugin.url)
                .header("User-Agent", "Mozilla/5.0")
                .get()
                .build()
            api.okHttp.newCall(req).execute().use { res ->
                if (!res.isSuccessful) return@use null
                val code = res.body?.string().orEmpty()
                if (code.length < 32) return@use null
                runCatching { cacheFile.writeText(code, Charsets.UTF_8) }
                code
            }
        }.getOrNull()
    }

    private suspend fun ensurePluginLoaded(plugin: MusicFreePluginItem): Boolean {
        val key = plugin.name
        if (key in loadedPlugins) return true
        val script = fetchPluginScript(plugin) ?: return false
        ensureReady()
        val callId = "reg_${callSeq.getAndIncrement()}"
        val def = CompletableDeferred<String>()
        pendingCalls[callId] = def
        val keyB64 = toB64(key)
        val codeB64 = toB64(script)
        evalJs("window.__mfRegisterPlugin('$callId', '$keyB64', '$codeB64')")
        return runCatching {
            withTimeout(5_000L) { def.await() }
            loadedPlugins.add(key)
            true
        }.getOrDefault(false)
    }

    private suspend fun invokePluginMethod(
        plugin: MusicFreePluginItem,
        method: String,
        argsJsonArray: String,
        timeoutMs: Long = 9_000L
    ): String? {
        if (!ensurePluginLoaded(plugin)) return null
        val callId = "call_${callSeq.getAndIncrement()}"
        val def = CompletableDeferred<String>()
        pendingCalls[callId] = def
        val keyB64 = toB64(plugin.name)
        val argsB64 = toB64(argsJsonArray)
        evalJs("window.__mfInvoke('$callId', '$keyB64', '$method', '$argsB64')")
        return runCatching {
            withTimeout(timeoutMs) { def.await() }
        }.getOrNull()
    }

    suspend fun search(query: String, page: Int = 1, maxPlugins: Int = 8): List<Track> = withContext(Dispatchers.IO) {
        val kw = query.trim()
        if (kw.isBlank()) return@withContext emptyList()
        var enabled = store.getEnabledMusicFreePlugins()
        if (enabled.isEmpty() && store.musicFreePlugins.value.isEmpty()) {
            syncSubscriptions(force = false)
            enabled = store.getEnabledMusicFreePlugins()
        }
        if (enabled.isEmpty()) return@withContext emptyList()

        val targets = enabled.take(maxPlugins)
        val argsJson = gson.toJson(listOf(kw, page, "music"))
        val results = targets.map { plugin ->
            async {
                val raw = withTimeoutOrNull(9_000L) {
                    invokePluginMethod(plugin, "search", argsJson, 8_500L)
                } ?: return@async emptyList<Track>()
                parseSearchTracks(plugin, raw)
            }
        }.awaitAll().flatten()

        results
    }

    private fun parseSearchTracks(plugin: MusicFreePluginItem, rawJson: String): List<Track> {
        return runCatching {
            val root = JsonParser.parseString(rawJson)
            val arr = when {
                root.isJsonObject -> root.asJsonObject.getAsJsonArray("data")
                root.isJsonArray -> root.asJsonArray
                else -> null
            } ?: return emptyList()

            arr.mapNotNull { el ->
                if (!el.isJsonObject) return@mapNotNull null
                val o = el.asJsonObject
                val id = o.get("id")?.takeIf { it.isJsonPrimitive }?.asString
                    ?: o.get("songmid")?.takeIf { it.isJsonPrimitive }?.asString
                    ?: o.get("mid")?.takeIf { it.isJsonPrimitive }?.asString
                    ?: o.get("bvid")?.takeIf { it.isJsonPrimitive }?.asString
                    ?: return@mapNotNull null
                val title = o.get("title")?.takeIf { it.isJsonPrimitive }?.asString
                    ?: o.get("name")?.takeIf { it.isJsonPrimitive }?.asString
                    ?: return@mapNotNull null
                if (title.isBlank()) return@mapNotNull null
                val artist = o.get("artist")?.takeIf { it.isJsonPrimitive }?.asString.orEmpty()
                val album = o.get("album")?.takeIf { it.isJsonPrimitive }?.asString.orEmpty()
                val artwork = o.get("artwork")?.takeIf { it.isJsonPrimitive }?.asString
                    ?: o.get("cover")?.takeIf { it.isJsonPrimitive }?.asString
                val directUrl = o.get("url")?.takeIf { it.isJsonPrimitive }?.asString
                    ?.takeIf { it.startsWith("http") }
                val dur = o.get("duration")?.takeIf { it.isJsonPrimitive }?.let {
                    runCatching { it.asDouble.toInt() }.getOrNull()
                }
                Track(
                    id = id,
                    name = title,
                    artist = artist,
                    album = album,
                    source = "mf:${plugin.name}",
                    duration = dur,
                    cover = artwork?.takeIf { it.startsWith("http") },
                    previewUrl = directUrl,
                    extraJson = o.toString()
                )
            }
        }.getOrDefault(emptyList())
    }

    suspend fun getMediaSource(track: Track, preferredQuality: String = "high"): String? = withContext(Dispatchers.IO) {
        if (!track.previewUrl.isNullOrBlank()) return@withContext track.previewUrl
        val pluginName = track.source.removePrefix("mf:")
        val plugin = store.musicFreePlugins.value.find { it.name == pluginName } ?: return@withContext null
        val cacheKey = "${plugin.name}:${track.id}"
        urlCache[cacheKey]?.let { return@withContext it }

        val itemJson = track.extraJson ?: gson.toJson(
            mapOf(
                "id" to track.id,
                "title" to track.name,
                "artist" to track.artist,
                "album" to track.album,
                "artwork" to track.cover
            )
        )
        val qualities = listOf(preferredQuality, "standard", "low", "super").distinct()
        for (q in qualities) {
            val argsJson = "[$itemJson, ${gson.toJson(q)}]"
            val raw = invokePluginMethod(plugin, "getMediaSource", argsJson, 10_000L) ?: continue
            val resolved = runCatching {
                val obj = JsonParser.parseString(raw).asJsonObject
                obj.get("url")?.takeIf { it.isJsonPrimitive }?.asString?.takeIf { it.startsWith("http") }
            }.getOrNull()
            if (!resolved.isNullOrBlank()) {
                urlCache[cacheKey] = resolved
                return@withContext resolved
            }
        }
        null
    }

    suspend fun getLyric(track: Track): String? = withContext(Dispatchers.IO) {
        val pluginName = track.source.removePrefix("mf:")
        val plugin = store.musicFreePlugins.value.find { it.name == pluginName } ?: return@withContext null
        val cacheKey = "${plugin.name}:${track.id}"
        lyricCache[cacheKey]?.let { return@withContext it }

        val itemJson = track.extraJson ?: gson.toJson(
            mapOf(
                "id" to track.id,
                "title" to track.name,
                "artist" to track.artist,
                "album" to track.album
            )
        )
        val raw = invokePluginMethod(plugin, "getLyric", "[$itemJson]", 8_000L) ?: return@withContext null
        val lrc = runCatching {
            val obj = JsonParser.parseString(raw).asJsonObject
            val rawLrc = obj.get("rawLrc")?.takeIf { it.isJsonPrimitive }?.asString?.takeIf { it.isNotBlank() }
            if (!rawLrc.isNullOrBlank()) return@runCatching rawLrc
            val lrcUrl = obj.get("lyric")?.takeIf { it.isJsonPrimitive }?.asString?.takeIf { it.startsWith("http") }
            if (!lrcUrl.isNullOrBlank()) {
                api.okHttp.newCall(Request.Builder().url(lrcUrl).get().build()).execute().use { res ->
                    if (res.isSuccessful) res.body?.string()?.takeIf { it.isNotBlank() } else null
                }
            } else null
        }.getOrNull()
        if (!lrc.isNullOrBlank()) lyricCache[cacheKey] = lrc
        lrc
    }

    private fun buildBootstrapHtml(): String {
        val cryptoJs = runCatching {
            context.assets.open("musicfree/crypto-js.min.js").bufferedReader().use { it.readText() }
        }.getOrDefault("")

        return """
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body>
<script>
$cryptoJs
</script>
<script>
(function() {
  function b64ToUtf8(b64) {
    var bin = atob(b64);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
  }
  function utf8ToB64(str) {
    var bytes = new TextEncoder().encode(str || '');
    var bin = '';
    var chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  // —— HTTP Bridge (axios) ——
  var httpSeq = 1;
  var httpPending = {};
  window.__mfHttpResolve = function(id, b64) {
    var p = httpPending[id];
    if (!p) return;
    delete httpPending[id];
    try {
      var res = JSON.parse(b64ToUtf8(b64));
      if (res.dataBase64 !== undefined) {
        var bin = atob(res.dataBase64);
        var buf = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
        res.data = buf.buffer;
        delete res.dataBase64;
      } else {
        var txt = res.dataText || '';
        delete res.dataText;
        if (p.responseType !== 'text') {
          var trimmed = txt.trim();
          if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
            try { res.data = JSON.parse(trimmed); } catch (e) { res.data = txt; }
          } else {
            res.data = txt;
          }
        } else {
          res.data = txt;
        }
      }
      if (res.status >= 200 && res.status < 400) p.resolve(res);
      else {
        var err = new Error('Request failed with status code ' + res.status);
        err.response = res;
        p.reject(err);
      }
    } catch (e) {
      p.reject(e);
    }
  };
  window.__mfHttpReject = function(id, errB64) {
    var p = httpPending[id];
    if (!p) return;
    delete httpPending[id];
    p.reject(new Error(b64ToUtf8(errB64)));
  };

  function makeAxios(defaults) {
    defaults = defaults || {};
    function axiosFn(configOrUrl, maybeConfig) {
      var cfg = typeof configOrUrl === 'string'
        ? Object.assign({ url: configOrUrl }, maybeConfig || {})
        : Object.assign({}, configOrUrl || {});
      cfg.headers = Object.assign({}, defaults.headers || {}, cfg.headers || {});
      if (!cfg.baseURL && defaults.baseURL) cfg.baseURL = defaults.baseURL;
      if (!cfg.timeout && defaults.timeout) cfg.timeout = defaults.timeout;
      return new Promise(function(resolve, reject) {
        var id = 'h_' + (httpSeq++);
        httpPending[id] = { resolve: resolve, reject: reject, responseType: cfg.responseType || '' };
        AndroidBridge.httpRequest(id, JSON.stringify(cfg));
      });
    }
    axiosFn.request = function(cfg) { return axiosFn(cfg); };
    axiosFn.get = function(url, cfg) { return axiosFn(Object.assign({}, cfg || {}, { url: url, method: 'GET' })); };
    axiosFn.post = function(url, data, cfg) { return axiosFn(Object.assign({}, cfg || {}, { url: url, data: data, method: 'POST' })); };
    axiosFn.put = function(url, data, cfg) { return axiosFn(Object.assign({}, cfg || {}, { url: url, data: data, method: 'PUT' })); };
    axiosFn.delete = function(url, cfg) { return axiosFn(Object.assign({}, cfg || {}, { url: url, method: 'DELETE' })); };
    axiosFn.create = function(def) { return makeAxios(def); };
    axiosFn.defaults = defaults;
    axiosFn.isAxiosError = function(e) { return !!(e && e.response); };
    axiosFn.default = axiosFn;
    return axiosFn;
  }
  var axiosShim = makeAxios({ headers: {} });

  // —— Cheerio shim over native DOMParser ——
  function wrapNodes(nodes) {
    var arr = Array.prototype.slice.call(nodes || []).filter(Boolean);
    var obj = {
      length: arr.length,
      get: function(i) { return i === undefined ? arr : arr[i < 0 ? arr.length + i : i]; },
      toArray: function() { return arr; },
      eq: function(i) { var idx = i < 0 ? arr.length + i : i; return wrapNodes(arr[idx] ? [arr[idx]] : []); },
      first: function() { return wrapNodes(arr.length ? [arr[0]] : []); },
      last: function() { return wrapNodes(arr.length ? [arr[arr.length - 1]] : []); },
      find: function(sel) {
        var out = [];
        arr.forEach(function(el) {
          if (el.querySelectorAll) {
            el.querySelectorAll(sel).forEach(function(n) { if (out.indexOf(n) < 0) out.push(n); });
          }
        });
        return wrapNodes(out);
      },
      children: function(sel) {
        var out = [];
        arr.forEach(function(el) {
          var ch = el.children || [];
          for (var i = 0; i < ch.length; i++) {
            if (!sel || (ch[i].matches && ch[i].matches(sel))) out.push(ch[i]);
          }
        });
        return wrapNodes(out);
      },
      parent: function() {
        var out = [];
        arr.forEach(function(el) { if (el.parentElement && out.indexOf(el.parentElement) < 0) out.push(el.parentElement); });
        return wrapNodes(out);
      },
      attr: function(name) { return arr[0] && arr[0].getAttribute ? arr[0].getAttribute(name) : undefined; },
      prop: function(name) { return arr[0] ? arr[0][name] : undefined; },
      text: function() { return arr.map(function(el) { return el.textContent || ''; }).join(''); },
      html: function() { return arr[0] ? arr[0].innerHTML : ''; },
      val: function() { return arr[0] ? (arr[0].value || '') : ''; },
      hasClass: function(c) { return arr[0] && arr[0].classList ? arr[0].classList.contains(c) : false; },
      each: function(fn) { arr.forEach(function(el, i) { fn.call(el, i, el); }); return obj; },
      map: function(fn) {
        var mapped = arr.map(function(el, i) { return fn.call(el, i, el); });
        var w = wrapNodes(mapped);
        w.get = function() { return mapped; };
        return w;
      },
      filter: function(sel) {
        if (typeof sel === 'function') return wrapNodes(arr.filter(function(el, i) { return sel.call(el, i, el); }));
        return wrapNodes(arr.filter(function(el) { return el.matches && el.matches(sel); }));
      }
    };
    for (var i = 0; i < arr.length; i++) obj[i] = arr[i];
    return obj;
  }
  var cheerioShim = {
    load: function(html) {
      var doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
      var fn = function(sel, ctx) {
        if (!sel) return wrapNodes([]);
        if (typeof sel !== 'string') {
          if (sel.nodeType) return wrapNodes([sel]);
          if (sel.length !== undefined) return wrapNodes(sel);
          return wrapNodes([]);
        }
        var root = ctx && ctx.querySelectorAll ? ctx : doc;
        try { return wrapNodes(root.querySelectorAll(sel)); } catch (e) { return wrapNodes([]); }
      };
      fn.html = function() { return doc.documentElement ? doc.documentElement.outerHTML : ''; };
      fn.text = function() { return doc.body ? doc.body.textContent : ''; };
      return fn;
    }
  };

  // —— he shim ——
  var heMap = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', copy: '\u00a9', reg: '\u00ae' };
  var heShim = {
    decode: function(str) {
      return String(str || '')
        .replace(/&#(\d+);/g, function(_, d) { return String.fromCharCode(parseInt(d, 10)); })
        .replace(/&#x([0-9a-fA-F]+);/g, function(_, h) { return String.fromCharCode(parseInt(h, 16)); })
        .replace(/&([a-zA-Z]+);/g, function(m, k) { return heMap[k] !== undefined ? heMap[k] : m; });
    },
    encode: function(str) {
      return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
  };

  // —— qs / querystring shim ——
  var qsShim = {
    stringify: function(obj) {
      if (!obj || typeof obj !== 'object') return '';
      return Object.keys(obj).filter(function(k) { return obj[k] !== undefined && obj[k] !== null; })
        .map(function(k) { return encodeURIComponent(k) + '=' + encodeURIComponent(String(obj[k])); }).join('&');
    },
    parse: function(str) {
      var out = {};
      String(str || '').replace(/^\?/, '').split('&').forEach(function(pair) {
        if (!pair) return;
        var idx = pair.indexOf('=');
        var k = idx >= 0 ? decodeURIComponent(pair.slice(0, idx)) : decodeURIComponent(pair);
        var v = idx >= 0 ? decodeURIComponent(pair.slice(idx + 1)) : '';
        out[k] = v;
      });
      return out;
    }
  };

  // —— dayjs shim ——
  function dayjsShim(input) {
    var d = input ? new Date(input) : new Date();
    function pad(n) { return n < 10 ? '0' + n : String(n); }
    return {
      valueOf: function() { return d.getTime(); },
      unix: function() { return Math.floor(d.getTime() / 1000); },
      format: function(fmt) {
        fmt = fmt || 'YYYY-MM-DD HH:mm:ss';
        return fmt
          .replace('YYYY', String(d.getFullYear()))
          .replace('MM', pad(d.getMonth() + 1))
          .replace('DD', pad(d.getDate()))
          .replace('HH', pad(d.getHours()))
          .replace('mm', pad(d.getMinutes()))
          .replace('ss', pad(d.getSeconds()));
      }
    };
  }

  // —— big-integer shim over BigInt ——
  function modPowBig(base, exp, mod) {
    if (mod === 1n) return 0n;
    var res = 1n;
    base = ((base % mod) + mod) % mod;
    while (exp > 0n) {
      if (exp & 1n) res = (res * base) % mod;
      exp >>= 1n;
      base = (base * base) % mod;
    }
    return res;
  }
  function wrapBig(v) {
    var bi = typeof v === 'bigint' ? v : BigInt(v || 0);
    return {
      value: bi,
      add: function(x) { return wrapBig(bi + (x.value !== undefined ? x.value : BigInt(x))); },
      subtract: function(x) { return wrapBig(bi - (x.value !== undefined ? x.value : BigInt(x))); },
      multiply: function(x) { return wrapBig(bi * (x.value !== undefined ? x.value : BigInt(x))); },
      divide: function(x) { return wrapBig(bi / (x.value !== undefined ? x.value : BigInt(x))); },
      mod: function(x) { return wrapBig(bi % (x.value !== undefined ? x.value : BigInt(x))); },
      pow: function(x) { return wrapBig(bi ** (x.value !== undefined ? x.value : BigInt(x))); },
      modPow: function(e, m) {
        var ev = e.value !== undefined ? e.value : BigInt(e);
        var mv = m.value !== undefined ? m.value : BigInt(m);
        return wrapBig(modPowBig(bi, ev, mv));
      },
      toString: function(radix) { return bi.toString(radix || 10); }
    };
  }
  function bigIntShim(val, radix) {
    if (typeof val === 'string' && radix && radix !== 10) {
      if (radix === 16) return wrapBig(BigInt('0x' + val));
      var acc = 0n;
      var r = BigInt(radix);
      for (var i = 0; i < val.length; i++) acc = acc * r + BigInt(parseInt(val[i], radix));
      return wrapBig(acc);
    }
    return wrapBig(val);
  }

  // —— Buffer shim ——
  var BufferShim = {
    isBuffer: function(b) { return b instanceof Uint8Array; },
    from: function(val, enc) {
      if (typeof val === 'string') {
        if (enc === 'base64') {
          var bin = atob(val);
          var arr = new Uint8Array(bin.length);
          for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
          arr.toString = function(e) { return e === 'base64' ? val : new TextDecoder().decode(arr); };
          return arr;
        }
        var bytes = new TextEncoder().encode(val);
        bytes.toString = function(e) {
          if (e === 'base64') return utf8ToB64(val);
          if (e === 'hex') return Array.from(bytes).map(function(b) { return b.toString(16).padStart(2, '0'); }).join('');
          return val;
        };
        return bytes;
      }
      return new Uint8Array(val || 0);
    }
  };
  window.Buffer = BufferShim;

  function mfRequire(name) {
    switch (name) {
      case 'axios': return axiosShim;
      case 'crypto-js': return window.CryptoJS;
      case 'cheerio': return cheerioShim;
      case 'he': return heShim;
      case 'qs': return qsShim;
      case 'querystring': return qsShim;
      case 'dayjs': return dayjsShim;
      case 'big-integer': return bigIntShim;
      case 'buffer': return { Buffer: BufferShim };
      default: return {};
    }
  }

  window.__mfPlugins = {};
  window.__mfRegisterPlugin = function(callId, keyB64, codeB64) {
    try {
      var key = b64ToUtf8(keyB64);
      var code = b64ToUtf8(codeB64);
      var mod = { exports: {} };
      var fn = new Function('module', 'exports', 'require', code);
      fn(mod, mod.exports, mfRequire);
      var exported = (mod.exports && mod.exports.default) ? mod.exports.default : mod.exports;
      window.__mfPlugins[key] = exported;
      AndroidBridge.onCallResolve(callId, utf8ToB64('ok'));
    } catch (e) {
      AndroidBridge.onCallReject(callId, utf8ToB64(e && e.message ? e.message : String(e)));
    }
  };

  window.__mfInvoke = function(callId, keyB64, method, argsB64) {
    try {
      var key = b64ToUtf8(keyB64);
      var args = JSON.parse(b64ToUtf8(argsB64));
      var plugin = window.__mfPlugins[key];
      if (!plugin || typeof plugin[method] !== 'function') {
        AndroidBridge.onCallReject(callId, utf8ToB64('Method not found: ' + method));
        return;
      }
      Promise.resolve(plugin[method].apply(plugin, args))
        .then(function(res) {
          AndroidBridge.onCallResolve(callId, utf8ToB64(JSON.stringify(res || {})));
        })
        .catch(function(err) {
          AndroidBridge.onCallReject(callId, utf8ToB64(err && err.message ? err.message : String(err)));
        });
    } catch (e) {
      AndroidBridge.onCallReject(callId, utf8ToB64(e && e.message ? e.message : String(e)));
    }
  };
})();
</script>
</body>
</html>
        """.trimIndent()
    }
}
