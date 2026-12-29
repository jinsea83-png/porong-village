#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""《포롱 온실 마을》 — Android(Capacitor 7) 프로젝트 후처리 스크립트

`npx cap add android && npx cap sync android` 직후 실행한다.
 1) AndroidManifest.xml : MainActivity 가로 고정(sensorLandscape) · configChanges · keepScreenOn
                          application: allowBackup=false · usesCleartextTraffic=false · hardwareAccelerated=true
                          · enableOnBackInvokedCallback=false (뒤로가기는 androidx OnBackPressedDispatcher 로)
 2) values/styles.xml    : 몰입형 전체화면(상태바/내비바 숨김 대비) · 노치 shortEdges · 창 배경 #fdf6ea
                          · Android 12+ 스플래시(windowSplashScreen* · postSplashScreenTheme)
 3) values/strings.xml   : 앱 이름 '포롱 온실 마을' / 패키지 com.porong.village
 4) MainActivity.java    : native/MainActivity.java 로 교체 (BGM 즉시 정지 · 뒤로가기 · 오프라인/재시도 화면)
 5) 앱 아이콘            : resources/icon.png → mipmap-* (ic_launcher / round / foreground + adaptive-icon)
 6) 스플래시             : 템플릿 splash.png 들을 브랜드 배경 + 원형 온실 엠블럼으로 교체,
                          Android 12+ 용 drawable-*/splash_icon.png 생성

사용:
  python3 tools/android-configure.py [프로젝트 루트(기본: mobile/)]
  python3 tools/android-configure.py --mock-test      # 임시 가짜 android/ 트리로 자체 검증
"""
import os
import pathlib
import re
import shutil
import sys
import tempfile
import xml.etree.ElementTree as ET

APP_NAME = '포롱 온실 마을'
PKG = 'com.porong.village'
BG = '#fdf6ea'
BG_RGB = (253, 246, 234)

ICON_DENSITIES = {'mdpi': 48, 'hdpi': 72, 'xhdpi': 96, 'xxhdpi': 144, 'xxxhdpi': 192}
SPLASH_ICON_SIZES = {'mdpi': 288, 'hdpi': 432, 'xhdpi': 576, 'xxhdpi': 864, 'xxxhdpi': 1152}


def resolve_root(argv):
    for a in argv:
        if a.startswith('-'):
            continue
        return pathlib.Path(a).resolve()
    return pathlib.Path(__file__).resolve().parent.parent


ROOT = resolve_root(sys.argv[1:])
ANDROID = ROOT / 'android'
RES = ANDROID / 'app' / 'src' / 'main' / 'res'
MANIFEST = ANDROID / 'app' / 'src' / 'main' / 'AndroidManifest.xml'
ICON = ROOT / 'resources' / 'icon.png'
MAIN_ACTIVITY_SRC = ROOT / 'native' / 'MainActivity.java'


def must(p, msg=''):
    if not p.exists():
        print(f'[ERROR] {p} 없음. {msg}')
        sys.exit(1)


# ------------------------------------------------------------------ manifest
def patch_manifest():
    must(MANIFEST, '먼저 `npx cap add android` 를 실행하세요.')
    s = MANIFEST.read_text(encoding='utf-8')

    def fix_activity(m):
        tag = m.group(0)
        if 'android:screenOrientation=' in tag:
            tag = re.sub(r'android:screenOrientation="[^"]*"', 'android:screenOrientation="sensorLandscape"', tag)
        else:
            tag = tag.replace('<activity', '<activity\n            android:screenOrientation="sensorLandscape"', 1)
        cc = ('orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout'
              '|uiMode|density|fontScale|navigation')
        if 'android:configChanges=' in tag:
            tag = re.sub(r'android:configChanges="[^"]*"', f'android:configChanges="{cc}"', tag)
        else:
            tag = tag.replace('<activity', f'<activity\n            android:configChanges="{cc}"', 1)
        if 'android:keepScreenOn=' not in tag:
            tag = tag.replace('<activity', '<activity\n            android:keepScreenOn="true"', 1)
        return tag

    s = re.sub(r'<activity\b[^>]*android:name="\.MainActivity"[^>]*>', fix_activity, s, flags=re.S)

    def set_attr(s, tag_name, attr, value):
        m = re.search(rf'<{tag_name}\b[^>]*>', s, flags=re.S)
        if not m:
            return s
        tag = m.group(0)
        if attr in tag:
            tag2 = re.sub(rf'{attr}="[^"]*"', f'{attr}="{value}"', tag)
        else:
            tag2 = tag.replace(f'<{tag_name}', f'<{tag_name}\n        {attr}="{value}"', 1)
        return s[:m.start()] + tag2 + s[m.end():]

    for k, v in [
        ('android:allowBackup', 'false'),
        ('android:usesCleartextTraffic', 'false'),
        ('android:hardwareAccelerated', 'true'),
        ('android:enableOnBackInvokedCallback', 'false'),
    ]:
        s = set_attr(s, 'application', k, v)

    MANIFEST.write_text(s, encoding='utf-8')
    print('[ok] AndroidManifest.xml — sensorLandscape / configChanges / keepScreenOn / allowBackup=false / cleartext=false')


# -------------------------------------------------------------------- styles
def set_style_item(block, name, val):
    pat = rf'<item name="{re.escape(name)}">.*?</item>'
    new = f'<item name="{name}">{val}</item>'
    if re.search(pat, block, flags=re.S):
        return re.sub(pat, new, block, count=1, flags=re.S)
    return block.replace('</style>', f'        {new}\n    </style>')


def patch_styles():
    styles = RES / 'values' / 'styles.xml'
    if not styles.exists():
        print('[warn] styles.xml 없음 — 건너뜀')
        return
    s = styles.read_text(encoding='utf-8')

    theme_items = {
        'android:windowFullscreen': 'true',
        'android:windowLayoutInDisplayCutoutMode': 'shortEdges',
        'android:statusBarColor': BG,
        'android:navigationBarColor': BG,
        'android:windowLightStatusBar': 'true',
        'android:windowBackground': BG,
    }
    m = re.search(r'<style name="AppTheme\.NoActionBar"[^>]*>.*?</style>', s, flags=re.S)
    if m:
        block = m.group(0)
        for k, v in theme_items.items():
            block = set_style_item(block, k, v)
        s = s[:m.start()] + block + s[m.end():]
    else:
        items = '\n'.join(f'        <item name="{k}">{v}</item>' for k, v in theme_items.items())
        s = s.replace('</resources>', f'''
    <style name="AppTheme.NoActionBar" parent="Theme.AppCompat.DayNight.NoActionBar">
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
{items}
    </style>
</resources>''')

    # Android 12+ 시스템 스플래시 — 브랜드 배경 + 원형 온실 엠블럼
    splash_items = {
        'windowSplashScreenBackground': BG,
        'windowSplashScreenAnimatedIcon': '@drawable/splash_icon',
        'windowSplashScreenIconBackgroundColor': BG,
        'postSplashScreenTheme': '@style/AppTheme.NoActionBar',
    }
    lm = re.search(r'<style name="AppTheme\.NoActionBarLaunch"[^>]*>.*?</style>', s, flags=re.S)
    if lm:
        block = lm.group(0)
        head = block.split('>')[0]
        if 'parent=' in head:
            block = re.sub(r'parent="[^"]*"', 'parent="Theme.SplashScreen"', block, count=1)
        else:
            block = block.replace('name="AppTheme.NoActionBarLaunch"',
                                  'name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen"', 1)
        if 'android:background' not in block:
            block = block.replace('</style>', '        <item name="android:background">@drawable/splash</item>\n    </style>')
        for k, v in splash_items.items():
            block = set_style_item(block, k, v)
        s = s[:lm.start()] + block + s[lm.end():]
    else:
        launch = ['    <style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">',
                  '        <item name="android:background">@drawable/splash</item>']
        launch += [f'        <item name="{k}">{v}</item>' for k, v in splash_items.items()]
        launch.append('    </style>')
        s = s.replace('</resources>', '\n' + '\n'.join(launch) + '\n</resources>')

    styles.write_text(s, encoding='utf-8')
    print('[ok] values/styles.xml — 몰입형 전체화면 / 노치 shortEdges / Android 12+ 스플래시')


# ------------------------------------------------------------------- strings
def patch_strings():
    p = RES / 'values' / 'strings.xml'
    if not p.exists():
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n</resources>\n', encoding='utf-8')
    s = p.read_text(encoding='utf-8')

    def setstr(s, name, val):
        if f'name="{name}"' in s:
            return re.sub(rf'<string name="{name}">.*?</string>', f'<string name="{name}">{val}</string>', s, flags=re.S)
        return s.replace('</resources>', f'    <string name="{name}">{val}</string>\n</resources>')

    s = setstr(s, 'app_name', APP_NAME)
    s = setstr(s, 'title_activity_main', APP_NAME)
    s = setstr(s, 'package_name', PKG)
    s = setstr(s, 'custom_url_scheme', PKG)
    p.write_text(s, encoding='utf-8')
    print('[ok] values/strings.xml — 앱 이름/패키지')


# --------------------------------------------------------------- MainActivity
def install_main_activity():
    must(MAIN_ACTIVITY_SRC, 'native/MainActivity.java 가 필요합니다.')
    candidates = list(ANDROID.glob('app/src/main/java/**/MainActivity.java'))
    if not candidates:
        print('[ERROR] cap add android 결과에서 MainActivity.java 를 찾지 못했습니다.')
        sys.exit(1)
    target = candidates[0]
    expect_dir = PKG.replace('.', '/')
    if f'/java/{expect_dir}/' not in target.as_posix().replace('\\', '/'):
        print(f'[warn] MainActivity 경로가 appId({PKG}) 와 다릅니다: {target}')
    src = MAIN_ACTIVITY_SRC.read_text(encoding='utf-8')
    if f'package {PKG};' not in src:
        print(f'[ERROR] native/MainActivity.java 의 package 가 {PKG} 가 아닙니다.')
        sys.exit(1)
    shutil.copyfile(MAIN_ACTIVITY_SRC, target)
    print(f'[ok] MainActivity.java 설치 → {target.relative_to(ROOT)}')


# ---------------------------------------------------------------- icon/splash
def round_icon(img):
    from PIL import Image, ImageDraw
    mask = Image.new('L', img.size, 0)
    d = ImageDraw.Draw(mask)
    d.ellipse((0, 0, img.size[0] - 1, img.size[1] - 1), fill=255)
    out = Image.new('RGBA', img.size, (0, 0, 0, 0))
    out.paste(img, (0, 0), mask)
    return out


def square_src():
    from PIL import Image
    must(ICON, 'resources/icon.png (정사각 512+ PNG) 파일이 필요합니다.')
    src = Image.open(ICON).convert('RGB')
    if src.width != src.height:
        side = min(src.size)
        l = (src.width - side) // 2
        t = (src.height - side) // 2
        src = src.crop((l, t, l + side, t + side))
    return src


def make_icons():
    from PIL import Image
    src = square_src()
    for d, size in ICON_DENSITIES.items():
        folder = RES / f'mipmap-{d}'
        folder.mkdir(parents=True, exist_ok=True)
        ic = src.resize((size, size), Image.LANCZOS).convert('RGBA')
        ic.save(folder / 'ic_launcher.png')
        round_icon(ic).save(folder / 'ic_launcher_round.png')
        # 적응형 아이콘 전경 — 그림이 108dp 캔버스를 꽉 채우고, 런처 마스크가 가장자리만 다듬는다
        fg_size = int(round(size * 108 / 48))
        fg = src.resize((fg_size, fg_size), Image.LANCZOS).convert('RGBA')
        fg.save(folder / 'ic_launcher_foreground.png')

    anydpi = RES / 'mipmap-anydpi-v26'
    anydpi.mkdir(parents=True, exist_ok=True)
    adaptive = '''<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background"/>
    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>
</adaptive-icon>
'''
    (anydpi / 'ic_launcher.xml').write_text(adaptive, encoding='utf-8')
    (anydpi / 'ic_launcher_round.xml').write_text(adaptive, encoding='utf-8')
    colors = RES / 'values' / 'ic_launcher_background.xml'
    colors.write_text(f'''<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">{BG}</color>
</resources>
''', encoding='utf-8')
    print('[ok] 앱 아이콘 — mipmap-* (ic_launcher / round / foreground / adaptive)')


def build_emblem(size=1024):
    """투명 여백이 있는 원형 온실 엠블럼 (Android 12+ 스플래시 아이콘 · 레거시 스플래시 공용)"""
    from PIL import Image, ImageDraw
    src = square_src()
    emblem = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(emblem)
    # 중앙 66% 원 안에 그림을 채우고 얇은 크림 테두리
    box = int(size * 0.08)
    diam = size - box * 2
    circle = src.resize((diam, diam), Image.LANCZOS).convert('RGBA')
    mask = Image.new('L', (diam, diam), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, diam - 1, diam - 1), fill=255)
    emblem.paste(circle, (box, box), mask)
    d.ellipse((box, box, box + diam - 1, box + diam - 1), outline=(255, 255, 255, 235), width=max(2, size // 40))
    return emblem


def make_splashes():
    from PIL import Image
    emblem = build_emblem(1024)

    # 레거시(Android 11 이하) 스플래시 — 템플릿 splash.png 들을 브랜드 배경 + 엠블럼으로 교체
    count = 0
    for p in sorted(RES.glob('drawable*/splash.png')):
        try:
            w, h = Image.open(p).size
        except Exception:
            continue
        bg = Image.new('RGB', (w, h), BG_RGB)
        dia = max(16, int(min(w, h) * 0.58))
        e = emblem.resize((dia, dia), Image.LANCZOS)
        bg.paste(e, ((w - dia) // 2, (h - dia) // 2), e)
        bg.save(p, optimize=True)
        count += 1
    print(f'[ok] 레거시 스플래시 — drawable*/splash.png {count}장 교체')

    # Android 12+ windowSplashScreenAnimatedIcon
    for d, size in SPLASH_ICON_SIZES.items():
        folder = RES / f'drawable-{d}'
        folder.mkdir(parents=True, exist_ok=True)
        emblem.resize((size, size), Image.LANCZOS).save(folder / 'splash_icon.png', optimize=True)
    print('[ok] Android 12+ 스플래시 아이콘 — drawable-*/splash_icon.png 5')


# ----------------------------------------------------------------- mock test
MOCK_MANIFEST = '''<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <application
        android:allowBackup="true"
        android:icon="@mipmap/ic_launcher"
        android:label="@string/app_name"
        android:roundIcon="@mipmap/ic_launcher_round"
        android:supportsRtl="true"
        android:theme="@style/AppTheme">
        <activity
            android:configChanges="orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode|navigation"
            android:name=".MainActivity"
            android:label="@string/title_activity_main"
            android:theme="@style/AppTheme.NoActionBarLaunch"
            android:launchMode="singleTask"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
    <uses-permission android:name="android.permission.INTERNET" />
</manifest>
'''
MOCK_STYLES = '''<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="AppTheme.NoActionBar" parent="Theme.AppCompat.DayNight.NoActionBar">
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
        <item name="android:background">@null</item>
    </style>
    <style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
        <item name="android:background">@drawable/splash</item>
    </style>
</resources>
'''
MOCK_STRINGS = '''<?xml version='1.0' encoding='utf-8'?>
<resources>
    <string name="app_name">My App</string>
    <string name="title_activity_main">My App</string>
    <string name="package_name">com.getcapacitor.myapp</string>
    <string name="custom_url_scheme">com.getcapacitor.myapp</string>
</resources>
'''
MOCK_SPLASH_SIZES = {'drawable-land-mdpi': (480, 270), 'drawable-land-xxxhdpi': (1920, 1080),
                     'drawable-port-mdpi': (270, 480), 'drawable': (480, 320)}


def mock_test():
    global ROOT, ANDROID, RES, MANIFEST, ICON, MAIN_ACTIVITY_SRC
    tmp = pathlib.Path(tempfile.mkdtemp(prefix='porong-android-mock-'))
    try:
        ROOT = tmp
        ANDROID = tmp / 'android'
        RES = ANDROID / 'app' / 'src' / 'main' / 'res'
        MANIFEST = ANDROID / 'app' / 'src' / 'main' / 'AndroidManifest.xml'
        ICON = tmp / 'resources' / 'icon.png'
        MAIN_ACTIVITY_SRC = tmp / 'native' / 'MainActivity.java'
        (RES / 'values').mkdir(parents=True, exist_ok=True)
        (RES / 'mipmap-xxxhdpi').mkdir(parents=True, exist_ok=True)
        (RES / 'mipmap-anydpi-v26').mkdir(parents=True, exist_ok=True)
        MANIFEST.parent.mkdir(parents=True, exist_ok=True)
        MANIFEST.write_text(MOCK_MANIFEST, encoding='utf-8')
        (RES / 'values' / 'styles.xml').write_text(MOCK_STYLES, encoding='utf-8')
        (RES / 'values' / 'strings.xml').write_text(MOCK_STRINGS, encoding='utf-8')
        java_dir = ANDROID / 'app' / 'src' / 'main' / 'java' / PKG.replace('.', '/')
        java_dir.mkdir(parents=True, exist_ok=True)
        (java_dir / 'MainActivity.java').write_text(f'package {PKG};\n\nimport com.getcapacitor.BridgeActivity;\n\npublic class MainActivity extends BridgeActivity {{}}\n', encoding='utf-8')
        real = pathlib.Path(__file__).resolve().parent.parent
        ICON.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(real / 'resources' / 'icon.png', ICON)
        MAIN_ACTIVITY_SRC.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(real / 'native' / 'MainActivity.java', MAIN_ACTIVITY_SRC)
        from PIL import Image
        for d, size in MOCK_SPLASH_SIZES.items():
            folder = RES / d
            folder.mkdir(parents=True, exist_ok=True)
            Image.new('RGB', size, (255, 255, 255)).save(folder / 'splash.png')

        patch_manifest(); patch_styles(); patch_strings(); install_main_activity(); make_icons(); make_splashes()

        m = MANIFEST.read_text(encoding='utf-8')
        assert 'android:screenOrientation="sensorLandscape"' in m
        assert 'android:keepScreenOn="true"' in m
        assert 'android:allowBackup="false"' in m
        assert 'android:usesCleartextTraffic="false"' in m
        assert 'android:hardwareAccelerated="true"' in m
        assert 'android:enableOnBackInvokedCallback="false"' in m
        assert 'density|fontScale' in m
        ET.parse(MANIFEST)

        st = (RES / 'values' / 'styles.xml').read_text(encoding='utf-8')
        for needle in ['windowFullscreen', 'shortEdges', BG, 'windowSplashScreenBackground',
                       'windowSplashScreenAnimatedIcon', '@drawable/splash_icon', 'postSplashScreenTheme',
                       'AppTheme.NoActionBarLaunch', 'Theme.SplashScreen', '@drawable/splash']:
            assert needle in st, f'styles 누락: {needle}'
        ET.parse(RES / 'values' / 'styles.xml')

        sr = (RES / 'values' / 'strings.xml').read_text(encoding='utf-8')
        assert APP_NAME in sr and PKG in sr
        ET.parse(RES / 'values' / 'strings.xml')

        main = (java_dir / 'MainActivity.java').read_text(encoding='utf-8')
        assert 'JS_PAUSE_AUDIO' in main and 'pauseTimers' in main and 'sensorLandscape' not in main
        assert 'getOnBackPressedDispatcher' in main and 'loadDataWithBaseURL' in main

        for d, size in ICON_DENSITIES.items():
            for name in ['ic_launcher.png', 'ic_launcher_round.png', 'ic_launcher_foreground.png']:
                p = RES / f'mipmap-{d}' / name
                assert p.exists(), f'mipmap-{d}/{name} 누락'
        assert Image.open(RES / 'mipmap-xxxhdpi' / 'ic_launcher.png').size == (192, 192)
        assert Image.open(RES / 'mipmap-xxxhdpi' / 'ic_launcher_foreground.png').size == (432, 432)
        ET.parse(RES / 'mipmap-anydpi-v26' / 'ic_launcher.xml')
        ET.parse(RES / 'values' / 'ic_launcher_background.xml')
        for d, size in MOCK_SPLASH_SIZES.items():
            assert Image.open(RES / d / 'splash.png').size == size
        for d, size in SPLASH_ICON_SIZES.items():
            assert Image.open(RES / f'drawable-{d}' / 'splash_icon.png').size == (size, size)

        # 두 번째 실행에도 항목이 중복 삽입되지 않는다 (멱등성)
        patch_manifest(); patch_styles(); patch_strings(); install_main_activity(); make_icons(); make_splashes()
        st2 = (RES / 'values' / 'styles.xml').read_text(encoding='utf-8')
        ET.parse(RES / 'values' / 'styles.xml')
        for k in ['windowSplashScreenBackground', 'windowSplashScreenAnimatedIcon', 'postSplashScreenTheme',
                  'android:windowFullscreen']:
            assert st2.count(f'name="{k}"') == 1, f'{k} 중복 삽입'
        m2 = MANIFEST.read_text(encoding='utf-8')
        ET.parse(MANIFEST)
        assert m2.count('android:screenOrientation=') == 1
        assert m2.count('android:enableOnBackInvokedCallback=') == 1
        print('MOCK TEST PASSED — manifest / styles / strings / MainActivity / mipmap 아이콘 15개 / '
              '스플래시 4장 + splash_icon 5종 / 멱등성 OK')
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == '__main__':
    if '--mock-test' in sys.argv:
        mock_test()
        sys.exit(0)
    if not ANDROID.exists():
        print('[ERROR] android/ 폴더가 없습니다. 먼저 `npx cap add android` 를 실행하세요.')
        sys.exit(1)
    patch_manifest()
    patch_styles()
    patch_strings()
    install_main_activity()
    make_icons()
    make_splashes()
    print('완료 — 이제 `cd android && ./gradlew assembleDebug` 로 APK 를 빌드할 수 있습니다.')
