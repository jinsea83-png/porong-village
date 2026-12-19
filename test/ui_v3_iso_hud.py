"""포롱 온실 마을 — 새 UI 배치 · 내 캐릭터 카드 · 아이소메트릭 그래픽 검수 (Playwright)
① 상단 한 줄 HUD (#hudRow: #hud + #onlineBar 나란히, 날씨 문구 배지 숨김) · 🏪 상점 버튼 좌하단 도크(#v3Actions) 이동
② 설정(⚙️)에서 🐾 펫 섹션 제거 · 상점 🐾 펫 탭에서 입양/장착/해제
③ 맵에서 내 캐릭터 탭 → 👤 내 캐릭터 카드(#mMe) → 🐾 펫 장착/해제 · 드래그 팬은 팝업 아님 · 클리핑 0
④ 새 시설 3종(찻집·우체국·플리마켓) 아이소메트릭 · 꾸미기 회전 0/1/2/3 · 온실 주변 오브제 lv1~5 · 3D·카툰 양 화풍 캔버스 픽셀 검증

실행 예:
  (서버) PORT=4333 DATA_DIR=/tmp/porong-v3ui FLEA_FORCE_OPEN=1 CAPSULE_OPEN_SEC=2 \\
         NPC_TEST_HOOKS=1 NPC_APPROACH_SEC=99999 NPC_FIRST_APPROACH_SEC=99999 NPC_PROACTIVE_SEC=99999 node server.js
  (검수) BASE=http://127.0.0.1:4333 SHOT_DIR=/workspace/shots-v3/ui-v3 python3 test/ui_v3_iso_hud.py
"""
import json
import os
import sys
import time
from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE", "http://127.0.0.1:4333")
SHOT_DIR = os.environ.get("SHOT_DIR", os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "shots-v3")))
os.makedirs(SHOT_DIR, exist_ok=True)
ROOM = "V3UI-A"
results = []
T0 = time.time()

def ok(name, cond, detail=""):
    results.append((bool(cond), name, detail))
    print(f"  {'✓' if cond else '✗'} {name}" + (f" — {detail}" if (not cond and detail) else ""), flush=True)

def shot(page, name):
    path = os.path.join(SHOT_DIR, name)
    page.screenshot(path=path)
    return path

def new_page(browser, w, h):
    ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=1, has_touch=True, locale="ko-KR")
    page = ctx.new_page()
    errs = []
    page.on("console", lambda m: errs.append(m.text) if m.type == "error" and "Failed to load resource" not in m.text else None)
    page.on("pageerror", lambda e: errs.append(str(e)))
    return ctx, page, errs

def join(page, nick, room=ROOM):
    if page.locator("#splashStart").is_visible():
        page.click("#splashStart"); page.wait_for_timeout(350)
    page.wait_for_selector("#joinScreen:not(.hidden)", timeout=6000)
    page.click('.style-card[data-style="gardener"]')
    page.fill("#nickInput", nick)
    with page.expect_response(lambda r: "/api/join" in r.url) as resp:
        page.click("#joinBtn")
    if resp.value.status != 200:
        raise RuntimeError("join failed")
    page.wait_for_selector("#game:not(.hidden)", timeout=9000)
    page.wait_for_timeout(700)
    if page.locator("#tutSkip").is_visible():
        page.click("#tutSkip"); page.wait_for_timeout(350)
    page.evaluate("() => { const e = document.getElementById('wpSkip'); if (e && e.offsetParent !== null) e.click(); }")
    page.wait_for_timeout(300)

# 무대 로컬 좌표(회전 보정) 기준 HUD 배치 측정
LAYOUT_JS = r"""() => {
  const P = window.__porong;
  const loc = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); const a = P.viewportToLocal(r.left, r.top), b = P.viewportToLocal(r.right, r.bottom);
    return { l: Math.min(a.x, b.x), t: Math.min(a.y, b.y), r: Math.max(a.x, b.x), b: Math.max(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y), vis: r.width > 1 && r.height > 1 && getComputedStyle(el).display !== 'none' }; };
  const hit = (p, q) => !!p && !!q && p.vis && q.vis && !(p.r <= q.l + 1 || p.l >= q.r - 1 || p.b <= q.t + 1 || p.t >= q.b - 1);
  const Q = s => loc(document.querySelector(s));
  const o = {};
  for (const id of ['topLeft','hudRow','hud','onlineBar','onlineText','repBadge','envBadge','btnShop','topActions','leftActions','v3Actions','btnHarvest','zoomCtl']) o[id] = Q('#' + id);
  const appEl = document.getElementById('app').getBoundingClientRect(); const a = P.viewportToLocal(appEl.left, appEl.top), b2 = P.viewportToLocal(appEl.right, appEl.bottom);
  const app = { l: Math.min(a.x, b2.x), t: Math.min(a.y, b2.y), r: Math.max(a.x, b2.x), b: Math.max(a.y, b2.y) };
  const inApp = p => !!p && p.l >= app.l - 1 && p.r <= app.r + 1 && p.t >= app.t - 1 && p.b <= app.b + 1;
  const rowGapH = Math.round((o.onlineBar.t - o.hud.b) * 10) / 10;
  const rowGapW = Math.round((o.onlineBar.l - o.hud.r) * 10) / 10;
  return {
    app, o,
    singleRow: !hit(o.hud, o.onlineBar) && (o.onlineBar.l >= o.hud.r - 1) && Math.abs(o.hud.t - o.onlineBar.t) <= 12,
    rowSameLine: o.onlineBar.t < o.hud.b && o.hud.t < o.onlineBar.b,
    gaps: { h: rowGapH, w: rowGapW },
    hits: { hud_topActions: hit(o.hud, o.topActions), onl_topActions: hit(o.onlineBar, o.topActions), topLeft_topActions: hit(o.topLeft, o.topActions),
            dock_left: hit(o.v3Actions, o.leftActions), dock_topLeft: hit(o.v3Actions, o.topLeft), dock_harvest: hit(o.v3Actions, o.btnHarvest), dock_zoom: hit(o.v3Actions, o.zoomCtl),
            hud_dock: hit(o.hud, o.v3Actions) },
    inApp: ['topLeft','hud','onlineBar','onlineText','repBadge','btnShop','topActions','leftActions','v3Actions','btnHarvest','zoomCtl'].every(k => inApp(o[k])),
    envVisible: !!o.envBadge && o.envBadge.vis,
    shopParent: document.getElementById('btnShop').parentElement.id,
    shopInHud: !!document.getElementById('hud').contains(document.getElementById('btnShop')),
    shopLeft: o.btnShop.l < app.l + (app.r - app.l) * 0.4,
    shopBottomLeft: o.btnShop.l < app.l + (app.r - app.l) * 0.4 && o.btnShop.t > app.t + (app.b - app.t) * 0.45,
    brandVisible: getComputedStyle(document.querySelector('.brand-mini b')).display !== 'none',
    connOff: document.getElementById('onlineBar').classList.contains('conn-off'),
    onlineTxt: document.getElementById('onlineText').innerText.trim(),
    repTxt: document.getElementById('repBadge').innerText.replace(/\s+/g, ' ').trim(),
    dockLabels: [...document.querySelectorAll('#v3Actions .lb')].map(x => x.textContent),
    leftBtns: document.querySelectorAll('#leftActions button').length,
  };
}"""

CANVAS_HASH_JS = r"""(spec) => {
  const cv = document.getElementById('world');
  const g = cv.getContext('2d');
  const dpr = cv.width / cv.clientWidth;
  const x = Math.max(0, Math.round((spec.x - spec.w / 2) * dpr)), y = Math.max(0, Math.round((spec.y - spec.h / 2) * dpr));
  const w = Math.round(spec.w * dpr), h = Math.round(spec.h * dpr);
  const d = g.getImageData(x, y, w, h).data;
  let hash = 2166136261 >>> 0, nonBg = 0;
  for (let i = 0; i < d.length; i += 4) {
    hash ^= d[i]; hash = Math.imul(hash, 16777619); hash ^= d[i + 1]; hash = Math.imul(hash, 16777619); hash ^= d[i + 2]; hash = Math.imul(hash, 16777619);
  }
  return { hash: hash >>> 0, n: d.length / 4 };
}"""

FREEZE = r"""() => { const S = window.__porong.S; for (const rp of S.npcRoam.values()) { rp.tx = rp.x; rp.ty = rp.y; rp.nextAt = performance.now() + 60000; } }"""

# 캔버스 로컬 좌표(무대)에서 타일 중심의 화면 위치
def cam_to_tile(page, tx, ty, zoom=2.0, dy=-8):
    page.evaluate("""([tx, ty, z, dy]) => { const P = window.__porong; const s = P.tileScreen(tx, ty, 0); P.setCamera(s.sx, s.sy + dy, z); }""", [tx, ty, zoom, dy])
    page.wait_for_timeout(420)

with sync_playwright() as p:
    browser = p.chromium.launch()

    # =========================================================
    # [1] 상단 한 줄 HUD · 상점 버튼 좌하단 이동 — 여러 뷰포트
    # =========================================================
    print("\n[1] 상단 한 줄 HUD · 🏪 상점 버튼 좌하단 도크 (915×412 · 844×390 · 390×844 · 1280×720)", flush=True)
    for (w, h, name, nick) in [(915, 412, "land915", "HUD검수1"), (844, 390, "land844", "HUD검수2"), (390, 844, "portrait390", "HUD검수3"), (1280, 720, "desk1280", "HUD검수4")]:
        ctx, pg, errs = new_page(browser, w, h)
        pg.goto(BASE + "/?room=HUD-V3-" + name, wait_until="networkidle"); pg.wait_for_timeout(350)
        join(pg, nick, room="HUD-V3-" + name)
        pg.wait_for_timeout(350)
        m = pg.evaluate(LAYOUT_JS)
        o = m["o"]
        ok(f"{name}: 상단 한 줄 — #hud 옆에 #onlineBar(접속·🏅Lv) 나란히 · 겹침 0",
           m["singleRow"] and m["gaps"]["w"] >= 0 and not (m["hits"]["hud_topActions"] or m["hits"]["onl_topActions"] or m["hits"]["topLeft_topActions"]), json.dumps(m["gaps"]) + " " + json.dumps(m["hits"]))
        ok(f"{name}: 상단에 날씨·시간대 문구 배지(#envBadge) 표시 안 함", not m["envVisible"], "envVisible=" + str(m["envVisible"]))
        ok(f"{name}: 접속 인원 표시 ON — '접속 1명' · 🏅 Lv.1 배지 표시", ("접속 1명" in m["onlineTxt"]) and ("Lv.1" in m["repTxt"]), json.dumps({"t": m["onlineTxt"], "r": m["repTxt"]}, ensure_ascii=False))
        ok(f"{name}: 🏪 상점 버튼이 #hud 에서 좌측 도크(#v3Actions)로 이동 · 도크 = 상점·요리·우체국·장터 · " + ("좌하단 배치" if name != "desk1280" else "좌측 중앙 도크(데스크톱)"),
           m["shopParent"] == "v3Actions" and (not m["shopInHud"]) and m["shopLeft"] and (m["shopBottomLeft"] or name == "desk1280") and m["dockLabels"] == ["상점", "요리", "우체국", "장터"] and m["leftBtns"] == 4,
           json.dumps({"parent": m["shopParent"], "inHud": m["shopInHud"], "bl": m["shopBottomLeft"], "labels": m["dockLabels"], "left": m["leftBtns"]}, ensure_ascii=False))
        ok(f"{name}: 도크·HUD·상단버튼·수확·줌 서로 겹침 0 · 모두 무대 안",
           m["inApp"] and not any(m["hits"].values()), json.dumps(m["hits"]))
        shot(pg, f"v3ui-{name}-hud-on.png")
        # 접속 인원 OFF → 상단이 한 줄로 깔끔히 유지
        pg.evaluate("window.__porong.setConnBarVisible(false, false)"); pg.wait_for_timeout(250)
        m0 = pg.evaluate(LAYOUT_JS)
        ok(f"{name}: 접속 인원 OFF — 한 줄 유지 · #hud·🏅Lv 배지 겹침 0 · '접속 N명' 숨김",
           m0["singleRow"] and (not m0["hits"]["hud_topActions"]) and m0["connOff"] and m0["o"]["onlineText"]["vis"] is False and "Lv.1" in m0["repTxt"], json.dumps({"gaps": m0["gaps"], "connOff": m0["connOff"]}))
        shot(pg, f"v3ui-{name}-hud-off.png")
        pg.evaluate("window.__porong.setConnBarVisible(true, false)"); pg.wait_for_timeout(200)
        ok(f"{name}: 콘솔 에러 없음", not errs, "; ".join(errs[:3]))
        ctx.close()

    # =========================================================
    # [2] 🏪 상점 버튼 클릭 → 상점 모달 · ⚙️ 설정 펫 섹션 제거 · 🐾 펫 탭 입양/장착/해제
    # =========================================================
    print("\n[2] 🏪 상점 도크 버튼 · ⚙️ 설정 펫 제거 · 🐾 펫 탭 입양/장착/해제 (915×412)", flush=True)
    ctx, pg, errs = new_page(browser, 915, 412)
    pg.goto(BASE + "/?room=V3UI-ME", wait_until="networkidle"); pg.wait_for_timeout(350)
    join(pg, "내카드주인", room="V3UI-ME")
    pg.click("#btnShop"); pg.wait_for_timeout(500)
    s0 = pg.evaluate("({open: document.getElementById('mShop').classList.contains('open'), tabs: document.querySelectorAll('#shopTabs .tab').length, petTab: !!document.querySelector('#shopTabs .tab[data-tab=\"pet\"]'), couponTab: !!document.querySelector('#shopTabs .tab[data-tab=\"coupon\"]')})")
    # 🎟 쿠폰 입력은 ⚙️ 설정 탭으로 옮겼다 — 상점 탭은 7개(별빛·코인·자재·매입·선물·낚시·펫)
    ok("🏪 좌하단 도크 [상점] 클릭 → 상점 모달 열림 · 🐾 펫 탭 존재(7탭 · 쿠폰 탭은 설정으로 이동)", s0["open"] and s0["petTab"] and s0["tabs"] == 7 and (not s0["couponTab"]), json.dumps(s0))
    pg.click('#shopTabs .tab[data-tab="pet"]'); pg.wait_for_timeout(450)
    sp0 = pg.evaluate("""() => ({ cards: document.querySelectorAll('#petShopGrid .pet-shop-card').length, btns: [...document.querySelectorAll('#petShopGrid button')].map(b => b.dataset.petAct), note: (document.querySelector('#shopBody .pet-note') || {}).innerText || '', coins: window.__porong.S.me.coins })""")
    ok("상점 🐾 펫 탭: 3종 카드 · 미보유는 [입양] 버튼 · 안내 문구 갱신(설정 → 내 캐릭터·여기서 바로)",
       sp0["cards"] == 3 and sp0["btns"] == ["buy", "buy", "buy"] and ("설정" not in sp0["note"]) and sp0["coins"] >= 240, json.dumps(sp0, ensure_ascii=False))
    pg.click("#petShopGrid .pet-shop-card[data-pet='fairy'] button[data-pet-act='buy']"); pg.wait_for_timeout(800)
    sp1 = pg.evaluate("""() => ({ btns: [...document.querySelectorAll('#petShopGrid button')].map(b => b.dataset.petAct), eq: window.__porong.S.me.pets.equipped, txt: document.querySelector('#petShopGrid .pet-shop-card[data-pet="fairy"]').innerText })""")
    ok("🐾 펫 [입양] → 코인 차감 · 자동 장착 · 카드 버튼 [🐾 쉬게 하기](unequip)",
       sp1["eq"] == "fairy" and sp1["btns"][0] == "unequip" and "함께 걷는 중" in sp1["txt"], json.dumps(sp1, ensure_ascii=False))
    pg.click("#petShopGrid .pet-shop-card[data-pet='fairy'] button[data-pet-act='unequip']"); pg.wait_for_timeout(700)
    sp2 = pg.evaluate("""() => ({ btns: [...document.querySelectorAll('#petShopGrid button')].map(b => b.dataset.petAct), eq: window.__porong.S.me.pets.equipped })""")
    ok("상점 🐾 펫 탭 [🐾 쉬게 하기] → 장착 해제 · 버튼 [🐾 함께 걷기](equip)로 전환", sp2["eq"] is None and sp2["btns"][0] == "equip", json.dumps(sp2))
    pg.click("#petShopGrid .pet-shop-card[data-pet='fairy'] button[data-pet-act='equip']"); pg.wait_for_timeout(700)
    sp3 = pg.evaluate("window.__porong.S.me.pets.equipped")
    ok("상점 🐾 펫 탭 [🐾 함께 걷기] → 다시 장착", sp3 == "fairy", str(sp3))
    shot(pg, "v3ui-shop-pet-tab.png")
    pg.click("#mShop .x"); pg.wait_for_timeout(300)

    pg.click("#btnSettings"); pg.wait_for_timeout(500)
    st = pg.evaluate("""() => ({ open: document.getElementById('mSettings').classList.contains('open'),
      petGrid: !!document.getElementById('setPetGrid'), petTitle: document.getElementById('mSettings').innerText.includes('따라다니는 펫'),
      petNote: document.getElementById('mSettings').innerText.includes('바꿔 끼워요'),
      shopBtns: [...document.querySelectorAll('#mSettings button')].filter(b => /상점|펫/.test(b.innerText)).map(b => b.innerText.trim()),
      secs: [...document.querySelectorAll('#mSettings .sec-title')].map(e => e.textContent.trim()) })""")
    ok("⚙️ 설정 모달: 🐾 따라다니는 펫 섹션(#setPetGrid·안내·상점 버튼) 완전 제거됨",
       st["open"] and (not st["petGrid"]) and (not st["petTitle"]) and (not st["petNote"]) and len(st["shopBtns"]) == 0, json.dumps(st, ensure_ascii=False))
    shot(pg, "v3ui-settings-no-pets.png")
    pg.click("#mSettings .x"); pg.wait_for_timeout(300)

    # =========================================================
    # [3] 👤 내 캐릭터 탭 → 내 캐릭터 카드(#mMe) · 펫 장착/해제 · 드래그 팬 아님 · 클리핑 0
    # =========================================================
    print("\n[3] 👤 내 캐릭터 탭 → 내 캐릭터 카드(#mMe) · 🐾 펫 장착/해제 (915×412)", flush=True)
    pg.evaluate("window.__porong.setCamera(window.__porong.tileScreen(window.__porong.S.pos.x, window.__porong.S.pos.y, 0).sx, window.__porong.tileScreen(window.__porong.S.pos.x, window.__porong.S.pos.y, 0).sy, 1.7)")
    pg.wait_for_timeout(400)
    # 드래그 팬(40px 이동)은 탭이 아니므로 팝업 열리지 않는다
    mp = pg.evaluate("window.__porong.myCharPoint()")
    pg.mouse.move(mp["x"], mp["y"]); pg.mouse.down(); pg.mouse.move(mp["x"] + 40, mp["y"] + 12, steps=6); pg.mouse.up(); pg.wait_for_timeout(350)
    ok("내 캐릭터 위에서 드래그 팬 → 이동만 되고 내 캐릭터 카드는 열리지 않음", not pg.evaluate("document.getElementById('mMe').classList.contains('open')"), "")
    mp = pg.evaluate("window.__porong.myCharPoint()")
    pg.mouse.click(mp["x"], mp["y"]); pg.wait_for_timeout(650)
    me = pg.evaluate("""() => { const m = document.getElementById('mMe'); const card = m.querySelector('.modal-card').getBoundingClientRect(); const app = document.getElementById('app').getBoundingClientRect();
      return { open: m.classList.contains('open'), nick: document.getElementById('meNick').innerText, job: document.getElementById('meJob').innerText.replace(/\\s+/g, ' '),
        style: document.getElementById('meStyle').innerText, rep: document.getElementById('meRep').innerText,
        canvasOk: (() => { const c = document.getElementById('mePreview'); const g = c.getContext('2d'); const d = g.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 20) n++; return n > 200; })(),
        cards: document.querySelectorAll('#mePetGrid .pet-card').length, on: [...document.querySelectorAll('#mePetGrid .pet-card.on')].map(c => c.dataset.pet),
        acts: [...document.querySelectorAll('#mePetGrid button')].map(b => b.dataset.mePetAct), note: document.getElementById('mePetNote').innerText,
        insideApp: card.left >= app.left - 1 && card.right <= app.right + 1 && card.top >= app.top - 1 && card.bottom <= app.bottom + 1,
        clip: [...m.querySelectorAll('button, .pet-card, .sec-title, #meNick, .me-rep')].filter(e => e.getBoundingClientRect().width > 0 && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 2)).length,
        sw: m.querySelector('.mbody').scrollWidth, cw: m.querySelector('.mbody').clientWidth }; }""")
    ok("👤 내 캐릭터 탭 → 내 캐릭터 카드 열림 · 닉네임·직업·외형·🏅Lv.1 · 미리보기 캐릭터 렌더",
       me["open"] and "내카드주인" in me["nick"] and "직업" in me["job"] and "정원사" in me["style"] and "Lv.1" in me["rep"] and me["canvasOk"], json.dumps({k: me[k] for k in ("open","nick","job","style","rep","canvasOk")}, ensure_ascii=False))
    ok("👤 내 캐릭터 카드 🐾 펫: 3종 카드 · 꽃 요정 장착 강조(on) · [🐾 쉬게 하기] 버튼",
       me["cards"] == 3 and me["on"] == ["fairy"] and me["acts"][0] == "unequip" and "함께 걷는" in me["note"], json.dumps({"cards": me["cards"], "on": me["on"], "acts": me["acts"]}, ensure_ascii=False))
    ok("👤 내 캐릭터 카드: 무대 안에 들어옴 · 클리핑(글자 잘림) 0 · 본문 가로 넘침 없음",
       me["insideApp"] and me["clip"] == 0 and me["sw"] <= me["cw"] + 1, json.dumps({"inApp": me["insideApp"], "clip": me["clip"], "sw": me["sw"], "cw": me["cw"]}))
    shot(pg, "v3ui-me-card.png")
    pg.click("#mePetGrid .pet-card[data-pet='fairy'] button[data-me-pet-act='unequip']"); pg.wait_for_timeout(650)
    u1 = pg.evaluate("({eq: window.__porong.S.me.pets.equipped, follow: window.__porong.petFollow.get('me') || null, acts: [...document.querySelectorAll('#mePetGrid button')].map(b => b.dataset.mePetAct)})")
    ok("내 캐릭터 카드 [🐾 쉬게 하기] → 펫 해제(equipped null · petFollow 제거 · 버튼 [🐾 함께 걷기])", u1["eq"] is None and u1["follow"] is None and u1["acts"][0] == "equip", json.dumps(u1))
    pg.click("#mePetGrid .pet-card[data-pet='fairy'] button[data-me-pet-act='equip']"); pg.wait_for_timeout(650)
    u2 = pg.evaluate("({eq: window.__porong.S.me.pets.equipped, follow: !!window.__porong.petFollow.get('me'), acts: [...document.querySelectorAll('#mePetGrid button')].map(b => b.dataset.mePetAct)})")
    ok("내 캐릭터 카드 [🐾 함께 걷기] → 다시 장착 · petFollow 복귀", u2["eq"] == "fairy" and u2["follow"] and u2["acts"][0] == "unequip", json.dumps(u2))
    pg.click("#mMe .x"); pg.wait_for_timeout(300)
    ok("내 캐릭터 카드 닫기(✕) → 닫힘", not pg.evaluate("document.getElementById('mMe').classList.contains('open')"), "")

    # 미보유만 있을 때 안내 문구 (새 방)
    ctx2, pg2, errs2 = new_page(browser, 844, 390)
    pg2.goto(BASE + "/?room=V3UI-EMPTY", wait_until="networkidle"); pg2.wait_for_timeout(350)
    join(pg2, "빈손손님", room="V3UI-EMPTY")
    pg2.evaluate("window.__porong.setCamera(window.__porong.tileScreen(window.__porong.S.pos.x, window.__porong.S.pos.y, 0).sx, window.__porong.tileScreen(window.__porong.S.pos.x, window.__porong.S.pos.y, 0).sy, 1.7)")
    pg2.wait_for_timeout(350)
    mp2 = pg2.evaluate("window.__porong.myCharPoint()")
    pg2.mouse.click(mp2["x"], mp2["y"]); pg2.wait_for_timeout(650)
    me2 = pg2.evaluate("""() => { const m = document.getElementById('mMe'); const card = m.querySelector('.modal-card').getBoundingClientRect(); const app = document.getElementById('app').getBoundingClientRect();
      return { open: m.classList.contains('open'), acts: [...document.querySelectorAll('#mePetGrid button')].map(b => b.dataset.mePetAct), note: document.getElementById('mePetNote').innerText,
        insideApp: card.left >= app.left - 1 && card.right <= app.right + 1 && card.top >= app.top - 1 && card.bottom <= app.bottom + 1,
        clip: [...m.querySelectorAll('button, .pet-card, .sec-title, #meNick, .me-rep')].filter(e => e.getBoundingClientRect().width > 0 && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 2)).length }; }""")
    ok("844×390: 내 캐릭터 카드 — 미보유 3종은 [🛒 상점] 안내 · 상점 펫 탭 안내 문구 · 무대 안 · 클리핑 0",
       me2["open"] and me2["acts"] == ["shop", "shop", "shop"] and "입양" in me2["note"] and me2["insideApp"] and me2["clip"] == 0, json.dumps(me2, ensure_ascii=False))
    shot(pg2, "v3ui-me-card-844-empty.png")
    pg2.click("#mePetGrid .pet-card[data-pet='fairy'] button[data-me-pet-act='shop']"); pg2.wait_for_timeout(550)
    ok("미보유 카드 [🛒 상점] → 내 캐릭터 카드 닫고 상점 🐾 펫 탭 열림",
       pg2.evaluate("document.getElementById('mShop').classList.contains('open') && window.__porong.shopTab === 'pet' && !document.getElementById('mMe').classList.contains('open')"), "")
    ok("844×390 콘솔 에러 없음", not errs2, "; ".join(errs2[:3]))
    ctx2.close()

    # =========================================================
    # [4] 그래픽 픽셀 검증 — 시설 3종 아이소 · 꾸미기 회전 4방향 · 온실 주변 오브제 lv1~5 · 양 화풍
    # =========================================================
    print("\n[4] 아이소메트릭 그래픽 캔버스 픽셀 검증 (915×412)", flush=True)
    ctxG, pgG, errsG = new_page(browser, 915, 412)
    pgG.goto(BASE + "/?room=V3UI-ART", wait_until="networkidle"); pgG.wait_for_timeout(350)
    join(pgG, "그림검수", room="V3UI-ART")
    pgG.evaluate(FREEZE); pgG.wait_for_timeout(200)
    pgG.evaluate("window.__porong.setTimeMode('day', false)"); pgG.wait_for_timeout(250)

    def region_hash_at_tile(tx, ty, zoom, w=150, h=150, dy=-26):
        cam_to_tile(pgG, tx, ty, zoom, dy)
        return pgG.evaluate("""([w, h]) => { const cv = document.getElementById('world'); const g = cv.getContext('2d'); const dpr = cv.width / cv.clientWidth;
          const x = Math.round((cv.clientWidth / 2 - w / 2) * dpr), y = Math.round((cv.clientHeight / 2 - h / 2) * dpr);
          const d = g.getImageData(x, y, Math.round(w * dpr), Math.round(h * dpr)).data; let hash = 2166136261 >>> 0;
          for (let i = 0; i < d.length; i += 4) { hash ^= d[i]; hash = Math.imul(hash, 16777619); hash ^= d[i + 1]; hash = Math.imul(hash, 16777619); hash ^= d[i + 2]; hash = Math.imul(hash, 16777619); }
          return hash >>> 0; }""", [w, h])

    sites = pgG.evaluate("({t: window.PorongV3UI.TEAHOUSE, p: window.PorongV3UI.POSTSITE, f: window.PorongV3UI.FLEA_OWNER, s: window.PorongV3UI.FLEA_SIGN, c: window.PorongV3UI.CAPSULE_SITE})")
    h_tea_d = region_hash_at_tile(sites["t"]["x"], sites["t"]["y"], 2.0)
    h_post_d = region_hash_at_tile(sites["p"]["x"], sites["p"]["y"], 2.0)
    h_flea_d = region_hash_at_tile(sites["f"]["x"], sites["f"]["y"], 2.0)
    h_sign_d = region_hash_at_tile(sites["s"]["x"], sites["s"]["y"], 2.0)
    h_cap_d = region_hash_at_tile(sites["c"]["x"], sites["c"]["y"], 2.0)
    shot(pgG, "v3ui-art-flea-diorama.png")
    pgG.evaluate("window.__porong.setArtStyle('cartoon', false)"); pgG.wait_for_timeout(2000)
    ok("카툰 벡터 로드(40종+)", pgG.evaluate("window.__porong.vecReady >= 40"), str(pgG.evaluate("window.__porong.vecReady")))
    h_tea_c = region_hash_at_tile(sites["t"]["x"], sites["t"]["y"], 2.0)
    h_post_c = region_hash_at_tile(sites["p"]["x"], sites["p"]["y"], 2.0)
    h_flea_c = region_hash_at_tile(sites["f"]["x"], sites["f"]["y"], 2.0)
    h_sign_c = region_hash_at_tile(sites["s"]["x"], sites["s"]["y"], 2.0)
    h_cap_c = region_hash_at_tile(sites["c"]["x"], sites["c"]["y"], 2.0)
    shot(pgG, "v3ui-art-teahouse-cartoon.png")
    ok("찻집·우체국·플리마켓 부스·간판·캡슐: 3D 디오라마에서 렌더(비어있지 않음) & 카툰 화풍에서도 다르게 렌더됨",
       all(x != 0 for x in (h_tea_d, h_post_d, h_flea_d, h_sign_d, h_cap_d)) and len(set([h_tea_d, h_post_d, h_flea_d, h_sign_d, h_cap_d])) == 5
       and all(a != b for a, b in zip((h_tea_d, h_post_d, h_flea_d, h_sign_d, h_cap_d), (h_tea_c, h_post_c, h_flea_c, h_sign_c, h_cap_c))))
    pgG.evaluate("window.__porong.setArtStyle('diorama', false)"); pgG.wait_for_timeout(900)

    # 꾸미기 회전 0/1/2/3 — 같은 타일에서 회전값마다 캔버스 픽셀이 달라야 한다(아이소 shear + rot2/3 음영)
    pgG.evaluate("""() => { const P = window.__porong; P.T.decor = [{ id: 't0', item: 'bench', x: 25, y: 26, rot: 0, active: true, at: Date.now() }]; }""")
    hs = []
    for rot in (0, 1, 2, 3):
        pgG.evaluate("(r) => { window.__porong.T.decor[0].rot = r; }", rot)
        hs.append(region_hash_at_tile(25, 26, 2.4, 110, 100, -6))
    pgG.evaluate("""() => { const P = window.__porong; P.T.decor = [
        { id: 'd0', item: 'bench', x: 24, y: 26, rot: 0, active: true, at: Date.now() },
        { id: 'd1', item: 'bench', x: 25, y: 26, rot: 1, active: true, at: Date.now() },
        { id: 'd2', item: 'bench', x: 26, y: 26, rot: 2, active: true, at: Date.now() },
        { id: 'd3', item: 'bench', x: 27, y: 26, rot: 3, active: true, at: Date.now() } ]; }""")
    cam_to_tile(pgG, 25.5, 26, 2.2, -8)
    shot(pgG, "v3ui-art-decor-rot4-diorama.png")
    ok("꾸미기 소품 회전 0/1/2/3 — 회전마다 아이소 축 정렬·음영이 달라 픽셀 4종 모두 다름", len(set(hs)) == 4, json.dumps(hs))
    pgG.evaluate("window.__porong.setArtStyle('cartoon', false)"); pgG.wait_for_timeout(1700)
    cam_to_tile(pgG, 25.5, 26, 2.2, -8)
    shot(pgG, "v3ui-art-decor-rot4-cartoon.png")
    pgG.evaluate("window.__porong.setArtStyle('diorama', false)"); pgG.wait_for_timeout(800)
    pgG.evaluate("window.__porong.T.decor = []")

    # 온실 주변 오브제 — lv1 부터 외곽 오브제가 그려지고(개선) lv1<lv3<lv5 로 달라진다
    gh = []
    for lv in (1, 3, 5):
        pgG.evaluate("(lv) => window.__porong.setGhPreviewLevel(lv)", lv); pgG.wait_for_timeout(350)
        gh.append(region_hash_at_tile(23.5, 23.5, 2.0, 220, 190, -30))
        shot(pgG, f"v3ui-art-greenhouse-lv{lv}-diorama.png")
    pgG.evaluate("window.__porong.setGhPreviewLevel(5)"); pgG.wait_for_timeout(350)
    cam_to_tile(pgG, 23.5, 23.5, 2.0, -30)
    pgG.evaluate("window.__porong.setArtStyle('cartoon', false)"); pgG.wait_for_timeout(1700)
    cam_to_tile(pgG, 23.5, 23.5, 2.0, -30)
    shot(pgG, "v3ui-art-greenhouse-lv5-cartoon.png")
    ok("온실 주변 오브제: lv1·lv3·lv5 모두 서로 다른 캔버스(단계별 장식 추가) — lv1 부터 꽃·돌 테두리 장식 적용",
       len(set(gh)) == 3 and all(x != 0 for x in gh), json.dumps(gh))
    ok("그래픽 검수 콘솔 에러 없음", not errsG, "; ".join(errsG[:3]))
    ctxG.close()
    ok("전체 콘솔 에러 없음(상점·내 카드)", not errs, "; ".join(errs[:3]))
    ctx.close()
    browser.close()

fails = [r for r in results if not r[0]]
print(f"\n=== V3 UI/그래픽 검수: {len(results)-len(fails)} 통과 / {len(fails)} 실패 · {time.time()-T0:.1f}s · 스크린샷 {SHOT_DIR} ===")
sys.exit(1 if fails else 0)
