package com.yingxiaoji.app.ui.components

import android.content.Intent
import android.net.Uri
import androidx.compose.animation.core.*
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.draw.scale
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import com.yingxiaoji.app.data.cache.CoverCache
import com.yingxiaoji.app.data.catalog.MusicCatalog
import com.yingxiaoji.app.data.model.*
import com.yingxiaoji.app.data.network.ApiClient
import com.yingxiaoji.app.data.store.AppStore
import com.yingxiaoji.app.player.MusicPlayerUiState
import com.yingxiaoji.app.ui.theme.LocalYxjColors
import kotlin.math.abs
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlin.math.hypot
import kotlin.math.roundToInt

@Composable
fun LogoMark(modifier: Modifier = Modifier) {
    androidx.compose.foundation.Image(
        painter = androidx.compose.ui.res.painterResource(id = com.yingxiaoji.app.R.drawable.logo_mark),
        contentDescription = "影小集",
        contentScale = ContentScale.Fit,
        modifier = modifier.size(30.dp)
    )
}

@Composable
fun SmartImage(
    url: String?,
    api: ApiClient,
    contentDescription: String?,
    modifier: Modifier = Modifier,
    contentScale: ContentScale = ContentScale.Crop,
    fallbackText: String = ""
) {
    val context = LocalContext.current
    // 老版本 /api/cover?... 地址先查持久映射，命中就完全不请求解析接口
    var resolved by remember(url) {
        mutableStateOf(
            CoverCache.peekResolved(context, url) ?: api.resolveImageUrl(url)
        )
    }
    LaunchedEffect(url) {
        if (url?.startsWith("/api/cover") == true) {
            val cached = CoverCache.peekResolved(context, url)
            if (cached != null) {
                resolved = cached
            } else {
                val real = api.resolveCoverUrl(url)
                if (!real.isNullOrBlank()) {
                    CoverCache.saveResolved(context, url, real)
                    resolved = real
                }
            }
        } else {
            val direct = api.resolveImageUrl(url)
            if (!direct.isNullOrBlank()) resolved = direct
        }
    }
    val current = resolved
    if (current.isNullOrBlank()) {
        CoverFallback(fallbackText, modifier)
    } else if (current.startsWith("data:", ignoreCase = true)) {
        AsyncImage(
            model = current,
            contentDescription = contentDescription,
            contentScale = contentScale,
            modifier = modifier
        )
    } else {
        // 封面图统一走本地磁盘缓存：命中直接读文件，未命中只下载一次
        val cached = remember(current) { CoverCache.peek(context, current) }
        var file by remember(current) { mutableStateOf(cached) }
        var direct by remember(current) { mutableStateOf(false) }
        var failed by remember(current) { mutableStateOf(false) }
        LaunchedEffect(current) {
            if (file == null) {
                val fetched = CoverCache.fetch(context, api.okHttp, current)
                if (fetched != null) file = fetched else direct = true
            }
        }
        val image = file
        when {
            image != null && !direct -> AsyncImage(
                model = image,
                contentDescription = contentDescription,
                contentScale = contentScale,
                onError = { direct = true },
                modifier = modifier
            )
            direct && !failed -> AsyncImage(
                model = current,
                contentDescription = contentDescription,
                contentScale = contentScale,
                onError = { failed = true },
                modifier = modifier
            )
            else -> CoverFallback(fallbackText, modifier)
        }
    }
}

@Composable
fun GradientPillButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    leadingIcon: (@Composable () -> Unit)? = null,
    fontSize: androidx.compose.ui.unit.TextUnit = 12.sp,
    contentPadding: PaddingValues = PaddingValues(horizontal = 14.dp, vertical = 7.dp)
) {
    val colors = LocalYxjColors.current
    val brush = if (enabled) {
        colors.purplePinkBrush
    } else {
        Brush.horizontalGradient(listOf(Color(0xFFD5D9E2), Color(0xFFC6CBD6)))
    }
    Row(
        modifier = modifier
            .clip(CircleShape)
            .background(brush)
            .clickable(enabled = enabled) { onClick() }
            .padding(contentPadding),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.Center
    ) {
        leadingIcon?.invoke()
        if (leadingIcon != null) Spacer(Modifier.width(4.dp))
        Text(
            text = text,
            color = Color.White,
            fontSize = fontSize,
            fontWeight = FontWeight.SemiBold,
            maxLines = 1
        )
    }
}

@Composable
fun YxjTabChips(
    tabs: List<Pair<String, String>>,
    selected: String,
    onSelect: (String) -> Unit,
    modifier: Modifier = Modifier,
    contentPadding: PaddingValues = PaddingValues(horizontal = 14.dp, vertical = 4.dp)
) {
    val colors = LocalYxjColors.current
    LazyRow(
        modifier = modifier.fillMaxWidth(),
        contentPadding = contentPadding,
        horizontalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        items(tabs, key = { it.first }) { (id, label) ->
            val active = selected == id
            Box(
                modifier = Modifier
                    .clip(CircleShape)
                    .background(
                        if (active) colors.purplePinkBrush
                        else Brush.horizontalGradient(listOf(colors.surface, colors.surface))
                    )
                    .border(1.dp, if (active) Color.Transparent else colors.line, CircleShape)
                    .clickable { onSelect(id) }
                    .padding(horizontal = 14.dp, vertical = 7.dp)
            ) {
                Text(
                    label,
                    fontSize = 12.5.sp,
                    fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal,
                    color = if (active) Color.White else colors.content,
                    maxLines = 1
                )
            }
        }
    }
}

@Composable
fun SoftPillButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    leadingIcon: (@Composable () -> Unit)? = null,
    fontSize: androidx.compose.ui.unit.TextUnit = 12.5.sp,
    contentPadding: PaddingValues = PaddingValues(horizontal = 14.dp, vertical = 7.dp)
) {
    val colors = LocalYxjColors.current
    Row(
        modifier = modifier
            .shadow(3.dp, CircleShape)
            .clip(CircleShape)
            .background(colors.surface)
            .clickable { onClick() }
            .padding(contentPadding),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.Center
    ) {
        leadingIcon?.invoke()
        if (leadingIcon != null) Spacer(Modifier.width(4.dp))
        Text(text, color = colors.content, fontSize = fontSize, fontWeight = FontWeight.SemiBold, maxLines = 1)
    }
}

@Composable
fun CoverFallback(seed: String, modifier: Modifier = Modifier) {
    val palettes = listOf(
        listOf(Color(0xFFEFE8FF), Color(0xFFFFE3EE)),
        listOf(Color(0xFFE0F2FE), Color(0xFFE0E7FF)),
        listOf(Color(0xFFF3E8FF), Color(0xFFFAE8FF)),
        listOf(Color(0xFF1E293B), Color(0xFF312E81))
    )
    val idx = abs(seed.hashCode()) % palettes.size
    Box(
        modifier = modifier.background(Brush.linearGradient(palettes[idx])),
        contentAlignment = Alignment.Center
    ) {
        if (seed.isNotBlank()) {
            Text(
                text = seed.take(2),
                color = Color(0xFF7C5CFF),
                fontWeight = FontWeight.Bold,
                fontSize = 14.sp,
                maxLines = 1
            )
        }
    }
}

@Composable
fun PosterCard(
    item: DoubanItem,
    api: ApiClient,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    showRemarks: Boolean = false
) {
    val colors = LocalYxjColors.current
    Column(
        modifier = modifier
            .fillMaxWidth()
            .tvFocusHighlight(RoundedCornerShape(12.dp))
            .clickable(onClick = onClick)
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(0.75f)
                .clip(RoundedCornerShape(12.dp))
                .background(colors.chip)
        ) {
            SmartImage(
                url = item.cover,
                api = api,
                contentDescription = item.title,
                modifier = Modifier.fillMaxSize(),
                fallbackText = item.title
            )
            if (!item.rating.isNullOrBlank() && item.rating != "0") {
                Box(
                    modifier = Modifier
                        .align(Alignment.BottomEnd)
                        .padding(6.dp)
                        .clip(RoundedCornerShape(6.dp))
                        .background(Color.Black.copy(alpha = 0.6f))
                        .padding(horizontal = 5.dp, vertical = 2.dp)
                ) {
                    Text(
                        text = "★ ${item.rating}",
                        color = colors.ratingGold,
                        fontSize = 10.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                }
            }
            if (showRemarks && !item.remarks.isNullOrBlank()) {
                Box(
                    modifier = Modifier
                        .align(Alignment.BottomEnd)
                        .padding(6.dp)
                        .clip(RoundedCornerShape(5.dp))
                        .background(Color.Black.copy(alpha = 0.6f))
                        .padding(horizontal = 5.dp, vertical = 2.dp)
                ) {
                    Text(
                        text = item.remarks,
                        color = Color.White,
                        fontSize = 10.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
        }
        Spacer(Modifier.height(6.dp))
        Text(
            text = item.title,
            color = colors.content,
            fontSize = 12.sp,
            fontWeight = FontWeight.Medium,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
    }
}

@Composable
fun LandscapeCard(
    item: DoubanItem,
    api: ApiClient,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    Box(
        modifier = modifier
            .fillMaxWidth()
            .aspectRatio(1.6f)
            .clip(RoundedCornerShape(14.dp))
            .background(Color(0xFF0F172A))
            .tvFocusHighlight(RoundedCornerShape(14.dp))
            .clickable(onClick = onClick)
    ) {
        SmartImage(
            url = item.cover,
            api = api,
            contentDescription = item.title,
            modifier = Modifier.fillMaxSize(),
            fallbackText = item.title
        )
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(
                    Brush.verticalGradient(
                        0.4f to Color.Transparent,
                        1.0f to Color.Black.copy(alpha = 0.7f)
                    )
                )
        )
        Text(
            text = item.title,
            color = Color.White,
            fontSize = 12.sp,
            fontWeight = FontWeight.Medium,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier
                .align(Alignment.BottomStart)
                .padding(horizontal = 10.dp, vertical = 8.dp)
        )
    }
}

@Composable
@OptIn(ExperimentalLayoutApi::class)
fun AggregatedVideoCard(
    group: AggregatedVideoGroup,
    api: ApiClient,
    onOpen: (SearchResultItem) -> Unit
) {
    val colors = LocalYxjColors.current
    val primary = group.items.first()
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(colors.card)
            .border(1.dp, colors.line, RoundedCornerShape(12.dp))
            .tvFocusHighlight(RoundedCornerShape(12.dp))
            .clickable { onOpen(primary) }
            .padding(10.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Box(
            modifier = Modifier
                .width(86.dp)
                .height(114.dp)
                .clip(RoundedCornerShape(8.dp))
                .background(colors.chip)
        ) {
            SmartImage(
                url = group.pic,
                api = api,
                contentDescription = group.title,
                modifier = Modifier.fillMaxSize(),
                fallbackText = group.title
            )
            if (!primary.remarks.isNullOrBlank()) {
                Box(
                    modifier = Modifier
                        .align(Alignment.BottomEnd)
                        .padding(4.dp)
                        .clip(RoundedCornerShape(4.dp))
                        .background(Color.Black.copy(alpha = 0.65f))
                        .padding(horizontal = 4.dp, vertical = 1.dp)
                ) {
                    Text(primary.remarks, color = Color.White, fontSize = 9.sp, maxLines = 1)
                }
            }
        }
        Column(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            Text(
                text = group.title,
                color = colors.content,
                fontSize = 15.sp,
                fontWeight = FontWeight.SemiBold,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis
            )
            val meta = listOfNotNull(group.year, group.area, group.typeName).filter { it.isNotBlank() }.joinToString(" · ")
            if (meta.isNotEmpty()) {
                Text(meta, color = colors.muted, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Spacer(Modifier.height(4.dp))
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                // 与网页版一致：展示全部可用源，不再只显示前 3 个
                group.items.forEach { srcItem ->
                    val noCast = srcItem.sourceKey == "uuuka" || srcItem.sourceName.contains("即刻") ||
                        srcItem.sourceName.contains("网盘")
                    Row(
                        modifier = Modifier
                            .clip(RoundedCornerShape(6.dp))
                            .background(colors.chip)
                            .clickable { onOpen(srcItem) }
                            .padding(horizontal = 8.dp, vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(3.dp)
                    ) {
                        Text(
                            text = srcItem.sourceName,
                            color = colors.accent,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Medium,
                            maxLines = 1
                        )
                        if (noCast) {
                            Text(
                                text = "不可投屏",
                                color = colors.faint,
                                fontSize = 8.5.sp,
                                maxLines = 1
                            )
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun VideoDetailSheet(
    item: SearchResultItem,
    api: ApiClient,
    store: AppStore? = null,
    onDismiss: () -> Unit,
    onPlayEpisode: (SearchResultItem, Int, List<String>, VideoInfo) -> Unit
) {
    val colors = LocalYxjColors.current
    val context = LocalContext.current
    // 当前生效的片源条目（换源后在这里切换，详情自动重新加载）
    var activeItem by remember(item) { mutableStateOf(item) }
    val scope = rememberCoroutineScope()
    var switchOpen by remember { mutableStateOf(false) }
    var switchLoading by remember { mutableStateOf(false) }
    var switchList by remember { mutableStateOf<List<SearchResultItem>>(emptyList()) }
    var switchError by remember { mutableStateOf<String?>(null) }
    var switchJob by remember { mutableStateOf<kotlinx.coroutines.Job?>(null) }

    fun openSwitch() {
        switchOpen = true
        switchLoading = true
        switchError = null
        switchList = emptyList()
        switchJob?.cancel()
        val st = store
        if (st == null) {
            switchError = "无法读取片源配置"
            switchLoading = false
            return
        }
        switchJob = scope.launch {
            try {
                val title = activeItem.name
                val found = mutableListOf<SearchResultItem>()
                api.searchStream(title, st.getActiveSources(), st.settings.value.yellowFilter) { outcome ->
                    val hit = outcome.list.firstOrNull {
                        it.name.contains(title, ignoreCase = true) || title.contains(it.name, ignoreCase = true)
                    }
                    if (hit != null && (hit.sourceKey != activeItem.sourceKey || hit.vodId != activeItem.vodId)) {
                        if (found.none { it.sourceKey == hit.sourceKey && it.vodId == hit.vodId }) found.add(hit)
                    }
                }
                switchList = found
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                switchError = e.message ?: "获取其他片源失败"
            }
            switchLoading = false
        }
    }
    var loading by remember { mutableStateOf(true) }
    var detail by remember { mutableStateOf<VideoDetail?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    // 综艺按“期”，其余按“集”
    val epUnit = episodeUnitOf(detail?.videoInfo?.typeName ?: activeItem.typeName, activeItem.name, false, detail?.episodes?.size ?: 0)

    LaunchedEffect(activeItem) {
        loading = true
        error = null
        val src = SourceConfig(activeItem.sourceKey, activeItem.sourceName, activeItem.sourceUrl ?: "", isAdult = activeItem.isAdult)
        runCatching { api.fetchDetail(activeItem.vodId, src) }
            .onSuccess { detail = it }
            .onFailure { error = it.message ?: "获取详情失败" }
        loading = false
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = colors.surface,
        contentColor = colors.content
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp)
                .padding(bottom = 24.dp)
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Box(
                    modifier = Modifier
                        .width(84.dp)
                        .height(112.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .background(colors.chip)
                ) {
                    SmartImage(
                        url = detail?.videoInfo?.cover ?: activeItem.pic,
                        api = api,
                        contentDescription = activeItem.name,
                        modifier = Modifier.fillMaxSize(),
                        fallbackText = activeItem.name
                    )
                }
                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(
                        text = detail?.videoInfo?.title ?: activeItem.name,
                        fontSize = 17.sp,
                        fontWeight = FontWeight.Bold,
                        color = colors.content,
                        maxLines = 2
                    )
                    val epCount = detail?.episodes?.size ?: 0
                    val updateText = when {
                        epCount > 0 -> "更新至" + episodeLabelOf(
                            epUnit,
                            epCount - 1,
                            detail?.videoInfo?.episodeNames?.getOrNull(epCount - 1)
                        )
                        !activeItem.remarks.isNullOrBlank() -> activeItem.remarks!!
                        !detail?.videoInfo?.remarks.isNullOrBlank() -> detail?.videoInfo?.remarks!!
                        else -> ""
                    }
                    Text(
                        text = listOf(activeItem.sourceName, updateText).filter { it.isNotBlank() }.joinToString(" · "),
                        fontSize = 12.sp,
                        fontWeight = if (epCount > 0) FontWeight.SemiBold else FontWeight.Normal,
                        color = if (epCount > 0) Color(0xFFF59E0B) else colors.accent
                    )
                    val meta = listOfNotNull(
                        detail?.videoInfo?.year ?: activeItem.year,
                        detail?.videoInfo?.area ?: activeItem.area,
                        detail?.videoInfo?.typeName ?: activeItem.typeName
                    ).filter { it.isNotBlank() }.joinToString(" / ")
                    if (meta.isNotEmpty()) {
                        Text(meta, fontSize = 12.sp, color = colors.muted)
                    }
                    val desc = detail?.videoInfo?.desc?.replace(Regex("<[^>]+>"), "")?.trim()
                    if (!desc.isNullOrBlank()) {
                        Text(desc, fontSize = 12.sp, color = colors.faint, maxLines = 3, overflow = TextOverflow.Ellipsis)
                    }
                }
            }

            Spacer(Modifier.height(16.dp))

            when {
                loading -> {
                    Box(Modifier.fillMaxWidth().height(120.dp), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator(color = colors.purple)
                    }
                }
                error != null -> {
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("加载失败：$error", color = Color(0xFFEF4444), fontSize = 13.sp)
                        if (store != null) {
                            Box(
                                modifier = Modifier
                                    .clip(CircleShape)
                                    .background(colors.chip)
                                    .border(1.dp, colors.line, CircleShape)
                                    .clickable { openSwitch() }
                                    .padding(horizontal = 14.dp, vertical = 7.dp),
                                contentAlignment = Alignment.Center
                            ) {
                                Text("换源", fontSize = 13.sp, fontWeight = FontWeight.Medium, color = colors.content)
                            }
                        }
                    }
                }
                detail != null -> {
                    val video = detail!!
                    val eps = video.episodes
                    val isUuuka = video.videoInfo.sourceKey == "uuuka" ||
                        activeItem.sourceUrl?.contains("uuuka.com", ignoreCase = true) == true
                    val external = video.videoInfo.sourceUrl
                        ?.takeIf { isUuuka && it.startsWith("http") }
                    if (external != null) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text("网盘资源", fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                            GradientPillButton(
                                text = "打开网盘",
                                onClick = {
                                    runCatching {
                                        context.startActivity(
                                            Intent(Intent.ACTION_VIEW, Uri.parse(external))
                                                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                        )
                                    }
                                },
                                fontSize = 13.sp,
                                leadingIcon = {
                                    Icon(Icons.Filled.Link, contentDescription = null, tint = Color.White, modifier = Modifier.size(16.dp))
                                }
                            )
                        }
                        Spacer(Modifier.height(8.dp))
                        Text(
                            "该资源来自夸克网盘，打开后登录并保存到网盘即可播放。",
                            fontSize = 12.sp,
                            color = colors.muted,
                            lineHeight = 18.sp
                        )
                    } else {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text("选集播放（共 ${eps.size}$epUnit）", fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                if (store != null) {
                                    Box(
                                        modifier = Modifier
                                            .clip(CircleShape)
                                            .background(colors.chip)
                                            .border(1.dp, colors.line, CircleShape)
                                            .clickable { openSwitch() }
                                            .padding(horizontal = 12.dp, vertical = 6.dp),
                                        contentAlignment = Alignment.Center
                                    ) {
                                        Text("换源", fontSize = 12.5.sp, fontWeight = FontWeight.Medium, color = colors.content)
                                    }
                                }
                                if (eps.isNotEmpty()) {
                                    GradientPillButton(
                                        text = "立即播放",
                                        onClick = { onPlayEpisode(activeItem, 0, eps, video.videoInfo) },
                                        fontSize = 13.sp,
                                        leadingIcon = {
                                            Icon(Icons.Filled.PlayArrow, contentDescription = null, tint = Color.White, modifier = Modifier.size(16.dp))
                                        }
                                    )
                                }
                            }
                        }
                        Spacer(Modifier.height(10.dp))
                        LazyVerticalGrid(
                            columns = if (com.yingxiaoji.app.TvSupport.isTvFlavor) GridCells.Adaptive(56.dp) else GridCells.Fixed(4),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                            modifier = Modifier.heightIn(max = 260.dp)
                        ) {
                            itemsIndexed(eps) { idx, _ ->
                                Box(
                                    modifier = Modifier
                                        .height(38.dp)
                                        .clip(RoundedCornerShape(8.dp))
                                        .background(colors.chip)
                                        .clickable { onPlayEpisode(activeItem, idx, eps, video.videoInfo) },
                                    contentAlignment = Alignment.Center
                                ) {
                                    run {
                                        // 名字太长就去掉“第/期”，再按长度缩字号
                                        val label = compactEpisodeLabel(episodeLabelOf(epUnit, idx, detail?.videoInfo?.episodeNames?.getOrNull(idx)))
                                        Text(
                                            text = label,
                                            fontSize = when {
                                                label.length <= 5 -> 12.sp
                                                label.length <= 8 -> 10.5.sp
                                                label.length <= 12 -> 9.sp
                                                else -> 8.sp
                                            },
                                            color = colors.content,
                                            maxLines = 1,
                                            textAlign = TextAlign.Center
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if (switchOpen) {
        ModalBottomSheet(
            onDismissRequest = { switchOpen = false },
            containerColor = colors.surface,
            sheetMaxWidth = if (com.yingxiaoji.app.TvSupport.isTvFlavor) 920.dp else 640.dp
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .navigationBarsPadding()
                    .padding(horizontal = 16.dp)
                    .padding(bottom = 22.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        "换源 · ${activeItem.name}",
                        fontSize = 16.sp,
                        fontWeight = FontWeight.Bold,
                        color = colors.content,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f)
                    )
                    Text(
                        "关闭",
                        fontSize = 12.5.sp,
                        color = colors.muted,
                        modifier = Modifier.clickable { switchOpen = false }.padding(6.dp)
                    )
                }
                when {
                    switchLoading -> {
                        Box(Modifier.fillMaxWidth().height(120.dp), contentAlignment = Alignment.Center) {
                            CircularProgressIndicator(color = colors.purple)
                        }
                    }
                    switchError != null -> {
                        Text(switchError ?: "获取其他片源失败", color = Color(0xFFEF4444), fontSize = 13.sp)
                    }
                    switchList.isEmpty() -> {
                        Text("没有找到其他可用片源", color = colors.muted, fontSize = 13.sp)
                    }
                    else -> {
                        LazyColumn(
                            modifier = Modifier.heightIn(max = 360.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            items(switchList, key = { it.sourceKey + "|" + it.vodId }) { cand ->
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(12.dp))
                                        .background(colors.chip)
                                        .clickable {
                                            switchOpen = false
                                            activeItem = cand
                                        }
                                        .padding(horizontal = 14.dp, vertical = 12.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            cand.sourceName.ifBlank { cand.sourceKey },
                                            fontSize = 13.5.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            color = colors.content,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                        val sub = listOfNotNull(cand.typeName, cand.year, cand.remarks)
                                            .filter { it.isNotBlank() }.joinToString(" · ")
                                        if (sub.isNotBlank()) {
                                            Text(sub, fontSize = 11.5.sp, color = colors.muted, maxLines = 1)
                                        }
                                    }
                                    Text("切换", fontSize = 12.5.sp, fontWeight = FontWeight.Medium, color = colors.purple)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun MiniMusicPlayerBar(
    state: MusicPlayerUiState,
    api: ApiClient,
    onToggle: () -> Unit,
    onNext: () -> Unit,
    onExpand: () -> Unit,
    onClose: () -> Unit,
    modifier: Modifier = Modifier,
    onMinimize: () -> Unit = {}
) {
    val track = state.current ?: return
    val colors = LocalYxjColors.current
    val coverUrl = MusicCatalog.trackCoverUrl(track)
    val duration = state.durationMs.coerceAtLeast(1L)

    val ratio = (state.positionMs.toFloat() / duration.toFloat()).coerceIn(0f, 1f)
    val edgeTransition = rememberInfiniteTransition(label = "miniBarEdge")
    val edgeShift by edgeTransition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(2600, easing = LinearEasing), RepeatMode.Reverse),
        label = "miniBarShift"
    )
    val edgeBrush = if (state.playing) {
        Brush.linearGradient(
            colors = listOf(
                Color(0xFFA855F7).copy(alpha = 0.65f + 0.3f * edgeShift),
                Color(0xFFEC4899).copy(alpha = 0.85f),
                Color(0xFF22D3EE).copy(alpha = 0.65f + 0.3f * (1f - edgeShift))
            )
        )
    } else {
        Brush.linearGradient(listOf(colors.line, colors.line))
    }

    Box(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 14.dp, vertical = 6.dp)
            .shadow(
                elevation = if (state.playing) 16.dp else 8.dp,
                shape = RoundedCornerShape(24.dp),
                ambientColor = if (state.playing) Color(0xFFA855F7) else Color.Black,
                spotColor = if (state.playing) Color(0xFFEC4899) else Color.Black
            )
            .clip(RoundedCornerShape(24.dp))
            .background(
                if (colors.isDark) Color(0xFF141828).copy(alpha = 0.96f)
                else Color.White.copy(alpha = 0.97f)
            )
            .border(if (state.playing) 1.2.dp else 0.8.dp, edgeBrush, RoundedCornerShape(24.dp))
            .clickable(onClick = onExpand)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 8.dp, end = 8.dp, top = 7.dp, bottom = 9.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Box(
                modifier = Modifier
                    .size(40.dp)
                    .clip(CircleShape)
                    .background(Color(0xFF1A1230))
                    .border(1.dp, Color.White.copy(alpha = 0.14f), CircleShape)
            ) {
                SmartImage(
                    url = coverUrl,
                    api = api,
                    contentDescription = track.name,
                    modifier = Modifier.fillMaxSize(),
                    fallbackText = track.name
                )
            }
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(1.dp)
            ) {
                Text(
                    text = track.name,
                    fontSize = 13.5.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = colors.content,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Text(
                    text = track.artist.ifBlank { "正在播放" },
                    fontSize = 11.sp,
                    color = colors.faint,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
            Box(
                modifier = Modifier
                    .size(34.dp)
                    .clip(CircleShape)
                    .background(colors.purplePinkBrush)
                    .clickable(onClick = onToggle),
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    imageVector = if (state.playing) Icons.Filled.Pause else Icons.Filled.PlayArrow,
                    contentDescription = "播放/暂停",
                    tint = Color.White,
                    modifier = Modifier.size(19.dp)
                )
            }
            IconButton(onClick = onNext, modifier = Modifier.size(30.dp)) {
                Icon(Icons.Filled.SkipNext, contentDescription = "下一首", tint = colors.content, modifier = Modifier.size(21.dp))
            }
            IconButton(onClick = onMinimize, modifier = Modifier.size(26.dp)) {
                Icon(
                    Icons.Filled.KeyboardArrowDown,
                    contentDescription = "收起播放条",
                    tint = colors.faint,
                    modifier = Modifier.size(18.dp)
                )
            }
            IconButton(onClick = onClose, modifier = Modifier.size(26.dp)) {
                Icon(Icons.Filled.Close, contentDescription = "关闭浮窗", tint = colors.faint, modifier = Modifier.size(16.dp))
            }
        }
        // 底部超细渐变进度条
        Box(
            modifier = Modifier
                .align(Alignment.BottomStart)
                .fillMaxWidth()
                .padding(horizontal = 16.dp)
                .height(2.dp)
                .clip(CircleShape)
                .background(colors.chip.copy(alpha = 0.55f))
        ) {
            Box(
                modifier = Modifier
                    .fillMaxHeight()
                    .fillMaxWidth(ratio)
                    .clip(CircleShape)
                    .background(
                        Brush.horizontalGradient(
                            listOf(Color(0xFFA855F7), Color(0xFFEC4899), Color(0xFF22D3EE))
                        )
                    )
            )
        }
    }
}

@Composable
fun FloatingMusicBubbleOverlay(
    state: MusicPlayerUiState,
    api: ApiClient,
    onTap: () -> Unit,
    onClose: () -> Unit,
    bottomPadding: Dp = 24.dp
) {
    val track = state.current
    val colors = LocalYxjColors.current
    val density = LocalDensity.current
    val hitRadiusPx = with(density) { 64.dp.toPx() }

    var isDragging by remember { mutableStateOf(false) }
    var offsetX by remember { mutableStateOf(0f) }
    var offsetY by remember { mutableStateOf(0f) }
    var bubbleCenter by remember { mutableStateOf(Offset.Zero) }
    var closeCenter by remember { mutableStateOf(Offset.Zero) }

    val isHoveringClose by remember(isDragging, bubbleCenter, closeCenter) {
        derivedStateOf {
            isDragging && closeCenter != Offset.Zero && bubbleCenter != Offset.Zero &&
                hypot(bubbleCenter.x - closeCenter.x, bubbleCenter.y - closeCenter.y) <= hitRadiusPx
        }
    }

    val infiniteTransition = rememberInfiniteTransition(label = "floatingBubble")
    val angle by infiniteTransition.animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(tween(14000, easing = LinearEasing)),
        label = "bubbleAngle"
    )
    val glowPulse by infiniteTransition.animateFloat(
        initialValue = 0.92f,
        targetValue = 1.12f,
        animationSpec = infiniteRepeatable(tween(1000, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "bubbleGlow"
    )
    val ripple by infiniteTransition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(1800, easing = LinearEasing)),
        label = "bubbleRipple"
    )
    val eq1 by infiniteTransition.animateFloat(
        initialValue = 0.3f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(420, easing = LinearEasing), RepeatMode.Reverse),
        label = "beq1"
    )
    val eq2 by infiniteTransition.animateFloat(
        initialValue = 0.55f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(560, easing = LinearEasing), RepeatMode.Reverse),
        label = "beq2"
    )
    val eq3 by infiniteTransition.animateFloat(
        initialValue = 0.25f,
        targetValue = 0.95f,
        animationSpec = infiniteRepeatable(tween(360, easing = LinearEasing), RepeatMode.Reverse),
        label = "beq3"
    )

    Box(
        modifier = Modifier
            .fillMaxSize()
            .navigationBarsPadding()
    ) {
        // 长按拖动时，在底部中央显示关闭按钮区域
        if (isDragging) {
            Column(
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .padding(bottom = 28.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Box(
                    modifier = Modifier
                        .size(if (isHoveringClose) 60.dp else 50.dp)
                        .scale(if (isHoveringClose) 1.08f else 1f)
                        .shadow(10.dp, CircleShape)
                        .clip(CircleShape)
                        .background(if (isHoveringClose) Color(0xFFEF4444) else Color(0xDD1E293B))
                        .border(1.5.dp, Color.White.copy(alpha = if (isHoveringClose) 0.9f else 0.4f), CircleShape)
                        .onGloballyPositioned { coords ->
                            val p = coords.positionInRoot()
                            closeCenter = Offset(p.x + coords.size.width / 2f, p.y + coords.size.height / 2f)
                        },
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        Icons.Filled.Close,
                        contentDescription = "关闭浮窗",
                        tint = Color.White,
                        modifier = Modifier.size(if (isHoveringClose) 26.dp else 22.dp)
                    )
                }
                Box(
                    modifier = Modifier
                        .clip(CircleShape)
                        .background(Color.Black.copy(alpha = 0.65f))
                        .padding(horizontal = 10.dp, vertical = 3.dp)
                ) {
                    Text(
                        text = if (isHoveringClose) "松手关闭浮窗" else "拖到此处关闭",
                        color = Color.White,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Medium
                    )
                }
            }
        }

        // 右下角圆形悬浮球（支持长按拖动 & 点击进入播放器）
        Box(
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .padding(end = 16.dp, bottom = bottomPadding)
                .offset { IntOffset(offsetX.roundToInt(), offsetY.roundToInt()) }
                .onGloballyPositioned { coords ->
                    val p = coords.positionInRoot()
                    bubbleCenter = Offset(p.x + coords.size.width / 2f, p.y + coords.size.height / 2f)
                }
                .pointerInput(Unit) {
                    detectDragGesturesAfterLongPress(
                        onDragStart = { isDragging = true },
                        onDrag = { change, dragAmount ->
                            change.consume()
                            offsetX += dragAmount.x
                            offsetY += dragAmount.y
                        },
                        onDragEnd = {
                            if (isHoveringClose) {
                                onClose()
                            }
                            isDragging = false
                        },
                        onDragCancel = {
                            isDragging = false
                        }
                    )
                }
                .scale(if (isHoveringClose) 0.82f else if (isDragging) 1.06f else 1f)
                .alpha(if (isHoveringClose) 0.65f else 1f),
            contentAlignment = Alignment.Center
        ) {
            if (state.playing && track != null) {
                Box(
                    modifier = Modifier
                        .size(72.dp)
                        .scale(glowPulse)
                        .background(
                            Brush.radialGradient(
                                listOf(Color(0x66A43CF4), Color(0x338B60FF), Color(0x00A43CF4))
                            ),
                            CircleShape
                        )
                )
                Box(
                    modifier = Modifier
                        .size(58.dp)
                        .scale(1f + ripple * 0.42f)
                        .alpha((1f - ripple) * 0.55f)
                        .border(
                            1.5.dp,
                            Brush.sweepGradient(
                                listOf(Color(0xFF2EE8B5), Color(0xFF33A8FF), Color(0xFF8B60FF), Color(0xFFF04A85))
                            ),
                            CircleShape
                        )
                )
            }

            Box(
                modifier = Modifier
                    .size(56.dp)
                    .shadow(12.dp, CircleShape)
                    .clip(CircleShape)
                    .background(if (colors.isDark) Color(0xFF0D1526) else Color.White)
                    .clickable(enabled = !isDragging, onClick = onTap),
                contentAlignment = Alignment.Center
            ) {
                Box(
                    modifier = Modifier
                        .size(48.dp)
                        .clip(CircleShape)
                        .border(
                            2.dp,
                            Brush.sweepGradient(
                                listOf(Color(0xFF2EE8B5), Color(0xFF33A8FF), Color(0xFF8B60FF), Color(0xFFF04A85), Color(0xFF2EE8B5))
                            ),
                            CircleShape
                        )
                        .let { if (state.playing) it.rotate(angle) else it }
                ) {
                    if (track != null) {
                        SmartImage(
                            url = MusicCatalog.trackCoverUrl(track),
                            api = api,
                            contentDescription = track.name,
                            modifier = Modifier.fillMaxSize(),
                            fallbackText = track.name
                        )
                    } else {
                        Box(
                            modifier = Modifier
                                .fillMaxSize()
                                .background(
                                    Brush.linearGradient(
                                        listOf(Color(0xFF5B86FF), Color(0xFF8B5CF6), Color(0xFFEC4899))
                                    )
                                ),
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(
                                Icons.Filled.Headphones,
                                contentDescription = "打开听歌页",
                                tint = Color.White,
                                modifier = Modifier.size(24.dp)
                            )
                        }
                    }
                }
                if (track != null && !state.playing) {
                    Box(
                        modifier = Modifier
                            .size(22.dp)
                            .clip(CircleShape)
                            .background(Color.Black.copy(alpha = 0.45f)),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            Icons.Filled.PlayArrow,
                            contentDescription = "继续播放",
                            tint = Color.White,
                            modifier = Modifier.size(14.dp)
                        )
                    }
                }
            }

            if (state.playing && track != null) {
                Row(
                    modifier = Modifier
                        .align(Alignment.BottomCenter)
                        .offset(y = 2.dp)
                        .clip(RoundedCornerShape(6.dp))
                        .background(Color(0xCC121826))
                        .padding(horizontal = 5.dp, vertical = 2.5.dp),
                    horizontalArrangement = Arrangement.spacedBy(2.dp),
                    verticalAlignment = Alignment.Bottom
                ) {
                    listOf(eq1, eq2, eq3).forEach { v ->
                        Box(
                            modifier = Modifier
                                .width(2.dp)
                                .height((3f + v * 5.5f).dp)
                                .clip(CircleShape)
                                .background(Color.White)
                        )
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun YingxiaojiBottomBar(
    currentRoute: String,
    musicState: MusicPlayerUiState,
    api: ApiClient,
    onNavigate: (String) -> Unit,
    onMusicDoubleTap: () -> Unit = {},
    tvMode: Boolean = false,
    musicBarMinimized: Boolean = false,
    onMusicClick: (() -> Unit)? = null
) {
    val colors = LocalYxjColors.current
    val infiniteTransition = rememberInfiniteTransition(label = "disc")
    val angle by infiniteTransition.animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(tween(18000, easing = LinearEasing)),
        label = "discAngle"
    )
    // 播放中的封面缓慢旋转
    val isMusicPlaying = musicState.playing && musicState.current != null
    val barColor = if (colors.isDark) Color(0xFF0D1526).copy(alpha = 0.94f) else Color.White
    val navBottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()

    val musicButtonScale = remember { Animatable(1f) }
    var musicButtonInitialized by remember { mutableStateOf(false) }
    LaunchedEffect(musicBarMinimized) {
        if (musicButtonInitialized) {
            musicButtonScale.animateTo(1.14f, tween(110, easing = FastOutSlowInEasing))
            musicButtonScale.animateTo(1f, spring(dampingRatio = 0.42f, stiffness = 420f))
        } else {
            musicButtonInitialized = true
        }
    }

    Box(
        modifier = Modifier
            .fillMaxWidth()
            .height(62.dp + navBottom)
            .background(barColor)
            .navigationBarsPadding()
    ) {
        Surface(
            color = barColor,
            shadowElevation = 0.dp,
            modifier = Modifier
                .fillMaxWidth()
                .height(62.dp)
                .align(Alignment.BottomCenter)
        ) {
            Box(modifier = Modifier.fillMaxSize()) {
                Row(
                    modifier = Modifier.fillMaxSize(),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    BottomTabItem("首页", "home", currentRoute == "home", Modifier.weight(1f)) {
                        onNavigate("home")
                    }
                    BottomTabItem("短剧", "drama", currentRoute == "drama", Modifier.weight(1f)) {
                        onNavigate("drama")
                    }
                    if (!tvMode) {
                        Spacer(Modifier.weight(1f))
                        BottomTabItem("下载", "download", currentRoute == "downloads", Modifier.weight(1f)) {
                            onNavigate("downloads")
                        }
                    }
                    BottomTabItem("我的", "mine", currentRoute == "mine", Modifier.weight(1f)) {
                        onNavigate("mine")
                    }
                }
                // 只保留顶部分隔线，底边不再画线，避免系统导航区域上沿出现一条横线。
                Box(
                    modifier = Modifier
                        .align(Alignment.TopCenter)
                        .fillMaxWidth()
                        .height(0.5.dp)
                        .background(colors.line.copy(alpha = 0.75f))
                )
            }
        }

        // 中央听歌按钮：未播放时为白底外圈+蓝紫粉渐变圆球+白色耳机图标，播放中切换为旋转专辑封面与霓虹外环
        // TV 版弱化音乐模块，不显示中央听歌球
        if (!tvMode) CenterMusicOrb(
            playing = isMusicPlaying,
            current = musicState.current,
            api = api,
            buttonScale = musicButtonScale.value,
            angle = angle,
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .offset(y = (-1).dp),
            onClick = { onMusicClick?.invoke() ?: onNavigate("music") },
            onDoubleClick = onMusicDoubleTap
        )
    }
}

@Composable
private fun BottomTabItem(
    label: String,
    icon: String,
    selected: Boolean,
    modifier: Modifier = Modifier,
    onClick: () -> Unit
) {
    val colors = LocalYxjColors.current
    val tint = if (selected) Color(0xFF8B5CF6) else colors.faint
    Column(
        modifier = modifier
            .fillMaxHeight()
            .clickable(
                interactionSource = remember { androidx.compose.foundation.interaction.MutableInteractionSource() },
                indication = null,
                onClick = onClick
            ),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center
    ) {
        YingxiaojiNavIcon(
            name = icon,
            active = selected,
            tint = colors.faint,
            modifier = Modifier.size(23.dp)
        )
        Spacer(Modifier.height(3.dp))
        Text(
            label,
            fontSize = 10.sp,
            fontWeight = if (selected) FontWeight.Medium else FontWeight.Normal,
            color = tint,
            maxLines = 1
        )
    }
}

/** 中央听歌圆球：播放时封面旋转，外圈有两道柔和的水波纹；待机时只有贴着球体的淡光。 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun CenterMusicOrb(
    playing: Boolean,
    current: Track?,
    api: ApiClient,
    buttonScale: Float,
    angle: Float,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
    onDoubleClick: () -> Unit
) {
    val colors = LocalYxjColors.current
    val base = if (colors.isDark) Color(0xFF0D1526) else Color.White
    val ring = Brush.sweepGradient(
        listOf(
            Color(0xFF2EE8B5),
            Color(0xFF33A8FF),
            Color(0xFF8B60FF),
            Color(0xFFF04A85),
            Color(0xFF2EE8B5)
        )
    )
    // 124dp 容器：球体仍贴底，下方留 13dp 给水波纹，上方只留贴合球体的淡光。
    Box(
        modifier = modifier.size(124.dp),
        contentAlignment = Alignment.BottomCenter
    ) {
        // 光晕略微上移，最低点正好落在球底，球体下方不再漏出阴影。
        Canvas(Modifier.fillMaxSize()) {
            val orbCenter = Offset(size.width / 2f, size.height - 13.dp.toPx() - 31.dp.toPx())
            val glowRadius = 36.dp.toPx()
            val glowCenter = orbCenter.copy(y = orbCenter.y - 5.dp.toPx())
            drawCircle(
                brush = Brush.radialGradient(
                    colorStops = arrayOf(
                        0f to Color(0x268B5CF6),
                        0.58f to Color(0x148B5CF6),
                        0.84f to Color(0x078B5CF6),
                        1f to Color.Transparent
                    ),
                    center = glowCenter,
                    radius = glowRadius
                ),
                radius = glowRadius,
                center = glowCenter
            )
        }

        // 播放中的水波纹：只向上、向左、向右扩散，不改变球体本身。
        if (playing) {
            OrbRipple(Modifier.fillMaxSize())
        }

        Box(
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .offset(y = (-13).dp)
                .size(62.dp)
                .scale(buttonScale)
                .clip(CircleShape)
                .background(base)
                .combinedClickable(
                    interactionSource = remember { androidx.compose.foundation.interaction.MutableInteractionSource() },
                    indication = null,
                    onClick = onClick,
                    onDoubleClick = onDoubleClick
                ),
            contentAlignment = Alignment.Center
        ) {
            if (playing && current != null) {
                // 播放中：保留霓虹渐变描边 + 旋转专辑封面
                Canvas(Modifier.fillMaxSize()) {
                    val stroke = 2.dp.toPx()
                    val inset = 2.dp.toPx()
                    drawArc(
                        brush = ring,
                        startAngle = 0f,
                        sweepAngle = 360f,
                        useCenter = false,
                        topLeft = Offset(inset, inset),
                        size = Size(size.width - inset * 2f, size.height - inset * 2f),
                        style = Stroke(width = stroke, cap = StrokeCap.Round)
                    )
                }
                Box(
                    modifier = Modifier
                        .size(52.dp)
                        .clip(CircleShape)
                        .rotate(angle)
                ) {
                    SmartImage(
                        url = MusicCatalog.trackCoverUrl(current),
                        api = api,
                        contentDescription = current.name,
                        modifier = Modifier.fillMaxSize(),
                        fallbackText = current.name
                    )
                }
            } else {
                // 未播放：蓝紫到粉红渐变圆球 + 白色耳机图标
                Box(
                    modifier = Modifier
                        .size(52.dp)
                        .clip(CircleShape)
                        .background(
                            Brush.linearGradient(
                                listOf(
                                    Color(0xFF5B86FF),
                                    Color(0xFF8B5CF6),
                                    Color(0xFFEC4899),
                                    Color(0xFFFF6B8B)
                                )
                            )
                        ),
                    contentAlignment = Alignment.Center
                ) {
                    YingxiaojiNavIcon(
                        name = "headphone",
                        active = false,
                        tint = Color.White,
                        forceSolidTint = true,
                        modifier = Modifier.size(25.dp)
                    )
                }
            }
        }
    }
}

/** 两道错开半拍的水波纹，从球体边缘向外扩散并淡出。 */
@Composable
private fun OrbRipple(modifier: Modifier = Modifier) {
    val transition = rememberInfiniteTransition(label = "orbRipple")
    val phase by transition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(1900, easing = LinearEasing)),
        label = "orbRipplePhase"
    )
    Canvas(modifier) {
        val center = Offset(size.width / 2f, size.height - 13.dp.toPx() - 31.dp.toPx())
        val startRadius = 31.dp.toPx()
        val endRadius = 43.dp.toPx()
        val stroke = 1.2.dp.toPx()
        val ringColor = Color(0xFFA78BFA)
        repeat(2) { index ->
            val p = (phase + index * 0.5f) % 1f
            val alpha = (1f - p) * if (index == 0) 0.30f else 0.18f
            drawCircle(
                color = ringColor.copy(alpha = alpha),
                radius = startRadius + (endRadius - startRadius) * p,
                center = center,
                style = Stroke(width = stroke)
            )
        }
    }
}

fun formatDurationSec(sec: Long): String {
    val s = sec.coerceAtLeast(0L)
    val h = s / 3600
    val m = (s % 3600) / 60
    val rem = s % 60
    return if (h > 0) String.format("%d:%02d:%02d", h, m, rem) else String.format("%02d:%02d", m, rem)
}

fun aggregateSearchResults(items: List<SearchResultItem>): List<AggregatedVideoGroup> {
    val map = LinkedHashMap<String, MutableList<SearchResultItem>>()
    for (it in items) {
        val norm = it.name.trim().lowercase().replace(Regex("[\\s·:：\\-—()（）]"), "")
        val key = norm.ifEmpty { it.name }
        map.getOrPut(key) { mutableListOf() }.add(it)
    }
    return map.entries.map { (k, list) ->
        val first = list.first()
        AggregatedVideoGroup(
            key = k,
            title = first.name,
            pic = list.firstNotNullOfOrNull { it.pic?.takeIf { p -> p.isNotBlank() } },
            year = list.firstNotNullOfOrNull { it.year?.takeIf { y -> y.isNotBlank() } },
            area = list.firstNotNullOfOrNull { it.area?.takeIf { a -> a.isNotBlank() } },
            typeName = list.firstNotNullOfOrNull { it.typeName?.takeIf { t -> t.isNotBlank() } },
            items = list
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MyPlaylistsSheet(
    playlists: List<UserPlaylist>,
    api: ApiClient,
    onPlay: (UserPlaylist) -> Unit,
    onOpenMusic: () -> Unit,
    onDismiss: () -> Unit
) {
    val colors = LocalYxjColors.current
    ModalBottomSheet(onDismissRequest = onDismiss, containerColor = colors.surface) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 18.dp)
                .padding(bottom = 26.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text("我的歌单", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = colors.content)
                    Text("选一个歌单，立刻开始播放", fontSize = 12.sp, color = colors.faint)
                }
                IconButton(onClick = onDismiss, modifier = Modifier.size(32.dp)) {
                    Icon(Icons.Filled.Close, contentDescription = "关闭", tint = colors.faint)
                }
            }

            if (playlists.isEmpty()) {
                Column(
                    modifier = Modifier.fillMaxWidth().padding(vertical = 26.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Text("还没有创建歌单", fontSize = 14.sp, color = colors.muted)
                    GradientPillButton(
                        text = "去听歌页创建",
                        onClick = onOpenMusic,
                        fontSize = 13.sp,
                        contentPadding = PaddingValues(horizontal = 20.dp, vertical = 9.dp)
                    )
                }
            } else {
                LazyColumn(
                    modifier = Modifier.heightIn(max = 430.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    items(playlists) { pl ->
                        val cov = MusicCatalog.playlistCoverUrl(pl)
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(16.dp))
                                .background(colors.chip.copy(alpha = 0.45f))
                                .clickable { onPlay(pl) }
                                .padding(10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp)
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(52.dp)
                                    .clip(RoundedCornerShape(12.dp))
                                    .background(Color(0xFF1A1230))
                            ) {
                                SmartImage(cov, api, pl.name, Modifier.fillMaxSize(), fallbackText = pl.name)
                            }
                            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                Text(pl.name, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = colors.content, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text("${pl.tracks.size} 首 · 点击播放", fontSize = 11.5.sp, color = colors.faint)
                            }
                            Box(
                                modifier = Modifier
                                    .size(36.dp)
                                    .clip(CircleShape)
                                    .background(colors.purplePinkBrush),
                                contentAlignment = Alignment.Center
                            ) {
                                Icon(Icons.Filled.PlayArrow, contentDescription = "播放", tint = Color.White, modifier = Modifier.size(21.dp))
                            }
                        }
                    }
                }
            }
        }
    }
}
