package com.yingxiaoji.app

/** TV 专用构建（flavor = tv）标记与能力判断 */
object TvSupport {
    /** 电视版 APK：固定横屏、弱化音乐与下载模块 */
    val isTvFlavor: Boolean get() = BuildConfig.FLAVOR == "tv"
}
