package __PKG__;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.PixelFormat;
import android.graphics.RenderEffect;
import android.graphics.Shader;
import android.graphics.drawable.GradientDrawable;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.text.InputType;
import android.util.Log;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.MulticastSocket;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** LibreTV WebView 壳：内置密码自动登录 + 本机 DLNA 发现/控制（JS Bridge） */
public class MainActivity extends Activity {
    private static final String PREFS = "libretv_settings";
    private static final String TAG = "LibreTV";
    private static final String KEY_URL = "server_url";
    private static final String KEY_HUAWEI_GUIDED = "huawei_startup_guided";
    private static final String CLOUD_PASSWORD = "__PASSWORD__";

    private WebView web;
    private FrameLayout root;
    private View splashView;
    private View customView;
    private WebChromeClient.CustomViewCallback customViewCallback;
    private WebChromeClient chromeClient;
    private Button settingsButton;
    private boolean isTvDevice;
    private boolean batteryOptRequested = false;
    private long lastBackPressAt = 0L;
    private final Map<String, Device> castDevices = new ConcurrentHashMap<>();
    private static volatile Device activeCastDevice;
    private static volatile boolean activeCastUsingProxy = false;
    private static volatile long lastProxyTrafficAt = 0L;
    private static volatile ServerSocket castProxyServer;
    private static volatile int castProxyPort = -1;
    private static final String castProxyToken = UUID.randomUUID().toString().replace("-", "");
    private static final ExecutorService castProxyExecutor = Executors.newCachedThreadPool();

    // —— 系统「正在播放」（通知栏 / 控制中心 / 锁屏）：网页把曲目信息推过来，由原生 MediaSession 渲染 ——
    private static final String NP_CHANNEL_ID = "libretv_nowplaying";
    private static final int NP_NOTIFY_ID = 2001;
    private MediaSession npSession;
    private NotificationManager npNm;
    private String npTitle = "";
    private String npArtist = "";
    private String npArtworkUrl = "";
    private Bitmap npArtwork;
    private boolean npPlaying = false;
    private long npPosition = 0L;
    private long npDuration = 0L;
    private boolean npPermissionAsked = false;
    private final android.content.BroadcastReceiver npActionReceiver = new android.content.BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (intent == null) return;
            String action = intent.getStringExtra("action");
            if (action != null) callWebMedia(action);
        }
    };

    private static class Device {
        String id;
        String name;
        String location;
        String controlUrl;
        String serviceType;

        JSONObject toJson() throws Exception {
            JSONObject o = new JSONObject();
            o.put("id", id);
            o.put("name", name);
            o.put("controlUrl", controlUrl);
            o.put("host", new URL(location).getHost());
            return o;
        }
    }

    /** 暴露给网页，CastPanel 检测到后优先走本机扫描 */
    private class LibreCastBridge {
        @JavascriptInterface
        public String discover() {
            return discoverLocal();
        }

        @JavascriptInterface
        public String play(String id, String url, String title, int position) {
            return controlLocal(id, "play", url, title, position);
        }

        @JavascriptInterface
        public String pause(String id) {
            return controlLocal(id, "pause", "", "", 0);
        }

        @JavascriptInterface
        public String stop(String id) {
            return controlLocal(id, "stop", "", "", 0);
        }

        @JavascriptInterface
        public boolean isCasting() {
            return CastKeepAliveService.isRunning();
        }

        @JavascriptInterface
        public boolean isUsingLocalProxy() {
            return activeCastUsingProxy;
        }

        @JavascriptInterface
        public boolean isIgnoringBatteryOptimizations() {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            return pm != null && pm.isIgnoringBatteryOptimizations(getPackageName());
        }

        @JavascriptInterface
        public void requestIgnoreBatteryOptimizations() {
            runOnUiThread(() -> requestBatteryOptimizationWhitelist());
        }

        @JavascriptInterface
        public void openStartupManager() {
            runOnUiThread(() -> openHuaweiStartupManager());
        }

        @JavascriptInterface
        public boolean hasOverlayPermission() {
            return Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(MainActivity.this);
        }

        @JavascriptInterface
        public void requestOverlayPermission() {
            runOnUiThread(() -> MainActivity.this.requestOverlayPermission());
        }

        @JavascriptInterface
        public String getServerUrl() {
            String saved = loadUrl();
            if (saved != null && !saved.isEmpty()) return saved;
            return getString(R.string.default_url);
        }

        @JavascriptInterface
        public void setServerUrl(String url) {
            if (url == null || url.trim().isEmpty()) return;
            final String target = url.trim();
            saveUrl(target);
            runOnUiThread(() -> {
                String dest = target;
                if (isTvDevice && !dest.contains("tv=1")) {
                    dest = dest + (dest.contains("?") ? "&tv=1" : "?tv=1");
                }
                loadWithLogin(dest);
            });
        }
    }

    /** 网页 → 原生：更新「正在播放」 */
    private class LibreMediaBridge {
        @JavascriptInterface
        public void update(String title, String artist, String artwork, boolean playing, long positionMs, long durationMs) {
            runOnUiThread(() -> applyNowPlaying(title, artist, artwork, playing, positionMs, durationMs));
        }

        @JavascriptInterface
        public void clear() {
            runOnUiThread(MainActivity.this::clearNowPlaying);
        }
    }

    private void callWebMedia(String action) {
        if (web == null || action == null) return;
        web.evaluateJavascript("window.__libreMediaControl&&window.__libreMediaControl('" + action + "')", null);
    }

    private void ensureNowPlayingChannel() {
        if (npNm == null) npNm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && npNm != null
                && npNm.getNotificationChannel(NP_CHANNEL_ID) == null) {
            NotificationChannel channel = new NotificationChannel(
                    NP_CHANNEL_ID, "正在播放", NotificationManager.IMPORTANCE_LOW);
            channel.setShowBadge(false);
            channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            npNm.createNotificationChannel(channel);
        }
    }

    private void ensureNowPlayingSession() {
        if (npSession != null) return;
        npSession = new MediaSession(this, "LibreTV-NowPlaying");
        npSession.setFlags(MediaSession.FLAG_HANDLES_MEDIA_BUTTONS | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS);
        npSession.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() {
                callWebMedia("play");
            }

            @Override
            public void onPause() {
                callWebMedia("pause");
            }

            @Override
            public void onSkipToNext() {
                callWebMedia("next");
            }

            @Override
            public void onSkipToPrevious() {
                callWebMedia("prev");
            }

            @Override
            public void onStop() {
                callWebMedia("stop");
            }

            @Override
            public void onSeekTo(long pos) {
                if (web != null) {
                    web.evaluateJavascript("window.__libreMediaControl&&window.__libreMediaControl('seek:" + pos + "')", null);
                }
            }
        });
        npSession.setActive(true);
    }

    private void loadNowPlayingArtwork(String url) {
        if (url == null || url.isEmpty()) return;
        castProxyExecutor.submit(() -> {
            try {
                HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
                conn.setConnectTimeout(4000);
                conn.setReadTimeout(6000);
                conn.setInstanceFollowRedirects(true);
                conn.setRequestProperty("User-Agent", "Mozilla/5.0");
                InputStream in = conn.getInputStream();
                Bitmap bmp = BitmapFactory.decodeStream(in);
                in.close();
                conn.disconnect();
                if (bmp != null) {
                    runOnUiThread(() -> {
                        npArtwork = bmp;
                        pushNowPlayingState();
                    });
                }
            } catch (Throwable ignored) {
            }
        });
    }

    private void applyNowPlaying(String title, String artist, String artwork, boolean playing, long positionMs, long durationMs) {
        if (title == null || title.trim().isEmpty()) {
            clearNowPlaying();
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !npPermissionAsked
                && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
            npPermissionAsked = true;
            requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 1002);
        }
        ensureNowPlayingChannel();
        ensureNowPlayingSession();
        npTitle = title;
        npArtist = artist == null ? "" : artist;
        npPlaying = playing;
        npPosition = Math.max(0L, positionMs);
        npDuration = Math.max(0L, durationMs);
        if (artwork != null && !artwork.isEmpty() && !artwork.equals(npArtworkUrl)) {
            npArtworkUrl = artwork;
            npArtwork = null;
            loadNowPlayingArtwork(artwork);
        }
        pushNowPlayingState();
    }

    private void pushNowPlayingState() {
        if (npSession == null || npNm == null) return;
        try {
            MediaMetadata.Builder meta = new MediaMetadata.Builder()
                    .putString(MediaMetadata.METADATA_KEY_TITLE, npTitle)
                    .putString(MediaMetadata.METADATA_KEY_ARTIST, npArtist)
                    .putString(MediaMetadata.METADATA_KEY_ALBUM, "影小集");
            if (npDuration > 0) meta.putLong(MediaMetadata.METADATA_KEY_DURATION, npDuration);
            if (npArtwork != null) meta.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, npArtwork);
            npSession.setMetadata(meta.build());

            long actions = PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE
                    | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_SKIP_TO_NEXT
                    | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_SEEK_TO
                    | PlaybackState.ACTION_STOP;
            PlaybackState.Builder state = new PlaybackState.Builder()
                    .setActions(actions)
                    .setState(npPlaying ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED, npPosition, 1f);
            npSession.setPlaybackState(state.build());

            Intent open = new Intent(this, MainActivity.class);
            open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
            int piFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                    ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                    : PendingIntent.FLAG_UPDATE_CURRENT;
            PendingIntent content = PendingIntent.getActivity(this, 0, open, piFlags);

            Notification.Builder nb = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    ? new Notification.Builder(this, NP_CHANNEL_ID)
                    : new Notification.Builder(this);
            nb.setContentTitle(npTitle)
                    .setContentText(npArtist)
                    .setSmallIcon(npPlaying ? android.R.drawable.ic_media_play : android.R.drawable.ic_media_pause)
                    .setContentIntent(content)
                    .setOngoing(npPlaying)
                    .setOnlyAlertOnce(true)
                    .setShowWhen(false)
                    .setVisibility(Notification.VISIBILITY_PUBLIC)
                    .setCategory(Notification.CATEGORY_TRANSPORT);
            if (npArtwork != null) nb.setLargeIcon(npArtwork);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                nb.setStyle(new Notification.MediaStyle()
                        .setMediaSession(npSession.getSessionToken())
                        .setShowActionsInCompactView(0, 1, 2));
            }
            nb.addAction(mediaAction(android.R.drawable.ic_media_previous, "上一首", "prev", 11));
            nb.addAction(npPlaying
                    ? mediaAction(android.R.drawable.ic_media_pause, "暂停", "pause", 12)
                    : mediaAction(android.R.drawable.ic_media_play, "播放", "play", 13));
            nb.addAction(mediaAction(android.R.drawable.ic_media_next, "下一首", "next", 14));
            npNm.notify(NP_NOTIFY_ID, nb.build());
        } catch (Throwable e) {
            Log.w(TAG, "更新通知栏失败: " + e.getMessage());
        }
    }

    private Notification.Action mediaAction(int icon, String title, String action, int code) {
        Intent intent = new Intent(getPackageName() + ".MEDIA_ACTION");
        intent.setPackage(getPackageName());
        intent.putExtra("action", action);
        int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                : PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent pi = PendingIntent.getBroadcast(this, code, intent, flags);
        return new Notification.Action.Builder(icon, title, pi).build();
    }

    private void clearNowPlaying() {
        try {
            if (npNm != null) npNm.cancel(NP_NOTIFY_ID);
            if (npSession != null) {
                npSession.setPlaybackState(new PlaybackState.Builder()
                        .setState(PlaybackState.STATE_NONE, 0L, 1f).build());
                npSession.setMetadata(null);
                npSession.setActive(false);
            }
        } catch (Throwable ignored) {
        }
        npArtwork = null;
        npArtworkUrl = "";
        npTitle = "";
        npArtist = "";
        npPlaying = false;
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        isTvDevice = getPackageManager().hasSystemFeature(PackageManager.FEATURE_LEANBACK);
        try {
            IntentFilter mediaFilter = new IntentFilter(getPackageName() + ".MEDIA_ACTION");
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                registerReceiver(npActionReceiver, mediaFilter, Context.RECEIVER_NOT_EXPORTED);
            } else {
                registerReceiver(npActionReceiver, mediaFilter);
            }
        } catch (Throwable e) {
            Log.w(TAG, "注册媒体按钮接收器失败: " + e.getMessage());
        }
        if (!isTvDevice) {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
        }

        root = new FrameLayout(this);
        int bgColor = Color.parseColor("#071330");
        root.setBackgroundColor(bgColor);
        // 适配 Android 15 默认 Edge-to-Edge：为状态栏与底部系统导航栏留出安全内边距，避免遮挡网页顶栏与底栏
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            if (customView != null) {
                v.setPadding(0, 0, 0, 0);
                return insets;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                Insets bars = insets.getInsets(WindowInsets.Type.systemBars());
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            } else {
                v.setPadding(
                        insets.getSystemWindowInsetLeft(),
                        insets.getSystemWindowInsetTop(),
                        insets.getSystemWindowInsetRight(),
                        insets.getSystemWindowInsetBottom());
            }
            return insets;
        });

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#0b101a"));
        web.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        root.addView(web);
        web.addJavascriptInterface(new LibreCastBridge(), "LibreCast");
        web.addJavascriptInterface(new LibreMediaBridge(), "LibreMedia");

        // 启动过渡遮罩：与桌面图标同色系深海蓝渐变，与图标融为一体
        FrameLayout splash = new FrameLayout(this);
        GradientDrawable splashGradient = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[]{
                        Color.parseColor("#0c1f4d"),
                        Color.parseColor("#071330"),
                        Color.parseColor("#04091b")
                });
        splash.setBackground(splashGradient);

        LinearLayout splashCenter = new LinearLayout(this);
        splashCenter.setOrientation(LinearLayout.VERTICAL);
        splashCenter.setGravity(Gravity.CENTER);
        float density = getResources().getDisplayMetrics().density;
        int logoPx = Math.round(64 * density);
        ImageView logo = new ImageView(this);
        logo.setImageResource(R.drawable.splash_logo);
        logo.setScaleType(ImageView.ScaleType.FIT_CENTER);
        logo.setLayoutParams(new LinearLayout.LayoutParams(logoPx, logoPx));
        splashCenter.addView(logo);
        splash.addView(splashCenter, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        splashView = splash;
        root.addView(splashView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        if (isTvDevice) {
            s.setUserAgentString(s.getUserAgentString() + " LibreTV-TV");
            web.setFocusable(true);
            web.setFocusableInTouchMode(true);
            web.requestFocus();
        }
        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageCommitVisible(WebView view, String url) {
                hideSplash();
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                hideSplash();
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                try {
                    String currentUrl = view != null ? view.getUrl() : null;
                    if (currentUrl == null || currentUrl.isEmpty()) currentUrl = loadUrl();
                    if (view != null && root != null) {
                        root.removeView(view);
                        view.destroy();
                    }
                    if (currentUrl != null && !currentUrl.isEmpty()) {
                        recreate();
                    }
                } catch (Throwable ignored) { }
                return true;
            }
        });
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
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                setFullscreenSystemUi(true);
                root.requestApplyInsets();
            }

            @Override
            public void onHideCustomView() {
                if (customView == null) return;
                root.removeView(customView);
                customView = null;
                web.setVisibility(View.VISIBLE);
                setFullscreenSystemUi(false);
                if (!isTvDevice) {
                    setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
                }
                root.requestApplyInsets();
                if (customViewCallback != null) customViewCallback.onCustomViewHidden();
                customViewCallback = null;
            }
        };
        web.setWebChromeClient(chromeClient);

        // 网页里发起的下载（服务器中转的 /api/download、直链 mp4/m3u8）交给系统 DownloadManager：
        // 不设监听时 WebView 对下载请求没有任何反应，用户点了「下载」像什么都没发生。
        // 中转接口与页面同源、受会话 cookie 保护，所以要把 Cookie 头一并带上，否则只会存下一张登录页。
        web.setDownloadListener(new android.webkit.DownloadListener() {
            @Override
            public void onDownloadStart(String url, String userAgent, String contentDisposition,
                                        String mimetype, long contentLength) {
                if (url == null || url.isEmpty()) return;
                if (!url.startsWith("http://") && !url.startsWith("https://")) {
                    Toast.makeText(MainActivity.this, "该文件由页面临时生成，请在浏览器中打开后下载",
                            Toast.LENGTH_LONG).show();
                    return;
                }
                try {
                    String cookie = CookieManager.getInstance().getCookie(url);
                    String fileName = android.webkit.URLUtil.guessFileName(url, contentDisposition, mimetype);
                    DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
                    request.addRequestHeader("User-Agent",
                            userAgent == null ? web.getSettings().getUserAgentString() : userAgent);
                    if (cookie != null && !cookie.isEmpty()) request.addRequestHeader("Cookie", cookie);
                    request.setMimeType(mimetype);
                    request.setTitle(fileName);
                    request.setNotificationVisibility(
                            DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                    try {
                        request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName);
                    } catch (Throwable ignored) {
                        request.setDestinationInExternalFilesDir(MainActivity.this,
                                Environment.DIRECTORY_DOWNLOADS, fileName);
                    }
                    DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                    if (dm == null) throw new IllegalStateException("系统下载服务不可用");
                    dm.enqueue(request);
                    Toast.makeText(MainActivity.this, "已开始下载：" + fileName, Toast.LENGTH_SHORT).show();
                } catch (Throwable t) {
                    Toast.makeText(MainActivity.this, "下载失败：" + t.getMessage(), Toast.LENGTH_LONG).show();
                }
            }
        });

        // 优先使用用户上次切换保存的站点地址，否则使用打包内置默认地址
        String savedUrl = loadUrl();
        String defaultUrl = getString(R.string.default_url);
        String url = (savedUrl != null && !savedUrl.isEmpty()) ? savedUrl : defaultUrl;
        if (url == null || url.isEmpty()) {
            hideSplash();
            showUrlDialog(true);
        } else {
            saveUrl(url);
            if (isTvDevice && !url.contains("tv=1")) {
                url = url + (url.contains("?") ? "&tv=1" : "?tv=1");
            }
            loadWithLogin(url);
        }
        // 首次启动缩短等待兜底至 850ms，避免 Render 冷启动或慢网络长时间停留在启动遮罩
        new Handler(Looper.getMainLooper()).postDelayed(this::hideSplash, 850);
    }

    // 毛玻璃效果：2 遍大半径盒式模糊（近似高斯模糊），配合 Android 12+ 硬件 RenderEffect 消除色块感
    private Bitmap blurResourceBitmap(int resId) {
        try {
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            BitmapFactory.decodeResource(getResources(), resId, bounds);
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null;

            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inSampleSize = Math.max(1, Math.min(bounds.outWidth, bounds.outHeight) / 240);
            opts.inPreferredConfig = Bitmap.Config.ARGB_8888;
            Bitmap decoded = BitmapFactory.decodeResource(getResources(), resId, opts);
            if (decoded == null) return null;

            int maxDim = 220;
            int w = decoded.getWidth(), h = decoded.getHeight();
            if (Math.max(w, h) > maxDim) {
                float scale = (float) maxDim / Math.max(w, h);
                w = Math.max(1, Math.round(w * scale));
                h = Math.max(1, Math.round(h * scale));
            }
            Bitmap src = Bitmap.createScaledBitmap(decoded, w, h, true);
            if (src != decoded) decoded.recycle();

            Bitmap out = boxBlur(src, 10);
            Bitmap out2 = boxBlur(out, 10);
            if (out != src) out.recycle();
            if (src != out2) src.recycle();
            return out2;
        } catch (Throwable t) {
            return null;
        }
    }

    private Bitmap boxBlur(Bitmap src, int radius) {
        int w = src.getWidth(), h = src.getHeight();
        int[] pix = new int[w * h];
        src.getPixels(pix, 0, w, 0, 0, w, h);
        int[] tmp = new int[w * h];
        int div = radius * 2 + 1;

        for (int y = 0; y < h; y++) {
            int rSum = 0, gSum = 0, bSum = 0;
            int row = y * w;
            for (int i = -radius; i <= radius; i++) {
                int c = pix[row + Math.max(0, Math.min(w - 1, i))];
                rSum += (c >> 16) & 0xff;
                gSum += (c >> 8) & 0xff;
                bSum += c & 0xff;
            }
            for (int x = 0; x < w; x++) {
                tmp[row + x] = 0xff000000 | ((rSum / div) << 16) | ((gSum / div) << 8) | (bSum / div);
                int add = pix[row + Math.min(w - 1, x + radius + 1)];
                int sub = pix[row + Math.max(0, x - radius)];
                rSum += ((add >> 16) & 0xff) - ((sub >> 16) & 0xff);
                gSum += ((add >> 8) & 0xff) - ((sub >> 8) & 0xff);
                bSum += (add & 0xff) - (sub & 0xff);
            }
        }
        for (int x = 0; x < w; x++) {
            int rSum = 0, gSum = 0, bSum = 0;
            for (int i = -radius; i <= radius; i++) {
                int c = tmp[Math.max(0, Math.min(h - 1, i)) * w + x];
                rSum += (c >> 16) & 0xff;
                gSum += (c >> 8) & 0xff;
                bSum += c & 0xff;
            }
            for (int y = 0; y < h; y++) {
                pix[y * w + x] = 0xff000000 | ((rSum / div) << 16) | ((gSum / div) << 8) | (bSum / div);
                int add = tmp[Math.min(h - 1, y + radius + 1) * w + x];
                int sub = tmp[Math.max(0, y - radius) * w + x];
                rSum += ((add >> 16) & 0xff) - ((sub >> 16) & 0xff);
                gSum += ((add >> 8) & 0xff) - ((sub >> 8) & 0xff);
                bSum += (add & 0xff) - (sub & 0xff);
            }
        }
        Bitmap result = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        result.setPixels(pix, 0, w, 0, 0, w, h);
        return result;
    }

    private void hideSplash() {
        if (splashView == null || splashView.getVisibility() != View.VISIBLE) return;
        splashView.animate()
                .alpha(0f)
                .setDuration(80)
                .withEndAction(() -> {
                    if (splashView != null) splashView.setVisibility(View.GONE);
                })
                .start();
    }

    @SuppressWarnings("deprecation")
    private void setFullscreenSystemUi(boolean enable) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                if (enable) {
                    controller.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                    controller.setSystemBarsBehavior(
                            WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                } else {
                    controller.show(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                }
            }
        } else {
            View decor = getWindow().getDecorView();
            if (enable) {
                decor.setSystemUiVisibility(
                        View.SYSTEM_UI_FLAG_FULLSCREEN
                                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                                | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
            } else {
                decor.setSystemUiVisibility(View.SYSTEM_UI_FLAG_VISIBLE);
            }
        }
    }

    /** 首次进入即刻并发加载首页，同时后台静默完成鉴权 cookie 写入与刷新，消除启动等待延迟 */
    private void loadWithLogin(final String baseUrl) {
        try {
            CookieManager.getInstance().setAcceptCookie(true);
        } catch (Exception ignored) { }
        web.loadUrl(baseUrl);
        new Thread(() -> {
            String cookie = null;
            try {
                String endpoint = baseUrl.endsWith("/") ? baseUrl + "api/auth" : baseUrl + "/api/auth";
                HttpURLConnection conn = (HttpURLConnection) new URL(endpoint).openConnection();
                conn.setRequestMethod("POST");
                conn.setRequestProperty("Content-Type", "application/json");
                conn.setDoOutput(true);
                conn.setConnectTimeout(1200);
                conn.setReadTimeout(1200);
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
                    CookieManager cm = CookieManager.getInstance();
                    cm.setCookie(baseUrl, cookie.split(";")[0]);
                    cm.flush();
                    runOnUiThread(() -> {
                        if (web != null) {
                            web.evaluateJavascript("window.dispatchEvent(new Event('libretv-auth-ready'));", null);
                        }
                    });
                } catch (Exception ignored) { }
            }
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
            return;
        }
        if (web == null) {
            moveTaskToBack(true);
            return;
        }
        try {
            web.evaluateJavascript(
                    "(function(){try{return window.__libreTvHandleBack?Boolean(window.__libreTvHandleBack()):false;}catch(e){return false;}})();",
                    val -> {
                        if ("true".equals(val)) {
                            return;
                        }
                        if (web != null && web.canGoBack()) {
                            web.goBack();
                            return;
                        }
                        long now = System.currentTimeMillis();
                        if (now - lastBackPressAt < 2000L) {
                            lastBackPressAt = 0L;
                            moveTaskToBack(true);
                        } else {
                            lastBackPressAt = now;
                            Toast.makeText(MainActivity.this, "再按一次返回桌面", Toast.LENGTH_SHORT).show();
                        }
                    });
        } catch (Throwable t) {
            if (web.canGoBack()) web.goBack();
            else moveTaskToBack(true);
        }
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_MENU || keyCode == KeyEvent.KEYCODE_SETTINGS) {
            showUrlDialog(false);
            return true;
        }
        if (isTvDevice && (keyCode == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE
                || keyCode == KeyEvent.KEYCODE_MEDIA_PLAY
                || keyCode == KeyEvent.KEYCODE_MEDIA_PAUSE)) {
            web.evaluateJavascript(
                    "(function(){var v=document.querySelector('video');if(v){if(v.paused)v.play();else v.pause();}})();",
                    null);
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    // —————————————————— 本机 DLNA 发现/控制 ——————————————————

    private String okJson() {
        try {
            JSONObject o = new JSONObject();
            o.put("ok", true);
            return o.toString();
        } catch (Exception e) {
            return "{\"ok\":true}";
        }
    }

    private String errorJson(String message) {
        try {
            JSONObject o = new JSONObject();
            o.put("ok", false);
            o.put("error", message == null ? "未知错误" : message);
            return o.toString();
        } catch (Exception e) {
            return "{\"ok\":false}";
        }
    }

    private NetworkInterface findWifiInterface() {
        try {
            Enumeration<NetworkInterface> ifaces = NetworkInterface.getNetworkInterfaces();
            if (ifaces == null) return null;
            NetworkInterface fallback = null;
            for (NetworkInterface nif : Collections.list(ifaces)) {
                if (!nif.isUp() || nif.isLoopback() || nif.isVirtual()) continue;
                boolean hasIpv4 = false;
                for (InetAddress addr : Collections.list(nif.getInetAddresses())) {
                    if (addr instanceof Inet4Address && !addr.isLoopbackAddress()) {
                        hasIpv4 = true;
                        break;
                    }
                }
                if (!hasIpv4) continue;
                String name = nif.getName() == null ? "" : nif.getName().toLowerCase();
                if (name.startsWith("wlan") || name.startsWith("wifi") || name.startsWith("eth")) {
                    return nif;
                }
                if (fallback == null) fallback = nif;
            }
            return fallback;
        } catch (Exception ignored) {
            return null;
        }
    }

    private String discoverLocal() {
        WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        WifiManager.MulticastLock lock = wm == null ? null : wm.createMulticastLock("libretv-cast");
        if (lock != null) {
            try { lock.acquire(); } catch (Exception ignored) { }
        }
        try {
            MulticastSocket socket = new MulticastSocket();
            try {
                socket.setReuseAddress(true);
                socket.setSoTimeout(500);
                // 华为/鸿蒙开启 WLAN+ 双网并发时，绑定活跃 Wi-Fi 网卡可避免多播包误发到移动数据接口
                NetworkInterface wifiIface = findWifiInterface();
                if (wifiIface != null) {
                    try { socket.setNetworkInterface(wifiIface); } catch (Exception ignored) { }
                }
                InetAddress group = InetAddress.getByName("239.255.255.250");
                String[] searchTargets = new String[]{
                        "urn:schemas-upnp-org:device:MediaRenderer:1",
                        "urn:schemas-upnp-org:service:AVTransport:1"
                };
                for (int round = 0; round < 2; round++) {
                    for (String st : searchTargets) {
                        String msearch = "M-SEARCH * HTTP/1.1\r\n"
                                + "HOST: 239.255.255.250:1900\r\n"
                                + "MAN: \"ssdp:discover\"\r\n"
                                + "MX: 2\r\n"
                                + "ST: " + st + "\r\n\r\n";
                        byte[] request = msearch.getBytes(StandardCharsets.UTF_8);
                        socket.send(new DatagramPacket(request, request.length, group, 1900));
                    }
                    Thread.sleep(150);
                }
                Set<String> locations = new HashSet<>();
                byte[] buf = new byte[8192];
                long deadline = System.currentTimeMillis() + 1600;
                while (System.currentTimeMillis() < deadline) {
                    DatagramPacket packet = new DatagramPacket(buf, buf.length);
                    try {
                        socket.receive(packet);
                        String msg = new String(packet.getData(), packet.getOffset(),
                                packet.getLength(), StandardCharsets.UTF_8);
                        Matcher m = Pattern.compile("^LOCATION:\\s*(.+)$",
                                Pattern.CASE_INSENSITIVE | Pattern.MULTILINE).matcher(msg);
                        if (m.find()) {
                            String location = m.group(1).trim();
                            if (location.startsWith("http://") || location.startsWith("https://")) {
                                locations.add(location);
                            }
                        }
                    } catch (SocketTimeoutException ignored) {
                        // 继续等到截止
                    }
                }

                // 并发拉取各设备描述 XML，避免单台慢设备拖慢整个扫描
                List<Future<Device>> futures = new ArrayList<>();
                for (final String location : locations) {
                    futures.add(castProxyExecutor.submit(() -> describe(location)));
                }
                Set<String> seenControl = new HashSet<>();
                JSONArray array = new JSONArray();
                for (Future<Device> f : futures) {
                    try {
                        Device d = f.get(2200, TimeUnit.MILLISECONDS);
                        if (d != null && seenControl.add(d.controlUrl)) {
                            castDevices.put(d.id, d);
                            array.put(d.toJson());
                        }
                    } catch (Exception ignored) { }
                }
                try {
                    JSONObject result = new JSONObject();
                    result.put("ok", true);
                    result.put("devices", array);
                    return result.toString();
                } catch (Exception e) {
                    return errorJson(e.getMessage());
                }
            } finally {
                socket.close();
            }
        } catch (Exception e) {
            return errorJson(e.getMessage());
        } finally {
            if (lock != null) {
                try { lock.release(); } catch (Exception ignored) { }
            }
        }
    }

    private String xmlTag(String xml, String tag) {
        Matcher m = Pattern.compile("<" + tag + "[^>]*>([\\s\\S]*?)</" + tag + ">",
                Pattern.CASE_INSENSITIVE).matcher(xml);
        return m.find() ? m.group(1).trim().replaceAll("\\s+", " ") : "";
    }

    private Device describe(String location) {
        try {
            HttpURLConnection conn = (HttpURLConnection) new URL(location).openConnection();
            conn.setConnectTimeout(1000);
            conn.setReadTimeout(1000);
            String xml = readAll(conn.getInputStream());
            String name = xmlTag(xml, "friendlyName");
            if (name.isEmpty()) name = "未知设备";
            Matcher services = Pattern.compile("<service>[\\s\\S]*?</service>",
                    Pattern.CASE_INSENSITIVE).matcher(xml);
            while (services.find()) {
                String block = services.group();
                String type = xmlTag(block, "serviceType");
                String control = xmlTag(block, "controlURL");
                if (type.matches("(?i)urn:schemas-upnp-org:service:AVTransport:[12]")
                        && !control.isEmpty()) {
                    Device d = new Device();
                    d.name = name;
                    d.location = location;
                    d.serviceType = type;
                    d.controlUrl = new URL(new URL(location), control).toString();
                    d.id = Integer.toString(Math.abs(d.controlUrl.hashCode()));
                    return d;
                }
            }
        } catch (Exception ignored) { }
        return null;
    }

    private String controlLocal(String id, String action, String url, String title, int position) {
        Device d = castDevices.get(id);
        if (d == null) return errorJson("设备已离线，请重新扫描");
        try {
            String ns = d.serviceType;
            if ("play".equals(action)) {
                if (url == null || !url.matches("(?i)^https?://.+")) {
                    return errorJson("当前地址不是直链，无法投屏；请换用可直接访问的片源");
                }
                // 部分电视若上一路投屏未结束会拒绝 SetAVTransportURI，先尽力 Stop 一次
                try {
                    soap(d, "Stop", "<u:Stop xmlns:u=\"" + ns + "\"><InstanceID>0</InstanceID></u:Stop>");
                } catch (Exception ignored) { }
                String escapedUrl = escapeXml(url);
                String lower = url.toLowerCase();
                boolean isHls = lower.contains(".m3u8");
                String guess = "video/mp4";
                if (isHls) guess = "application/vnd.apple.mpegurl";
                else if (lower.contains(".flv")) guess = "video/x-flv";
                else if (lower.contains(".webm")) guess = "video/webm";
                else if (lower.contains(".mpd")) guess = "application/dash+xml";

                // 部分电视只接受特定 protocolInfo；按标准 MIME 依次尝试，不模拟任何商业客户端
                String[] candidates = isHls
                        ? new String[]{guess, "application/x-mpegURL", "video/mp4", "application/octet-stream", "*/*"}
                        : new String[]{guess, "video/mp4", "application/octet-stream", "*/*"};
                Exception lastError = null;
                boolean setOk = false;
                boolean usingProxy = false;
                String castMode = "direct";
                for (String mime : candidates) {
                    try {
                        setAvTransport(d, escapedUrl, title, mime);
                        setOk = true;
                        break;
                    } catch (Exception e) {
                        lastError = e;
                    }
                }
                // 最后兜底：许多电视拒绝完整 DIDL-Lite 时，传空的 CurrentURIMetaData 反而能成功
                if (!setOk) {
                    try {
                        setAvTransport(d, escapedUrl, title, null);
                        setOk = true;
                    } catch (Exception e) {
                        if (lastError == null) lastError = e;
                    }
                }
                // 若电视不支持 https://，先快速探测同域名的 http:// 直链是否可用：可用则依然由电视直连，完全不依赖手机后台
                if (!setOk && lower.startsWith("https://")) {
                    String httpDirectUrl = "http://" + url.substring("https://".length());
                    if (probeDirectHttpUrl(httpDirectUrl)) {
                        String escapedHttpUrl = escapeXml(httpDirectUrl);
                        for (String mime : candidates) {
                            try {
                                setAvTransport(d, escapedHttpUrl, title, mime);
                                setOk = true;
                                castMode = "direct-http";
                                break;
                            } catch (Exception e) {
                                lastError = e;
                            }
                        }
                        if (!setOk) {
                            try {
                                setAvTransport(d, escapedHttpUrl, title, null);
                                setOk = true;
                                castMode = "direct-http";
                            } catch (Exception e) {
                                lastError = e;
                            }
                        }
                    }
                }
                // 海信等部分电视只支持 http:// 且片源强制 https://：最后才通过手机本地 HTTP 代理中转
                if (!setOk && lower.startsWith("https://")) {
                    try {
                        String proxyBase = ensureCastProxy(new URL(d.location).getHost());
                        String proxiedUrl = proxyBase + "/cast?token=" + castProxyToken
                                + "&url=" + URLEncoder.encode(url, "UTF-8");
                        String escapedProxiedUrl = escapeXml(proxiedUrl);
                        for (String mime : candidates) {
                            try {
                                setAvTransport(d, escapedProxiedUrl, title, mime);
                                setOk = true;
                                usingProxy = true;
                                castMode = "proxy";
                                break;
                            } catch (Exception e) {
                                lastError = e;
                            }
                        }
                        if (!setOk) {
                            setAvTransport(d, escapedProxiedUrl, title, null);
                            setOk = true;
                            usingProxy = true;
                            castMode = "proxy";
                        }
                    } catch (Exception e) {
                        lastError = e;
                    }
                }
                if (!setOk) throw lastError != null ? lastError : new Exception("设备拒绝 SetAVTransportURI");
                soap(d, "Play", "<u:Play xmlns:u=\"" + ns + "\"><InstanceID>0</InstanceID>"
                        + "<Speed>1</Speed></u:Play>");
                activeCastDevice = d;
                activeCastUsingProxy = usingProxy;
                if (usingProxy) lastProxyTrafficAt = System.currentTimeMillis();
                startCastKeepAlive(title, usingProxy);
                if (position > 1) {
                    final String seekBody = "<u:Seek xmlns:u=\"" + ns + "\"><InstanceID>0</InstanceID>"
                            + "<Unit>REL_TIME</Unit><Target>" + clock(position) + "</Target></u:Seek>";
                    try {
                        soap(d, "Seek", seekBody);
                    } catch (Exception ignored) {
                        // 部分电视（含华为智慧屏/海信）在起播瞬间处于 TRANSITIONING 拒绝 Seek，延迟 1.2s 异步重试一次
                        castProxyExecutor.submit(() -> {
                            try {
                                Thread.sleep(1200);
                                soapStatic(d, "Seek", seekBody);
                            } catch (Exception ignored2) { }
                        });
                    }
                }
                JSONObject res = new JSONObject();
                res.put("ok", true);
                res.put("mode", castMode);
                return res.toString();
            } else if ("pause".equals(action)) {
                soap(d, "Pause", "<u:Pause xmlns:u=\"" + ns + "\"><InstanceID>0</InstanceID></u:Pause>");
            } else {
                activeCastDevice = null;
                activeCastUsingProxy = false;
                stopCastKeepAlive();
                soap(d, "Stop", "<u:Stop xmlns:u=\"" + ns + "\"><InstanceID>0</InstanceID></u:Stop>");
            }
            return okJson();
        } catch (Exception e) {
            return errorJson(e.getMessage());
        }
    }

    /** 快速探测同域名 http:// 明文直链是否可直接拉流（不强制跳回 https://），成功即可免手机中转 */
    private boolean probeDirectHttpUrl(String httpUrl) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(httpUrl).openConnection();
            c.setRequestMethod("GET");
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(1500);
            c.setReadTimeout(1500);
            c.setRequestProperty("Range", "bytes=0-127");
            c.setRequestProperty("User-Agent",
                    "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36");
            int code = c.getResponseCode();
            if (code == 200 || code == 206) return true;
            if (code == 301 || code == 302 || code == 307 || code == 308) {
                String loc = c.getHeaderField("Location");
                return loc != null && loc.toLowerCase().startsWith("http://");
            }
            return false;
        } catch (Exception ignored) {
            return false;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    /** 标准 DIDL-Lite 元数据；mime 为 null 时传空 CurrentURIMetaData，作为兼容兜底 */
    private void setAvTransport(Device d, String escapedUrl, String title, String mime) throws Exception {
        String metadataBody;
        if (mime == null) {
            metadataBody = "<CurrentURIMetaData></CurrentURIMetaData>";
        } else {
            String metadata = "<DIDL-Lite xmlns=\"urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/\" "
                    + "xmlns:dc=\"http://purl.org/dc/elements/1.1/\" "
                    + "xmlns:upnp=\"urn:schemas-upnp-org:metadata-1-0/upnp/\" "
                    + "xmlns:dlna=\"urn:schemas-dlna-org:metadata-1-0/\">"
                    + "<item id=\"0\" parentID=\"-1\" restricted=\"1\">"
                    + "<dc:title>" + escapeXml(title == null ? "LibreTV" : title) + "</dc:title>"
                    + "<upnp:class>object.item.videoItem</upnp:class>"
                    + "<res protocolInfo=\"http-get:*:" + mime + ":*\">"
                    + escapedUrl + "</res>"
                    + "</item></DIDL-Lite>";
            metadataBody = "<CurrentURIMetaData>" + escapeXml(metadata) + "</CurrentURIMetaData>";
        }
        soap(d, "SetAVTransportURI",
                "<u:SetAVTransportURI xmlns:u=\"" + d.serviceType + "\"><InstanceID>0</InstanceID>"
                        + "<CurrentURI>" + escapedUrl + "</CurrentURI>"
                        + metadataBody
                        + "</u:SetAVTransportURI>");
    }

    private void soap(Device d, String action, String body) throws Exception {
        soapStatic(d, action, body);
    }

    private static void soapStatic(Device d, String action, String body) throws Exception {
        String envelope = "<?xml version=\"1.0\" encoding=\"utf-8\"?>"
                + "<s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\" "
                + "s:encodingStyle=\"http://schemas.xmlsoap.org/soap/encoding/\">"
                + "<s:Body>" + body + "</s:Body></s:Envelope>";
        HttpURLConnection conn = (HttpURLConnection) new URL(d.controlUrl).openConnection();
        conn.setRequestMethod("POST");
        conn.setRequestProperty("Content-Type", "text/xml; charset=\"utf-8\"");
        conn.setRequestProperty("SOAPACTION", "\"" + d.serviceType + "#" + action + "\"");
        conn.setRequestProperty("User-Agent", "LibreTV/1.0 DLNA/1.0 UPnP/1.0");
        conn.setRequestProperty("Accept-Encoding", "identity");
        conn.setRequestProperty("Connection", "close");
        conn.setDoOutput(true);
        conn.setConnectTimeout(4000);
        conn.setReadTimeout(4000);
        OutputStream os = conn.getOutputStream();
        os.write(envelope.getBytes(StandardCharsets.UTF_8));
        os.flush();
        os.close();
        int code = conn.getResponseCode();
        String response = "";
        try {
            response = readAllStatic(conn.getInputStream());
        } catch (Exception ignored) {
            try { response = readAllStatic(conn.getErrorStream()); } catch (Exception ignored2) { }
        }
        conn.disconnect();
        if (code >= 400 || response.contains("<s:Fault") || response.contains("<UPnPError")) {
            String detail = xmlTagStatic(response, "errorDescription");
            String errorCode = xmlTagStatic(response, "errorCode");
            if (detail.isEmpty()) detail = xmlTagStatic(response, "faultstring");
            throw new Exception("设备拒绝 " + action + " (HTTP " + code
                    + (errorCode.isEmpty() ? "" : ", code=" + errorCode)
                    + (detail.isEmpty() ? "" : ", " + detail) + ")");
        }
    }

    private static String xmlTagStatic(String xml, String tag) {
        Matcher m = Pattern.compile("<" + tag + "[^>]*>([\\s\\S]*?)</" + tag + ">",
                Pattern.CASE_INSENSITIVE).matcher(xml);
        return m.find() ? m.group(1).trim().replaceAll("\\s+", " ") : "";
    }

    private String readAll(InputStream in) throws Exception {
        return readAllStatic(in);
    }

    private static String readAllStatic(InputStream in) throws Exception {
        if (in == null) return "";
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[4096];
        int n;
        while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
        in.close();
        return new String(bos.toByteArray(), StandardCharsets.UTF_8);
    }

    private String escapeXml(String value) {
        return value.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
                .replace("\"", "&quot;").replace("'", "&apos;");
    }

    private String clock(int seconds) {
        int total = Math.max(0, seconds);
        return String.format("%02d:%02d:%02d", total / 3600, (total % 3600) / 60, total % 60);
    }

    // —————————————————— 本地 HTTP 投屏中转代理（解决海信等电视不支持 https://） ——————————————————

    private synchronized String ensureCastProxy(String targetHost) throws Exception {
        if (castProxyServer == null || castProxyServer.isClosed()) {
            castProxyServer = new ServerSocket(0);
            castProxyPort = castProxyServer.getLocalPort();
            Thread acceptThread = new Thread(() -> {
                while (castProxyServer != null && !castProxyServer.isClosed()) {
                    try {
                        Socket client = castProxyServer.accept();
                        castProxyExecutor.submit(() -> handleProxyClient(client));
                    } catch (Exception ignored) {
                        break;
                    }
                }
            }, "libretv-cast-proxy");
            acceptThread.setDaemon(true);
            acceptThread.start();
        }
        String localIp = null;
        try (DatagramSocket ds = new DatagramSocket()) {
            ds.connect(InetAddress.getByName(targetHost), 1900);
            localIp = ds.getLocalAddress().getHostAddress();
        } catch (Exception ignored) { }
        if (localIp == null || localIp.isEmpty() || "0.0.0.0".equals(localIp)) {
            throw new Exception("无法获取本机局域网 IP");
        }
        return "http://" + localIp + ":" + castProxyPort;
    }

    /** 支持 HTTP <-> HTTPS 跨协议重定向 + 瞬时网络抖动自动重试 1 次（熄屏弱网防断流） */
    private HttpURLConnection openWithRedirects(String initialUrl, String method, String rangeHeader) throws Exception {
        Exception lastEx = null;
        for (int attempt = 0; attempt < 2; attempt++) {
            try {
                URL current = new URL(initialUrl);
                for (int hops = 0; hops < 6; hops++) {
                    HttpURLConnection c = (HttpURLConnection) current.openConnection();
                    c.setRequestMethod(method);
                    c.setInstanceFollowRedirects(false);
                    c.setUseCaches(false);
                    c.setConnectTimeout(15000);
                    c.setReadTimeout(45000);
                    c.setRequestProperty("Connection", "keep-alive");
                    c.setRequestProperty("User-Agent",
                            "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36");
                    if (rangeHeader != null) c.setRequestProperty("Range", rangeHeader);
                    int code = c.getResponseCode();
                    if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                        String loc = c.getHeaderField("Location");
                        c.disconnect();
                        if (loc == null || loc.isEmpty()) throw new Exception("重定向缺少 Location");
                        current = new URL(current, loc);
                        continue;
                    }
                    return c;
                }
                throw new Exception("重定向次数过多");
            } catch (Exception e) {
                lastEx = e;
                if (attempt == 0) {
                    try { Thread.sleep(250); } catch (InterruptedException ignored) { break; }
                }
            }
        }
        throw lastEx != null ? lastEx : new Exception("上游连接失败");
    }

    private void handleProxyClient(Socket client) {
        HttpURLConnection conn = null;
        int prevPriority = Thread.currentThread().getPriority();
        try (Socket sock = client) {
            Thread.currentThread().setPriority(Thread.MAX_PRIORITY);
            lastProxyTrafficAt = System.currentTimeMillis();
            sock.setSoTimeout(90000);
            sock.setKeepAlive(true);
            sock.setTcpNoDelay(true);
            sock.setSendBufferSize(256 * 1024);
            BufferedReader reader = new BufferedReader(
                    new InputStreamReader(sock.getInputStream(), StandardCharsets.ISO_8859_1));
            String requestLine = reader.readLine();
            if (requestLine == null || requestLine.isEmpty()) return;
            String[] parts = requestLine.split(" ");
            if (parts.length < 2) return;
            String method = parts[0].toUpperCase();
            if (!"GET".equals(method) && !"HEAD".equals(method)) {
                sendPlainError(sock.getOutputStream(), 405, "Method Not Allowed");
                return;
            }
            String path = parts[1];
            String rangeHeader = null;
            String hostHeader = null;
            String line;
            while ((line = reader.readLine()) != null && !line.isEmpty()) {
                int colon = line.indexOf(':');
                if (colon > 0) {
                    String k = line.substring(0, colon).trim().toLowerCase();
                    String v = line.substring(colon + 1).trim();
                    if ("range".equals(k)) rangeHeader = v;
                    else if ("host".equals(k)) hostHeader = v;
                }
            }
            String token = queryParam(path, "token");
            String target = queryParam(path, "url");
            if (!castProxyToken.equals(token) || target == null
                    || (!target.startsWith("http://") && !target.startsWith("https://"))) {
                sendPlainError(sock.getOutputStream(), 403, "Forbidden");
                return;
            }
            conn = openWithRedirects(target, method, rangeHeader);

            int status = conn.getResponseCode();
            String contentType = conn.getContentType();
            if (contentType == null) contentType = "application/octet-stream";
            long contentLength = conn.getContentLengthLong();
            String contentRange = conn.getHeaderField("Content-Range");
            String acceptRanges = conn.getHeaderField("Accept-Ranges");
            URL finalUrl = conn.getURL();

            InputStream in = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
            OutputStream out = sock.getOutputStream();
            boolean maybeHls = finalUrl.toString().toLowerCase().contains(".m3u8")
                    || target.toLowerCase().contains(".m3u8")
                    || contentType.toLowerCase().contains("mpegurl");

            if ("GET".equals(method) && status >= 200 && status < 300 && maybeHls && in != null) {
                String body = readAll(in);
                if (body.trim().startsWith("#EXTM3U")) {
                    String host = (hostHeader != null && !hostHeader.isEmpty())
                            ? hostHeader : sock.getLocalAddress().getHostAddress() + ":" + castProxyPort;
                    String rewritten = rewriteM3u8(body, finalUrl, "http://" + host);
                    byte[] bytes = rewritten.getBytes(StandardCharsets.UTF_8);
                    StringBuilder resp = new StringBuilder();
                    resp.append("HTTP/1.1 200 OK\r\n")
                        .append("Content-Type: application/vnd.apple.mpegurl\r\n")
                        .append("Content-Length: ").append(bytes.length).append("\r\n")
                        .append("Cache-Control: no-cache\r\n")
                        .append("Access-Control-Allow-Origin: *\r\n")
                        .append("Connection: close\r\n\r\n");
                    out.write(resp.toString().getBytes(StandardCharsets.ISO_8859_1));
                    out.write(bytes);
                    out.flush();
                    return;
                }
                byte[] raw = body.getBytes(StandardCharsets.UTF_8);
                StringBuilder resp = new StringBuilder();
                resp.append("HTTP/1.1 ").append(status).append(" OK\r\n")
                    .append("Content-Type: ").append(contentType).append("\r\n")
                    .append("Content-Length: ").append(raw.length).append("\r\n")
                    .append("Access-Control-Allow-Origin: *\r\n")
                    .append("Connection: close\r\n\r\n");
                out.write(resp.toString().getBytes(StandardCharsets.ISO_8859_1));
                out.write(raw);
                out.flush();
                return;
            }

            StringBuilder resp = new StringBuilder();
            resp.append("HTTP/1.1 ").append(status).append(status == 206 ? " Partial Content" : " OK").append("\r\n")
                .append("Content-Type: ").append(contentType).append("\r\n");
            if (contentLength >= 0) resp.append("Content-Length: ").append(contentLength).append("\r\n");
            if (contentRange != null) resp.append("Content-Range: ").append(contentRange).append("\r\n");
            resp.append("Accept-Ranges: ").append(acceptRanges != null ? acceptRanges : "bytes").append("\r\n");
            resp.append("Access-Control-Allow-Origin: *\r\n");
            resp.append("Connection: close\r\n\r\n");
            out.write(resp.toString().getBytes(StandardCharsets.ISO_8859_1));

            if ("GET".equals(method) && in != null) {
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) > 0) {
                    lastProxyTrafficAt = System.currentTimeMillis();
                    out.write(buf, 0, n);
                }
                in.close();
            }
            out.flush();
        } catch (Exception ignored) {
        } finally {
            Thread.currentThread().setPriority(prevPriority);
            if (conn != null) conn.disconnect();
        }
    }

    private String rewriteM3u8(String content, URL baseUrl, String proxyOrigin) {
        StringBuilder sb = new StringBuilder();
        String[] lines = content.split("\r?\n");
        Pattern uriAttr = Pattern.compile("URI=\"([^\"]+)\"");
        for (String line : lines) {
            String trimmed = line.trim();
            if (trimmed.isEmpty()) {
                sb.append(line).append("\n");
                continue;
            }
            if (trimmed.startsWith("#")) {
                Matcher m = uriAttr.matcher(line);
                if (m.find()) {
                    StringBuffer buf = new StringBuffer();
                    m.reset();
                    while (m.find()) {
                        String abs = resolveUrl(baseUrl, m.group(1));
                        String proxied = proxyOrigin + "/cast?token=" + castProxyToken
                                + "&url=" + urlEncode(abs);
                        m.appendReplacement(buf, Matcher.quoteReplacement("URI=\"" + proxied + "\""));
                    }
                    m.appendTail(buf);
                    sb.append(buf).append("\n");
                } else {
                    sb.append(line).append("\n");
                }
            } else {
                String abs = resolveUrl(baseUrl, trimmed);
                sb.append(proxyOrigin).append("/cast?token=").append(castProxyToken)
                  .append("&url=").append(urlEncode(abs)).append("\n");
            }
        }
        return sb.toString();
    }

    private String resolveUrl(URL base, String ref) {
        try { return new URL(base, ref).toString(); }
        catch (Exception e) { return ref; }
    }

    private String urlEncode(String v) {
        try { return URLEncoder.encode(v, "UTF-8"); }
        catch (Exception e) { return v; }
    }

    private String queryParam(String path, String key) {
        int q = path.indexOf('?');
        if (q < 0) return null;
        String query = path.substring(q + 1);
        for (String pair : query.split("&")) {
            int eq = pair.indexOf('=');
            if (eq > 0 && pair.substring(0, eq).equals(key)) {
                try { return URLDecoder.decode(pair.substring(eq + 1), "UTF-8"); }
                catch (Exception e) { return null; }
            }
        }
        return null;
    }

    private void sendPlainError(OutputStream out, int code, String msg) throws Exception {
        byte[] b = msg.getBytes(StandardCharsets.UTF_8);
        String header = "HTTP/1.1 " + code + " " + msg + "\r\nContent-Length: " + b.length
                + "\r\nConnection: close\r\n\r\n";
        out.write(header.getBytes(StandardCharsets.ISO_8859_1));
        out.write(b);
        out.flush();
    }

    private void startCastKeepAlive(String title, boolean proxyMode) {
        // 必须先启动前台服务：投屏瞬间 app 仍在前台，startForegroundService 不会被
        // Android 12+ / 鸿蒙 7.0 的后台启动限制拦截。
        // 针对华为鸿蒙 7.0（及卓易通容器）的后台冻结机制，无论直连还是中转模式，
        // 投屏期间均挂载完整的媒体播放前台服务与保活锁，防止切后台或息屏后被冻结卡住。
        try {
            final Intent intent = new Intent(this, CastKeepAliveService.class);
            intent.setAction(CastKeepAliveService.ACTION_START);
            intent.putExtra("title", title == null ? "影小集" : title);
            intent.putExtra("proxy_mode", proxyMode);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(intent);
            } else {
                startService(intent);
            }
        } catch (Exception e) {
            Log.e(TAG, "启动投屏保活服务失败: " + e.getMessage(), e);
            // 从 JS 桥后台线程拉起前台服务在部分机型上会被后台启动限制拦截，
            // 切回主线程再补一次，避免保活服务根本没起来。
            runOnUiThread(() -> {
                try {
                    final Intent retry = new Intent(this, CastKeepAliveService.class);
                    retry.setAction(CastKeepAliveService.ACTION_START);
                    retry.putExtra("title", title == null ? "影小集" : title);
                    retry.putExtra("proxy_mode", proxyMode);
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        startForegroundService(retry);
                    } else {
                        startService(retry);
                    }
                } catch (Exception e2) {
                    Log.e(TAG, "主线程重试启动保活服务仍失败: " + e2.getMessage(), e2);
                }
            });
        }
        // 非华为设备直连模式不弹窗打扰；华为/鸿蒙或本地中转模式需确保通知与电池白名单已放行
        if (!proxyMode && !isHuaweiOrHonor()) return;
        // LibreCastBridge 在后台线程回调，权限与电池白名单弹窗必须切回主线程，且错开 600ms 避免弹窗互抢焦点
        runOnUiThread(() -> {
            boolean requestedNotify = false;
            try {
                if (Build.VERSION.SDK_INT >= 33) {
                    if (checkSelfPermission("android.permission.POST_NOTIFICATIONS")
                            != PackageManager.PERMISSION_GRANTED) {
                        requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 1001);
                        requestedNotify = true;
                    }
                }
            } catch (Exception e) {
                Log.w(TAG, "申请通知权限失败: " + e.getMessage());
            }
            boolean askedBattery = false;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !batteryOptRequested) {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                if (pm != null && !pm.isIgnoringBatteryOptimizations(getPackageName())) {
                    askedBattery = true;
                    Runnable askBattery = () -> {
                        try {
                            batteryOptRequested = true;
                            Intent opt = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                            opt.setData(Uri.parse("package:" + getPackageName()));
                            startActivity(opt);
                        } catch (Exception e) {
                            Log.w(TAG, "申请电池优化白名单失败: " + e.getMessage());
                        }
                    };
                    if (requestedNotify) {
                        new Handler(Looper.getMainLooper()).postDelayed(askBattery, 600);
                    } else {
                        askBattery.run();
                    }
                }
            }
            if (isHuaweiOrHonor() && !getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY_HUAWEI_GUIDED, false)) {
                int delay = (requestedNotify || askedBattery) ? 900 : 100;
                new Handler(Looper.getMainLooper()).postDelayed(this::showHuaweiStartupGuide, delay);
            }
        });
    }

    private boolean isHuaweiOrHonor() {
        String m = Build.MANUFACTURER == null ? "" : Build.MANUFACTURER.toLowerCase();
        String b = Build.BRAND == null ? "" : Build.BRAND.toLowerCase();
        return m.contains("huawei") || m.contains("honor") || b.contains("huawei") || b.contains("honor");
    }

    private void showHuaweiStartupGuide() {
        if (isFinishing()) return;
        SharedPreferences sp = getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        if (sp.getBoolean(KEY_HUAWEI_GUIDED, false)) return;
        new AlertDialog.Builder(this)
                .setTitle("保持后台投屏不断流")
                .setMessage("检测到华为/鸿蒙系统，为防止切后台或息屏后投屏卡住，建议：\n1. 从屏幕底部上滑进入多任务，下滑「影小集」（及卓易通）卡片加锁；\n2. 在「设置 → 电池」关闭省电模式，并确保应用详情中的通知权限已开启。")
                .setPositiveButton("去设置", (d, w) -> {
                    sp.edit().putBoolean(KEY_HUAWEI_GUIDED, true).apply();
                    openHuaweiStartupManager();
                })
                .setNegativeButton("不再提示", (d, w) -> sp.edit().putBoolean(KEY_HUAWEI_GUIDED, true).apply())
                .show();
    }

    private void requestBatteryOptimizationWhitelist() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
            Toast.makeText(this, "当前系统无需设置电池优化", Toast.LENGTH_SHORT).show();
            return;
        }
        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (pm != null && pm.isIgnoringBatteryOptimizations(getPackageName())) {
            Toast.makeText(this, "已加入电池优化白名单", Toast.LENGTH_SHORT).show();
            return;
        }
        try {
            batteryOptRequested = true;
            Intent opt = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
            opt.setData(Uri.parse("package:" + getPackageName()));
            startActivity(opt);
        } catch (Exception e) {
            try {
                Intent fallback = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                startActivity(fallback);
            } catch (Exception ignored) { }
        }
    }

    private void openHuaweiStartupManager() {
        // 鸿蒙系统已取消 EMUI 的“应用启动管理”，统一直接跳到本应用的「应用详情」页（可在「电池 / 耗电」中开启允许后台运行）
        try {
            Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            intent.setData(Uri.parse("package:" + getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
            return;
        } catch (Exception ignored) { }
        try {
            Intent fallback = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
            fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(fallback);
        } catch (Exception ignored) { }
    }

    private void requestOverlayPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(this)) {
            Toast.makeText(this, "悬浮窗权限已开启", Toast.LENGTH_SHORT).show();
            return;
        }
        try {
            Intent intent = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:" + getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
        } catch (Exception e) {
            try {
                Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                fallback.setData(Uri.parse("package:" + getPackageName()));
                startActivity(fallback);
            } catch (Exception ignored) { }
        }
    }

    private void stopCastKeepAlive() {
        try {
            Intent intent = new Intent(this, CastKeepAliveService.class);
            intent.setAction(CastKeepAliveService.ACTION_STOP);
            startService(intent);
        } catch (Exception e) {
            Log.w(TAG, "停止投屏保活服务失败: " + e.getMessage());
        }
    }

    private static synchronized void closeCastProxy() {
        try {
            if (castProxyServer != null) {
                castProxyServer.close();
                castProxyServer = null;
            }
        } catch (Exception ignored) { }
    }

    /**
     * 华为鸿蒙 7.0 增强版后台不断流保活服务：
     * - 始终使用 mediaPlayback | dataSync 双类型前台服务 + MediaSession（Notification.MediaStyle）；
     * - 持有 WakeLock + WifiLock + 1x1 透明悬浮窗（授权后）+ 不可闻低频音频流（CONTENT_TYPE_MUSIC，避开系统零能量冻结）；
     * - 通话/微信语音时自动暂停音频流让路，20s 心跳维持锁并自动检测电视停止状态以释放资源。
     */
    public static class CastKeepAliveService extends Service {
        static final String ACTION_START = "com.libretv.CAST_START";
        static final String ACTION_STOP = "com.libretv.CAST_STOP";
        private static final String CHANNEL_ID = "libretv_cast";
        private static final int NOTIFY_ID = 1001;
        private static volatile boolean running = false;

        static boolean isRunning() {
            return running;
        }

        private PowerManager.WakeLock wakeLock;
        private WifiManager.WifiLock wifiLock;
        private MediaSession mediaSession;
        private AudioTrack silentAudioTrack;
        private Thread silentAudioThread;
        private volatile boolean keepSilentAudio = false;
        private volatile boolean proxyMode = false;
        private View overlayKeepAliveView;
        private WindowManager overlayWindowManager;
        private final Handler heartbeatHandler = new Handler(Looper.getMainLooper());
        private String currentTitle = "正在投屏";
        private int heartbeatTick = 0;
        private int stoppedStateCount = 0;
        private final Runnable heartbeatTask = new Runnable() {
            @Override
            public void run() {
                if (!running) return;
                heartbeatTick++;
                acquireLocks();
                // 通话/微信语音期间不刷新 MediaSession，避免干扰通话音频路由
                AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
                boolean inCall = am != null && am.getMode() != AudioManager.MODE_NORMAL;
                if (!inCall) {
                    updateMediaSessionState(PlaybackState.STATE_PLAYING);
                }
                // 代理模式超过 10 分钟无流量，或直连模式每隔 60s（第 3 次心跳）检测电视是否已停止；若电视已关机/停止则自动释放保活锁
                long idleMs = System.currentTimeMillis() - lastProxyTrafficAt;
                boolean shouldCheckTv = proxyMode
                        ? (lastProxyTrafficAt > 0 && idleMs > 10 * 60 * 1000L)
                        : (heartbeatTick % 3 == 0);
                if (shouldCheckTv) {
                    final Device d = activeCastDevice;
                    if (d != null) {
                        castProxyExecutor.submit(() -> {
                            try {
                                String state = queryTransportState(d);
                                boolean stopped = "STOPPED".equalsIgnoreCase(state)
                                        || "NO_MEDIA_PRESENT".equalsIgnoreCase(state);
                                // 单次返回 STOPPED 可能只是切分片/起播瞬间的瞬态，连续两次才认定电视真的停了，
                                // 避免一次误判就把保活锁、中转和前台服务全部释放导致后台卡死。
                                if (stopped) {
                                    stoppedStateCount++;
                                    if (stoppedStateCount >= 2) {
                                        heartbeatHandler.post(() -> stopAllAndSelf(false));
                                    }
                                } else {
                                    stoppedStateCount = 0;
                                }
                            } catch (Exception ignored) { }
                        });
                    }
                }
                heartbeatHandler.postDelayed(this, 20000);
            }
        };

        private static String queryTransportState(Device d) throws Exception {
            String envelope = "<?xml version=\"1.0\" encoding=\"utf-8\"?>"
                    + "<s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\" "
                    + "s:encodingStyle=\"http://schemas.xmlsoap.org/soap/encoding/\">"
                    + "<s:Body><u:GetTransportInfo xmlns:u=\"" + d.serviceType + "\"><InstanceID>0</InstanceID></u:GetTransportInfo></s:Body></s:Envelope>";
            HttpURLConnection conn = (HttpURLConnection) new URL(d.controlUrl).openConnection();
            conn.setRequestMethod("POST");
            conn.setRequestProperty("Content-Type", "text/xml; charset=\"utf-8\"");
            conn.setRequestProperty("SOAPACTION", "\"" + d.serviceType + "#GetTransportInfo\"");
            conn.setDoOutput(true);
            conn.setConnectTimeout(3000);
            conn.setReadTimeout(3000);
            OutputStream os = conn.getOutputStream();
            os.write(envelope.getBytes(StandardCharsets.UTF_8));
            os.flush();
            os.close();
            String resp = readAllStatic(conn.getInputStream());
            conn.disconnect();
            return xmlTagStatic(resp, "CurrentTransportState");
        }

        @Override
        public IBinder onBind(Intent intent) {
            return null;
        }

        @Override
        public void onTaskRemoved(Intent rootIntent) {
            // 划掉 App 任务卡片时不停止前台保活服务，保持正在投屏的影片继续播放
        }

        @Override
        public int onStartCommand(Intent intent, int flags, int startId) {
            if (intent == null) {
                // 系统内存回收后 START_STICKY 重启时，若已无活跃投屏则立刻退出，避免僵尸服务耗电
                if (activeCastDevice == null && !activeCastUsingProxy) {
                    stopSelf();
                    return START_NOT_STICKY;
                }
            }
            if (intent != null && ACTION_STOP.equals(intent.getAction())) {
                boolean fromNotif = intent.getBooleanExtra("from_notification", false);
                stopAllAndSelf(fromNotif);
                return START_NOT_STICKY;
            }
            String title = intent != null ? intent.getStringExtra("title") : null;
            if (title == null || title.isEmpty()) title = currentTitle;
            currentTitle = title;
            proxyMode = intent != null ? intent.getBooleanExtra("proxy_mode", activeCastUsingProxy) : activeCastUsingProxy;
            running = true;
            heartbeatTick = 0;
            stoppedStateCount = 0;
            ensureChannel();
            ensureMediaSession(title);

            Intent stopIntent = new Intent(this, CastKeepAliveService.class);
            stopIntent.setAction(ACTION_STOP);
            stopIntent.putExtra("from_notification", true);
            int piFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                    ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                    : PendingIntent.FLAG_UPDATE_CURRENT;
            PendingIntent stopPending = PendingIntent.getService(this, 0, stopIntent, piFlags);

            Intent openIntent = getPackageManager().getLaunchIntentForPackage(getPackageName());
            PendingIntent openPending = openIntent != null
                    ? PendingIntent.getActivity(this, 1, openIntent, piFlags)
                    : null;

            Notification.Builder nb = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    ? new Notification.Builder(this, CHANNEL_ID)
                    : new Notification.Builder(this);
            nb.setContentTitle(proxyMode ? "影小集 后台中转投屏中" : "影小集 投屏保活中")
                    .setContentText(proxyMode ? title : (title + " · 后台防冻结运行中"))
                    .setSmallIcon(android.R.drawable.stat_sys_upload_done)
                    .setCategory(Notification.CATEGORY_TRANSPORT)
                    .setVisibility(Notification.VISIBILITY_PUBLIC)
                    .setOngoing(true);
            if (openPending != null) {
                nb.setContentIntent(openPending);
            }
            if (mediaSession != null) {
                nb.setStyle(new Notification.MediaStyle().setMediaSession(mediaSession.getSessionToken()));
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                nb.addAction(new Notification.Action.Builder(
                        null, "停止投屏", stopPending).build());
            } else {
                nb.addAction(android.R.drawable.ic_media_pause, "停止投屏", stopPending);
            }
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    int fgsType = ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                            | ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC;
                    startForeground(NOTIFY_ID, nb.build(), fgsType);
                } else {
                    startForeground(NOTIFY_ID, nb.build());
                }
            } catch (Exception e) {
                Log.e(TAG, "startForeground 失败，降级重试: " + e.getMessage(), e);
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        startForeground(NOTIFY_ID, nb.build(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
                    } else {
                        startForeground(NOTIFY_ID, nb.build());
                    }
                } catch (Exception e2) {
                    try {
                        startForeground(NOTIFY_ID, nb.build());
                    } catch (Exception e3) {
                        Log.e(TAG, "startForeground 降级仍失败: " + e3.getMessage(), e3);
                    }
                }
            }
            acquireLocks();
            startSilentAudio();
            attachPixelOverlay();
            heartbeatHandler.removeCallbacks(heartbeatTask);
            heartbeatHandler.postDelayed(heartbeatTask, 20000);
            return START_STICKY;
        }

        private void stopAllAndSelf(boolean sendTvStop) {
            running = false;
            proxyMode = false;
            activeCastUsingProxy = false;
            stoppedStateCount = 0;
            heartbeatHandler.removeCallbacks(heartbeatTask);
            if (sendTvStop) {
                final Device d = activeCastDevice;
                activeCastDevice = null;
                if (d != null) {
                    castProxyExecutor.submit(() -> {
                        try {
                            soapStatic(d, "Stop",
                                    "<u:Stop xmlns:u=\"" + d.serviceType + "\"><InstanceID>0</InstanceID></u:Stop>");
                        } catch (Exception ignored) { }
                    });
                }
            }
            detachPixelOverlay();
            stopSilentAudio();
            releaseMediaSession();
            releaseLocks();
            closeCastProxy();
            stopForeground(true);
            stopSelf();
        }

        /** 已授权悬浮窗权限时挂载 1x1 像素不可触控透明窗口，使华为/鸿蒙系统将其视为可见前台窗口进程从而免于墓碑冻结 */
        private void attachPixelOverlay() {
            if (overlayKeepAliveView != null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) return;
            try {
                overlayWindowManager = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
                if (overlayWindowManager == null) return;
                View v = new View(this);
                v.setBackgroundColor(Color.TRANSPARENT);
                int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                        ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                        : WindowManager.LayoutParams.TYPE_PHONE;
                WindowManager.LayoutParams lp = new WindowManager.LayoutParams(
                        1, 1, type,
                        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                                | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
                                | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
                        PixelFormat.TRANSLUCENT);
                lp.gravity = Gravity.TOP | Gravity.START;
                lp.x = 0;
                lp.y = 0;
                overlayWindowManager.addView(v, lp);
                overlayKeepAliveView = v;
            } catch (Throwable t) {
                Log.w(TAG, "挂载 1x1 悬浮保活窗失败: " + t.getMessage());
                overlayKeepAliveView = null;
            }
        }

        private void detachPixelOverlay() {
            if (overlayKeepAliveView != null && overlayWindowManager != null) {
                try { overlayWindowManager.removeView(overlayKeepAliveView); } catch (Throwable ignored) { }
            }
            overlayKeepAliveView = null;
        }

        /** 针对鸿蒙 7.0 音频能量检测优化的微幅不可闻 AudioTrack 保活：使用 CONTENT_TYPE_MUSIC + 非零低频正弦波，通话/语音自动让路 */
        @SuppressWarnings("deprecation")
        private synchronized void startSilentAudio() {
            if (keepSilentAudio && silentAudioThread != null && silentAudioThread.isAlive()) return;
            try {
                int sampleRate = 8000;
                int minBuf = AudioTrack.getMinBufferSize(
                        sampleRate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT);
                if (minBuf <= 0) minBuf = 1024;
                final int bufSize = Math.max(minBuf, 1600);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    silentAudioTrack = new AudioTrack(
                            new AudioAttributes.Builder()
                                    .setUsage(AudioAttributes.USAGE_MEDIA)
                                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                                    .build(),
                            new AudioFormat.Builder()
                                    .setSampleRate(sampleRate)
                                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                                    .build(),
                            bufSize,
                            AudioTrack.MODE_STREAM,
                            AudioManager.AUDIO_SESSION_ID_GENERATE);
                    silentAudioTrack.setVolume(0.003f);
                } else {
                    silentAudioTrack = new AudioTrack(
                            AudioManager.STREAM_MUSIC, sampleRate,
                            AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT,
                            bufSize, AudioTrack.MODE_STREAM);
                    silentAudioTrack.setStereoVolume(0.003f, 0.003f);
                }
                silentAudioTrack.play();
                keepSilentAudio = true;
                final AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
                silentAudioThread = new Thread(() -> {
                    int samples = bufSize / 2;
                    short[] pcm = new short[samples];
                    for (int i = 0; i < pcm.length; i++) {
                        // 50Hz 微幅正弦波（约 -78dB），手机扬声器完全不可闻，同时避免鸿蒙 AudioMixer 截断为 0 触发静音冻结
                        double val = Math.sin(2.0 * Math.PI * 50.0 * i / sampleRate) * 4.0;
                        short s = (short) Math.round(val);
                        if (s == 0) s = (short) ((i & 1) == 0 ? 2 : -2);
                        pcm[i] = s;
                    }
                    boolean pausedForCall = false;
                    while (keepSilentAudio && silentAudioTrack != null) {
                        try {
                            boolean inCall = am != null && am.getMode() != AudioManager.MODE_NORMAL;
                            if (inCall) {
                                if (!pausedForCall) {
                                    try { silentAudioTrack.pause(); } catch (Throwable ignored) { }
                                    pausedForCall = true;
                                }
                                Thread.sleep(500);
                                continue;
                            } else if (pausedForCall) {
                                try { silentAudioTrack.play(); } catch (Throwable ignored) { }
                                pausedForCall = false;
                            }
                            int written = silentAudioTrack.write(pcm, 0, pcm.length);
                            if (written < 0) break;
                        } catch (Throwable t) {
                            break;
                        }
                    }
                }, "libretv-silent-keepalive");
                silentAudioThread.setPriority(Thread.MAX_PRIORITY);
                silentAudioThread.setDaemon(true);
                silentAudioThread.start();
            } catch (Throwable t) {
                Log.w(TAG, "启动静音保活失败: " + t.getMessage());
                stopSilentAudio();
            }
        }

        private synchronized void stopSilentAudio() {
            keepSilentAudio = false;
            if (silentAudioThread != null) {
                silentAudioThread.interrupt();
                silentAudioThread = null;
            }
            if (silentAudioTrack != null) {
                try { silentAudioTrack.pause(); } catch (Throwable ignored) { }
                try { silentAudioTrack.flush(); } catch (Throwable ignored) { }
                try { silentAudioTrack.release(); } catch (Throwable ignored) { }
                silentAudioTrack = null;
            }
        }

        private void updateMediaSessionState(int state) {
            try {
                if (mediaSession != null) {
                    mediaSession.setPlaybackState(new PlaybackState.Builder()
                            .setActions(PlaybackState.ACTION_STOP | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY)
                            .setState(state, PlaybackState.PLAYBACK_POSITION_UNKNOWN, state == PlaybackState.STATE_PLAYING ? 1.0f : 0f)
                            .build());
                }
            } catch (Exception ignored) { }
        }

        private void ensureMediaSession(String title) {
            try {
                if (mediaSession == null) {
                    mediaSession = new MediaSession(this, "YingXiaoJi-Cast");
                    mediaSession.setCallback(new MediaSession.Callback() {
                        @Override
                        public void onPlay() {
                            final Device d = activeCastDevice;
                            if (d != null) {
                                castProxyExecutor.submit(() -> {
                                    try {
                                        soapStatic(d, "Play",
                                                "<u:Play xmlns:u=\"" + d.serviceType + "\"><InstanceID>0</InstanceID><Speed>1</Speed></u:Play>");
                                    } catch (Exception ignored) { }
                                });
                            }
                            updateMediaSessionState(PlaybackState.STATE_PLAYING);
                        }

                        @Override
                        public void onPause() {
                            final Device d = activeCastDevice;
                            if (d != null) {
                                castProxyExecutor.submit(() -> {
                                    try {
                                        soapStatic(d, "Pause",
                                                "<u:Pause xmlns:u=\"" + d.serviceType + "\"><InstanceID>0</InstanceID></u:Pause>");
                                    } catch (Exception ignored) { }
                                });
                            }
                            updateMediaSessionState(PlaybackState.STATE_PAUSED);
                        }

                        @Override
                        public void onStop() {
                            stopAllAndSelf(true);
                        }
                    });
                }
                mediaSession.setMetadata(new MediaMetadata.Builder()
                        .putString(MediaMetadata.METADATA_KEY_TITLE, title)
                        .putString(MediaMetadata.METADATA_KEY_ARTIST, "影小集 投屏中")
                        .build());
                updateMediaSessionState(PlaybackState.STATE_PLAYING);
                mediaSession.setActive(true);
            } catch (Exception e) {
                Log.w(TAG, "初始化 MediaSession 失败: " + e.getMessage());
            }
        }

        private void releaseMediaSession() {
            try {
                if (mediaSession != null) {
                    mediaSession.setActive(false);
                    mediaSession.release();
                    mediaSession = null;
                }
            } catch (Exception ignored) { }
        }

        private void ensureChannel() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null && nm.getNotificationChannel(CHANNEL_ID) == null) {
                    NotificationChannel ch = new NotificationChannel(
                            CHANNEL_ID, "投屏后台保活", NotificationManager.IMPORTANCE_LOW);
                    nm.createNotificationChannel(ch);
                }
            }
        }

        private void acquireLocks() {
            try {
                if (wakeLock == null) {
                    PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                    if (pm != null) {
                        wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "LibreTV:CastWakeLock");
                        wakeLock.setReferenceCounted(false);
                    }
                }
                if (wakeLock != null && !wakeLock.isHeld()) wakeLock.acquire();
            } catch (Exception ignored) { }
            try {
                if (wifiLock == null) {
                    WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                    if (wm != null) {
                        int mode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                                ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                                : WifiManager.WIFI_MODE_FULL_HIGH_PERF;
                        wifiLock = wm.createWifiLock(mode, "LibreTV:CastWifiLock");
                        wifiLock.setReferenceCounted(false);
                    }
                }
                if (wifiLock != null && !wifiLock.isHeld()) wifiLock.acquire();
            } catch (Exception ignored) { }
        }

        private void releaseLocks() {
            try { if (wakeLock != null && wakeLock.isHeld()) wakeLock.release(); } catch (Exception ignored) { }
            try { if (wifiLock != null && wifiLock.isHeld()) wifiLock.release(); } catch (Exception ignored) { }
        }

        @Override
        public void onDestroy() {
            running = false;
            proxyMode = false;
            activeCastUsingProxy = false;
            heartbeatHandler.removeCallbacks(heartbeatTask);
            detachPixelOverlay();
            stopSilentAudio();
            releaseMediaSession();
            releaseLocks();
            closeCastProxy();
            super.onDestroy();
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        // 投屏中转与控制已全部下沉至原生 Java 服务，不强行唤醒 WebView 后台定时器，降低切后台耗电与鸿蒙查杀风险
    }

    @Override
    protected void onDestroy() {
        try {
            unregisterReceiver(npActionReceiver);
        } catch (Throwable ignored) { }
        try {
            if (npSession != null) {
                npSession.setActive(false);
                npSession.release();
                npSession = null;
            }
        } catch (Throwable ignored) { }
        if (web != null) {
            try {
                if (root != null) root.removeView(web);
                web.stopLoading();
                web.destroy();
            } catch (Throwable ignored) { }
            web = null;
        }
        super.onDestroy();
        // 不在此处停止 CastKeepAliveService 或关闭投屏中转代理，确保划掉 App 后电视仍可继续播放
    }
}
