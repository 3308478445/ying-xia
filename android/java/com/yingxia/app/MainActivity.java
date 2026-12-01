package com.yingxia.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.database.Cursor;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;

/**
 * 影匣 App 外壳。
 *
 * 网页资源全部打包在 assets/www 里，通过 https://appassets.local 拦截提供，
 * 这样 WebView 会把它当作安全上下文，IndexedDB / 本地存储可以正常使用。
 * 应用只加载本地资源，不请求外网。
 */
public class MainActivity extends Activity {

    private static final String APP_HOST = "appassets.local";
    private static final int REQ_FILE = 1001;
    private static final int REQ_DELETE = 1002;

    private WebView webView;
    private ValueCallback<Uri[]> fileCallback;
    private View customView;
    private WebChromeClient.CustomViewCallback customViewCallback;

    /* 本次选择文件时拿到的原始地址。导入完成后如果用户要「移动」，
       就靠这些 uri 发起系统删除请求（相册里的内容才能删，文件管理里的不行） */
    private final ArrayList<Uri> pickedUris = new ArrayList<>();

    private OutputStream exportStream;
    private Uri exportUri;
    private String exportName;
    private boolean exportFailed;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        getWindow().setStatusBarColor(Color.rgb(247, 244, 238));
        getWindow().setNavigationBarColor(Color.rgb(247, 244, 238));
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(247, 244, 238));

        webView = new WebView(this);
        webView.setBackgroundColor(Color.rgb(247, 244, 238));
        webView.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        root.addView(webView);
        setContentView(root);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri != null && APP_HOST.equals(uri.getHost())) {
                    return assetResponse(uri.getPath());
                }
                return null;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                return uri == null || !APP_HOST.equals(uri.getHost());
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (fileCallback != null) {
                    fileCallback.onReceiveValue(null);
                }
                fileCallback = callback;

                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);

                String[] accept = params.getAcceptTypes();
                if (accept != null) {
                    ArrayList<String> types = new ArrayList<>();
                    for (String value : accept) {
                        if (value != null) {
                            String type = value.trim();
                            if (!type.isEmpty() && type.contains("/")) {
                                types.add(type);
                            }
                        }
                    }
                    if (!types.isEmpty()) {
                        intent.putExtra(Intent.EXTRA_MIME_TYPES, types.toArray(new String[0]));
                    }
                }

                try {
                    startActivityForResult(Intent.createChooser(intent, "选择影像"), REQ_FILE);
                    return true;
                } catch (ActivityNotFoundException e) {
                    fileCallback = null;
                    Toast.makeText(MainActivity.this, "没有找到可用的文件选择器", Toast.LENGTH_SHORT).show();
                    return false;
                }
            }

            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                if (customView != null) {
                    callback.onCustomViewHidden();
                    return;
                }
                customView = view;
                customViewCallback = callback;
                FrameLayout content = findViewById(android.R.id.content);
                content.addView(view, new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                getWindow().getDecorView().setSystemUiVisibility(
                        View.SYSTEM_UI_FLAG_FULLSCREEN
                                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                                | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
            }

            @Override
            public void onHideCustomView() {
                hideCustomView();
            }
        });

        webView.addJavascriptInterface(new Bridge(), "AndroidBridge");
        webView.setLongClickable(false);
        webView.setOnLongClickListener(v -> true);
        // 只有 debuggable 构建才开启 WebView 远程调试，正式包关闭
        boolean debuggable = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        webView.setWebContentsDebuggingEnabled(debuggable);
        webView.loadUrl("https://" + APP_HOST + "/index.html");
    }

    private WebResourceResponse assetResponse(String path) {
        if (path == null || path.isEmpty() || "/".equals(path)) {
            path = "/index.html";
        }
        try {
            InputStream stream = getAssets().open("www" + path);
            return new WebResourceResponse(mimeFor(path), "UTF-8", stream);
        } catch (IOException e) {
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                    null, new ByteArrayInputStream("Not found".getBytes()));
        }
    }

    private String mimeFor(String path) {
        String value = path.toLowerCase();
        if (value.endsWith(".html")) return "text/html";
        if (value.endsWith(".js")) return "text/javascript";
        if (value.endsWith(".css")) return "text/css";
        if (value.endsWith(".svg")) return "image/svg+xml";
        if (value.endsWith(".png")) return "image/png";
        if (value.endsWith(".webmanifest")) return "application/manifest+json";
        if (value.endsWith(".json")) return "application/json";
        return "application/octet-stream";
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_FILE) {
            if (fileCallback == null) {
                return;
            }
            Uri[] uris = null;
            if (resultCode == RESULT_OK && data != null) {
                ClipData clip = data.getClipData();
                if (clip != null) {
                    uris = new Uri[clip.getItemCount()];
                    for (int i = 0; i < clip.getItemCount(); i += 1) {
                        uris[i] = clip.getItemAt(i).getUri();
                    }
                } else if (data.getData() != null) {
                    uris = new Uri[]{data.getData()};
                }
            }
            fileCallback.onReceiveValue(uris);
            fileCallback = null;

            pickedUris.clear();
            if (uris != null) {
                for (Uri uri : uris) {
                    if (uri != null) pickedUris.add(uri);
                }
            }
            return;
        }
        if (requestCode == REQ_DELETE) {
            boolean deleted = resultCode == RESULT_OK;
            if (deleted) pickedUris.clear();
            notifyDeleteResult(deleted);
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    /* ------------------------------------------------------- 导入后的「移动」 */
    /* 网页本身没有权限删本地文件，所以由原生层发起系统删除请求：
       用户在系统弹窗里点「允许」才真的删，删掉的会进相册回收站（约 30 天可恢复） */

    private boolean isMediaUri(Uri uri) {
        return uri != null && "media".equals(uri.getAuthority());
    }

    private void notifyDeleteResult(boolean ok) {
        if (webView == null) {
            return;
        }
        webView.evaluateJavascript(
                "window.__yingxiaDeleteResult && window.__yingxiaDeleteResult(" + (ok ? "true" : "false") + ")",
                null);
    }

    private void requestDeleteOriginals() {
        if (pickedUris.isEmpty()) {
            notifyDeleteResult(false);
            return;
        }

        ArrayList<Uri> targets = new ArrayList<>();
        for (Uri uri : pickedUris) {
            if (isMediaUri(uri)) targets.add(uri);
        }

        if (targets.isEmpty()) {
            Toast.makeText(this, "这些文件不在相册里，需要到「文件管理」里自己删", Toast.LENGTH_LONG).show();
            notifyDeleteResult(false);
            return;
        }

        if (android.os.Build.VERSION.SDK_INT < 30) {
            Toast.makeText(this, "这台手机的安卓版本不支持自动删除，请在相册里手动删除", Toast.LENGTH_LONG).show();
            notifyDeleteResult(false);
            return;
        }

        try {
            android.app.PendingIntent request =
                    MediaStore.createDeleteRequest(getContentResolver(), targets);
            startIntentSenderForResult(request.getIntentSender(), REQ_DELETE, null, 0, 0, 0);
        } catch (Exception err) {
            Toast.makeText(this, "发起删除失败：" + err.getMessage(), Toast.LENGTH_LONG).show();
            notifyDeleteResult(false);
        }
    }

    @Override
    public void onBackPressed() {
        if (customView != null) {
            hideCustomView();
            return;
        }
        webView.evaluateJavascript(
                "(window.__handleBack && window.__handleBack()) ? 'true' : 'false'",
                value -> {
                    if (!"\"true\"".equals(value)) {
                        finish();
                    }
                });
    }

    private void hideCustomView() {        if (customView == null) {
            return;
        }
        FrameLayout content = findViewById(android.R.id.content);
        content.removeView(customView);
        customView = null;
        if (customViewCallback != null) {
            customViewCallback.onCustomViewHidden();
            customViewCallback = null;
        }
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
    }

    @Override
    protected void onPause() {
        if (webView != null) {
            webView.onPause();
        }
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
        }
    }

    @Override
    protected void onDestroy() {
        finishExport(true);
        if (fileCallback != null) {
            fileCallback.onReceiveValue(null);
            fileCallback = null;
        }
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    /* --------------------------------------------------------------- 导出 */
    private void finishExport(boolean delete) {
        try {
            if (exportStream != null) {
                exportStream.close();
            }
        } catch (IOException ignored) {
        }
        exportStream = null;

        if (exportUri != null) {
            ContentResolver resolver = getContentResolver();
            if (delete) {
                resolver.delete(exportUri, null, null);
            } else {
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.IS_PENDING, 0);
                resolver.update(exportUri, values, null, null);
            }
        }

        exportUri = null;
        exportName = null;
        exportFailed = false;
    }

    public class Bridge {

        /** 本次选择里还有几个原文件能被删（只有相册里的媒体才算） */
        @JavascriptInterface
        public String pendingOriginals() {
            int deletable = 0;
            for (Uri uri : pickedUris) {
                if (isMediaUri(uri)) deletable += 1;
            }
            return "{\"total\":" + pickedUris.size() + ",\"deletable\":" + deletable + "}";
        }

        /** 用户选「先留着」：这次的选择作废，免得下次误删 */
        @JavascriptInterface
        public void clearOriginals() {
            pickedUris.clear();
        }

        /** 用户选「删掉原文件」：交给系统弹窗确认后再删，App 自己不直接删 */
        @JavascriptInterface
        public void deleteOriginals() {
            runOnUiThread(() -> requestDeleteOriginals());
        }

        @JavascriptInterface
        public boolean beginExport(String name, String mime) {
            finishExport(true);
            exportFailed = false;

            try {
                String safe = name == null ? "" : name.trim();
                if (safe.isEmpty()) {
                    safe = "yingxia-" + System.currentTimeMillis();
                }
                safe = safe.replaceAll("[\\\\/:*?\"<>|\\r\\n]", "_");

                String type = mime == null ? "" : mime.trim();
                if (!type.matches("^[A-Za-z0-9.+-]+/[A-Za-z0-9.+-]+$")) {
                    type = "application/octet-stream";
                }

                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, safe);
                values.put(MediaStore.Downloads.MIME_TYPE, type);
                values.put(MediaStore.Downloads.RELATIVE_PATH,
                        Environment.DIRECTORY_DOWNLOADS + "/影匣");
                values.put(MediaStore.Downloads.IS_PENDING, 1);

                ContentResolver resolver = getContentResolver();
                Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri == null) {
                    return false;
                }
                OutputStream stream = resolver.openOutputStream(uri);
                if (stream == null) {
                    resolver.delete(uri, null, null);
                    return false;
                }

                exportUri = uri;
                exportStream = stream;
                exportName = safe;
                return true;
            } catch (Exception e) {
                exportFailed = true;
                finishExport(true);
                return false;
            }
        }

        @JavascriptInterface
        public void writeExportChunk(String base64) {
            if (exportStream == null || base64 == null || exportFailed) {
                return;
            }
            try {
                exportStream.write(Base64.decode(base64, Base64.DEFAULT));
            } catch (Exception e) {
                exportFailed = true;
                finishExport(true);
            }
        }

        @JavascriptInterface
        public String endExport() {
            boolean ok = exportStream != null && exportUri != null && !exportFailed;
            String displayName = exportName;

            // 系统可能因为重名自动改名，这里读回实际文件名
            if (ok && exportUri != null) {
                try (Cursor cursor = getContentResolver().query(
                        exportUri,
                        new String[]{MediaStore.Downloads.DISPLAY_NAME},
                        null, null, null)) {
                    if (cursor != null && cursor.moveToFirst()) {
                        String actual = cursor.getString(0);
                        if (actual != null && !actual.isEmpty()) {
                            displayName = actual;
                        }
                    }
                } catch (Exception ignored) {
                }
            }

            String saved = ok && displayName != null ? "下载/影匣/" + displayName : "";
            finishExport(!ok);
            return saved;
        }

        @JavascriptInterface
        public String platform() {
            return "android";
        }
    }
}
