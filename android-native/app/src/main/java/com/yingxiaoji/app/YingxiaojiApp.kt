package com.yingxiaoji.app

import android.app.Application
import coil.ImageLoader
import coil.ImageLoaderFactory
import com.yingxiaoji.app.data.cache.CoverWarmer
import com.yingxiaoji.app.data.download.NativeDownloadManager
import com.yingxiaoji.app.data.network.ApiClient
import com.yingxiaoji.app.data.store.AppStore
import com.yingxiaoji.app.musicfree.MusicFreePluginEngine
import com.yingxiaoji.app.player.AudioPlayerManager
import com.yingxiaoji.app.player.NotchIslandManager

class YingxiaojiApp : Application(), ImageLoaderFactory {
    lateinit var store: AppStore
        private set
    lateinit var api: ApiClient
        private set
    lateinit var notchIslandManager: NotchIslandManager
        private set
    lateinit var musicFreeEngine: MusicFreePluginEngine
        private set
    lateinit var audioManager: AudioPlayerManager
        private set
    lateinit var downloadManager: NativeDownloadManager
        private set

    override fun onCreate() {
        super.onCreate()
        store = AppStore(this)
        api = ApiClient(store)
        // 音乐播放统一使用系统自带媒体胶囊（MediaSession + MediaStyle 通知，通知栏/锁屏/控制中心），
        // 不再挂自绘挖孔悬浮窗；NotchIslandManager 仅保留供 MainActivity 记录挖孔信息，不接入播放回调。
        notchIslandManager = NotchIslandManager(this, api)
        musicFreeEngine = MusicFreePluginEngine(this, api, store)
        audioManager = AudioPlayerManager(this, api, store, null, musicFreeEngine)
        downloadManager = NativeDownloadManager(this, api, store, musicFreeEngine)
        // 启动后预热自建歌单/收藏/下载/历史里的封面，取一次就持久缓存，避免封面反复丢失
        CoverWarmer.warm(this, api, store)
    }

    override fun newImageLoader(): ImageLoader {
        return ImageLoader.Builder(this)
            .okHttpClient(api.okHttp)
            .crossfade(true)
            .build()
    }
}
