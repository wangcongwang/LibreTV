package com.yingxiaoji.app.player

import okhttp3.ConnectionPool
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.net.URI
import java.net.URL
import java.net.URLDecoder
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicLong

/**
 * 手机本地中转服务器，给电视一个「一定能访问」的 http 地址。
 *
 * 采用无查询参数的短路径令牌（如 /p/1.m3u8、/s/2.ts），避免部分电视 DLNA 播放器
 * 拒绝带 ?u= 查询串的 URL 导致 HTTP 500。
 * 底层使用共享 OkHttp 连接池 + 瞬断重试 + 长超时，避免后台切分片时频繁 TLS 握手或超时断流。
 */
class CastRelayServer private constructor(private val sourceUrl: String) {
    private val running = AtomicBoolean(true)
    private val pool = Executors.newCachedThreadPool { r ->
        Thread(r, "cast-relay-worker").apply { isDaemon = false }
    }
    private val tokenCounter = AtomicInteger(0)
    private val tokenToUrl = ConcurrentHashMap<String, String>()
    private val urlToToken = ConcurrentHashMap<String, String>()
    private val lastRequestAtMs = AtomicLong(System.currentTimeMillis())
    private var serverSocket: ServerSocket? = null
    private var baseHost: String = ""
    var port: Int = 0
        private set

    private fun start(ip: String, preferredPort: Int = 0): String {
        val socket = bindSocket(preferredPort)
        serverSocket = socket
        port = socket.localPort
        baseHost = "http://$ip:$port"
        Thread({ acceptLoop(socket) }, "cast-relay-accept").apply { isDaemon = false }.start()
        return entryUrl()
    }

    private fun bindSocket(preferredPort: Int): ServerSocket {
        if (preferredPort > 0) {
            runCatching {
                return ServerSocket().apply {
                    reuseAddress = true
                    bind(InetSocketAddress(preferredPort))
                }
            }
        }
        return ServerSocket(0)
    }

    private fun isAlive(): Boolean = running.get() && serverSocket?.isClosed == false

    private fun acceptLoop(socket: ServerSocket) {
        while (running.get()) {
            val client = try {
                socket.accept()
            } catch (_: Exception) {
                break
            }
            pool.execute {
                runCatching { handle(client) }
                runCatching { client.close() }
            }
        }
    }

    private fun handle(client: Socket) {
        runCatching { client.keepAlive = true }
        client.soTimeout = 30_000
        val input = BufferedInputStream(client.getInputStream())
        val head = readHead(input) ?: return
        val lines = head.split("\r\n")
        val requestLine = lines.firstOrNull()?.split(" ") ?: return
        if (requestLine.size < 2) return
        val method = requestLine[0].uppercase()
        if (method != "GET" && method != "HEAD") return
        val target = requestLine[1]

        val headers = HashMap<String, String>()
        for (i in 1 until lines.size) {
            val line = lines[i]
            val idx = line.indexOf(':')
            if (idx <= 0) continue
            headers[line.substring(0, idx).trim().lowercase()] = line.substring(idx + 1).trim()
        }

        val (path, upstream) = parseTarget(target) ?: return
        if (!upstream.startsWith("http://") && !upstream.startsWith("https://")) return

        lastRequestAtMs.set(System.currentTimeMillis())
        val out = client.getOutputStream()
        val isSegmentPath = path.endsWith(".ts") ||
            path.endsWith(".m4s") ||
            path.endsWith(".mp4") ||
            path.endsWith(".key") ||
            path.endsWith(".aac")
        when {
            !isSegmentPath && (path.endsWith(".m3u8") || looksLikeHls(upstream)) ->
                servePlaylist(out, method, upstream)
            else ->
                serveStream(out, method, upstream, headers["range"])
        }
        runCatching { out.flush() }
    }

    private fun parseTarget(target: String): Pair<String, String>? {
        val q = target.indexOf('?')
        val path = if (q >= 0) target.substring(0, q) else target
        if (q >= 0) {
            val query = target.substring(q + 1)
            val encoded = query.split('&').firstOrNull { it.startsWith("u=") }?.substring(2)
            if (!encoded.isNullOrBlank()) {
                val upstream = runCatching { URLDecoder.decode(encoded, "UTF-8") }.getOrNull()
                if (!upstream.isNullOrBlank()) return path to upstream
            }
        }
        val key = path.trimStart('/')
        val mapped = tokenToUrl[key] ?: return null
        return path to mapped
    }

    /** m3u8：拉取播放列表并把内部地址全部改写成经手机中转的地址 */
    private fun servePlaylist(out: OutputStream, method: String, target: String) {
        executeWithRetry(target, null).use { response ->
            val code = response.code
            if (code !in 200..299) {
                writeStatus(out, code, "上游播放列表不可用")
                return
            }
            val text = response.body?.string().orEmpty()
            val finalUrl = response.request.url.toString()
            val body = if (text.trimStart().startsWith("#EXTM3U")) {
                rewritePlaylist(text, finalUrl)
            } else {
                text
            }.toByteArray(Charsets.UTF_8)
            writeHeaders(
                out = out,
                code = 200,
                contentType = "application/vnd.apple.mpegurl",
                contentLength = body.size.toLong(),
                contentRange = null,
                cacheable = false
            )
            if (method != "HEAD") out.write(body)
        }
    }

    /** 普通文件 / TS 切片 / 密钥：透传 Range，支持拖动进度，自动闭合连接防泄漏 */
    private fun serveStream(out: OutputStream, method: String, target: String, range: String?) {
        executeWithRetry(target, range).use { response ->
            val code = response.code
            val contentType = response.header("Content-Type") ?: guessType(target)
            val length = response.body?.contentLength()?.takeIf { it >= 0L }
                ?: response.header("Content-Length")?.toLongOrNull()
            writeHeaders(
                out = out,
                code = code,
                contentType = contentType,
                contentLength = length,
                contentRange = response.header("Content-Range"),
                cacheable = true
            )
            if (method != "HEAD") {
                response.body?.byteStream()?.use { copy(it, out) }
            }
        }
    }

    private fun executeWithRetry(target: String, range: String?): Response {
        var lastErr: IOException? = null
        repeat(3) { attempt ->
            try {
                val url = URL(target)
                val builder = Request.Builder()
                    .url(target)
                    .header("User-Agent", USER_AGENT)
                    .header("Accept", "*/*")
                    .header("Accept-Encoding", "identity")
                // 默认不附带 Referer / Origin：HH 等 CDN 对非官方 Referer（尤其是把 CDN 域名当 Referer）直接回 403。
                // 防盗链明确要求 Referer 的站点再单独按域名白名单放行。
                if (isBilibiliCdn(url.host)) {
                    builder.header("Referer", "https://www.bilibili.com/")
                }
                if (!range.isNullOrBlank()) {
                    builder.header("Range", range)
                }
                return upstreamClient.newCall(builder.build()).execute()
            } catch (e: IOException) {
                lastErr = e
                if (!running.get() || attempt == 2) throw e
                runCatching { Thread.sleep(220L * (attempt + 1)) }
            }
        }
        throw lastErr ?: IOException("上游请求失败")
    }

    private fun rewritePlaylist(text: String, baseUrl: String): String {
        val out = StringBuilder(text.length + 512)
        var nextIsPlaylist = false
        for (raw in text.lineSequence()) {
            val line = raw.trim()
            when {
                line.isEmpty() -> out.append('\n')
                line.startsWith("#") -> {
                    if (line.startsWith("#EXT-X-STREAM-INF") || line.startsWith("#EXT-X-I-FRAME-STREAM-INF")) {
                        nextIsPlaylist = true
                    }
                    val rewritten = URI_ATTR.replace(line) { m ->
                        val abs = resolve(baseUrl, m.groupValues[1])
                        val kind = when {
                            line.startsWith("#EXT-X-KEY") -> "key"
                            line.startsWith("#EXT-X-MEDIA") -> "m3u8"
                            line.startsWith("#EXT-X-I-FRAME-STREAM-INF") -> "m3u8"
                            else -> "seg"
                        }
                        "URI=\"${wrap(abs, kind)}\""
                    }
                    out.append(rewritten).append('\n')
                }
                else -> {
                    val abs = resolve(baseUrl, line)
                    out.append(wrap(abs, if (nextIsPlaylist) "m3u8" else "seg")).append('\n')
                    nextIsPlaylist = false
                }
            }
        }
        return out.toString()
    }

    private fun wrap(absoluteUrl: String, kind: String): String {
        val cacheKey = "$kind|$absoluteUrl"
        val key = urlToToken.getOrPut(cacheKey) {
            val id = tokenCounter.incrementAndGet()
            val ext = when (kind) {
                "m3u8" -> "p/$id.m3u8"
                "key" -> "k/$id.key"
                "mp4" -> "v/$id.mp4"
                else -> "s/$id.ts"
            }
            tokenToUrl[ext] = absoluteUrl
            ext
        }
        return "$baseHost/$key"
    }

    private fun entryUrl(): String {
        val kind = if (looksLikeHls(sourceUrl)) "m3u8" else "mp4"
        return wrap(sourceUrl, kind)
    }

    private fun resolve(baseUrl: String, ref: String): String =
        runCatching { URI(baseUrl).resolve(ref.trim()).toString() }.getOrDefault(ref.trim())

    private fun writeHeaders(
        out: OutputStream,
        code: Int,
        contentType: String,
        contentLength: Long?,
        contentRange: String?,
        cacheable: Boolean
    ) {
        val head = StringBuilder()
        head.append("HTTP/1.1 ").append(code).append(' ').append(reason(code)).append("\r\n")
        head.append("Content-Type: ").append(contentType).append("\r\n")
        if (contentLength != null) head.append("Content-Length: ").append(contentLength).append("\r\n")
        if (!contentRange.isNullOrBlank()) head.append("Content-Range: ").append(contentRange).append("\r\n")
        head.append("Accept-Ranges: bytes\r\n")
        head.append("Access-Control-Allow-Origin: *\r\n")
        head.append("transferMode.dlna.org: Streaming\r\n")
        head.append("contentFeatures.dlna.org: DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000\r\n")
        head.append("Cache-Control: ").append(if (cacheable) "public, max-age=60" else "no-cache").append("\r\n")
        head.append("Connection: close\r\n\r\n")
        out.write(head.toString().toByteArray(Charsets.ISO_8859_1))
    }

    private fun writeStatus(out: OutputStream, code: Int, message: String) {
        val body = message.toByteArray(Charsets.UTF_8)
        val head = "HTTP/1.1 $code ${reason(code)}\r\n" +
            "Content-Type: text/plain; charset=utf-8\r\n" +
            "Content-Length: ${body.size}\r\nConnection: close\r\n\r\n"
        out.write(head.toByteArray(Charsets.ISO_8859_1))
        out.write(body)
    }

    private fun copy(input: InputStream, out: OutputStream) {
        val buffer = ByteArray(64 * 1024)
        while (running.get()) {
            val read = input.read(buffer)
            if (read < 0) break
            out.write(buffer, 0, read)
        }
    }

    private fun readHead(input: BufferedInputStream): String? {
        val buffer = ByteArrayOutputStream()
        var last4 = 0
        while (buffer.size() < 32 * 1024) {
            val b = input.read()
            if (b < 0) return null
            buffer.write(b)
            last4 = (last4 shl 8) or b
            if (last4 == 0x0D0A0D0A) {
                return buffer.toString(Charsets.ISO_8859_1.name())
            }
        }
        return null
    }

    fun stop() {
        running.set(false)
        runCatching { serverSocket?.close() }
        runCatching { pool.shutdownNow() }
    }

    companion object {
        private const val USER_AGENT =
            "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36"
        private val URI_ATTR = Regex("URI=\"([^\"]+)\"")

        private val upstreamClient: OkHttpClient by lazy {
            OkHttpClient.Builder()
                .connectionPool(ConnectionPool(8, 2, TimeUnit.MINUTES))
                .connectTimeout(15, TimeUnit.SECONDS)
                .readTimeout(45, TimeUnit.SECONDS)
                .writeTimeout(30, TimeUnit.SECONDS)
                .retryOnConnectionFailure(true)
                .followRedirects(true)
                .followSslRedirects(true)
                .build()
        }

        @Volatile
        private var active: CastRelayServer? = null

        @Volatile
        private var activeSource: String? = null

        /** 启动（或复用）中转，返回电视可访问的绝对地址；拿不到 Wi-Fi IP 时返回 null */
        fun start(sourceUrl: String, preferredPort: Int = 0, context: android.content.Context? = null): String? {
            val existing = active
            if (existing != null && activeSource == sourceUrl && existing.isAlive()) {
                return existing.entryUrl()
            }
            existing?.stop()
            val ip = localIpv4(context) ?: return null
            val server = CastRelayServer(sourceUrl)
            return runCatching {
                val url = server.start(ip, preferredPort)
                active = server
                activeSource = sourceUrl
                url
            }.onFailure { server.stop() }.getOrNull()
        }

        fun stop() {
            active?.stop()
            active = null
            activeSource = null
        }

        /** 看门狗用：中转监听是否还活着 */
        fun isHealthy(): Boolean = active?.isAlive() == true

        /**
         * 看门狗用：电视上次向手机要数据距今多少毫秒。
         * 长时间无人请求说明电视那边的连接已经死了，光靠「服务器还活着」判断不够。
         */
        fun idleMillis(): Long {
            val server = active ?: return Long.MAX_VALUE
            return (System.currentTimeMillis() - server.lastRequestAtMs.get()).coerceAtLeast(0L)
        }

        /** 网络切换或断流后强制重建中转，优先复用原端口。 */
        fun restart(sourceUrl: String, context: android.content.Context? = null): String? {
            val oldPort = active?.port ?: 0
            stop()
            return start(sourceUrl, oldPort, context)
        }

        fun looksLikeHls(url: String): Boolean {
            val lower = url.lowercase()
            return lower.contains(".m3u8") || lower.contains("m3u8")
        }

        private fun isBilibiliCdn(host: String): Boolean {
            val h = host.lowercase()
            return h.endsWith("bilivideo.com") || h.endsWith("bilivideo.cn") || h.endsWith("hdslb.com")
        }

        /**
         * 取电视真正能访问到的手机局域网 IP：
         * 优先当前 Wi-Fi 网络的链路地址，避免 VPN / 虚拟网卡 / 蜂窝接口排在前面导致下发错误 IP。
         */
        private fun localIpv4(context: android.content.Context?): String? {
            if (context != null) {
                runCatching {
                    val cm = context.applicationContext.getSystemService(android.content.Context.CONNECTIVITY_SERVICE)
                        as? android.net.ConnectivityManager
                    if (cm != null) {
                        val activeNet = cm.activeNetwork
                        val caps = cm.getNetworkCapabilities(activeNet)
                        val lp = cm.getLinkProperties(activeNet)
                        val wifiLike = caps?.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI) == true ||
                            caps?.hasTransport(android.net.NetworkCapabilities.TRANSPORT_ETHERNET) == true
                        if (wifiLike && lp != null) {
                            val addr = lp.linkAddresses
                                .map { it.address }
                                .filterIsInstance<Inet4Address>()
                                .firstOrNull { !it.isLoopbackAddress && it.isSiteLocalAddress }
                            if (addr != null) return addr.hostAddress
                        }
                    }
                }
                @Suppress("DEPRECATION")
                runCatching {
                    val wm = context.applicationContext.getSystemService(android.content.Context.WIFI_SERVICE)
                        as? android.net.wifi.WifiManager
                    val intIp = wm?.connectionInfo?.ipAddress ?: 0
                    if (intIp != 0) {
                        val bytes = byteArrayOf(
                            (intIp and 0xff).toByte(),
                            ((intIp shr 8) and 0xff).toByte(),
                            ((intIp shr 16) and 0xff).toByte(),
                            ((intIp shr 24) and 0xff).toByte()
                        )
                        return InetAddress.getByAddress(bytes).hostAddress
                    }
                }
            }
            return runCatching {
                val interfaces = NetworkInterface.getNetworkInterfaces().toList()
                    .filter { it.isUp && !it.isLoopback && !it.name.startsWith("tun") && !it.name.startsWith("ppp") }
                    .sortedBy { if (it.name.startsWith("wlan")) 0 else 1 }
                interfaces.asSequence()
                    .flatMap { it.inetAddresses.toList().asSequence() }
                    .filterIsInstance<Inet4Address>()
                    .firstOrNull { !it.isLoopbackAddress && it.isSiteLocalAddress }
                    ?.hostAddress
            }.getOrNull()
        }

        private fun guessType(url: String): String {
            val lower = url.lowercase()
            return when {
                lower.contains(".ts") -> "video/mp2t"
                lower.contains(".m4s") || lower.contains(".mp4") -> "video/mp4"
                lower.contains(".aac") -> "audio/aac"
                lower.contains(".key") -> "application/octet-stream"
                else -> "application/octet-stream"
            }
        }

        private fun reason(code: Int): String = when (code) {
            200 -> "OK"
            206 -> "Partial Content"
            301 -> "Moved Permanently"
            302 -> "Found"
            403 -> "Forbidden"
            404 -> "Not Found"
            416 -> "Range Not Satisfiable"
            500 -> "Internal Server Error"
            else -> "Response"
        }
    }
}
