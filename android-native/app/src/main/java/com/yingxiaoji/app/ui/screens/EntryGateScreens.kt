package com.yingxiaoji.app.ui.screens

import android.content.Context
import android.graphics.BitmapFactory
import android.net.Uri
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.yingxiaoji.app.R
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import java.io.File
import java.io.FileOutputStream
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt

/** 安卓端启动门控：首次设置相册密码；输入 258000 进入正式视频页并持久解锁；输入相册密码进入滚动相册。 */
enum class EntryGateMode { LOCK, MAIN, ALBUM }

object EntryGateStore {
    private const val PREFS = "entry_gate_prefs"
    private const val KEY_UNLOCKED = "entry_unlocked_v2"
    private const val KEY_ALBUM_PASSWORD = "entry_album_password"
    private const val KEY_CUSTOM_PASSWORD_LEGACY = "entry_custom_password"
    const val PASSWORD_MAIN = "258000"

    fun isUnlocked(context: Context): Boolean =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY_UNLOCKED, false)

    fun setUnlocked(context: Context, unlocked: Boolean) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit().putBoolean(KEY_UNLOCKED, unlocked).apply()
    }

    private fun validCode(code: String): Boolean = code.length == 6 && code.all { it.isDigit() }

    private fun albumPassword(context: Context): String {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val saved = prefs.getString(KEY_ALBUM_PASSWORD, "").orEmpty()
        if (validCode(saved)) return saved
        // 兼容旧版本：原先的自定义门控密码沿用为相册密码
        val legacy = prefs.getString(KEY_CUSTOM_PASSWORD_LEGACY, "").orEmpty()
        if (validCode(legacy) && legacy != PASSWORD_MAIN) return legacy
        return ""
    }

    fun hasAlbumPassword(context: Context): Boolean = albumPassword(context).isNotEmpty()

    fun isAlbumPassword(context: Context, code: String): Boolean =
        validCode(code) && hasAlbumPassword(context) && code == albumPassword(context)

    /** 258000 始终为正式视频页入口，与相册密码互相独立。 */
    fun isMainEntryCode(code: String): Boolean = code == PASSWORD_MAIN

    /** 保存相册密码：任意 6 位数字均可（258000 也允许，但输入 258000 始终进入正式视频页）。 */
    fun setAlbumPassword(context: Context, code: String): Boolean {
        if (!validCode(code)) return false
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit().putString(KEY_ALBUM_PASSWORD, code).apply()
        return true
    }

    private fun albumDir(context: Context): File {
        val dir = File(context.filesDir, "album_photos")
        if (!dir.exists()) dir.mkdirs()
        return dir
    }

    fun loadAlbumPhotos(context: Context): List<String> {
        val files = albumDir(context).listFiles() ?: return emptyList()
        return files
            .filter { it.isFile && it.length() > 0 }
            .sortedBy { it.lastModified() }
            .map { it.absolutePath }
    }

    fun importPhotos(context: Context, uris: List<Uri>): List<String> {
        if (uris.isEmpty()) return emptyList()
        val dir = albumDir(context)
        val added = ArrayList<String>()
        val now = System.currentTimeMillis()
        uris.forEachIndexed { index, uri ->
            val file = File(dir, "photo_${now}_${index}.jpg")
            try {
                val input = context.contentResolver.openInputStream(uri)
                if (input != null) {
                    input.use { ins ->
                        FileOutputStream(file).use { out -> ins.copyTo(out) }
                    }
                    if (file.exists() && file.length() > 0) {
                        added.add(file.absolutePath)
                    } else {
                        file.delete()
                    }
                }
            } catch (_: Throwable) {
                file.delete()
            }
        }
        return added
    }
}

private val LOCK_BG_TOP = Color(0xFF080E1A)
private val LOCK_BG_MID = Color(0xFF0D1830)
private val LOCK_BG_BOTTOM = Color(0xFF070C16)
private val KEY_BG = Color(0xFF162134)
private val KEY_BORDER = Color(0xFF2B3C5A)

private enum class LockStep { UNLOCK, SETUP_PASSWORD, SETUP_CONFIRM, VERIFY_CURRENT, NEW_PASSWORD, CONFIRM_PASSWORD }

@Composable
fun AppLockScreen(onSuccess: (String) -> Unit) {
    val context = LocalContext.current
    var input by remember { mutableStateOf("") }
    var error by remember { mutableStateOf(false) }
    var errorText by remember { mutableStateOf("") }
    var notice by remember { mutableStateOf("") }
    var hasCustom by remember { mutableStateOf(EntryGateStore.hasAlbumPassword(context)) }
    var step by remember { mutableStateOf(if (hasCustom) LockStep.UNLOCK else LockStep.SETUP_PASSWORD) }
    var pendingNew by remember { mutableStateOf("") }

    fun fail(message: String) {
        error = true
        errorText = message
        input = ""
    }

    fun goStep(next: LockStep) {
        step = next
        input = ""
        error = false
        errorText = ""
        notice = ""
    }

    LaunchedEffect(input) {
        if (input.length == 6) {
            val code = input
            delay(160)
            when (step) {
                LockStep.UNLOCK -> {
                    if (!EntryGateStore.isMainEntryCode(code) && !EntryGateStore.isAlbumPassword(context, code)) {
                        fail("密码错误，请重新输入")
                    } else {
                        input = ""
                        error = false
                        errorText = ""
                        notice = ""
                        onSuccess(code)
                    }
                }
                LockStep.SETUP_PASSWORD -> {
                    pendingNew = code
                    goStep(LockStep.SETUP_CONFIRM)
                }
                LockStep.SETUP_CONFIRM -> {
                    if (code != pendingNew) {
                        pendingNew = ""
                        step = LockStep.SETUP_PASSWORD
                        fail("两次密码不一致，请重新设置相册密码")
                    } else {
                        val pwd = pendingNew
                        pendingNew = ""
                        if (!EntryGateStore.setAlbumPassword(context, pwd)) {
                            step = LockStep.SETUP_PASSWORD
                            fail("密码设置失败，请重新输入")
                        } else {
                            hasCustom = true
                            input = ""
                            error = false
                            errorText = ""
                            notice = ""
                            onSuccess(pwd)
                        }
                    }
                }
                LockStep.VERIFY_CURRENT -> {
                    if (!EntryGateStore.isAlbumPassword(context, code)) {
                        fail("当前密码错误，请重新输入")
                    } else {
                        goStep(LockStep.NEW_PASSWORD)
                    }
                }
                LockStep.NEW_PASSWORD -> {
                    if (code == EntryGateStore.PASSWORD_MAIN) {
                        fail("不能设置为 258000，请重新输入")
                    } else {
                        pendingNew = code
                        goStep(LockStep.CONFIRM_PASSWORD)
                    }
                }
                LockStep.CONFIRM_PASSWORD -> {
                    if (code != pendingNew) {
                        pendingNew = ""
                        step = LockStep.NEW_PASSWORD
                        fail("两次密码不一致，请重新设置新密码")
                    } else if (!EntryGateStore.setAlbumPassword(context, code)) {
                        fail("密码设置失败，请重新输入")
                    } else {
                        hasCustom = true
                        pendingNew = ""
                        step = LockStep.UNLOCK
                        input = ""
                        error = false
                        errorText = ""
                        notice = "相册密码修改成功，请使用新密码解锁"
                        Toast.makeText(context, "密码设置成功", Toast.LENGTH_SHORT).show()
                    }
                }
            }
        }
    }

    fun pressDigit(digit: String) {
        if (input.length >= 6) return
        error = false
        errorText = ""
        notice = ""
        input += digit
    }

    val titleText = when (step) {
        LockStep.UNLOCK -> "输入密码"
        LockStep.SETUP_PASSWORD -> "设置相册密码"
        LockStep.SETUP_CONFIRM -> "确认相册密码"
        LockStep.VERIFY_CURRENT -> "验证当前密码"
        LockStep.NEW_PASSWORD -> "设置新密码"
        LockStep.CONFIRM_PASSWORD -> "确认新密码"
    }
    val subtitleText = when {
        error && errorText.isNotEmpty() -> errorText
        notice.isNotEmpty() -> notice
        step == LockStep.UNLOCK -> "请输入密码"
        step == LockStep.SETUP_PASSWORD -> "请为您的相册先设置一个密码"
        step == LockStep.SETUP_CONFIRM -> "请再次输入相册密码"
        step == LockStep.VERIFY_CURRENT -> "请输入当前相册密码"
        step == LockStep.NEW_PASSWORD -> "请输入 6 位数字新相册密码（不能为 258000）"
        else -> "请再次输入新密码"
    }
    val subtitleColor = when {
        error -> Color(0xFFFF7080)
        notice.isNotEmpty() -> Color(0xFF6EE7B7)
        else -> Color(0xFF8A96AE)
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Brush.verticalGradient(listOf(LOCK_BG_TOP, LOCK_BG_MID, LOCK_BG_BOTTOM)))
    ) {
        Canvas(modifier = Modifier.fillMaxSize()) {
            val center = Offset(size.width / 2f, size.height * 0.22f)
            val radius = size.width * 0.9f
            drawCircle(
                brush = Brush.radialGradient(
                    colors = listOf(Color(0x334D72FF), Color(0x163A5BF0), Color(0x000A1230)),
                    center = center,
                    radius = radius
                ),
                radius = radius,
                center = center
            )
        }

        Column(
            modifier = Modifier
                .fillMaxSize()
                .systemBarsPadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 24.dp, vertical = 18.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center
        ) {
            LockBadge()
            Spacer(Modifier.height(22.dp))
            Text(
                text = titleText,
                color = Color.White,
                fontSize = 28.sp,
                fontWeight = FontWeight.Bold
            )
            Spacer(Modifier.height(10.dp))
            Text(
                text = subtitleText,
                color = subtitleColor,
                fontSize = 14.sp
            )
            if (step == LockStep.SETUP_PASSWORD || step == LockStep.SETUP_CONFIRM) {
                Spacer(Modifier.height(6.dp))
                Text(
                    text = "密码仅保存在本机，用于打开电子相册",
                    color = Color(0xFF6F7E96),
                    fontSize = 12.sp
                )
            }
            Spacer(Modifier.height(34.dp))

            Row(horizontalArrangement = Arrangement.spacedBy(15.dp)) {
                repeat(6) { index ->
                    val dotColor = when {
                        error -> Color(0xFFFF7080)
                        index < input.length -> Color.White
                        else -> Color(0xFF273753)
                    }
                    Box(
                        modifier = Modifier
                            .size(11.dp)
                            .clip(CircleShape)
                            .background(dotColor)
                    )
                }
            }
            Spacer(Modifier.height(30.dp))

            Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                listOf(
                    listOf("1", "2", "3"),
                    listOf("4", "5", "6"),
                    listOf("7", "8", "9")
                ).forEach { row ->
                    Row(horizontalArrangement = Arrangement.spacedBy(24.dp)) {
                        row.forEach { digit ->
                            LockKey(digit) { pressDigit(digit) }
                        }
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(24.dp)) {
                    Box(
                        modifier = Modifier
                            .size(74.dp)
                            .clip(CircleShape)
                            .clickable {
                                if (step == LockStep.UNLOCK) {
                                    error = false
                                    errorText = ""
                                    notice = ""
                                    input = ""
                                } else if (step != LockStep.SETUP_PASSWORD && step != LockStep.SETUP_CONFIRM) {
                                    pendingNew = ""
                                    goStep(LockStep.UNLOCK)
                                }
                            },
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = when (step) {
                                LockStep.UNLOCK -> "取消"
                                LockStep.SETUP_PASSWORD, LockStep.SETUP_CONFIRM -> ""
                                else -> "返回"
                            },
                            color = Color(0xFFE8ECF5),
                            fontSize = 16.sp
                        )
                    }
                    LockKey("0") { pressDigit("0") }
                    Box(
                        modifier = Modifier
                            .size(74.dp)
                            .clip(CircleShape)
                            .background(Color(0xFF0D1728))
                            .clickable {
                                if (input.isNotEmpty()) {
                                    error = false
                                    errorText = ""
                                    input = input.dropLast(1)
                                }
                            },
                        contentAlignment = Alignment.Center
                    ) {
                        BackspaceGlyph()
                    }
                }
            }
            if (step == LockStep.UNLOCK && hasCustom) {
                Spacer(Modifier.height(16.dp))
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(18.dp))
                        .clickable {
                            pendingNew = ""
                            goStep(LockStep.VERIFY_CURRENT)
                        }
                        .padding(horizontal = 16.dp, vertical = 8.dp)
                ) {
                    Text(
                        text = "修改相册密码",
                        color = Color(0xFF8A96AE),
                        fontSize = 13.sp
                    )
                }
            }
        }
    }
}

@Composable
private fun LockKey(digit: String, onClick: () -> Unit) {
    Box(
        modifier = Modifier
            .size(74.dp)
            .clip(CircleShape)
            .background(KEY_BG)
            .border(1.dp, KEY_BORDER, CircleShape)
            .clickable(onClick = onClick),
        contentAlignment = Alignment.Center
    ) {
        Text(text = digit, color = Color(0xFFF4F7FF), fontSize = 25.sp, fontWeight = FontWeight.Medium)
    }
}

@Composable
private fun BackspaceGlyph() {
    Canvas(modifier = Modifier.size(28.dp)) {
        val stroke = 2.dp.toPx()
        val w = size.width
        val h = size.height
        val path = Path().apply {
            moveTo(w * 0.24f, h * 0.22f)
            lineTo(w * 0.88f, h * 0.22f)
            lineTo(w * 0.88f, h * 0.78f)
            lineTo(w * 0.24f, h * 0.78f)
            lineTo(w * 0.12f, h * 0.5f)
            close()
        }
        drawPath(path, color = Color(0xFFE8ECF5), style = Stroke(width = stroke))
        drawLine(
            color = Color(0xFFE8ECF5),
            start = Offset(w * 0.4f, h * 0.36f),
            end = Offset(w * 0.68f, h * 0.64f),
            strokeWidth = stroke,
            cap = StrokeCap.Round
        )
        drawLine(
            color = Color(0xFFE8ECF5),
            start = Offset(w * 0.68f, h * 0.36f),
            end = Offset(w * 0.4f, h * 0.64f),
            strokeWidth = stroke,
            cap = StrokeCap.Round
        )
    }
}

@Composable
private fun LockBadge() {
    Canvas(modifier = Modifier.size(132.dp)) {
        val center = Offset(size.width / 2f, size.height / 2f)
        val radius = min(size.width, size.height) * 0.5f
        drawCircle(
            brush = Brush.radialGradient(
                colors = listOf(Color(0x885568FF), Color(0x443F5FFF), Color(0x001A2B66)),
                center = center,
                radius = radius
            ),
            radius = radius,
            center = center
        )

        val ringRadius = min(size.width, size.height) * 0.33f
        drawCircle(color = Color(0xFF111D36), radius = ringRadius, center = center)
        drawCircle(
            brush = Brush.sweepGradient(
                colors = listOf(
                    Color(0xFF8CA8FF),
                    Color(0xFF4F6EFF),
                    Color(0xFF9B7CFF),
                    Color(0xFF6B8AFF),
                    Color(0xFF8CA8FF)
                ),
                center = center
            ),
            radius = ringRadius,
            center = center,
            style = Stroke(width = 3.4.dp.toPx())
        )

        val w = size.width * 0.135f
        val h = size.height * 0.13f
        val cx = center.x
        val cy = center.y + size.height * 0.055f
        val lockColor = Color(0xFF7F9DFF)
        drawArc(
            color = lockColor,
            startAngle = 180f,
            sweepAngle = 180f,
            useCenter = false,
            topLeft = Offset(cx - w * 0.34f, cy - 0.88f * h),
            size = Size(w * 0.68f, h * 1.05f),
            style = Stroke(width = 3.dp.toPx(), cap = StrokeCap.Round)
        )
        drawRoundRect(
            color = lockColor,
            topLeft = Offset(cx - w / 2f, cy - 0.12f * h),
            size = Size(w, 0.92f * h),
            cornerRadius = CornerRadius(w * 0.18f, w * 0.18f)
        )
        drawCircle(
            color = Color(0xFF13203A),
            radius = w * 0.09f,
            center = Offset(cx, cy + 0.28f * h)
        )
        drawLine(
            color = Color(0xFF13203A),
            start = Offset(cx, cy + 0.34f * h),
            end = Offset(cx, cy + 0.55f * h),
            strokeWidth = w * 0.1f,
            cap = StrokeCap.Round
        )
    }
}

private data class PhotoSphereSlot(
    val bitmap: ImageBitmap,
    val y0: Float,
    val phi0: Float
)

private data class ProjectedPhotoCard(
    val bitmap: ImageBitmap,
    val px: Float,
    val py: Float,
    val scale: Float,
    val rotZ: Float,
    val rotY: Float,
    val alpha: Float,
    val z: Float
)

private fun decodeAlbumBitmap(path: String): ImageBitmap? {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(path, bounds)
    var sample = 1
    while (bounds.outWidth / sample > 640 || bounds.outHeight / sample > 640) {
        sample *= 2
    }
    val options = BitmapFactory.Options().apply { inSampleSize = sample }
    val bitmap = BitmapFactory.decodeFile(path, options) ?: return null
    return bitmap.asImageBitmap()
}

@Composable
fun PhotoAlbumScreen(onBackToLock: () -> Unit) {
    val context = LocalContext.current
    var paths by remember { mutableStateOf(EntryGateStore.loadAlbumPhotos(context)) }
    var bitmaps by remember { mutableStateOf<List<ImageBitmap>>(emptyList()) }
    val sampleIds = remember {
        listOf(
            R.drawable.album_sample_1,
            R.drawable.album_sample_2,
            R.drawable.album_sample_3,
            R.drawable.album_sample_4,
            R.drawable.album_sample_5,
            R.drawable.album_sample_6,
            R.drawable.album_sample_7,
            R.drawable.album_sample_8,
            R.drawable.album_sample_9,
            R.drawable.album_sample_10,
            R.drawable.album_sample_11,
            R.drawable.album_sample_12
        )
    }

    val photoPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetMultipleContents()) { uris ->
        if (uris.isNotEmpty() && EntryGateStore.importPhotos(context, uris).isNotEmpty()) {
            paths = EntryGateStore.loadAlbumPhotos(context)
        }
    }

    LaunchedEffect(paths) {
        bitmaps = withContext(Dispatchers.IO) {
            if (paths.isNotEmpty()) {
                paths.mapNotNull { path ->
                    runCatching { decodeAlbumBitmap(path) }.getOrNull()
                }
            } else {
                sampleIds.mapNotNull { id ->
                    runCatching {
                        BitmapFactory.decodeResource(context.resources, id)?.asImageBitmap()
                    }.getOrNull()
                }
            }
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Brush.verticalGradient(listOf(Color(0xFF050C18), Color(0xFF0A1628), Color(0xFF040913))))
    ) {
        Column(modifier = Modifier.fillMaxSize().systemBarsPadding()) {
            Row(
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(18.dp))
                        .background(Color(0x22FFFFFF))
                        .clickable { onBackToLock() }
                        .padding(horizontal = 14.dp, vertical = 8.dp)
                ) {
                    Text("‹ 返回", color = Color.White, fontSize = 14.sp)
                }
                Spacer(Modifier.weight(1f))
                Text(
                    text = if (paths.isEmpty()) "电子相册 · 示例照片" else "电子相册 · 已上传 ${paths.size} 张",
                    color = Color(0xFF9FB0CC),
                    fontSize = 13.sp
                )
            }

            BoxWithConstraints(
                modifier = Modifier.fillMaxWidth().weight(1f)
            ) {
                val maxW = constraints.maxWidth.toFloat()
                val maxH = constraints.maxHeight.toFloat()
                val cx = maxW / 2f
                val cy = maxH * 0.46f
                val radius = min(maxW, maxH) * 0.435f
                var rotationDeg by remember { mutableStateOf(0f) }

                LaunchedEffect(Unit) {
                    while (true) {
                        withFrameNanos { }
                        rotationDeg = (rotationDeg + 0.52f) % 360f
                    }
                }

                val slots = remember(bitmaps) {
                    if (bitmaps.isEmpty()) {
                        emptyList()
                    } else {
                        (0 until 30).map { index ->
                            val i = index.toFloat()
                            PhotoSphereSlot(
                                bitmap = bitmaps[index % bitmaps.size],
                                y0 = 1f - ((i + 0.5f) * 2f / 30f),
                                phi0 = i * 2.3999631f
                            )
                        }
                    }
                }

                if (slots.isNotEmpty()) {
                    val rotRad = rotationDeg * PI.toFloat() / 180f
                    val tilt = 0.20f
                    val cosT = cos(tilt)
                    val sinT = sin(tilt)
                    val cards = slots.map { slot ->
                        val phi = slot.phi0 + rotRad
                        val rr = sqrt(max(0f, 1f - slot.y0 * slot.y0))
                        val x3 = sin(phi) * rr
                        val z3 = cos(phi) * rr
                        val y2 = slot.y0 * cosT - z3 * sinT
                        val z2 = slot.y0 * sinT + z3 * cosT
                        val depth = ((z2 + 1f) / 2f).coerceIn(0f, 1f)
                        val persp = 0.74f + 0.26f * depth
                        val scale = 0.58f + 0.50f * depth
                        ProjectedPhotoCard(
                            bitmap = slot.bitmap,
                            px = cx + x3 * radius * persp,
                            py = cy - y2 * radius * persp,
                            scale = scale,
                            rotZ = x3 * 13f,
                            rotY = x3 * 34f,
                            alpha = 0.30f + 0.70f * depth,
                            z = z2
                        )
                    }.sortedBy { it.z }

                    Canvas(modifier = Modifier.fillMaxSize()) {
                        val glowRadius = radius * 1.35f
                        drawCircle(
                            brush = Brush.radialGradient(
                                colors = listOf(Color(0x554267FF), Color(0x334B5BFF), Color(0x001A2A55)),
                                center = Offset(cx, cy),
                                radius = glowRadius
                            ),
                            radius = glowRadius,
                            center = Offset(cx, cy)
                        )
                        drawCircle(
                            color = Color(0x22182F57),
                            radius = radius * 0.94f,
                            center = Offset(cx, cy)
                        )
                    }

                    cards.forEach { card ->
                        Image(
                            bitmap = card.bitmap,
                            contentDescription = null,
                            contentScale = ContentScale.Crop,
                            modifier = Modifier
                                .align(Alignment.Center)
                                .size(76.dp, 54.dp)
                                .graphicsLayer {
                                    translationX = card.px - cx
                                    translationY = card.py - cy
                                    scaleX = card.scale
                                    scaleY = card.scale
                                    rotationZ = card.rotZ
                                    rotationY = card.rotY
                                    alpha = card.alpha
                                    cameraDistance = density * 16f
                                }
                                .clip(RoundedCornerShape(4.dp))
                                .border(1.2.dp, Color.White.copy(alpha = 0.85f), RoundedCornerShape(4.dp))
                        )
                    }
                } else {
                    Column(
                        modifier = Modifier.align(Alignment.Center),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        Text("还没有上传照片", color = Color.White, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                        Spacer(Modifier.height(8.dp))
                        Text("点击下方按钮，把照片加入滚动地球", color = Color(0xFF8FA4C4), fontSize = 13.sp)
                    }
                }
            }

            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 30.dp)
                    .padding(top = 8.dp, bottom = 22.dp)
            ) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(70.dp)
                        .clip(RoundedCornerShape(36.dp))
                        .background(
                            Brush.horizontalGradient(
                                listOf(Color(0x66213047), Color(0x44132138), Color(0x662B2440))
                            )
                        )
                        .border(
                            1.3.dp,
                            Brush.horizontalGradient(
                                listOf(Color(0xFFFF9A6C), Color(0xFF8E7DFF), Color(0xFF4DD7EA))
                            ),
                            RoundedCornerShape(36.dp)
                        )
                        .clickable { photoPicker.launch("image/*") },
                    contentAlignment = Alignment.Center
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(
                            modifier = Modifier
                                .size(28.dp)
                                .border(1.6.dp, Color.White, CircleShape),
                            contentAlignment = Alignment.Center
                        ) {
                            Text("+", color = Color.White, fontSize = 20.sp, fontWeight = FontWeight.Light)
                        }
                        Spacer(Modifier.width(12.dp))
                        Column {
                            Text("上传照片", color = Color.White, fontSize = 17.sp, fontWeight = FontWeight.Bold)
                            Spacer(Modifier.height(2.dp))
                            Text("将你的照片加入滚动地球", color = Color(0xFFB8C4DC), fontSize = 11.sp)
                        }
                    }
                }
            }
        }
    }
}