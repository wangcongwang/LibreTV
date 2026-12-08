#!/usr/bin/env python3
"""把 LibreTV 网页封装成两个可安装的 Android/HarmonyOS APK：手机版与 TV 版。

只依赖本机已有的 Android SDK build-tools，不引入 Gradle/AGP。
APK 内含一个 WebView 壳，首次启动填写运行 LibreTV 的电脑地址（同一局域网），
地址保存在本机，之后直接打开。TV 版额外声明 Leanback 启动入口。
"""

from __future__ import annotations

import os
import shutil
import subprocess
import zipfile
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent
SDK = Path("/Users/wang/Library/Android/sdk")
BUILD_TOOLS = SDK / "build-tools" / "35.0.0"
ANDROID_JAR = SDK / "platforms" / "android-35-2" / "android.jar"
AAPT2 = BUILD_TOOLS / "aapt2"
D8 = BUILD_TOOLS / "d8"
ZIPALIGN = BUILD_TOOLS / "zipalign"
APKSIGNER = BUILD_TOOLS / "apksigner"
KEYSTORE = ROOT / "libretv.keystore"
STORE_PASS = "android"
KEY_ALIAS = "libretv"
# 云端部署密码：APK 内置，启动时自动登录，用户侧无感
CLOUD_PASSWORD = os.environ.get("LIBRETV_CLOUD_PASSWORD", "ltv-20314d2da63d67a20f9460ac")
# 设置后覆盖默认服务器地址（部署成功后传入分享链接）
CLOUD_URL = os.environ.get("LIBRETV_CLOUD_URL", "").strip()

VARIANTS = {
    "phone": {"pkg": "com.libretv.phone", "label": "影小集", "tv": False},
    "tv": {"pkg": "com.libretv.tv", "label": "影小集", "tv": True},
}


def run(cmd, cwd: Path | None = None) -> None:
    print("$", " ".join(str(c) for c in cmd))
    subprocess.run([str(c) for c in cmd], check=True, cwd=cwd)


def lan_ip() -> str:
    try:
        return subprocess.check_output(
            ["ipconfig", "getifaddr", "en0"], text=True
        ).strip()
    except Exception:
        return "192.168.1.100"


def ensure_keystore() -> None:
    if KEYSTORE.exists():
        return
    keytool = shutil.which("keytool")
    if not keytool:
        raise RuntimeError("找不到 keytool")
    run(
        [
            keytool,
            "-genkeypair",
            "-keystore", KEYSTORE,
            "-storepass", STORE_PASS,
            "-keypass", STORE_PASS,
            "-alias", KEY_ALIAS,
            "-keyalg", "RSA",
            "-keysize", "2048",
            "-validity", "10000",
            "-dname", "CN=MY TV, OU=MY TV, O=MY TV, L=Local, ST=Local, C=CN",
        ]
    )


def _prepare_square_icon(img: Image.Image) -> Image.Image:
    """若原图四周有深色/纯色外框留白，自动裁切到主图标区域后再输出标准圆角/正方形尺寸。"""
    rgba = img.convert("RGBA")
    w, h = rgba.size
    if w < 64 or h < 64:
        return rgba
    corner = rgba.getpixel((0, 0))
    def close(c1, c2):
        return abs(c1[0] - c2[0]) + abs(c1[1] - c2[1]) + abs(c1[2] - c2[2]) < 24
    if close(corner, rgba.getpixel((w - 1, 0))) and close(corner, rgba.getpixel((0, h - 1))):
        left, top, right, bottom = 0, 0, w - 1, h - 1
        mid_y, mid_x = h // 2, w // 2
        while left < w // 4 and close(corner, rgba.getpixel((left, mid_y))):
            left += 1
        while right > w * 3 // 4 and close(corner, rgba.getpixel((right, mid_y))):
            right -= 1
        while top < h // 4 and close(corner, rgba.getpixel((mid_x, top))):
            top += 1
        while bottom > h * 3 // 4 and close(corner, rgba.getpixel((mid_x, bottom))):
            bottom -= 1
        if right - left > w * 0.5 and bottom - top > h * 0.5 and (left > 4 or top > 4):
            rgba = rgba.crop((left, top, right + 1, bottom + 1))
    side = min(rgba.size)
    if rgba.width != rgba.height:
        ox = (rgba.width - side) // 2
        oy = (rgba.height - side) // 2
        rgba = rgba.crop((ox, oy, ox + side, oy + side))
    return rgba


def sync_web_icons_if_needed() -> None:
    """若存在用户提供的 android-packages/app_icon.png 或 LIBRETV_ICON_PATH，自动生成全套网页与桌面尺寸图标。"""
    env_icon = os.environ.get("LIBRETV_ICON_PATH", "").strip()
    candidates = [Path(env_icon)] if env_icon else []
    candidates += [ROOT / "app_icon.png", ROOT / "app_icon.jpg", ROOT / "app_icon.jpeg"]
    src = next((p for p in candidates if p.exists() and p.is_file()), None)
    if src is None:
        return
    base = _prepare_square_icon(Image.open(src))
    icons_dir = ROOT.parent / "public" / "icons"
    icons_dir.mkdir(parents=True, exist_ok=True)
    for sz in (512, 192, 144, 96, 48):
        base.resize((sz, sz), Image.Resampling.LANCZOS).save(icons_dir / f"icon-{sz}.png")
    base.resize((180, 180), Image.Resampling.LANCZOS).save(icons_dir / "apple-touch-icon.png")
    base.resize((48, 48), Image.Resampling.LANCZOS).save(
        ROOT.parent / "public" / "favicon.ico", format="ICO", sizes=[(16, 16), (32, 32), (48, 48)]
    )
    print(f"已根据 {src.name} 重新生成全套网页/桌面图标")


def make_icons(res: Path) -> None:
    sizes = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
    src_icon = ROOT.parent / "public" / "icons" / "icon-512.png"
    base_img = _prepare_square_icon(Image.open(src_icon)) if src_icon.exists() else None
    for density, size in sizes.items():
        folder = res / f"mipmap-{density}"
        folder.mkdir(parents=True, exist_ok=True)
        if base_img is not None:
            img = base_img.resize((size, size), Image.Resampling.LANCZOS)
        else:
            img = Image.new("RGBA", (size, size), (7, 19, 48, 255))
            draw = ImageDraw.Draw(img)
            pad = max(2, size // 10)
            draw.rounded_rectangle(
                [pad, pad, size - pad, size - pad],
                radius=max(3, size // 5),
                fill=(0, 184, 230, 255),
            )
        img.save(folder / "ic_launcher.png")


MANIFEST = """<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="{pkg}"
    android:versionCode="1"
    android:versionName="1.0">
    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="28" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.ACCESS_WIFI_STATE" />
    <uses-permission android:name="android.permission.CHANGE_WIFI_MULTICAST_STATE" />
    <uses-permission android:name="android.permission.WAKE_LOCK" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_DATA_SYNC" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
    <uses-permission android:name="android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS" />
    <uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" />
    <uses-feature android:name="android.hardware.touchscreen" android:required="false" />
{leanback_feature}
    <application
        android:allowBackup="true"
        android:icon="@mipmap/ic_launcher"
        android:label="@string/app_name"
        android:hardwareAccelerated="true"
        android:usesCleartextTraffic="true"
        android:theme="@style/AppTheme">
        <service
            android:name=".MainActivity$CastKeepAliveService"
            android:exported="false"
            android:stopWithTask="false"
            android:foregroundServiceType="mediaPlayback|dataSync" />
        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:label="@string/app_name"
            android:screenOrientation="{orientation}"
            android:configChanges="orientation|screenSize|screenLayout|keyboardHidden|uiMode|fontScale|density">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
{categories}
            </intent-filter>
        </activity>
    </application>
</manifest>
"""

STRINGS = """<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">{label}</string>
    <string name="default_url">{url}</string>
</resources>
"""

STYLES = """<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="AppTheme" parent="@android:style/Theme.Material.NoActionBar">
        <item name="android:windowNoTitle">true</item>
        <item name="android:windowBackground">@android:color/black</item>
    </style>
</resources>
"""

STYLES_V31 = """<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="AppTheme" parent="@android:style/Theme.Material.NoActionBar">
        <item name="android:windowNoTitle">true</item>
        <item name="android:windowBackground">@android:color/black</item>
        <item name="android:windowSplashScreenBackground">#071330</item>
        <item name="android:windowSplashScreenAnimatedIcon">@drawable/splash_logo</item>
    </style>
</resources>
"""

MAIN_ACTIVITY = r"""package __PKG__;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Bundle;
import android.text.InputType;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.Toast;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/** LibreTV WebView 壳：服务器地址可配置，启动时用内置密码自动登录 */
public class MainActivity extends Activity {
    private static final String PREFS = "libretv_settings";
    private static final String KEY_URL = "server_url";
    private static final String CLOUD_PASSWORD = "__PASSWORD__";

    private WebView web;
    private FrameLayout root;
    private View customView;
    private WebChromeClient.CustomViewCallback customViewCallback;
    private WebChromeClient chromeClient;
    private Button settingsButton;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        web = new WebView(this);
        web.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        root.addView(web);

        settingsButton = new Button(this);
        settingsButton.setText("设置");
        settingsButton.setTextSize(12);
        settingsButton.setAlpha(0.75f);
        FrameLayout.LayoutParams bp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        bp.gravity = Gravity.TOP | Gravity.END;
        bp.setMargins(12, 12, 12, 12);
        settingsButton.setLayoutParams(bp);
        settingsButton.setOnClickListener(v -> showUrlDialog(false));
        root.addView(settingsButton);
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        web.setWebViewClient(new WebViewClient());
        chromeClient = new WebChromeClient() {
            @Override
            public void onShowCustomView(View view, CustomViewCallback cb) {
                if (customView != null) {
                    cb.onCustomViewHidden();
                    return;
                }
                customView = view;
                customViewCallback = cb;
                root.addView(view, new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                web.setVisibility(View.GONE);
                settingsButton.setVisibility(View.GONE);
            }

            @Override
            public void onHideCustomView() {
                if (customView == null) return;
                root.removeView(customView);
                customView = null;
                web.setVisibility(View.VISIBLE);
                settingsButton.setVisibility(View.VISIBLE);
                if (customViewCallback != null) customViewCallback.onCustomViewHidden();
                customViewCallback = null;
            }
        };
        web.setWebChromeClient(chromeClient);

        String url = loadUrl();
        if (url == null || url.isEmpty()) {
            showUrlDialog(true);
        } else {
            loadWithLogin(url);
        }
    }

    /** 先向 /api/auth 换 session cookie，再加载页面；局域网免密站点忽略这一步 */
    private void loadWithLogin(final String baseUrl) {
        new Thread(() -> {
            String cookie = null;
            try {
                String endpoint = baseUrl.endsWith("/") ? baseUrl + "api/auth" : baseUrl + "/api/auth";
                HttpURLConnection conn = (HttpURLConnection) new URL(endpoint).openConnection();
                conn.setRequestMethod("POST");
                conn.setRequestProperty("Content-Type", "application/json");
                conn.setDoOutput(true);
                conn.setConnectTimeout(8000);
                conn.setReadTimeout(8000);
                String body = "{\"password\":\"" + CLOUD_PASSWORD + "\"}";
                OutputStream os = conn.getOutputStream();
                os.write(body.getBytes("UTF-8"));
                os.flush();
                os.close();
                cookie = conn.getHeaderField("Set-Cookie");
                conn.getResponseCode();
                conn.disconnect();
            } catch (Exception ignored) {
                // 登录失败仍然打开页面，由页面自己提示
            }
            if (cookie != null && !cookie.isEmpty()) {
                try {
                    CookieManager.getInstance().setCookie(baseUrl, cookie.split(";")[0]);
                } catch (Exception ignored) { }
            }
            runOnUiThread(() -> web.loadUrl(baseUrl));
        }).start();
    }

    private String loadUrl() {
        return getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_URL, null);
    }

    private void saveUrl(String url) {
        SharedPreferences.Editor e = getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit();
        e.putString(KEY_URL, url);
        e.apply();
    }

    private void showUrlDialog(boolean first) {
        final EditText input = new EditText(this);
        input.setInputType(InputType.TYPE_TEXT_VARIATION_URI);
        String current = loadUrl();
        input.setText(current != null && !current.isEmpty()
                ? current : getString(R.string.default_url));

        AlertDialog.Builder builder = new AlertDialog.Builder(this);
        builder.setTitle("LibreTV 服务器地址");
        builder.setMessage(first
                ? "首次使用：请输入运行 LibreTV 的电脑地址，手机/电视需与其在同一局域网。"
                : "修改服务器地址，例如 http://192.168.1.10:8080");
        builder.setView(input);
        builder.setCancelable(!first);
        builder.setPositiveButton("连接", (dialog, which) -> {
            String value = input.getText().toString().trim();
            if (!value.startsWith("http://") && !value.startsWith("https://")) {
                value = "http://" + value;
            }
            saveUrl(value);
            loadWithLogin(value);
            Toast.makeText(this, "正在连接 " + value, Toast.LENGTH_SHORT).show();
        });
        if (!first) builder.setNegativeButton("取消", null);
        builder.show();
    }

    @Override
    public void onBackPressed() {
        if (customView != null) {
            chromeClient.onHideCustomView();
        } else if (web.canGoBack()) {
            web.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_MENU || keyCode == KeyEvent.KEYCODE_SETTINGS) {
            showUrlDialog(false);
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }
}
"""

# 真正的 Java 模板放在独立文件里，便于维护；上面的内联字符串保留作历史参考。
MAIN_ACTIVITY = (ROOT / "MainActivity.java.tpl").read_text(encoding="utf-8")


def build_variant(name: str, cfg: dict, default_url: str) -> Path:
    pkg = cfg["pkg"]
    work = ROOT / "build" / name
    if work.exists():
        shutil.rmtree(work)
    res = work / "res"
    src = work / "src" / pkg.replace(".", "/")
    gen = work / "gen"
    classes = work / "classes"
    for d in (res, src, gen, classes):
        d.mkdir(parents=True, exist_ok=True)

    if cfg["tv"]:
        leanback_feature = (
            '    <uses-feature android:name="android.software.leanback" '
            'android:required="false" />'
        )
        categories = (
            '                <category android:name="android.intent.category.LAUNCHER" />\n'
            '                <category android:name="android.intent.category.LEANBACK_LAUNCHER" />'
        )
        orientation = "sensorLandscape"
    else:
        leanback_feature = ""
        categories = '                <category android:name="android.intent.category.LAUNCHER" />'
        orientation = "portrait"

    (work / "AndroidManifest.xml").write_text(
        MANIFEST.format(
            pkg=pkg,
            leanback_feature=leanback_feature,
            categories=categories,
            orientation=orientation,
        ),
        encoding="utf-8",
    )
    values = res / "values"
    values.mkdir(exist_ok=True)
    (values / "strings.xml").write_text(
        STRINGS.format(label=cfg["label"], url=default_url), encoding="utf-8"
    )
    (values / "styles.xml").write_text(STYLES, encoding="utf-8")
    values_v31 = res / "values-v31"
    values_v31.mkdir(exist_ok=True)
    (values_v31 / "styles.xml").write_text(STYLES_V31, encoding="utf-8")
    make_icons(res)
    drawable_dir = res / "drawable"
    drawable_dir.mkdir(parents=True, exist_ok=True)
    for logo_candidate in (
        ROOT / "splash_logo.png",
        ROOT.parent / "public" / "icons" / "logo-mark.png",
    ):
        if logo_candidate.exists():
            shutil.copyfile(logo_candidate, drawable_dir / "splash_logo.png")
            break
    for bg_candidate in (
        ROOT / "splash_bg.jpg",
        ROOT / "splash_bg.png",
        ROOT.parent / "public" / "splash_bg.jpg",
    ):
        if bg_candidate.exists():
            shutil.copyfile(bg_candidate, drawable_dir / "splash_bg.jpg")
            break
    (src / "MainActivity.java").write_text(
        MAIN_ACTIVITY.replace("__PKG__", pkg).replace("__PASSWORD__", CLOUD_PASSWORD),
        encoding="utf-8",
    )

    flata = work / "compiled.flata"
    run([AAPT2, "compile", "--dir", res, "-o", flata], cwd=work)

    base_apk = work / "base.apk"
    run(
        [
            AAPT2, "link",
            "-o", base_apk,
            "-I", ANDROID_JAR,
            "--manifest", work / "AndroidManifest.xml",
            "--java", gen,
            "-R", flata,
            "--min-sdk-version", "21",
            "--target-sdk-version", "35",
            "--version-code", "1",
            "--version-name", "1.0",
            "--auto-add-overlay",
        ],
        cwd=work,
    )

    sources = [gen / pkg.replace(".", "/") / "R.java", src / "MainActivity.java"]
    run(
        ["javac", "--release", "17", "-classpath", ANDROID_JAR, "-d", classes, *sources],
        cwd=work,
    )

    class_files = list(classes.rglob("*.class"))
    dex_dir = work / "dexout"
    dex_dir.mkdir(exist_ok=True)
    run([D8, "--lib", ANDROID_JAR, "--output", dex_dir, *class_files], cwd=work)
    dex = dex_dir / "classes.dex"

    with zipfile.ZipFile(base_apk, "a", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.write(dex, "classes.dex")

    aligned = work / "aligned.apk"
    run([ZIPALIGN, "-f", "-p", "4", base_apk, aligned], cwd=work)

    signed = ROOT / f"libretv-{name}.apk"
    run(
        [
            APKSIGNER, "sign",
            "--ks", KEYSTORE,
            "--ks-pass", f"pass:{STORE_PASS}",
            "--key-pass", f"pass:{STORE_PASS}",
            "--out", signed,
            aligned,
        ],
        cwd=work,
    )
    run([APKSIGNER, "verify", "--print-certs", signed], cwd=work)
    return signed


def main() -> None:
    for tool in (AAPT2, D8, ZIPALIGN, APKSIGNER, ANDROID_JAR):
        if not tool.exists():
            raise RuntimeError(f"缺少 Android SDK 组件: {tool}")
    sync_web_icons_if_needed()
    ensure_keystore()
    default_url = CLOUD_URL or f"http://{lan_ip()}:8080"
    print(f"默认服务器地址: {default_url}")
    for name, cfg in VARIANTS.items():
        apk = build_variant(name, cfg, default_url)
        print(f"APK 已生成: {apk} ({apk.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
