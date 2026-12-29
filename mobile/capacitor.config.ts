import type { CapacitorConfig } from '@capacitor/cli';

/**
 * 《포롱 온실 마을》 Android APK 껍데기 (Capacitor 7) — 실시간 멀티플레이 서버 게임
 *
 * - Render 서버(https://porong-village.onrender.com)를 WebView 가 그대로 불러온다.
 *   → 서버·게임 코드를 새로 배포하면 APK 를 다시 설치하지 않아도 즉시 반영된다.
 * - webDir 'www' = 오프라인·서버 잠든 상태에서 보여 주는 최소 안내/재시도 화면.
 *   (MainActivity 가 서버에 못 닿았을 때만 assets/public/index.html 을 읽어 띄운다)
 * - 가로 고정: AndroidManifest.xml 의 MainActivity android:screenOrientation="sensorLandscape"
 *   (tools/android-configure.py 가 자동 패치)
 * - BGM 즉시 정지: MainActivity.onPause/onStop 에서 페이지의 모든 소리(<audio>·AudioContext)를
 *   멈추고 WebView 타이머를 정지한다 (tools/../native/MainActivity.java).
 */
const config: CapacitorConfig = {
  appId: 'com.porong.village',
  appName: '포롱 온실 마을',
  webDir: 'www',
  backgroundColor: '#fdf6ea',
  server: {
    url: 'https://porong-village.onrender.com',
    cleartext: false,
    androidScheme: 'https',
  },
  android: {
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
    captureInput: true,
    adjustMarginsForEdgeToEdge: 'force',
    backgroundColor: '#fdf6ea',
  },
};

export default config;
