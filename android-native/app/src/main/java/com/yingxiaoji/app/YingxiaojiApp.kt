package com.yingxiaoji.app

import android.app.Activity
import android.app.Application
import android.os.Bundle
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

    private var startedActivityCount = 0

    override fun onCreate() {
        super.onCreate()
        store = AppStore(this)
        api = ApiClient(store)
        notchIslandManager = NotchIslandManager(this, api)
        musicFreeEngine = MusicFreePluginEngine(this, api, store)
        audioManager = AudioPlayerManager(this, api, store, notchIslandManager, musicFreeEngine)
        downloadManager = NativeDownloadManager(this, api, store)
        // 启动后预热自建歌单/收藏/下载/历史里的封面，取一次就持久缓存，避免封面反复丢失
        CoverWarmer.warm(this, api, store)

        registerActivityLifecycleCallbacks(object : ActivityLifecycleCallbacks {
            override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) {}
            override fun onActivityStarted(activity: Activity) {
                startedActivityCount++
                if (!TvSupport.isTvFlavor) notchIslandManager.onForegroundChanged(false)
            }
            override fun onActivityResumed(activity: Activity) {}
            override fun onActivityPaused(activity: Activity) {}
            override fun onActivityStopped(activity: Activity) {
                startedActivityCount = (startedActivityCount - 1).coerceAtLeast(0)
                if (startedActivityCount == 0 && !activity.isChangingConfigurations && !TvSupport.isTvFlavor) {
                    notchIslandManager.onForegroundChanged(true)
                }
            }
            override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) {}
            override fun onActivityDestroyed(activity: Activity) {}
        })
    }

    override fun newImageLoader(): ImageLoader {
        return ImageLoader.Builder(this)
            .okHttpClient(api.okHttp)
            .crossfade(true)
            .build()
    }
}
