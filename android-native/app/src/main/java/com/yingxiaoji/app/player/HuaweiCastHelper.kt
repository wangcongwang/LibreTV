package com.yingxiaoji.app.player

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings

/**
 * 华为 / 荣耀 / 鸿蒙（HarmonyOS / EMUI）设备识别与后台保活设置跳转工具。
 *
 * 注意：HarmonyOS 5 及以上（含 7.0）裁剪了旧 EMUI 的部分组件名，
 * 直达失败时回退到「设置主页 / 应用详情页」，由用户按引导文案手动找到入口。
 */
object HuaweiCastHelper {
    val isHuaweiOrHarmony: Boolean by lazy {
        val maker = Build.MANUFACTURER.orEmpty().lowercase()
        val brand = Build.BRAND.orEmpty().lowercase()
        if (maker.contains("huawei") || maker.contains("honor") ||
            brand.contains("huawei") || brand.contains("honor")
        ) {
            return@lazy true
        }
        getSystemProp("ro.build.version.emui").isNotBlank() ||
            getSystemProp("hw_sc.build.platform.version").isNotBlank()
    }

    /** 鸿蒙 / EMUI 主版本号；识别不到返回 -1 */
    val harmonyMajorVersion: Int by lazy {
        val emui = getSystemProp("ro.build.version.emui")
        val hw = getSystemProp("hw_sc.build.platform.version")
        val raw = emui.ifBlank { hw }
        Regex("(\\d+)").find(raw)?.groupValues?.getOrNull(1)?.toIntOrNull() ?: -1
    }

    /**
     * 尝试直达华为「应用启动管理 / 受保护应用」页面；
     * 组件名在不同 EMUI / 鸿蒙版本上有差异，逐个尝试，全部失败再回退设置主页与应用详情。
     */
    fun openStartupManager(context: Context) {
        val candidates = listOf(
            ComponentName(
                "com.huawei.systemmanager",
                "com.huawei.systemmanager.appcontrol.activity.StartupAppControlActivity"
            ),
            ComponentName(
                "com.huawei.systemmanager",
                "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"
            ),
            ComponentName(
                "com.huawei.systemmanager",
                "com.huawei.systemmanager.optimize.process.ProtectActivity"
            ),
            ComponentName(
                "com.huawei.systemmanager",
                "com.huawei.systemmanager.main.MainActivity"
            ),
            ComponentName(
                "com.hihonor.systemmanager",
                "com.hihonor.systemmanager.appcontrol.activity.StartupAppControlActivity"
            )
        )
        for (cn in candidates) {
            val intent = Intent().apply {
                component = cn
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            if (runCatching { context.startActivity(intent) }.isSuccess) return
        }
        // 回退 1：系统设置主页（鸿蒙 5+ 可在顶部搜索框直接搜「应用启动管理」）
        runCatching {
            context.startActivity(
                Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            )
        }.onFailure {
            // 回退 2：本应用详情页
            runCatching {
                context.startActivity(
                    Intent(
                        Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.parse("package:${context.packageName}")
                    ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                )
            }
        }
    }

    fun openBatteryOptimization(context: Context) {
        val request = Intent(
            Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
            Uri.parse("package:${context.packageName}")
        ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        runCatching { context.startActivity(request) }.onFailure {
            runCatching {
                context.startActivity(
                    Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                )
            }
        }
    }

    private fun getSystemProp(key: String): String = runCatching {
        val cls = Class.forName("android.os.SystemProperties")
        val get = cls.getMethod("get", String::class.java, String::class.java)
        (get.invoke(null, key, "") as? String).orEmpty()
    }.getOrDefault("")
}
