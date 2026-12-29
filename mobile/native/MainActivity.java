package com.porong.village;

import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.WindowManager;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;

import androidx.activity.OnBackPressedCallback;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

/**
 * 《포롱 온실 마을》 Android 앱 껍데기 (Capacitor 7 · 실시간 멀티플레이 서버 게임)
 *
 * - 화면은 Render 서버(https://porong-village.onrender.com)를 WebView 로 그대로 불러온다.
 *   그래서 서버·게임 코드를 새로 배포하면 APK 재설치 없이 즉시 반영된다.
 * - 서버에 못 닿았을 때(오프라인 · Render 슬립에서 깨어나는 중 시간 초과)만
 *   앱에 들어 있는 안내/재시도 화면(assets/public/index.html)을 띄운다.
 * - 백그라운드 전환·화면 꺼짐(onPause/onStop): 페이지의 모든 소리(BGM <audio> · 효과음 AudioContext)를
 *   즉시 멈추고 WebView 타이머를 정지한다. 복귀(onResume)하면 켜 둔 소리 설정대로 다시 재생한다.
 * - 뒤로가기: 앱 안에 열린 모달 → 서랍/팝오버 순으로 닫고, 열린 창이 없으면 앱을 백그라운드로 보낸다
 *   (그때 onPause 가 불려 BGM 이 즉시 멈춘다).
 */
public class MainActivity extends BridgeActivity {

    private static final String TAG = "PorongVillage";

    /** Render 서버 주소 — capacitor.config.ts 의 server.url 과 같아야 한다 */
    private static final String APP_URL = "https://porong-village.onrender.com";
    private static final String BG = "#fdf6ea";
    /** 오프라인 안내 화면 (cap sync 가 android assets 로 복사한 mobile/www/index.html) */
    private static final String OFFLINE_ASSET = "public/index.html";
    /** 자동 재시도 간격(초) */
    private static final int RETRY_SEC = 4;

    /** 백그라운드 전환 → BGM · 효과음 즉시 정지 (페이지가 쓰는 모든 소리를 멈춘다) */
    private static final String JS_PAUSE_AUDIO =
        "(function(){"
        + "try{window.dispatchEvent(new Event('pagehide'));}catch(e){}"
        + "try{document.dispatchEvent(new Event('visibilitychange'));}catch(e){}"
        + "try{if(typeof AUDIO!=='undefined'){"
        + "try{if(AUDIO.el&&!AUDIO.el.paused)AUDIO.el.pause();}catch(e){}"
        + "try{if(AUDIO.ctx&&AUDIO.ctx.state==='running')AUDIO.ctx.suspend();}catch(e){}}}catch(e){}"
        + "try{if(typeof FW!=='undefined'&&FW.sfx&&FW.sfx.ctx&&FW.sfx.ctx.state==='running')FW.sfx.ctx.suspend();}catch(e){}"
        + "try{var m=document.querySelectorAll('audio,video');"
        + "for(var i=0;i<m.length;i++){try{m[i].pause();}catch(e){}}}catch(e){}"
        + "return 'paused';})()";

    /** 앱 복귀 → 사용자가 켜 둔 소리 설정대로 다시 재생 */
    private static final String JS_RESUME_AUDIO =
        "(function(){"
        + "try{if(typeof AUDIO!=='undefined'&&AUDIO.unlocked){"
        + "try{audioUnlock();}catch(e){}"
        + "try{audioApplyVolumes();}catch(e){}}}catch(e){}"
        + "try{if(typeof syncFireworksSound==='function')syncFireworksSound();}catch(e){}"
        + "try{window.dispatchEvent(new Event('focus'));document.dispatchEvent(new Event('visibilitychange'));}catch(e){}"
        + "return 'resumed';})()";

    /** 뒤로가기 → 열린 창(모달 → 서랍/팝오버)이 있으면 닫고 'modal'/'panel', 없으면 'none' */
    private static final String JS_BACK =
        "(function(){"
        + "try{var m=document.querySelectorAll('.modal.open');"
        + "if(m.length){var top=m[m.length-1];var c=top.querySelector('[data-close]');"
        + "if(c&&c.offsetParent!==null){c.click();}else{top.classList.remove('open');}return 'modal';}}catch(e){}"
        + "try{if(typeof S!=='undefined'&&S.panel){"
        + "document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));return 'panel';}}catch(e){}"
        + "try{if(document.querySelector('.drawer.open, .popover.open')){"
        + "document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));return 'panel';}}catch(e){}"
        + "return 'none';})()";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        goImmersive();

        final Bridge bridge = getBridge();
        if (bridge == null) return;
        final WebView webView = bridge.getWebView();
        if (webView == null) return;

        try {
            webView.setBackgroundColor(Color.parseColor(BG));
        } catch (Exception e) {
            Log.w(TAG, "webView background: " + e.getMessage());
        }

        // 서버에 못 닿았을 때만(메인 문서 오류) 앱에 들어 있는 안내/재시도 화면을 띄운다
        bridge.setWebViewClient(new BridgeWebViewClient(bridge) {
            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                super.onReceivedError(view, request, error);
                if (request != null && request.isForMainFrame() && isAppUrl(request.getUrl().toString())) {
                    showOffline(view);
                }
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse errorResponse) {
                super.onReceivedHttpError(view, request, errorResponse);
                if (request != null && request.isForMainFrame() && isAppUrl(request.getUrl().toString())
                        && errorResponse != null && errorResponse.getStatusCode() >= 500) {
                    showOffline(view);
                }
            }
        });

        // 하드웨어 뒤로가기 (Android 13+ 포함 — androidx OnBackPressedDispatcher)
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                handleBack(webView);
            }
        });
    }

    @Override
    public void onResume() {
        super.onResume();
        final WebView webView = currentWebView();
        if (webView == null) return;
        try {
            webView.resumeTimers();
        } catch (Exception e) {
            Log.w(TAG, "resumeTimers: " + e.getMessage());
        }
        webView.evaluateJavascript(JS_RESUME_AUDIO, null);
    }

    @Override
    public void onPause() {
        super.onPause();
        pausePage();
    }

    @Override
    public void onStop() {
        super.onStop();
        pausePage();
    }

    /** 페이지의 소리를 즉시 멈추고 게임 루프·타이머를 정지한다 (BGM 즉시 정지 공통 규칙) */
    private void pausePage() {
        final WebView webView = currentWebView();
        if (webView == null) return;
        webView.evaluateJavascript(JS_PAUSE_AUDIO, null);
        try {
            webView.pauseTimers();
        } catch (Exception e) {
            Log.w(TAG, "pauseTimers: " + e.getMessage());
        }
    }

    private void handleBack(final WebView webView) {
        webView.evaluateJavascript(JS_BACK, value -> {
            String v = value == null ? "" : value.replace("\"", "");
            if ("modal".equals(v) || "panel".equals(v)) return;
            // 열린 창 없음 → 앱을 백그라운드로 (onPause 에서 BGM·효과음 즉시 정지)
            moveTaskToBack(true);
        });
    }

    private WebView currentWebView() {
        Bridge bridge = getBridge();
        if (bridge == null) return null;
        return bridge.getWebView();
    }

    private boolean isAppUrl(String url) {
        return url != null && url.startsWith(APP_URL);
    }

    /** 오프라인·서버 슬립 안내 화면 — assets/public/index.html 을 읽어 주소·재시도 간격을 채워 띄운다 */
    private void showOffline(final WebView webView) {
        try {
            InputStream is = getAssets().open(OFFLINE_ASSET);
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = is.read(buf)) > 0) baos.write(buf, 0, n);
            is.close();
            String html = new String(baos.toByteArray(), StandardCharsets.UTF_8);
            html = html.replace("__APP_URL__", APP_URL).replace("__RETRY_SEC__", String.valueOf(RETRY_SEC));
            // base URL = 서버 주소 → 다시 연결 버튼이 같은 출처로 이동한다
            webView.loadDataWithBaseURL(APP_URL, html, "text/html", "UTF-8", APP_URL);
        } catch (Exception e) {
            Log.w(TAG, "offline page load failed: " + e.getMessage());
        }
    }

    /** 전체화면 몰입 모드(상태바·내비게이션 바 숨김 · 노치 영역 사용 · 화면 꺼짐 방지) */
    private void goImmersive() {
        try {
            WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
            WindowInsetsControllerCompat c = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
            if (c != null) {
                c.hide(WindowInsetsCompat.Type.systemBars());
                c.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                WindowManager.LayoutParams lp = getWindow().getAttributes();
                lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
                getWindow().setAttributes(lp);
            }
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED);
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        } catch (Exception e) {
            Log.w(TAG, "immersive: " + e.getMessage());
        }
    }
}
