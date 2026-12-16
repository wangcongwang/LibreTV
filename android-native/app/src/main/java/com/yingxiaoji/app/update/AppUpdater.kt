package com.yingxiaoji.app.update

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import com.yingxiaoji.app.data.network.ApiClient
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.Request
import java.io.File
import java.io.FileOutputStream

/** 在线更新：下载新版本 APK 并调起系统安装 */
object AppUpdater {
    /** 下载 APK 到缓存目录；返回文件或 null（失败） */
    suspend fun downloadApk(
        context: Context,
        api: ApiClient,
        url: String,
        onProgress: (Float) -> Unit
    ): File? = withContext(Dispatchers.IO) {
        runCatching {
            val dir = File(context.cacheDir, "apk").apply { mkdirs() }
            val out = File(dir, "update.apk")
            if (out.exists()) out.delete()
            val req = Request.Builder().url(url).header("User-Agent", "Mozilla/5.0").build()
            api.okHttp.newCall(req).execute().use { res ->
                if (!res.isSuccessful) return@runCatching null
                val body = res.body ?: return@runCatching null
                val total = body.contentLength()
                body.byteStream().use { input ->
                    FileOutputStream(out).use { output ->
                        val buf = ByteArray(64 * 1024)
                        var done = 0L
                        while (true) {
                            val n = input.read(buf)
                            if (n == -1) break
                            output.write(buf, 0, n)
                            done += n
                            if (total > 0) onProgress((done.toFloat() / total).coerceIn(0f, 1f))
                        }
                    }
                }
            }
            out.takeIf { it.length() > 100_000 }
        }.getOrNull()
    }

    /** 调起系统安装；未授权“安装未知应用”时先跳转授权页 */
    fun install(context: Context, file: File) {
        val ctx = context.applicationContext
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !ctx.packageManager.canRequestPackageInstalls()) {
            val i = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${ctx.packageName}")).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            ctx.startActivity(i)
            return
        }
        val uri = FileProvider.getUriForFile(ctx, "${ctx.packageName}.fileprovider", file)
        val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        ctx.startActivity(intent)
    }
}
