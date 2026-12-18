"""포롱 온실 마을 — 신규 6종 기능(🎣 낚시 · 🏡 명성/꾸미기 · 🦋 생물 도감 · 🏗️ 랜드마크 · 🎨 벽화 · 🎵 가든 비트)
+ 주민 집 밭 확장 UI 검수 (Playwright · 1280×800 · 두 사용자 실시간 협동 · 3D 디오라마/모던 카툰 벡터 양 화풍)

실행:
  (서버) PORT=4333 DATA_DIR=/tmp/porong-feat-ui BEAT_DURATION_SEC=8 BEAT_COUNTDOWN_SEC=1.2 \
         NPC_TEST_HOOKS=1 NPC_APPROACH_SEC=99999 NPC_FIRST_APPROACH_SEC=99999 NPC_PROACTIVE_SEC=99999 node server.js
  (검수) BASE=http://127.0.0.1:4333 python3 test/ui_features.py
스크린샷: 환경변수 SHOT_DIR (기본 ../shots-features)
"""
import json
import os
import sys
import time
from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE", "http://127.0.0.1:4333")
SHOT_DIR = os.environ.get("SHOT_DIR", os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "shots-features")))
os.makedirs(SHOT_DIR, exist_ok=True)
ROOM = "FEAT-UI"

results = []
T0 = time.time()


def ok(name, cond, detail=""):
    results.append((bool(cond), name, detail))
    print(f"  {'✓' if cond else '✗'} {name}" + (f" — {detail}" if (not cond and detail) else ""), flush=True)


def shot(page, name):
    path = os.path.join(SHOT_DIR, name)
    page.screenshot(path=path)
    return path


def new_page(browser, w=1280, h=800):
    ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=1, has_touch=True, locale="ko-KR")
    page = ctx.new_page()
    errs = []
    page.on("console", lambda m: errs.append(m.text) if m.type == "error" and "Failed to load resource" not in m.text else None)
    page.on("pageerror", lambda e: errs.append(str(e)))
    return ctx, page, errs


def open_lobby(page):
    if page.locator("#splashStart").is_visible():
        page.click("#splashStart")
        page.wait_for_timeout(400)
    page.wait_for_selector("#joinScreen:not(.hidden)", timeout=5000)


def dismiss_tutorial(page):
    page.wait_for_timeout(600)
    if page.locator("#tutSkip").is_visible():
        page.click("#tutSkip")
        page.wait_for_timeout(350)


def join(page, nick, style, room=ROOM, visit=None):
    url = BASE + "/?room=" + room + (("&visit=" + visit) if visit else "")
    page.goto(url, wait_until="networkidle")
    page.wait_for_timeout(400)
    open_lobby(page)
    if room and not visit:
        page.evaluate("() => { const d = document.getElementById('roomAdv'); if (d) d.open = true; }")
    page.fill("#nickInput", nick)
    page.click(f'.style-card[data-style="{style}"]')
    with page.expect_response(lambda r: "/api/join" in r.url) as resp:
        page.click("#joinBtn")
    r = resp.value
    if r.status != 200:
        raise RuntimeError(f"join {nick} failed: {r.status} {r.text()}")
    page.wait_for_selector("#game:not(.hidden)", timeout=8000)
    page.wait_for_timeout(700)
    dismiss_tutorial(page)
    page.wait_for_timeout(500)


def teleport(page, x, y):
    page.evaluate(f"""() => {{ const P = window.__porong; P.S.pos.x = {x}; P.S.pos.y = {y}; P.S.path = []; P.sendMove(true); P.sendMsg({{ t: 'move', x: {x}, y: {y}, dir: 'down', moving: false }}); }}""")
    page.wait_for_timeout(200)


def camera_tile(page, tx, ty, zoom=1.9):
    page.evaluate(f"""() => {{ const P = window.__porong; const t = P.tileScreen({tx}, {ty}, P.T.heights[{ty} * 48 + {tx}] || 0); P.setCamera(t.sx, t.sy, {zoom}); }}""")
    page.wait_for_timeout(350)


def wait_js(page, expr, timeout=6.0, step=0.08):
    t0 = time.time()
    while time.time() - t0 < timeout:
        if page.evaluate(expr):
            return True
        page.wait_for_timeout(int(step * 1000))
    return False


def close_drawers(page):
    if page.evaluate("document.getElementById('decorDrawer').classList.contains('open')"):
        page.evaluate("document.getElementById('btnDecor').click()")
        page.wait_for_timeout(200)
    if page.evaluate("document.getElementById('peopleDrawer').classList.contains('open')"):
        page.evaluate("document.getElementById('btnPeople').click()")
        page.wait_for_timeout(250)


def open_people(page):
    if not page.evaluate("document.getElementById('peopleDrawer').classList.contains('open')"):
        page.click("#btnPeople")
        page.wait_for_timeout(350)


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch()
        all_errors = {}

        # =================== A: 첫 사용자 — 마을 주인 ===================
        ctxA, pageA, errA = new_page(browser)
        join(pageA, "보라", "gardener")
        all_errors["A"] = errA
        pageA.wait_for_timeout(1400)

        meta_loaded = wait_js(pageA, "!!window.__porong.meta")
        ok("A: 기능 메타(/api/meta) 로드 — 낚시·생물·명성·랜드마크·벽화·비트", meta_loaded)

        # ---- HUD · 버튼 ----
        ok("A: HUD 명성 배지(#repBadge) — 🏅 Lv.1 새싹 살림꾼", pageA.is_visible("#repBadge") and "Lv.1" in pageA.inner_text("#repBadge"))
        left_btns = pageA.locator("#leftActions button").count()
        ok("A: 좌하단 버튼 4개(공사·감정·🎀 꾸미기·📖 도감) · 새 버튼 이모지 표시",
           left_btns == 4 and pageA.is_visible("#btnDecor") and pageA.is_visible("#btnNature")
           and pageA.evaluate("getComputedStyle(document.querySelector('#btnDecor .ico')).fontSize") != "0px")
        ok("A: #coopQuick 버튼 정확히 4개 유지 · 신규 협동 버튼은 별도 #coopQuick2 3개",
           pageA.locator("#coopQuick .btn").count() == 4 and pageA.locator("#coopQuick2 .btn").count() == 3)

        # ---- 주민 집 밭 확장(클라 지형) ----
        farm_info = pageA.evaluate("""() => { const P = window.__porong; const tiles = P.T.tiles; const hs = P.T.buildings.filter(b => b.kind === 'house');
          const yards = hs.map(h => { let n = 0; for (let y = h.y - 3; y <= h.y + 1; y++) for (let x = h.x - 3; x <= h.x + 3; x++) if (x >= 0 && y >= 0 && x < 48 && y < 48 && tiles[y * 48 + x] === 'd') n++; return n; });
          let d = 0; for (const t of tiles) if (t === 'd') d++;
          const f = P.T.farm || {}; const crops = Object.keys(f).filter(k => f[k].crop).length;
          const fences = P.fences.farms || [];
          return { houses: hs.length, yards, d, crops, yardFences: fences.filter(x => x.yard).length, baseFences: fences.filter(x => !x.yard).length }; }""")
        ok("A: 주민 집 8채 밭 확장 — 집마다 16~20칸(2~2.5배) · 다 자란 작물 배치",
           farm_info["houses"] == 8 and len(farm_info["yards"]) == 8 and all(16 <= n <= 20 for n in farm_info["yards"]) and farm_info["crops"] >= 100,
           json.dumps(farm_info, ensure_ascii=False))
        ok("A: 집 앞마당 밭은 집 울타리 안(밭 레일 울타리 중복 0) · 대표 밭 2곳만 레일 울타리",
           farm_info["yardFences"] >= 8 and farm_info["baseFences"] == 2, json.dumps(farm_info, ensure_ascii=False))

        # 마을 전체(확장 밭) 스크린샷 + 집 밭 클로즈업
        pageA.evaluate("window.__porong.fitAll()")
        pageA.wait_for_timeout(700)
        shot(pageA, "01_main_overview_1280x800.png")
        h0 = pageA.evaluate("(() => { const h = window.__porong.T.buildings.find(b => b.kind === 'house'); return { x: h.x, y: h.y }; })()")
        camera_tile(pageA, h0["x"] - 1, h0["y"] - 1, 2.3)
        pageA.wait_for_timeout(500)
        shot(pageA, "02_house_farm_closeup_1280x800.png")

        # ---- 📖 도감: 낚시 일지 / 생물 도감 ----
        pageA.click("#btnNature")
        pageA.wait_for_timeout(600)
        ok("A: 📖 포롱 도감 모달 — 🎣 낚시 일지 탭 · 물고기 카드 28장", pageA.is_visible("#mNature .modal-card") and pageA.locator("#natureFishPane .fish-card").count() == 28)
        ok("A: 낚시 일지 — 낚싯대 없음 상태 · 구매 버튼(#natureRodBtn) 표시", "낚싯대 없음" in pageA.inner_text("#natureFishPane") and pageA.is_visible("#natureRodBtn"))
        shot(pageA, "03_nature_fishing_log.png")
        pageA.click('#natureTabs .tab[data-ntab="creatures"]')
        pageA.wait_for_timeout(350)
        ok("A: 🦋 생물 도감 탭 — 24종 카드 · 관찰 0/24", pageA.locator("#natureCreaturePane .cr-card").count() == 24 and "0 / 24" in pageA.inner_text("#natureCreaturePane"))
        shot(pageA, "04_nature_creatures.png")
        pageA.click("#mNature .x")
        pageA.wait_for_timeout(250)

        # ---- 🛒 상점 🎣 낚시 탭: 낚싯대 구매 ----
        pageA.click("#btnShop")
        pageA.wait_for_timeout(350)
        pageA.click('#shopTabs .tab[data-tab="fish"]')
        pageA.wait_for_timeout(450)
        ok("A: 상점 🎣 낚시 탭 — 낚싯대 Lv.1~3 안내 · 구매 버튼", pageA.is_visible("#rodBuyBtn") and pageA.locator(".rod-lv").count() == 3)
        shot(pageA, "05_shop_fishing_tab.png")
        coins_before = pageA.evaluate("window.__porong.S.me.coins")
        pageA.click("#rodBuyBtn")
        got_rod = wait_js(pageA, "window.__porong.S.me.fishing.rod === 1")
        ok("A: 낚싯대 Lv.1 구매 → 보유 코인 차감 · 낚시 탭 갱신",
           got_rod and pageA.evaluate("window.__porong.S.me.coins") < coins_before and "Lv.1" in pageA.inner_text("#mShop"))
        pageA.click("#mShop .x")
        pageA.wait_for_timeout(250)

        # ---- 🎣 물가에서 낚시: 물 타일 탭 → 타이밍 바 → 찌 멈추기 → 물고기 ----
        wspot = pageA.evaluate("""() => { const P = window.__porong; const tiles = P.T.tiles; const bs = P.T.buildings;
          for (let y = 1; y < 47; y++) for (let x = 1; x < 47; x++) {
            if (tiles[y * 48 + x] !== 'w') continue;
            for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
              const nx = x + dx, ny = y + dy; if (tiles[ny * 48 + nx] === 'w') continue;
              if (bs.some(b => b.x === nx && b.y === ny)) continue;
              return { wx: x, wy: y, sx: nx, sy: ny };
            }
          } return null; }""")
        teleport(pageA, wspot["sx"] + 0.5, wspot["sy"] + 0.5)
        camera_tile(pageA, wspot["wx"], wspot["wy"], 2.0)
        bar_ok = False
        for _try in range(3):
            pt = pageA.evaluate(f"window.__porong.centerOf({wspot['wx']}, {wspot['wy']})")
            pageA.mouse.click(pt["x"], pt["y"])
            try:
                pageA.wait_for_selector("#fishBar:not(.hidden)", timeout=2500)
                bar_ok = True
                break
            except Exception:
                pageA.wait_for_timeout(400)
        ok("A: 물 타일 탭 → 찌 던지기 → 🎣 타이밍 바(#fishBar) 표시 · 초록 칸·마커", bar_ok and pageA.is_visible("#fishZone") and pageA.is_visible("#fishMark"))
        pageA.wait_for_timeout(250)
        shot(pageA, "06_fishing_timing_bar.png")

        caught = False
        for attempt in range(4):
            if not pageA.is_visible("#fishBar"):
                # 다시 찌 던지기
                pt = pageA.evaluate(f"window.__porong.centerOf({wspot['wx']}, {wspot['wy']})")
                pageA.mouse.click(pt["x"], pt["y"])
                try:
                    pageA.wait_for_selector("#fishBar:not(.hidden)", timeout=3500)
                except Exception:
                    continue
            for _ in range(900):
                st = pageA.evaluate("""() => { const P = window.__porong; const c = P.S.fishCast; if (!c) return null;
                  const el = (P.serverNow() - c.localStart) % (c.durationMs * 2); const pos = el <= c.durationMs ? el / c.durationMs : 2 - el / c.durationMs;
                  return { pos, zc: c.zoneCenter, zh: c.zoneHalf }; }""")
                if st and abs(st["pos"] - st["zc"]) <= st["zh"] * 0.32:
                    pageA.click("#fishReelBtn")
                    break
                pageA.wait_for_timeout(12)
            pageA.wait_for_timeout(700)
            sp = pageA.evaluate("window.__porong.S.me.fishing.speciesCount")
            if sp and sp >= 1:
                caught = True
                break
            pageA.wait_for_timeout(400)
        fish_state = pageA.evaluate("(() => { const f = window.__porong.S.me.fishing; return { sp: f.speciesCount, total: f.totalCaught, bag: Object.values(f.bag || {}).reduce((a, b) => a + b.count, 0), biggest: f.biggest }; })()")
        ok("A: 타이밍 성공 → 물고기 낚기 · 도감 등록 · 보관함 보관", caught and fish_state["sp"] >= 1 and fish_state["bag"] >= 1, json.dumps(fish_state, ensure_ascii=False))

        # 도감에서 낚은 물고기 확인 (도감은 마지막 탭을 기억하므로 🎣 낚시 일지 탭으로)
        pageA.click("#btnNature")
        pageA.wait_for_timeout(350)
        pageA.click('#natureTabs .tab[data-ntab="fish"]')
        pageA.wait_for_timeout(350)
        ok("A: 낚시 일지 — 낚은 물고기 카드 공개(.fish-card.got) · 보관함 목록 표시",
           pageA.locator("#natureFishPane").is_visible()
           and pageA.locator("#natureFishPane .fish-card.got").count() >= 1 and pageA.locator("#natureFishPane .fish-bag-row").count() >= 1)
        shot(pageA, "07_nature_fishing_caught.png")
        # 판매
        if pageA.locator("#natureFishPane .fish-sell-btn").count() >= 1:
            c0 = pageA.evaluate("window.__porong.S.me.coins")
            pageA.locator("#natureFishPane .fish-sell-btn").first.click()
            pageA.wait_for_timeout(700)
            ok("A: 낚은 물고기 판매 → 코인 증가", pageA.evaluate("window.__porong.S.me.coins") > c0)
        pageA.click("#mNature .x")
        pageA.wait_for_timeout(250)

        # ---- 🦋 계절 생물 도감: 낮·맑음·봄으로 바꿔 지도에 등장 → 탭 관찰 ----
        pageA.evaluate("() => { const P = window.__porong; P.setWeatherMode('clear', false); P.setTimeMode('day', false); P.envApply(); P.regenerateCreatures(true); }")
        pageA.wait_for_timeout(600)
        cr_info = pageA.evaluate("(() => { const P = window.__porong; return { n: P.creatures.length, list: P.creatures.slice(0, 6).map(c => c.speciesId) }; })()")
        ok("A: 시간대·날씨·계절(낮·맑음·봄)에 맞는 생물이 지도에 등장(최소 3마리)",
           cr_info["n"] >= 3, json.dumps(cr_info, ensure_ascii=False))
        # 생물 근처로 이동해 화면에 보이게 한 뒤 탭
        obs_ok = False
        for i in range(min(3, cr_info["n"])):
            cinfo = pageA.evaluate(f"""() => {{ const P = window.__porong; const c = P.creatures[{i}]; if (!c) return null;
              const tiles = P.T.tiles; const opts = [[c.x + 1, c.y], [c.x - 1, c.y], [c.x, c.y + 1], [c.x, c.y - 1], [c.x, c.y]];
              for (const [x, y] of opts) {{ if (x < 0 || y < 0 || x >= 48 || y >= 48) continue; if (P.walkable(x, y)) {{ P.S.pos.x = x + 0.5; P.S.pos.y = y + 0.5; P.S.path = []; P.sendMove(true); break; }} }}
              const z = P.T.heights[c.y * 48 + c.x] || 0; const t = P.tileScreen(c.x + 0.5, c.y + 0.5, z); P.setCamera(t.sx, t.sy, 2.0);
              return {{ id: c.speciesId, x: c.x, y: c.y }}; }}""")
            if not cinfo:
                continue
            pageA.wait_for_timeout(450)
            cp = pageA.evaluate(f"window.__porong.creaturePoint(window.__porong.creatures[{i}])")
            pageA.mouse.click(cp["x"], cp["y"])
            pageA.wait_for_timeout(450)
            shot(pageA, "08_creature_observe_fx.png")
            got = wait_js(pageA, "window.__porong.S.me.creatures.speciesCount >= 1", 2.5)
            if got:
                obs_ok = True
                obs_state = pageA.evaluate("(() => { const c = window.__porong.S.me.creatures; return { sp: c.speciesCount, seen: Object.keys(c.seen).length, fx: window.__porong.observeFx.length }; })()")
                ok("A: 생물 탭 → 다가가 관찰 연출 + 도감 기록 + 보상(꽃씨/희귀 씨앗)", obs_state["sp"] >= 1 and obs_state["seen"] >= 1, json.dumps(obs_state))
                break
        if not obs_ok:
            ok("A: 생물 탭 → 다가가 관찰 연출 + 도감 기록 + 보상(꽃씨/희귀 씨앗)", False, "관찰 실패")

        # ---- 🏡 마을 명성 · 🎀 꾸미기 ----
        rep_now = pageA.evaluate("window.__porong.S.me.rep")
        ok("A: 활동(낚시·생물 관찰)으로 마을 명성 점수 누적 · Lv.1~10", rep_now["score"] > 0 and 1 <= rep_now["level"] <= 10 and rep_now["maxLevel"] == 10, json.dumps({k: rep_now[k] for k in ("score", "level", "title")}, ensure_ascii=False))
        pageA.click("#btnDecor")
        pageA.wait_for_timeout(500)
        ok("A: 🎀 꾸미기 드로어 — 소품 30종 · Lv.1 해금 3종(나무 벤치 등) 배치 버튼 · 잠긴 27종",
           pageA.is_visible("#decorDrawer") and pageA.locator("#decorList .decor-card").count() == 30
           and pageA.locator("#decorList .decor-card:not(.locked) .dc-place-btn").count() == 3
           and pageA.locator("#decorList .decor-card.locked").count() == 27)
        shot(pageA, "09_decor_drawer.png")
        pageA.locator("#decorList .decor-card:not(.locked) .dc-place-btn").first.click()
        pageA.wait_for_timeout(300)
        ok("A: 배치 모드 — 안내 pill(#decorPill) 표시 · 드로어 닫힘", pageA.is_visible("#decorPill") and not pageA.is_visible("#decorDrawer"))
        # 광장 근처 풀밭 타일 찾아 배치
        gtile = pageA.evaluate("""() => { const P = window.__porong; const tiles = P.T.tiles; const bs = P.T.buildings;
          for (let y = 20; y < 30; y++) for (let x = 18; x < 28; x++) {
            if (tiles[y * 48 + x] !== 'g' || tiles[y * 48 + x + 1] !== 'g') continue;
            if ([x, x + 1].some(xx => bs.some(b => b.x === xx && b.y === y))) continue;
            if ([x, x + 1].some(xx => (xx === 20 && y === 26) || (xx === 27 && y === 20))) continue;
            if (P.T.decor.some(d => d.y === y && (d.x === x || d.x === x + 1))) continue;
            return { x, y };
          } return null; }""")
        camera_tile(pageA, gtile["x"], gtile["y"], 2.0)
        dp = pageA.evaluate(f"window.__porong.centerOf({gtile['x']}, {gtile['y']})")
        pageA.mouse.click(dp["x"], dp["y"])
        placed1 = wait_js(pageA, "window.__porong.T.decor.length >= 1", 3.0)
        ok("A: 풀밭 타일 탭 → 나무 벤치 배치 · 보행 판정(타일 'g') 유지",
           placed1 and pageA.evaluate(f"window.__porong.T.tiles[{gtile['y']} * 48 + {gtile['x']}]") == "g" and not pageA.is_visible("#decorPill"))
        pageA.wait_for_timeout(350)
        shot(pageA, "10_decor_placed_bench.png")
        # 이동 · 회수
        did = pageA.evaluate("window.__porong.T.decor[0].id")
        pageA.evaluate("() => { window.__porong.startDecorMode('move', window.__porong.T.decor[0].id); }")
        pageA.wait_for_timeout(200)
        gtile2 = {"x": gtile["x"] + 1, "y": gtile["y"]}
        dp2 = pageA.evaluate(f"window.__porong.centerOf({gtile2['x']}, {gtile2['y']})")
        pageA.mouse.click(dp2["x"], dp2["y"])
        moved = wait_js(pageA, "window.__porong.T.decor.some(d => d.x === %d && d.y === %d)" % (gtile2["x"], gtile2["y"]), 3.0)
        ok("A: 소품 이동 모드 → 옆 풀밭 타일로 이동", moved)
        pageA.click("#btnDecor")
        pageA.wait_for_timeout(450)
        ok("A: 드로어 '놓인 소품' 목록 표시 · 이동·회수 버튼", pageA.locator("#decorList .dp-row").count() == 1)
        pageA.locator("#decorList .dp-row .btn.ghost").first.click()
        removed = wait_js(pageA, "window.__porong.T.decor.length === 0", 3.0)
        ok("A: 소품 회수 → 배치 목록에서 제거", removed)
        # 다시 하나 놓아 두어 이후 화면(랜드마크·카툰 스타일)에 보이게
        pageA.evaluate(f"() => {{ const P = window.__porong; P.startDecorMode('place', 'bench'); P.handleDecorTap({{ x: {gtile['x']}, y: {gtile['y']} }}); }}")
        wait_js(pageA, "window.__porong.T.decor.length === 1", 3.0)
        pageA.click("#btnDecor")
        pageA.wait_for_timeout(250)

        # ---- 🏗️ 함께 짓는 마을 랜드마크 ----
        open_people(pageA)
        pageA.click("#btnLandmark")
        pageA.wait_for_timeout(600)
        ok("A: 🏗️ 랜드마크 모달 — 3종(포롱 종탑·꽃분수·해바라기 아치) 선택 · 공사 시작 버튼", pageA.is_visible("#mLandmark .modal-card") and pageA.locator(".lm-pick").count() == 3 and pageA.is_visible("#lmStartBtn"))
        shot(pageA, "11_landmark_pick.png")
        pageA.click("#lmStartBtn")
        started = wait_js(pageA, "window.__porong.S.village.landmark && window.__porong.S.village.landmark.status === 'building'", 3.0)
        pageA.wait_for_timeout(400)
        ok("A: 공사 시작 → 기초 공사(stage 1) · 진행 0% · 재료 버튼 3종(목재·돌·코인)",
           started and pageA.locator("#lmBody .lm-bundle").count() == 3 and "기초" in pageA.inner_text("#lmBody"))
        # 목재 5번, 돌 2번 → 70% (기초 stage 1 → 뼈대 stage 2)
        for kind in ("wood", "wood", "stone", "wood", "stone", "wood", "wood"):
            pageA.locator(f'#lmBody .lm-bundle[data-kind="{kind}"]').click()
            pageA.wait_for_timeout(220)
        lm1 = pageA.evaluate("window.__porong.S.village.landmark")
        ok("A: 재료 보태기(목재·돌) → 진행 70% · 기초(stage 1)→뼈대(stage 2) 전환", lm1["progress"] == 70 and lm1["stage"] == 2, json.dumps({k: lm1.get(k) for k in ("progress", "stage")}))
        shot(pageA, "12_landmark_building_modal.png")
        pageA.click("#mLandmark .x"); pageA.wait_for_timeout(200)
        close_drawers(pageA)
        lms = pageA.evaluate("window.__porong.S.village.landmark.site")
        camera_tile(pageA, lms["x"], lms["y"], 2.1)
        pageA.wait_for_timeout(450)
        shot(pageA, "13_landmark_world_construction.png")
        pageA.evaluate("window.__porong.openLandmark()"); pageA.wait_for_timeout(500)

        # ---- 두 번째 사용자(방문객 B) — ?visit= 초대 링크로 A 마을에 함께 ----
        codeA = pageA.evaluate("window.__porong.S.me.friendCode")
        ctxB, pageB, errB = new_page(browser)
        join(pageB, "친구", "florist", room=ROOM, visit=codeA)
        all_errors["B"] = errB
        pageB.wait_for_timeout(1300)
        ok("B: ?visit= 초대 링크로 A 마을에 방문 입장(같은 마을 · 같은 벽화·랜드마크)", pageB.evaluate("window.__porong.S.place") != pageB.evaluate("window.__porong.S.me.id"))

        # B도 랜드마크에 코인 2번 보태기 → 90%
        open_people(pageB)
        pageB.click("#btnLandmark"); pageB.wait_for_timeout(550)
        ok("B: 방문객 랜드마크 모달 — 진행 중인 종탑 공사 · 재료 보태기 버튼 보임", "포롱 종탑" in pageB.inner_text("#lmBody") and pageB.locator("#lmBody .lm-bundle").count() == 3)
        for kind in ("coins", "coins"):
            pageB.locator(f'#lmBody .lm-bundle[data-kind="{kind}"]').click()
            pageB.wait_for_timeout(250)
        lm2 = pageB.evaluate("window.__porong.S.village.landmark")
        ok("B: 방문객도 코인으로 공동 건설 → 90% · 참여자 2명", lm2["progress"] == 90 and len(lm2["contributors"]) == 2, json.dumps({k: lm2.get(k) for k in ("progress",)}))
        pageB.click("#mLandmark .x"); pageB.wait_for_timeout(200)

        # A: 목재 1번 → 100% 완성 (이미 B가 참여해 2명 이상이므로 마지막 10% 통과)
        pageA.locator('#lmBody .lm-bundle[data-kind="wood"]').click()
        pageA.wait_for_timeout(300)
        done_ok = wait_js(pageA, "window.__porong.S.village.landmark.status === 'done'", 4.0)
        pageA.wait_for_timeout(250)
        lm3 = pageA.evaluate("window.__porong.S.village.landmark")
        ok("A: 2명 이상 함께 완성(100% · stage 3) → 칭호 '종탑지기' · 미니 기념품 지급",
           done_ok and lm3["stage"] == 3 and lm3["progress"] == 100 and pageA.evaluate("window.__porong.S.me.title") == "종탑지기",
           json.dumps({k: lm3.get(k) for k in ("status", "progress", "stage")}))
        conf = pageA.evaluate("window.__porong.confetti.length")
        ok("A: 완성 색종이 연출(🪅 confetti 파티클)", conf > 0, f"confetti={conf}")
        pageA.click("#mLandmark .x"); pageA.wait_for_timeout(120)
        close_drawers(pageA)
        camera_tile(pageA, lms["x"], lms["y"], 2.1)
        shot(pageA, "14_landmark_confetti_world.png")
        pageA.evaluate("window.__porong.openLandmark()"); pageA.wait_for_timeout(500)
        shot(pageA, "15_landmark_done_modal.png")
        pageA.click("#mLandmark .x"); pageA.wait_for_timeout(250)

        # ---- 🎨 광장 벽화 ----
        pageA.evaluate("window.__porong.openMural()")
        pageA.wait_for_timeout(600)
        ok("A: 🎨 광장 벽화 모달 — 16×10 캔버스 · 팔레트 12색 + 지우개 · 오늘의 주제",
           pageA.is_visible("#mMural .modal-card") and pageA.locator("#muralPalette .mu-color").count() == 13
           and "오늘의 주제" in pageA.inner_text("#muralTop") and pageA.is_visible("#muralCanvas"))
        # 색 선택 후 캔버스 클릭으로 색칠
        pageA.click('#muralPalette .mu-color[data-mc="3"]')
        rect = pageA.locator("#muralCanvas").bounding_box()

        def cell_xy(c, r):
            return rect["x"] + (c + 0.5) * rect["width"] / 16.0, rect["y"] + (r + 0.5) * rect["height"] / 10.0

        for (c, r) in [(0, 0), (1, 0), (2, 0), (0, 1), (1, 1), (2, 1)]:
            x, y = cell_xy(c, r)
            pageA.mouse.click(x, y)
            pageA.wait_for_timeout(60)
        pageA.wait_for_timeout(400)
        fA = pageA.evaluate("window.__porong.S.village.mural.filled")
        ok("A: 팔레트 색 선택 → 벽화판 드래그/클릭 색칠(mural_paint) → 6칸 반영", fA == 6, f"filled={fA}")

        # B도 같은 벽화에 색칠 → 실시간 합쳐짐 · 화가 2명
        pageB.evaluate("window.__porong.openMural()")
        pageB.wait_for_timeout(600)
        pageB.click('#muralPalette .mu-color[data-mc="7"]')
        rb = pageB.locator("#muralCanvas").bounding_box()
        bx, by = rb["x"] + (8 + 0.5) * rb["width"] / 16.0, rb["y"] + (5 + 0.5) * rb["height"] / 10.0
        pageB.mouse.click(bx, by)
        pageB.wait_for_timeout(700)
        mAB = pageA.evaluate("(() => { const m = window.__porong.S.village.mural; return { filled: m.filled, painters: m.painters.length, cell: m.cells[5 * 16 + 8] }; })()")
        ok("A: 같은 마을 B가 칠한 칸이 A 벽화에 실시간 반영 · 화가 2명", mAB["filled"] == 7 and mAB["painters"] == 2 and mAB["cell"] == "7", json.dumps(mAB))
        shot(pageA, "16_mural_painting_2painters.png")
        # 완성: 나머지 칸 채우기
        pageA.evaluate("""() => { const P = window.__porong; for (let i = 0; i < 160; i++) { P.muralSel = i % 12; P.muralPaintCell(i); } for (let k = 0; k < 6; k++) P.flushMuralPaint(); }""")
        comp = wait_js(pageA, "window.__porong.S.village.mural.completed === true", 5.0)
        pageA.wait_for_timeout(600)
        mD = pageA.evaluate("(() => { const m = window.__porong.S.village.mural; return { filled: m.filled, completed: m.completed, album: m.album.length }; })()")
        ok("A: 160칸 완성 → 완성 기록 · 벽화 앨범 자동 기록", comp and mD["filled"] == 160 and mD["completed"] and mD["album"] >= 1, json.dumps(mD))
        shot(pageA, "17_mural_completed.png")
        pageA.click("#muralSaveBtn")
        pageA.wait_for_timeout(700)
        alb = pageA.evaluate("window.__porong.S.village.mural.album.length")
        ok("A: 💾 벽화 저장 → 앨범에 한 점 추가 · 방명록/소식 기록", alb >= 2)
        pageA.wait_for_timeout(250)
        shot(pageA, "18_mural_saved_album.png")
        pageA.click("#mMural .x"); pageA.wait_for_timeout(250)
        pageB.click("#mMural .x"); pageB.wait_for_timeout(250)
        gb_ok = pageA.evaluate("(() => { const n = window.__porong.S.village.townhall?.news || []; return n.some(x => /벽화/.test(x.text || '')) && n.some(x => /종탑|랜드마크/.test(x.text || '')); })()")
        ok("A: 마을회관 소식에 랜드마크 완성 + 벽화 완성/저장 기록", gb_ok)

        # ---- 🎵 포롱 가든 비트 (2명 이상) ----
        open_people(pageA)
        pageA.click("#btnBeat"); pageA.wait_for_timeout(600)
        ok("A: 🎵 가든 비트 모달 — 2명 이상 모여 시작 버튼 활성화 · 4레인 안내 · 주간 최고 콤보",
           pageA.is_visible("#mBeat .modal-card") and pageA.locator(".bi-lane").count() == 4 and pageA.is_enabled("#beatStartBtn"))
        shot(pageA, "19_beat_intro.png")
        pageA.click("#beatStartBtn")
        play_ok = wait_js(pageA, "!!window.__porong.beatPlay && window.__porong.beatView?.status === 'active'", 4.0)
        ok("A: 가든 비트 시작 → 카운트다운·4레인 노트 캔버스·레인 버튼 4개", play_ok and pageA.locator("#beatLanes .beat-lane-btn").count() == 4 and pageA.is_visible("#beatCanvas"))
        pageA.wait_for_timeout(900)
        shot(pageA, "20_beat_countdown.png")
        wait_js(pageA, "window.__porong.beatPlay && window.__porong.serverNow() - window.__porong.beatPlay.startedAt > 380", 4.0, 0.03)
        pageA.wait_for_timeout(180)
        shot(pageA, "20b_beat_playing_notes.png")
        # 두 사용자 모두 노트에 맞춰 탭 (키보드 1~4)
        g = pageA.evaluate("(() => { const P = window.__porong; const b = P.beatPlay; return { startedAt: b.startedAt, endsAt: b.endsAt, notes: b.chart.notes }; })()")
        keys = ["1", "2", "3", "4"]
        for n in g["notes"]:
            t = g["startedAt"] + n["t"]
            # 서버 시간 기준으로 대기
            for _ in range(120):
                now = pageA.evaluate("window.__porong.serverNow()")
                left = t - now
                if left <= 25:
                    break
                pageA.wait_for_timeout(max(5, min(80, int(left - 20))))
            if pageA.evaluate("window.__porong.serverNow()") > g["endsAt"] - 120:
                break
            pageA.keyboard.press(keys[n["lane"]])
            pageB.keyboard.press(keys[n["lane"]])
        res_ok = False
        for _ in range(70):
            pageA.wait_for_timeout(200)
            if pageA.locator("#mBeat .beat-result").count() >= 1:
                res_ok = True
                break
        pageA.wait_for_timeout(400)
        grade = pageA.inner_text("#mBeat .br-grade b") if res_ok else ""
        br_text = pageA.inner_text("#mBeat") if res_ok else ""
        ok("A: 비트 종료 → 합산 등급 S/A/B · 참여자별 결과 · 보상 표시", res_ok and grade in ("S", "A", "B") and "친구" in br_text and "보라" in br_text, f"grade={grade}")
        rec = pageA.evaluate("window.__porong.S.me.beatRec")
        ok("A: 주간 최고 콤보·점수 기록 갱신", rec["bestCombo"] > 0 and rec["bestScore"] > 0, json.dumps({k: rec.get(k) for k in ("bestCombo", "bestScore")}))
        shot(pageA, "21_beat_result.png")
        pageA.click("#mBeat .x"); pageA.wait_for_timeout(250)

        # ---- 광장 전체(랜드마크 완성 + 벽화 + 소품) 1280×800 ----
        close_drawers(pageA)
        pageA.evaluate("window.__porong.setWeatherMode('auto', false); window.__porong.setTimeMode('auto', false); window.__porong.envApply();")
        pageA.wait_for_timeout(500)
        camera_tile(pageA, 23.5, 21.5, 1.5)
        pageA.wait_for_timeout(500)
        shot(pageA, "22_plaza_diorama_landmark_mural_decor.png")

        # ---- 양 화풍: 모던 카툰 벡터 ----
        pageA.evaluate("window.__porong.setArtStyle('cartoon', false)")
        pageA.wait_for_timeout(900)
        ok("A: 모던 카툰 벡터 화풍 전환", pageA.evaluate("window.__porong.artStyle") == "cartoon" and pageA.evaluate("document.body.dataset.artStyle") == "cartoon")
        close_drawers(pageA)
        camera_tile(pageA, 23.5, 21.5, 1.5)
        pageA.wait_for_timeout(500)
        shot(pageA, "23_cartoon_plaza_landmark_mural_decor.png")
        pageA.evaluate("window.__porong.setWeatherMode('clear', false); window.__porong.setTimeMode('day', false); window.__porong.envApply(); window.__porong.regenerateCreatures(true);")
        pageA.wait_for_timeout(500)
        close_drawers(pageA)
        camera_tile(pageA, h0["x"] - 1, h0["y"] - 1, 2.3)
        pageA.wait_for_timeout(500)
        shot(pageA, "24_cartoon_house_farm_closeup.png")
        # 카툰 화풍에서도 신규 모달 자연스럽게
        pageA.evaluate("window.__porong.openNature('fish')")
        pageA.wait_for_timeout(600)
        shot(pageA, "25_cartoon_nature_modal.png")
        pageA.click("#mNature .x"); pageA.wait_for_timeout(250)
        pageA.evaluate("window.__porong.openMural()")
        pageA.wait_for_timeout(700)
        shot(pageA, "26_cartoon_mural_modal.png")
        pageA.click("#mMural .x"); pageA.wait_for_timeout(200)
        pageA.evaluate("window.__porong.setArtStyle('diorama', false)")
        pageA.wait_for_timeout(600)

        for k, v in all_errors.items():
            ok(f"{k} 콘솔 에러 없음", not v, "; ".join(v[:3]))
        browser.close()

    fails = sum(1 for r in results if not r[0])
    print("\n=== 포롱 온실 마을 신규 6종 기능 + 집 밭 확장 UI 검수 (1280×800) ===")
    print(f"결과: {len(results) - fails} 통과 / {fails} 실패 · {time.time() - T0:.1f}s · 스크린샷 {SHOT_DIR}")
    sys.exit(0 if fails == 0 else 1)


if __name__ == "__main__":
    main()
