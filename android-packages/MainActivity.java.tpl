package __PKG__;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.wifi.WifiManager;
import android.os.Bundle;
import android.text.InputType;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.MulticastSocket;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** LibreTV WebView 壳：内置密码自动登录 + 本机 DLNA 发现/控制（JS Bridge） */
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
    private final Map<String, Device> castDevices = new HashMap<>();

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
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        web = new WebView(this);
        web.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        root.addView(web);
        web.addJavascriptInterface(new LibreCastBridge(), "LibreCast");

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
                socket.setSoTimeout(600);
                InetAddress group = InetAddress.getByName("239.255.255.250");
                String msearch = "M-SEARCH * HTTP/1.1\r\n"
                        + "HOST: 239.255.255.250:1900\r\n"
                        + "MAN: \"ssdp:discover\"\r\n"
                        + "MX: 1\r\n"
                        + "ST: urn:schemas-upnp-org:device:MediaRenderer:1\r\n\r\n";
                byte[] request = msearch.getBytes(StandardCharsets.UTF_8);
                for (int i = 0; i < 2; i++) {
                    socket.send(new DatagramPacket(request, request.length, group, 1900));
                    Thread.sleep(250);
                }
                Set<String> locations = new HashSet<>();
                byte[] buf = new byte[8192];
                long deadline = System.currentTimeMillis() + 2600;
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

                JSONArray array = new JSONArray();
                for (String location : locations) {
                    Device d = describe(location);
                    if (d != null) {
                        castDevices.put(d.id, d);
                        array.put(d.toJson());
                    }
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
            conn.setConnectTimeout(2000);
            conn.setReadTimeout(2000);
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
                String escapedUrl = escapeXml(url);
                String lower = url.toLowerCase();
                String guess = "video/mp4";
                if (lower.contains(".m3u8")) guess = "application/vnd.apple.mpegurl";
                else if (lower.contains(".flv")) guess = "video/x-flv";
                else if (lower.contains(".webm")) guess = "video/webm";
                else if (lower.contains(".mpd")) guess = "application/dash+xml";

                // 部分电视只接受特定 protocolInfo；按标准 MIME 依次尝试，不模拟任何商业客户端
                String[] candidates = {guess, "video/mp4", "application/octet-stream", "*/*"};
                Exception lastError = null;
                boolean setOk = false;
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
                        lastError = e;
                    }
                }
                if (!setOk) throw lastError != null ? lastError : new Exception("设备拒绝 SetAVTransportURI");
                soap(d, "Play", "<u:Play xmlns:u=\"" + ns + "\"><InstanceID>0</InstanceID>"
                        + "<Speed>1</Speed></u:Play>");
                if (position > 1) {
                    try {
                        soap(d, "Seek", "<u:Seek xmlns:u=\"" + ns + "\"><InstanceID>0</InstanceID>"
                                + "<Unit>REL_TIME</Unit><Target>" + clock(position) + "</Target></u:Seek>");
                    } catch (Exception ignored) {
                        // 部分电视在起播初期拒绝 Seek（402/701），忽略以免中断投屏
                    }
                }
            } else if ("pause".equals(action)) {
                soap(d, "Pause", "<u:Pause xmlns:u=\"" + ns + "\"><InstanceID>0</InstanceID></u:Pause>");
            } else {
                soap(d, "Stop", "<u:Stop xmlns:u=\"" + ns + "\"><InstanceID>0</InstanceID></u:Stop>");
            }
            return okJson();
        } catch (Exception e) {
            return errorJson(e.getMessage());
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
        String envelope = "<?xml version=\"1.0\" encoding=\"utf-8\"?>"
                + "<s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\" "
                + "s:encodingStyle=\"http://schemas.xmlsoap.org/soap/encoding/\">"
                + "<s:Body>" + body + "</s:Body></s:Envelope>";
        HttpURLConnection conn = (HttpURLConnection) new URL(d.controlUrl).openConnection();
        conn.setRequestMethod("POST");
        // 标准 DLNA/UPnP 控制头：部分电视对这些头有强校验，缺失会返回 412/500
        conn.setRequestProperty("Content-Type", "text/xml; charset=\"utf-8\"");
        conn.setRequestProperty("SOAPACTION", "\"" + d.serviceType + "#" + action + "\"");
        conn.setRequestProperty("User-Agent", "LibreTV/1.0 DLNA/1.0 UPnP/1.0");
        conn.setRequestProperty("X-AV-Client-Info",
                "av=5.0; cn=\"Home Multimedia Controller\"; mn=\"LibreTV\"; mv=\"1.0\";");
        conn.setRequestProperty("getcontentFeatures.dlna.org", "1");
        conn.setRequestProperty("transferMode.dlna.org", "Streaming");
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
            response = readAll(conn.getInputStream());
        } catch (Exception ignored) {
            try { response = readAll(conn.getErrorStream()); } catch (Exception ignored2) { }
        }
        conn.disconnect();
        if (code >= 400 || response.contains("<s:Fault") || response.contains("<UPnPError")) {
            String detail = xmlTag(response, "errorDescription");
            String errorCode = xmlTag(response, "errorCode");
            if (detail.isEmpty()) detail = xmlTag(response, "faultstring");
            throw new Exception("设备拒绝 " + action + " (HTTP " + code
                    + (errorCode.isEmpty() ? "" : ", code=" + errorCode)
                    + (detail.isEmpty() ? "" : ", " + detail) + ")");
        }
    }

    private String readAll(InputStream in) throws Exception {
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
}
