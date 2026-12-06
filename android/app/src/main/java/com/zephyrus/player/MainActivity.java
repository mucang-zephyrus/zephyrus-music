package com.zephyrus.player;

import android.content.ClipboardManager;
import android.content.ClipData;
import android.content.ContentResolver;

import androidx.annotation.Nullable;
import android.content.Intent;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.WindowManager;
import android.graphics.Color;
import android.webkit.WebView;
import android.util.Log;
import org.json.JSONObject;

import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import androidx.activity.OnBackPressedCallback;
import androidx.activity.BackEventCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private NativeBridge nativeBridge;
    private static MainActivity instance;
    public static final int REQUEST_PICK_AUDIO_FOLDER = 10001;
    private static final int REQUEST_SAVE_CONFIG_BACKUP = 10002;
    private String pendingConfigBackup;

    void saveConfigBackup(String name, String encryptedContent) {
        runOnUiThread(() -> {
            if (pendingConfigBackup != null) return;
            pendingConfigBackup = encryptedContent;
            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("application/json");
            intent.putExtra(Intent.EXTRA_TITLE, name);
            try {
                startActivityForResult(intent, REQUEST_SAVE_CONFIG_BACKUP);
            } catch (RuntimeException error) {
                pendingConfigBackup = null;
                notifyConfigBackupSaved("error");
            }
        });
    }

    private void notifyConfigBackupSaved(String status) {
        evaluateJavascript("window.__configBackupSaved && window.__configBackupSaved("
                + JSONObject.quote(status) + ");");
    }

    private void finishConfigBackupSave(Uri uri) {
        String content = pendingConfigBackup;
        pendingConfigBackup = null;
        if (uri == null || content == null) {
            notifyConfigBackupSaved("cancelled");
            return;
        }
        new Thread(() -> {
            try (java.io.OutputStream stream = getContentResolver().openOutputStream(uri, "wt")) {
                if (stream == null) throw new java.io.IOException("File unavailable");
                stream.write(content.getBytes(java.nio.charset.StandardCharsets.UTF_8));
            } catch (Exception error) {
                runOnUiThread(() -> notifyConfigBackupSaved("error"));
                return;
            }
            runOnUiThread(() -> notifyConfigBackupSaved("saved"));
        }, "ConfigBackupWriter").start();
    }
    // 记录上次处理的剪贴板内容，避免重复处理
    private String lastClipboardContent = "";
    private ClipboardManager shareClipboard;
    private String pendingShareUrl;
    private final ClipboardManager.OnPrimaryClipChangedListener shareClipboardListener =
            () -> getWindow().getDecorView().postDelayed(this::checkClipboardForDeepLink, 150);
    // 标记是否已通过 deep link intent 处理过（避免与剪贴板重复）
    private boolean deepLinkHandled = false;
    private String pendingExternalAudioPath;
    private boolean backEvaluationPending = false;
    private String pendingSpotifyCallback;
    private String lastSpotifyCallback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // 切换到非启动主题，避免 Theme.SplashScreen 的 windowBackground（启动 drawable）
        // 在运行期间一直显示为白底，遮盖 CSS 延伸内容
        setTheme(R.style.AppTheme_NoActionBar);

        // 显式设置窗口背景，覆盖 Theme.SplashScreen 的白色 windowBackground
        // setTheme() 在 super.onCreate() 之后调用，不会自动更新已应用的 windowBackground
        getWindow().setBackgroundDrawableResource(R.color.windowBackground);

        // 内容延伸到状态栏和导航栏下方
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);

        // 状态栏和导航栏背景透明
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);

        // 允许内容延伸到挖孔屏区域
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }

        // 根据当前方向应用对应的系统栏模式
        applySystemBarsMode();

        instance = this;

        // 注册原生桥接接口供 WebView 调用
        nativeBridge = new NativeBridge(this);
        WebView webView = bridge.getWebView();
        if (webView != null) {
            // WebView 背景设为透明，让 CSS 背景透过状态栏区域可见
            webView.setBackgroundColor(Color.TRANSPARENT);

            webView.addJavascriptInterface(nativeBridge, "AndroidNative");
            // 初始状态栏外观：浅色背景 → 深色图标
            setStatusBarAppearance(false);
        }

        // 返回先交给 Web 层的可见子层栈；只有无人消费时才后退路由或退出应用。
        // OnBackPressedDispatcher 会接收系统返回键和全面屏返回手势，并为后续
        // OnBackInvoked 的预见性返回进度接入保留统一提交入口。
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackStarted(BackEventCompat backEvent) {
                evaluateJavascript(
                        "window.__handleAndroidBackStart && window.__handleAndroidBackStart()");
            }

            @Override
            public void handleOnBackProgressed(BackEventCompat backEvent) {
                dispatchBackProgressToWeb(backEvent.getProgress());
            }

            @Override
            public void handleOnBackCancelled() {
                evaluateJavascript(
                        "window.__handleAndroidBackCancel && window.__handleAndroidBackCancel()");
            }

            @Override
            public void handleOnBackPressed() {
                dispatchBackToWeb();
            }
        });

        // 启动音乐播放前台服务（确保后台播放不被杀死）
        startMusicPlaybackService();

        // 处理通过 deep link 启动时的初始 Intent
        if (handleExternalAudioIntent(getIntent())) return;
        if (handleDeepLink(getIntent())) {
            deepLinkHandled = true;
        }
        // WebView 就绪后重放冷启动竞态挂起的外部音频
        if (pendingExternalAudioPath != null) {
            final String path = pendingExternalAudioPath;
            pendingExternalAudioPath = null;
            dispatchExternalAudioToWeb(path);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        // 外部音频(系统"打开方式")优先于深链判断:content:// URI 不属于深链
        if (handleExternalAudioIntent(intent)) return;
        setIntent(intent);
        if (handleDeepLink(intent)) {
            deepLinkHandled = true;
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQUEST_SAVE_CONFIG_BACKUP) {
            finishConfigBackupSave(resultCode == RESULT_OK && data != null ? data.getData() : null);
            return;
        }
        if (requestCode != REQUEST_PICK_AUDIO_FOLDER) return;
        Uri treeUri = resultCode == RESULT_OK && data != null ? data.getData() : null;
        if (treeUri != null) {
            try {
                getContentResolver().takePersistableUriPermission(treeUri,
                        Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (SecurityException e) {
                Log.w("NativeBridge", "Failed to take persistable permission", e);
                android.widget.Toast.makeText(this, "无法保留此文件夹的读取权限",
                        android.widget.Toast.LENGTH_LONG).show();
                treeUri = null;
            }
        }
        evaluateJavascript("window.__localMusicFolderPicked && window.__localMusicFolderPicked("
                + (treeUri == null ? "null" : JSONObject.quote(treeUri.toString())) + ");");
    }

    @Override
    protected void onPostResume() {
        super.onPostResume();
        if (nativeBridge != null) {
            nativeBridge.notifyOverlayPermissionState();
        }
        // 如果 deep link 已处理，跳过本次剪贴板检查
        if (deepLinkHandled) {
            deepLinkHandled = false;
            return;
        }
        // 检查剪贴板是否包含 zephyrus:// 歌曲链接
        checkClipboardForDeepLink();
    }

    private void dispatchBackToWeb() {
        if (backEvaluationPending) return;
        WebView webView = bridge.getWebView();
        if (webView == null) {
            finish();
            return;
        }
        backEvaluationPending = true;
        webView.evaluateJavascript(
                "Boolean(window.__handleAndroidBack && window.__handleAndroidBack())",
                handled -> {
                    backEvaluationPending = false;
                    if ("true".equals(handled)) return;
                    if (webView.canGoBack()) {
                        webView.goBack();
                    } else {
                        finish();
                    }
                });
    }

    private void dispatchBackProgressToWeb(float progress) {
        float clamped = Math.max(0f, Math.min(1f, progress));
        evaluateJavascript(
                "window.__handleAndroidBackProgress && window.__handleAndroidBackProgress("
                        + clamped + ")");
    }

    @Override
    public void onStart() {
        super.onStart();
        shareClipboard = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
        if (shareClipboard != null) shareClipboard.addPrimaryClipChangedListener(shareClipboardListener);
        StatusBarLyricOverlay.getInstance(this).setAppVisible(true);
    }

    @Override
    public void onStop() {
        if (shareClipboard != null) shareClipboard.removePrimaryClipChangedListener(shareClipboardListener);
        StatusBarLyricOverlay.getInstance(this).setAppVisible(false);
        super.onStop();
    }

    /**
     * 处理通过 deep link (zephyrus://song/{id}) 启动或恢复时的 Intent
     * 将 URL 传递给 WebView，由前端 JS 解析并播放对应歌曲
     * @return true 表示成功处理了 deep link
     */
    /** 判定 Intent 是否为系统"打开方式"投递的本地音频(content:// 或 file://) */
    private boolean isAudioViewIntent(Intent intent) {
        if (intent == null || intent.getAction() != Intent.ACTION_VIEW) return false;
        Uri data = intent.getData();
        if (data == null) return false;
        String scheme = data.getScheme();
        return ContentResolver.SCHEME_CONTENT.equals(scheme)
                || ContentResolver.SCHEME_FILE.equals(scheme);
    }

    /**
     * 外部音频:系统"打开方式"用 Zephyrus 打开本地音频文件。
     * 把 content:// 复制进应用缓存(规避一次性 URI 权限失效),
     * 读取元数据后交给前端入列并自动播放。
     */
    private boolean handleExternalAudioIntent(Intent intent) {
        if (!isAudioViewIntent(intent)) return false;
        Uri data = intent.getData();
        if (data == null) return false;

        // 复制到缓存目录,规避 ACTION_VIEW 授予的一次性读权限在重启后失效
        String cachePath;
        try {
            String name = data.getLastPathSegment();
            if (name == null) name = "external_audio";
            String ext = "";
            int dot = name.lastIndexOf('.');
            if (dot > 0) ext = name.substring(dot);
            cachePath = copyUriToCache(data, "external_" + System.currentTimeMillis() + ext);
        } catch (Exception e) {
            Log.e("ExternalAudio", "复制外部音频失败", e);
            return true;
        }
        if (cachePath == null) return true;

        dispatchExternalAudioToWeb(cachePath);
        return true;
    }

    /**
     * 把外部音频路径投递给前端处理器。带重试:冷启动时 Vue 可能尚未挂载
     * window.__externalAudioOpened(evaluateJavascript 返回 "null"),延迟重试直至就绪。
     */
    private void dispatchExternalAudioToWeb(String path) {
        WebView webView = bridge.getWebView();
        if (webView == null) {
            pendingExternalAudioPath = path;
            return;
        }
        final String js = "(window.__externalAudioOpened ? window.__externalAudioOpened("
                + JSONObject.quote(path) + ") : null)";
        webView.evaluateJavascript(js, result -> {
            if (result == null || "null".equals(result)) {
                new Handler(Looper.getMainLooper())
                        .postDelayed(() -> dispatchExternalAudioToWeb(path), 800);
            }
        });
    }

    @Nullable
    private String copyUriToCache(Uri uri, String fileName) {
        try {
            java.io.File dir = new java.io.File(getCacheDir(), "external_audio");
            if (!dir.exists()) dir.mkdirs();
            java.io.File out = new java.io.File(dir, fileName);
            try (java.io.InputStream in = getContentResolver().openInputStream(uri);
                 java.io.FileOutputStream outStream = new java.io.FileOutputStream(out)) {
                byte[] buffer = new byte[8192];
                int read;
                while ((read = in.read(buffer)) > 0) outStream.write(buffer, 0, read);
            }
            return out.getAbsolutePath();
        } catch (Exception e) {
            Log.e("ExternalAudio", "copyUriToCache failed", e);
            return null;
        }
    }

    private boolean handleDeepLink(Intent intent) {
        if (intent == null) return false;
        if (Intent.ACTION_SEND.equals(intent.getAction())) {
            String share = extractMusicShareUrl(intent.getStringExtra(Intent.EXTRA_TEXT));
            if (share == null) return false;
            lastClipboardContent = intent.getStringExtra(Intent.EXTRA_TEXT);
            dispatchShareUrlToWeb(share);
            return true;
        }
        Uri data = intent.getData();
        if (data == null) return false;
        String url = data.toString();
        String scheme = data.getScheme() == null ? "" : data.getScheme().toLowerCase(Locale.ROOT);

        // 三平台分享链接：解析后走统一卡片流程
        if ("https".equals(scheme) || "http".equals(scheme)) {
            String host = data.getHost() == null ? "" : data.getHost().toLowerCase(Locale.ROOT);
            if (!isMusicShareHost(host)) return false;
            lastClipboardContent = url;
            dispatchShareUrlToWeb(url);
            return true;
        }

        // 只处理 zephyrus:// scheme
        if (!url.startsWith("zephyrus://")) return false;
        Log.i("ZephyrusDeepLink", "Received deep link: " + url);

        // Spotify OAuth 回调：zephyrus://auth/callback?code=xxx
        if (url.startsWith("zephyrus://auth/callback")) {
            if (url.equals(lastSpotifyCallback)) {
                Log.i("SpotifyAuth", "Ignoring duplicate OAuth callback");
                return true;
            }
            lastSpotifyCallback = url;
            Log.i("SpotifyAuth", "Received OAuth callback: " + url);
            dispatchSpotifyCallback(url, 0);
            lastClipboardContent = url;
            return true;
        }

        dispatchShareUrlToWeb(url);
        lastClipboardContent = url;
        return true;
    }

    private boolean isMusicShareHost(String host) {
        return "music.163.com".equals(host) || "y.music.163.com".equals(host)
                || "m.music.163.com".equals(host) || "163cn.tv".equals(host)
                || "y.qq.com".equals(host) || "c.y.qq.com".equals(host)
                || "c6.y.qq.com".equals(host) || "i.y.qq.com".equals(host)
                || "i2.y.qq.com".equals(host) || "m.kugou.com".equals(host)
                || "www.kugou.com".equals(host) || "kugou.com".equals(host);
    }

    private String extractMusicShareUrl(String text) {
        if (text == null || text.length() > 65536) return null;
        Matcher matcher = Pattern.compile("(?:https?://|zephyrus://)[^\\s<>\"'`()\\[\\]{}\\u3000-\\u303f\\u4e00-\\u9fff\\uff00-\\uffef]+", Pattern.CASE_INSENSITIVE).matcher(text);
        while (matcher.find()) {
            String candidate = matcher.group().replaceAll("[).,;!\\]\\}]+$", "");
            Uri uri = Uri.parse(candidate);
            String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(Locale.ROOT);
            if ("zephyrus".equals(uri.getScheme()) &&
                    ("song".equals(host) || "playlist".equals(host) || "album".equals(host) || "listen".equals(host))) return candidate;
            if (isMusicShareHost(host)) return candidate;
        }
        return null;
    }

    /** Retry until JS acknowledges receipt; do not reopen a dismissed card on timers. */
    private void dispatchShareUrlToWeb(String url) {
        pendingShareUrl = url;
        dispatchShareUrlToWeb(url, 0);
    }

    private void dispatchShareUrlToWeb(String url, int attempt) {
        if (!url.equals(pendingShareUrl) || attempt >= 40) return;
        WebView webView = bridge.getWebView();
        if (webView == null) {
            new Handler(getMainLooper()).postDelayed(() -> dispatchShareUrlToWeb(url, attempt + 1), 250);
            return;
        }
        final String js = "Boolean(window.__handleClipboardShare && window.__handleClipboardShare("
                + JSONObject.quote(url) + "))";
        webView.evaluateJavascript(js, result -> {
            if ("true".equals(result)) {
                if (url.equals(pendingShareUrl)) pendingShareUrl = null;
            } else webView.postDelayed(() -> dispatchShareUrlToWeb(url, attempt + 1), 250);
        });
    }

    /**
     * 将 OAuth 回调可靠地投递到 WebView。冷启动时 WebView/JS 可能尚未完成，
     * 因此在 10 秒窗口内重试；JSONObject.quote 可正确处理 URL 中的参数字符。
     */
    private void dispatchSpotifyCallback(String url, int attempt) {
        pendingSpotifyCallback = url;
        WebView webView = bridge.getWebView();
        if (webView == null) {
            if (attempt < 40) {
                new android.os.Handler(getMainLooper()).postDelayed(
                        () -> dispatchSpotifyCallback(url, attempt + 1), 250);
            }
            return;
        }

        final String js = "(function(){if(typeof window.__handleSpotifyCallback==='function'){window.__handleSpotifyCallback("
                + JSONObject.quote(url) + ");return true;}return false;})();";
        webView.evaluateJavascript(js, result -> {
            // JS 已接收后停止重试，避免同一 OAuth code 被反复处理并触发状态闪烁。
            boolean accepted = "true".equalsIgnoreCase(result == null ? "" : result.replace("\"", ""));
            if (!accepted && attempt < 40) {
                webView.postDelayed(() -> dispatchSpotifyCallback(url, attempt + 1), 250);
            }
        });
    }

    /**
     * 前台检查三平台或 Zephyrus 分享，变化时交给前端识别，等待用户确认播放。
     */
    private void checkClipboardForDeepLink() {
        if (!hasWindowFocus()) return;
        try {
            ClipboardManager clipboard = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
            if (clipboard == null || !clipboard.hasPrimaryClip()) return;
            ClipData clip = clipboard.getPrimaryClip();
            if (clip == null || clip.getItemCount() == 0) return;
            CharSequence text = clip.getItemAt(0).getText();
            if (text == null) return;
            String content = text.toString().trim();
            if (content.equals(lastClipboardContent)) return;
            lastClipboardContent = content;
            String url = extractMusicShareUrl(content);
            if (url != null) dispatchShareUrlToWeb(url);
        } catch (Exception e) {
            Log.w("ZephyrusClipboard", "Failed to read clipboard", e);
        }
    }

    /**
     * 启动音乐播放前台服务
     */
    private void startMusicPlaybackService() {
        Intent serviceIntent = new Intent(this, MusicPlaybackService.class);
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
            startForegroundService(serviceIntent);
        } else {
            startService(serviceIntent);
        }
    }

    /**
     * 停止音乐播放前台服务
     */
    private void stopMusicPlaybackService() {
        Intent serviceIntent = new Intent(this, MusicPlaybackService.class);
        stopService(serviceIntent);
    }

    /**
     * 获取当前 MainActivity 实例
     */
    public static MainActivity getInstance() {
        return instance;
    }

    /**
     * 获取 Capacitor Bridge 实例（供 MusicPlaybackService 等外部类访问 WebView）
     */
    public com.getcapacitor.Bridge getBridge() {
        return this.bridge;
    }

    /**
     * 设置状态栏背景颜色（供 NativeBridge 调用）
     * @param hexColor 十六进制颜色字符串，如 "#f5f1eb"
     */
    public void setStatusBarBackgroundColor(String hexColor) {
        runOnUiThread(() -> {
            try {
                getWindow().setStatusBarColor(Color.parseColor(hexColor));
                // 同步更新导航栏颜色，避免封面/主题切换后底部出现灰色条带。
                // edge-to-edge 模式下 setDecorFitsSystemWindows(false) 仍由系统绘制 bar 背景，
                // 因此显式设置颜色比依赖 TRANSPARENT 灰色 scrim 更可靠。
                getWindow().setNavigationBarColor(Color.parseColor(hexColor));
            } catch (Exception e) {
                // ignore invalid color
            }
        });
    }

    @Override
    public void onDestroy() {
        if (nativeBridge != null) {
            nativeBridge.detachAudioEngine();
        }
        try {
            StatusBarLyricOverlay.getInstance(this).destroy();
        } catch (Exception e) {
            // ignore
        }
        instance = null;
        super.onDestroy();
    }

    /**
     * 设置状态栏图标外观（沉浸式状态栏）
     * @param isDark true=深色主题（白色图标），false=浅色主题（深色图标）
     */
    public void setStatusBarAppearance(boolean isDark) {
        runOnUiThread(() -> {
            try {
                WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(
                        getWindow(), getWindow().getDecorView());
                // isDark=true → 深色背景 → 浅色（白色）图标 → isAppearanceLightStatusBars=false
                // isDark=false → 浅色背景 → 深色图标 → isAppearanceLightStatusBars=true
                controller.setAppearanceLightStatusBars(!isDark);
            } catch (Exception e) {
                // ignore
            }
        });
    }

    /**
     * 在 WebView 中执行 JavaScript
     */
    public void evaluateJavascript(String js) {
        runOnUiThread(() -> {
            WebView webView = bridge.getWebView();
            if (webView != null) {
                webView.evaluateJavascript(js, null);
            }
        });
    }

    /**
     * 窗口焦点变化时重新应用系统栏模式
     */
    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            applySystemBarsMode();
            getWindow().getDecorView().postDelayed(this::checkClipboardForDeepLink, 250);
        }
    }

    /**
     * 配置变化（横竖屏切换）时重新应用系统栏模式
     */
    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        applySystemBarsMode();
    }

    /**
     * 根据当前屏幕方向应用对应的系统栏模式：
     * - 竖屏：状态栏可见且背景透明（不隐藏系统栏）
     * - 横屏：沉浸式全屏（隐藏系统栏，从边缘滑入时临时呼出）
     */
    private void applySystemBarsMode() {
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(
                getWindow(), getWindow().getDecorView());

        boolean isLandscape = getResources().getConfiguration().orientation
                == Configuration.ORIENTATION_LANDSCAPE;

        if (isLandscape) {
            // 横屏：沉浸式全屏，隐藏系统栏
            controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            controller.hide(WindowInsetsCompat.Type.systemBars());
        } else {
            // 竖屏：显示系统栏，背景透明
            controller.show(WindowInsetsCompat.Type.systemBars());
        }
    }
}
