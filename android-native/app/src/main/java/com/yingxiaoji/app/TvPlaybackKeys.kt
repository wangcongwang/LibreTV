package com.yingxiaoji.app

/**
 * TV 播放页遥控器按键分发：
 * 全屏播放时由 WatchScreen 注册处理器；MainActivity.onKeyDown 优先把方向键/确认键交给它，
 * 这样不依赖 Compose 焦点也能稳定收到遥控器按键。
 */
object TvPlaybackKeys {
    /** 参数：(keyCode, repeatCount)。repeatCount=0 为首次按下，>0 为长按产生的重复事件。 */
    @Volatile
    var handler: ((Int, Int) -> Boolean)? = null
}
