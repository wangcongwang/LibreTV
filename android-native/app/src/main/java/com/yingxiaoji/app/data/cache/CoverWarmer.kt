package com.yingxiaoji.app.data.cache

import android.content.Context
import com.yingxiaoji.app.data.catalog.MusicCatalog
import com.yingxiaoji.app.data.network.ApiClient
import com.yingxiaoji.app.data.store.AppStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.CoroutineScope

/**
 * 封面预热器：启动后把“自己歌单、收藏、下载、观看历史”里出现的封面
 * 逐个解析成真实图床地址并下载落盘。
 *
 * 目的：这些封面是用户自己数据的一部分，不能等每次进页面才现取；
 * 提前取一次并持久缓存，之后换网络/接口抖动/系统清缓存都不会再空白。
 */
object CoverWarmer {
    private const val MAX_RESOLVE_PER_LAUNCH = 30

    fun warm(context: Context, api: ApiClient, store: AppStore) {
        CoroutineScope(SupervisorJob() + Dispatchers.IO).launch {
            delay(1200)
            runCatching { warmInternal(context.applicationContext, api, store) }
        }
    }

    private suspend fun warmInternal(context: Context, api: ApiClient, store: AppStore) {
        val raws = LinkedHashSet<String>()

        // 自建歌单：手动封面、自动封面、第一首歌的封面
        store.userPlaylists.value.forEach { pl ->
            pl.coverUri?.takeIf { it.isNotBlank() }?.let { raws.add(it) }
            pl.coverTrackUrl?.takeIf { it.isNotBlank() }?.let { raws.add(it) }
            pl.tracks.take(3).forEach { t -> MusicCatalog.trackCoverUrl(t)?.let { raws.add(it) } }
        }

        // 收藏与最近播放
        store.favoriteTracks.value.take(40).forEach { t ->
            t.cover?.takeIf { it.isNotBlank() }?.let { raws.add(it) }
                ?: MusicCatalog.trackCoverUrl(t)?.let { raws.add(it) }
        }
        store.recentTracks.value.take(40).forEach { t ->
            t.cover?.takeIf { it.isNotBlank() }?.let { raws.add(it) }
                ?: MusicCatalog.trackCoverUrl(t)?.let { raws.add(it) }
        }

        // 下载任务与观看历史里已经存下来的海报
        store.downloads.value.forEach { it.pic?.takeIf { p -> p.isNotBlank() }?.let { p -> raws.add(p) } }
        store.history.value.take(40).forEach { it.pic?.takeIf { p -> p.isNotBlank() }?.let { p -> raws.add(p) } }

        if (raws.isEmpty()) return

        // 已经能直接下载的 http 封面，直接落盘
        val directImages = raws.filter { it.startsWith("http") }
        coroutineScope {
            directImages.take(40).map { url ->
                async { CoverCache.fetch(context, api.okHttp, url) }
            }.awaitAll()
        }

        // /api/cover?... 先解析成真实地址（结果持久保存），再下载
        val needResolve = raws
            .filter { it.startsWith("/api/cover") }
            .filter { CoverCache.peekResolved(context, it).isNullOrBlank() }
            .take(MAX_RESOLVE_PER_LAUNCH)

        needResolve.chunked(3).forEach { chunk ->
            coroutineScope {
                chunk.map { raw ->
                    async {
                        val real = api.resolveCoverUrl(raw)
                        if (!real.isNullOrBlank()) {
                            CoverCache.saveResolved(context, raw, real)
                            CoverCache.fetch(context, api.okHttp, real)
                        }
                    }
                }.awaitAll()
            }
        }
    }
}

