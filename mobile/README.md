# 《포롱 온실 마을》 Android APK 껍데기 (Capacitor 7)

실시간 멀티플레이 서버 게임이라 **게임은 Render 서버(`https://porong-village.onrender.com`)가 그대로 서빙**한다.
이 폴더는 그 페이지를 WebView 로 띄우는 **얇은 안드로이드 껍데기**만 만든다.
→ 서버·게임 코드(`server.js` · `src/` · `public/`)를 새로 배포하면 **APK 를 다시 설치하지 않아도 즉시 반영**된다.

서버 코드·루트 `package.json`·`render.yaml` 은 건드리지 않는다.

## 구성

| 파일 | 역할 |
|---|---|
| `capacitor.config.ts` | appId `com.porong.village` · appName `포롱 온실 마을` · `server.url = https://porong-village.onrender.com` · `webDir: www` |
| `www/index.html` | 오프라인/서버 잠듦 안내 + 자동 재시도 화면 (MainActivity 가 assets 로 읽어 띄운다) |
| `native/MainActivity.java` | 몰입형 전체화면 · **BGM 즉시 정지**(onPause/onStop) · 뒤로가기(모달→서랍→백그라운드) · 메인 문서 오류 시 오프라인 화면 |
| `tools/android-configure.py` | `cap add android` 뒤 후처리 — AndroidManifest(`sensorLandscape`) · styles · strings · MainActivity 교체 · 아이콘 · 스플래시 |
| `resources/icon.png` | 앱 아이콘 원본 (512×512, `public/assets/icon-512.png` 과 동일) |
| `../.github/workflows/android-apk.yml` | GitHub Actions — 이 폴더나 워크플로가 바뀔 때만 빌드 (`workflow_dispatch` 가능) |

## 빌드 (GitHub Actions)

- 트리거: `main` push 중 `mobile/**` · `.github/workflows/android-apk.yml` 변경 시, 또는 Actions 에서 수동 실행
- Capacitor 7 (`@capacitor/core`·`cli`·`android` 7.6.x) + JDK 21 + Android SDK 35 + Gradle `assembleDebug`
- 결과물: 아티팩트 `porong-village-apk-<run_number>` / `porong-village-debug-<run_number>.apk`

## 로컬에서 확인

```bash
cd mobile
npm install
npx cap add android
npx cap sync android
python3 tools/android-configure.py            # --mock-test 로 android/ 없이 자체 검증 가능
cd android && ./gradlew assembleDebug
```

## 동작 메모

- **BGM 즉시 정지 (공통 규칙)**: `MainActivity.onPause()`/`onStop()` 에서 `evaluateJavascript` 로 페이지의 모든 소리를 멈춘다
  (`AUDIO.el` `<audio>` pause · `AUDIO.ctx`/`FW.sfx.ctx` AudioContext suspend · 모든 `audio,video` pause) + `webView.pauseTimers()`.
  복귀(`onResume`)하면 `resumeTimers()` 후 사용자가 켜 둔 설정대로 `audioUnlock()`·`audioApplyVolumes()`·`syncFireworksSound()` 로 다시 재생.
- **뒤로가기**: 열린 `.modal.open` → `[data-close]` 클릭으로 닫기, 열린 서랍/팝오버(`S.panel`) → Escape 로 닫기,
  열린 창이 없으면 `moveTaskToBack(true)` (백그라운드로 → onPause 가 불려 BGM 즉시 정지).
- **오프라인/슬립**: 메인 문서 로드 실패(또는 5xx)일 때만 `www/index.html` 을 `loadDataWithBaseURL(APP_URL, …)` 로 띄우고,
  4초 뒤 자동으로(또는 버튼으로) `APP_URL/?r=<ts>` 로 다시 연결한다.
- **가로 고정**: `AndroidManifest.xml` 의 MainActivity `android:screenOrientation="sensorLandscape"`.
- 실기기 테스트는 아직 하지 않았다 (CI 빌드·APK 검증까지).
