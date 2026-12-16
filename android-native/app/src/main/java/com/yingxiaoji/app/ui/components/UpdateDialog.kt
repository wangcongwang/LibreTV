package com.yingxiaoji.app.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.yingxiaoji.app.data.model.VersionInfo
import com.yingxiaoji.app.data.network.ApiClient
import com.yingxiaoji.app.ui.theme.LocalYxjColors
import com.yingxiaoji.app.update.AppUpdater
import kotlinx.coroutines.launch

/** 发现新版本弹窗：可在线下载 APK 并调起安装（手机版 / TV 版通用） */
@Composable
fun UpdateAvailableDialog(info: VersionInfo, api: ApiClient, onDismiss: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val colors = LocalYxjColors.current
    var downloading by remember { mutableStateOf(false) }
    var progress by remember { mutableFloatStateOf(0f) }
    var error by remember { mutableStateOf("") }

    AlertDialog(
        onDismissRequest = { if (!downloading) onDismiss() },
        containerColor = colors.surface,
        title = { Text("发现新版本 v${info.latestVersion}", fontWeight = FontWeight.Bold, color = colors.content) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    "当前版本 v${info.currentVersion}，是否立即在线更新？",
                    fontSize = 14.sp,
                    color = colors.content
                )
                if (info.notes.isNotBlank()) {
                    Text(info.notes.take(160), fontSize = 12.sp, color = colors.faint)
                }
                if (downloading) {
                    LinearProgressIndicator(progress = { progress }, modifier = Modifier.fillMaxWidth())
                    Text("正在下载 ${(progress * 100).toInt()}%", fontSize = 12.sp, color = colors.muted)
                }
                if (error.isNotBlank()) {
                    Text(error, fontSize = 12.sp, color = Color(0xFFEF4444))
                }
            }
        },
        confirmButton = {
            TextButton(enabled = !downloading, onClick = {
                scope.launch {
                    downloading = true
                    error = ""
                    progress = 0f
                    val raw = info.apkUrl?.takeIf { it.isNotBlank() } ?: info.releaseUrl
                    val url = if (raw.startsWith("/")) api.baseUrl() + raw else raw
                    val file = AppUpdater.downloadApk(context, api, url) { progress = it }
                    downloading = false
                    if (file != null) {
                        onDismiss()
                        AppUpdater.install(context, file)
                    } else {
                        error = "下载失败，请检查网络后重试"
                    }
                }
            }) {
                Text(if (downloading) "下载中…" else "立即更新")
            }
        },
        dismissButton = {
            TextButton(enabled = !downloading, onClick = onDismiss) { Text("稍后") }
        }
    )
}
