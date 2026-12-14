package com.yingxiaoji.app.data.store

import com.yingxiaoji.app.data.model.LiveSourceConfig
import com.yingxiaoji.app.data.model.SourceConfig
import com.yingxiaoji.app.data.model.TvBoxInterfaceConfig

/**
 * 直连模式内置资源。
 *
 * 这些配置原来由 /api/status 下发，服务器去掉后必须随安装包一起走。
 * key 保持与旧版一致（env_0…），升级安装时不会和用户已有选择错位。
 */
object DirectDefaults {
    val sources: List<SourceConfig> = listOf(
        SourceConfig("env_0", "暴风资源", "https://bfzyapi.com/api.php/provide/vod"),
        SourceConfig("env_1", "非凡资源", "https://cj.ffzyapi.com/api.php/provide/vod"),
        SourceConfig("env_4", "光速资源", "https://api.guangsuapi.com/api.php/provide/vod"),
        SourceConfig("env_7", "新狼资源", "https://api.xinlangapi.com/xinlangapi.php/provide/vod"),
        SourceConfig("env_8", "电影天堂", "https://caiji.dyttzyapi.com/api.php/provide/vod"),
        SourceConfig("env_9", "360资源", "https://360zy.com/api.php/provide/vod"),
        // HH 影视是签名 API，不是 AppleCMS；DirectApi 内按 hhduc 单独适配。
        SourceConfig("hhduc", "HH影视", "https://m.hhduc.com/api/mw-movie"),
        // 即刻短剧：只提供标题和夸克网盘分享链接，详情页按网盘资源处理。
        SourceConfig("uuuka", "即刻短剧", "https://api.uuuka.com", detail = "https://api.uuuka.com")
    )

    /** 内置 TVBox 接口：只保留实测可访问的两个多仓地址，失效接口不再内置。 */
    val tvboxInterfaces: List<TvBoxInterfaceConfig> = listOf(
        TvBoxInterfaceConfig(
            "envtv_0",
            "TVBox 多仓",
            "https://gitlab.com/noimank/tvbox/-/raw/main/tvboxmuti.json"
        ),
        TvBoxInterfaceConfig(
            "envtv_1",
            "TVBox 多仓备用",
            "https://gh-proxy.com/https://raw.githubusercontent.com/noimank/tvbox/main/tvboxmuti.json"
        )
    )

    fun tvboxInterfaceName(url: String): String {
        val clean = url.trim().trimEnd('/')
        return tvboxInterfaces.find { it.url.trim().trimEnd('/').equals(clean, ignoreCase = true) }?.name
            ?: "TVBox 多仓"
    }

    val liveSources: List<LiveSourceConfig> = listOf(
        LiveSourceConfig(
            "envlive_0",
            "4K 专区（3 台）",
            "https://gist.githubusercontent.com/yifanwang-yet/c2c9263066c0c5d20f50ce9b31d40e7e/raw/libretv-4k.m3u"
        ),
        LiveSourceConfig("envlive_1", "zbds IPTV4（333 台）", "https://live.zbds.top/tv/iptv4.m3u"),
        LiveSourceConfig(
            "envlive_2",
            "iptv-org 中国大陆（523 台）",
            "https://raw.githubusercontent.com/iptv-org/iptv/master/streams/cn.m3u"
        )
    )
}
