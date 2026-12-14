package com.yingxiaoji.app.player

import android.accessibilityservice.AccessibilityService
import android.content.Context
import android.provider.Settings
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import com.yingxiaoji.app.YingxiaojiApp

/**
 * 只用于给音乐胶囊提供 TYPE_ACCESSIBILITY_OVERLAY 可信窗口。
 *
 * 鸿蒙 3/4 基于 Android 12，普通 TYPE_APPLICATION_OVERLAY 在状态栏/挖孔区域
 * 拿不到触摸；无障碍窗口是系统可信窗口，才能正常点中胶囊。
 * 这里不读取任何页面内容，也不监听业务事件。
 */
class NotchAccessibilityService : AccessibilityService() {
    val windowManager: WindowManager
        get() = getSystemService(Context.WINDOW_SERVICE) as WindowManager

    override fun onServiceConnected() {
        instance = this
        (application as? YingxiaojiApp)?.notchIslandManager?.onAccessibilityStateChanged()
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) = Unit

    override fun onInterrupt() = Unit

    override fun onDestroy() {
        if (instance === this) instance = null
        (application as? YingxiaojiApp)?.notchIslandManager?.onAccessibilityStateChanged()
        super.onDestroy()
    }

    companion object {
        @Volatile
        var instance: NotchAccessibilityService? = null
            private set

        fun isEnabled(context: Context): Boolean {
            if (instance != null) return true
            val enabled = Settings.Secure.getString(
                context.contentResolver,
                Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
            ).orEmpty()
            val target = "${context.packageName}/${NotchAccessibilityService::class.java.name}"
            val shortTarget = "${context.packageName}/.player.NotchAccessibilityService"
            return enabled.split(':').any { it.equals(target, true) || it.equals(shortTarget, true) }
        }
    }
}
