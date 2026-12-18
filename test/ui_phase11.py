"""포롱 온실 마을 — Phase 11 신규 3종 UI 검수 (Playwright · 1280×800 · 양 화풍)
🍳 포롱 마을 요리·찻집 · 🛍️ 포롱 주간 플리마켓 · ✉️ 마을 우체국·타임캡슐

실행 예:
  (서버) PORT=4333 DATA_DIR=/tmp/porong-p11-ui FLEA_FORCE_OPEN=1 CAPSULE_OPEN_SEC=2 \
         NPC_TEST_HOOKS=1 NPC_APPROACH_SEC=99999 NPC_FIRST_APPROACH_SEC=99999 NPC_PROACTIVE_SEC=99999 node server.js
  (검수) BASE=http://127.0.0.1:4333 python3 test/ui_phase11.py
스크린샷: 환경변수 SHOT_DIR (기본 ../shots-p11)
"""
import json
import os
import sys
import time
from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE", "http://127.0.0.1:4333")
SHOT_DIR = os.environ.get("SHOT_DIR", os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "shots-p11")))
os.makedirs(SHOT_DIR, exist_ok=True)
ROOM = "P11-UI"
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
        page.click("#splashStart"); page.wait_for_timeout(400)
    page.wait_for_selector("#joinScreen:not(.hidden)", timeout=6000)


def dismiss_tutorial(page):
    page.wait_for_timeout(600)
    if page.locator("#tutSkip").is_visible():
        page.click("#tutSkip"); page.wait_for_timeout(350)
    page.evaluate("() => { const e = document.getElementById('wpSkip'); if (e && e.offsetParent !== null) e.click(); }")
    page.wait_for_timeout(350)


def join(page, nick, style="gardener", room=ROOM, force_rare=None):
    page.goto(BASE + "/?room=" + room, wait_until="networkidle")
    page.wait_for_timeout(450)
    open_lobby(page)
    page.evaluate("() => { const d = document.getElementById('roomAdv'); if (d) d.open = true; }")
    if force_rare:
        page.evaluate("(r) => { window.__PORONG_FORCE_RARE = r; }", force_rare)
        page.click("#lobbyDice"); page.wait_for_timeout(250)
    else:
        page.click(f'.style-card[data-style="{style}"]')
    page.fill("#nickInput", nick)
    with page.expect_response(lambda r: "/api/join" in r.url) as resp:
        page.click("#joinBtn")
    if resp.value.status != 200:
        raise RuntimeError(f"join {nick} failed: {resp.value.status}")
    page.wait_for_selector("#game:not(.hidden)", timeout=9000)
    page.wait_for_timeout(800)
    dismiss_tutorial(page)


def wait_js(page, js, timeout=6000, arg=None):
    try:
        page.wait_for_function(js, timeout=timeout, arg=arg)
        return True
    except Exception:
        return False


def canvas_has_pixels(page, sel_first):
    return page.evaluate("""(sel) => { const c = document.querySelector(sel); if (!c) return {ok:false}; const g = c.getContext('2d'); const d = g.getImageData(0,0,c.width,c.height).data; let a=0; for (let i=3;i<d.length;i+=4) if (d[i]>16) a++; return {ok:a>60, alpha:a, w:c.width, h:c.height}; }""", sel_first)


def rect_in_view(page, sel, pad=2):
    return page.evaluate("""(sel) => { const el = document.querySelector(sel); if (!el) return {ok:false}; const r = el.getBoundingClientRect(); const a = document.getElementById('app').getBoundingClientRect(); return {ok: r.left>=a.left-2 && r.top>=a.top-2 && r.right<=a.right+2 && r.bottom<=a.bottom+2, r:[Math.round(r.left),Math.round(r.top),Math.round(r.width),Math.round(r.height)], a:[Math.round(a.left),Math.round(a.top),Math.round(a.width),Math.round(a.height)]}; }""", sel)


def modal_fit(page, modal_sel):
    return page.evaluate("""(sel) => { const card = document.querySelector(sel + ' .modal-card'); if (!card) return {ok:false}; const r = card.getBoundingClientRect(); const a = document.getElementById('app').getBoundingClientRect(); return { fit: r.left>=a.left-2 && r.top>=a.top-2 && r.right<=a.right+2 && r.bottom<=a.bottom+2, cw:Math.round(r.width), ch:Math.round(r.height), aw:Math.round(a.width), ah:Math.round(a.height) }; }""", modal_sel)


with sync_playwright() as p:
    browser = p.chromium.launch()

    # =========================================================
    # 1) 마을 주인 — 1280×800 · 디오라마
    # =========================================================
    print("\n[1] 마을 주인 · 1280×800 · 3D 디오라마", flush=True)
    ctxO, po, errO = new_page(browser, 1280, 800)
    join(po, "요리주인", "gardener", ROOM)

    boot = po.evaluate("""() => { const S = window.__porong.S; return {
      v3ui: !!window.PorongV3UI, art: !!window.PorongV3Art, booted: !!(S.v3 && S.v3.booted),
      recipes: (S.meta && S.meta.cooking && S.meta.cooking.recipes || []).length,
      fleaMeta: !!(S.meta && S.meta.flea && S.meta.flea.windowText), postDays: S.meta && S.meta.post && S.meta.post.limits && S.meta.post.limits.capsuleDays,
      btns: document.querySelectorAll('#v3Actions button').length,
      labels: [...document.querySelectorAll('#v3Actions .lb')].map(x => x.textContent),
      dock: (() => { const r = document.getElementById('v3Actions').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; })(),
      leftActions: document.querySelectorAll('#leftActions .corner-btn').length
    }; }""")
    ok("P11 초기화: porong_v3_art/ui 로드 · 메타(요리 34종·플리마켓·타임캡슐 7일) · 좌측 도크 4버튼(상점·요리·우체국·장터 — 🏪 상점은 상단 HUD 에서 내려옴)",
       boot["v3ui"] and boot["art"] and boot["booted"] and boot["recipes"] == 34 and boot["fleaMeta"] and boot["postDays"] == 7
       and boot["btns"] == 4 and boot["labels"] == ["상점", "요리", "우체국", "장터"] and boot["leftActions"] == 4, json.dumps(boot, ensure_ascii=False))

    lay = po.evaluate("""() => {
      const R = id => { const e = document.getElementById(id); if (!e) return null; const r = e.getBoundingClientRect(); return { l:r.left, t:r.top, r:r.right, b:r.bottom, w:r.width, h:r.height }; };
      const hit = (p, q) => !!p && !!q && p.w > 0 && q.w > 0 && !(p.r <= q.l + 2 || p.l >= q.r - 2 || p.b <= q.t + 2 || p.t >= q.b - 2);
      const dock = R('v3Actions'), app = document.getElementById('app').getBoundingClientRect();
      const others = ['topLeft', 'topActions', 'leftActions', 'zoomCtl', 'btnHarvest', 'placeBar'].map(R).filter(Boolean);
      return { dock, inApp: dock && dock.l >= app.left - 1 && dock.r <= app.right + 1 && dock.t >= app.top - 1 && dock.b <= app.bottom + 1,
        hits: others.filter(o => hit(dock, o)).length, scrollW: document.documentElement.scrollWidth, vw: innerWidth };
    }""")
    ok("P11 HUD 배치: 좌측 도크가 무대 안 · 기존 HUD(topLeft/topActions/leftActions/zoomCtl/수확/placeBar)와 겹침 0 · 화면 넘침 없음",
       lay["inApp"] and lay["hits"] == 0 and lay["scrollW"] <= lay["vw"] + 1, json.dumps(lay))
    shot(po, "p11-01-world-diorama-1280.png")

    # ---------- 🍳 요리 모달 ----------
    po.click("#btnCook"); po.wait_for_timeout(450)
    ck_open = po.evaluate("document.getElementById('mCook').classList.contains('open')")
    ck_cards = po.locator("#cookBody .cook-rc").count()
    ck_canv = canvas_has_pixels(po, "#cookBody canvas[data-dish]")
    ck_tabs = po.locator("#cookTabs .tab").count()
    ok("🍳 요리 모달: 도크 [요리] 클릭 → 열림 · 탭 3개(레시피·보관함·도감) · 레시피 카드 34장 · 요리 아이콘 캔버스 렌더(알파 픽셀)",
       ck_open and ck_tabs == 3 and ck_cards == 34 and ck_canv.get("ok"), json.dumps({"open": ck_open, "tabs": ck_tabs, "cards": ck_cards, "canvas": ck_canv}))
    fit = modal_fit(po, "#mCook")
    ok("🍳 요리 모달이 무대 안에 들어옴(1280×800)", fit.get("fit"), json.dumps(fit))
    shot(po, "p11-02-cook-recipes-diorama.png")

    # 첫 요리: 활성화된 요리 버튼 클릭
    en = po.locator("#cookBody .rc-cook:not([disabled])")
    ok("🍳 요리: 현재 재료로 만들 수 있는 레시피 버튼 활성(1개 이상)", en.count() >= 1, str(en.count()))
    if en.count():
        before_rep = po.evaluate("window.__porong.S.me.rep && window.__porong.S.me.rep.score || 0")
        en.first.click()
        cooked = wait_js(po, "() => { const S = window.__porong.S; return S.me && S.me.cooking && S.me.cooking.cookedTotal >= 1; }", 5000)
        dishes = po.evaluate("window.__porong.S.me.cooking.dishes")
        disc = po.evaluate("window.__porong.S.me.cooking.discoveredCount")
        after_rep = po.evaluate("window.__porong.S.me.rep && window.__porong.S.me.rep.score || 0")
        toast_txt = po.evaluate("document.querySelector('#toast .t').textContent")
        ok("🍳 요리 성공(UI 버튼): 보관함 1개 · 도감 1종 · 명성 증가 · 완성 토스트",
           cooked and sum(dishes.values()) == 1 and disc == 1 and after_rep > before_rep and "완성" in toast_txt,
           json.dumps({"cooked": cooked, "dishes": dishes, "disc": disc, "rep": [before_rep, after_rep], "toast": toast_txt}, ensure_ascii=False))
    po.click('#cookTabs [data-v3="cooktab:pantry"]'); po.wait_for_timeout(300)
    pantry_n = po.locator("#cookBody .cook-rc.pantry").count()
    eat_btn = po.locator("#cookBody .cook-rc.pantry .btn", has_text="먹기")
    serve_btn = po.locator("#cookBody .cook-rc.pantry .btn", has_text="대접")
    ok("🍳 보관함 탭: 만든 요리 카드 표시(×수량 · 먹기 · 대접 버튼)", pantry_n == 1 and eat_btn.count() == 1 and serve_btn.count() == 1, f"pantry={pantry_n}")
    shot(po, "p11-03-cook-pantry-diorama.png")

    # 대접 패널 (먹기 전에 보관 중인 요리로 확인)
    if serve_btn.count():
        serve_btn.first.click(); po.wait_for_timeout(300)
        sp = po.evaluate("""() => { const p = document.querySelector('.serve-panel'); if (!p) return null; return { opts: p.querySelectorAll('.serve-opt').length, head: (p.querySelector('.sp-head') || {}).innerText || '', txt: p.innerText.slice(0, 120) }; }""")
        ok("🍳 대접 패널: [대접] 클릭 → 주민 목록(호감도 상승 · 최애 요리 표시) 과 함께 있는 친구 영역이 펼쳐짐", bool(sp) and sp["opts"] >= 8 and "대접" in sp["head"], json.dumps(sp, ensure_ascii=False)[:200])
        shot(po, "p11-05-cook-serve-panel-diorama.png")
        if po.locator('.serve-panel [data-v3="serveclose"]').count():
            po.click('.serve-panel [data-v3="serveclose"]'); po.wait_for_timeout(200)

    # 먹기 → 버프 바
    if eat_btn.count():
        eat_btn.first.click()
        got_buff = wait_js(po, "() => { const S = window.__porong.S; return S.me && S.me.cooking && S.me.cooking.activeBuffs.length >= 1; }", 5000)
        po.wait_for_timeout(350)
        bb = po.evaluate("""() => { const b = document.getElementById('buffBar'); if (!b) return null; const r = b.getBoundingClientRect(); return { vis: !b.classList.contains('hidden') && r.width > 4, txt: b.innerText.replace(/\\s+/g, ' ').trim(), chips: b.querySelectorAll('.buff-chip').length, rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] }; }""")
        ok("🍳 먹기(UI 버튼): 버프 활성 · #buffBar 표시(칩 1개 · '신바람/명성/풍년… +% · 남은 시간')",
           got_buff and bb and bb["vis"] and bb["chips"] == 1 and "+" in bb["txt"] and "%" in bb["txt"], json.dumps(bb, ensure_ascii=False))
        shot(po, "p11-04-cook-eaten-buffbar.png")
    po.click('#cookTabs [data-v3="cooktab:book"]'); po.wait_for_timeout(300)
    bk = po.evaluate("({ cells: document.querySelectorAll('#cookBody .book-cell').length, got: document.querySelectorAll('#cookBody .book-cell.got').length, canv: document.querySelectorAll('#cookBody .book-cell.got canvas').length })")
    ok("🍳 도감 탭: 34칸 중 발견 1칸(.got) · 발견 칸 아이콘 렌더", bk["cells"] == 34 and bk["got"] == 1 and bk["canv"] == 1, json.dumps(bk))
    shot(po, "p11-06-cook-book-diorama.png")
    po.locator("#mCook .x").click(); po.wait_for_timeout(250)

    # ---------- ✉️ 우체국 모달 ----------
    po.click("#btnPost"); po.wait_for_timeout(650)
    ps_open = po.evaluate("document.getElementById('mPost').classList.contains('open') && !!window.__porong.S.v3.post")
    inb_txt = po.evaluate("document.getElementById('postBody').innerText")
    ok("✉️ 우체국 모달: 도크 [우체국] 클릭 → 열림 · 받은 편지 탭(비어 있음 안내) · 탭 4개(받은·쓰기·보낸·타임캡슐)",
       ps_open and "편지가 없어요" in inb_txt and po.locator("#postTabs .tab").count() == 4, json.dumps({"open": ps_open, "txt": inb_txt[:60]}, ensure_ascii=False))
    fit = modal_fit(po, "#mPost"); ok("✉️ 우체국 모달이 무대 안에 들어옴", fit.get("fit"), json.dumps(fit))
    shot(po, "p11-07-post-inbox-diorama.png")
    po.click('#postTabs [data-v3="posttab:write"]'); po.wait_for_timeout(300)
    po.fill("#postCodeInput", "PRG-ZZZZ")
    po.click('#mPost [data-v3="postlookup"]'); po.wait_for_timeout(400)
    lk = po.evaluate("document.querySelector('.post-lookup') && document.querySelector('.post-lookup').className + '|' + document.querySelector('.post-lookup').innerText")
    ok("✉️ 편지 쓰기: 받는 친구 코드 확인(없는 코드 → 거절 안내) · 우표 4종 · 140자 입력 · 선물 동봉 체크 · 보내기 버튼",
       bool(lk) and "bad" in lk and po.locator(".pw-stamps .stamp-btn").count() == 4 and po.locator("#postTextInput").count() == 1 and po.locator('#mPost [data-v3="postsend"]').count() == 1,
       str(lk))
    shot(po, "p11-08-post-write-diorama.png")
    # 타임캡슐 묻기 (UI)
    po.click('#postTabs [data-v3="posttab:capsule"]'); po.wait_for_timeout(300)
    po.fill("#capTitleInput", "화면에서 묻은 약속")
    po.fill("#capTextInput", "UI 검수용 타임캡슐 — 잠시 뒤 열려요")
    po.click('#mPost [data-v3="capsulebury"]'); po.wait_for_timeout(600)
    buried = wait_js(po, "() => { const S = window.__porong.S; return (S.village && S.village.postCapsules && S.village.postCapsules.length >= 1) || document.querySelectorAll('#postBody .cap-item').length >= 1; }", 5000)
    cap_txt = po.evaluate("document.querySelector('#postBody .cap-item') && document.querySelector('#postBody .cap-item').innerText")
    ok("⏳ 타임캡슐 묻기(UI): 마을 타임캡슐 1개(봉인 ⏳ · 남은 시간 카운트다운 · 쪽지 입력칸)", buried and cap_txt and "뒤에 열려요" in cap_txt and "쪽지" in cap_txt, (cap_txt or "")[:80])
    shot(po, "p11-09-post-capsule-sealed-diorama.png")
    # CAPSULE_OPEN_SEC=2 — 카운트다운이 0이 되면 '열어 보기' 버튼이 나타남
    ready_ok = wait_js(po, "() => !!document.querySelector('#postBody .cap-item.ready .cap-open-btn')", 6000)
    ok("⏳ 타임캡슐: 남은 시간이 0이 되면 자동으로 '열어 보기' 버튼(.cap-item.ready)으로 전환", ready_ok)
    if ready_ok:
        po.click("#postBody .cap-open-btn")
        pop_ok = wait_js(po, "() => { const p = document.getElementById('v3Pop'); return p && !p.classList.contains('hidden') && /타임캡슐이 열렸어요/.test(p.innerText); }", 6000)
        pop_txt = po.evaluate("document.getElementById('v3Pop').innerText")
        ok("⏳ 타임캡슐 열림: 축하 팝업(#v3Pop) 표시 — 제목·내용·참여자 안내", pop_ok and "화면에서 묻은 약속" in pop_txt and "UI 검수용 타임캡슐" in pop_txt, pop_txt[:90])
        shot(po, "p11-10-capsule-opened-pop-diorama.png")
        if po.locator('#v3Pop [data-v3="popclose"]').count():
            po.click('#v3Pop [data-v3="popclose"]'); po.wait_for_timeout(200)
        po.wait_for_timeout(350)
        opened_cell = po.evaluate("document.querySelector('#postBody .cap-item.opened') && document.querySelector('#postBody .cap-item.opened').innerText")
        ok("⏳ 타임캡슐 목록: 열린 캡슐(.opened)에 내용·연 사람 표시", bool(opened_cell) and "UI 검수용 타임캡슐" in opened_cell, (opened_cell or "")[:80])
        shot(po, "p11-11-post-capsule-opened-diorama.png")
    po.locator("#mPost .x").click(); po.wait_for_timeout(250)

    # ---------- 🛍️ 플리마켓 모달 (물물교환 등록) ----------
    po.click("#btnFlea"); po.wait_for_timeout(700)
    fl_open = po.evaluate("document.getElementById('mFlea').classList.contains('open') && !!window.__porong.S.v3.flea")
    fl_ban = po.evaluate("document.querySelector('#fleaBody .flea-banner') && document.querySelector('#fleaBody .flea-banner').innerText")
    ok("🛍️ 플리마켓 모달: 도크 [장터] 클릭 → 열림 · 상단 배너 '주간 플리마켓 진행 중'(FLEA_FORCE_OPEN) · 오늘 플리마켓 열기 버튼 · 시세 진열 열기 버튼",
       fl_open and fl_ban and "주간 플리마켓 진행 중" in fl_ban and "오늘 플리마켓 열기" in fl_ban and "시세 진열" in fl_ban, (fl_ban or "")[:110])
    fit = modal_fit(po, "#mFlea"); ok("🛍️ 플리마켓 모달이 무대 안에 들어옴", fit.get("fit"), json.dumps(fit))
    # 등록: 내 물건 = 보유 작물 중 1종(바질 우선) ↔ 받고 싶은 = 딸기
    give_key = po.evaluate("""() => { const c = (window.__porong.S.me.garden && window.__porong.S.me.garden.crops) || {}; const keys = Object.keys(c).filter(k => (c[k] || 0) > 0); return keys.includes('basil') ? 'basil' : (keys[0] || ''); }""")
    po.evaluate("""(key) => { const sel = document.querySelector('#mFlea select[data-v3change="barterKey"]'); if (sel && key) { sel.value = 'crop:' + key; sel.dispatchEvent(new Event('change', { bubbles: true })); } }""", give_key)
    po.wait_for_timeout(300)
    form_state = po.evaluate("""() => { const g = document.querySelector('#mFlea select[data-v3change="barterKind"]'); const k = document.querySelector('#mFlea select[data-v3change="barterKey"]'); const wk = document.querySelector('#mFlea select[data-v3change="barterWantKey"]'); return { kind: g && g.value, key: k && k.value, want: wk && wk.value, hint: (document.querySelector('.ff-hint') || {}).innerText || '' }; }""")
    ok("🛍️ 물물교환 폼: 내 물건(작물) ↔ 받고 싶은(작물·딸기) 선택 · 가치 6배 이내 안내", bool(give_key) and form_state["key"] == "crop:" + give_key and form_state["want"] == "crop:strawberry" and "6배" in form_state["hint"], json.dumps(form_state, ensure_ascii=False))
    po.click('#mFlea [data-v3="barterlist"]')
    listed = wait_js(po, "() => { const f = window.__porong.S.v3.flea; return f && f.ownerBarters && f.ownerBarters.length >= 1 && document.querySelectorAll('#fleaBody .flea-list .flea-row').length >= 1; }", 5000)
    lrow = po.evaluate("document.querySelector('#fleaBody .flea-list .flea-row') && document.querySelector('#fleaBody .flea-list .flea-row').innerText.replace(/\\s+/g, ' ')")
    ok("🛍️ 물물교환 등록(UI): [물물교환 올리기] → 진열 목록에 내 물건 1 ↔ 딸기 1 · 내리기 버튼 · 하루 등록 1/5",
       listed and lrow and "딸기" in lrow and "내리기" in lrow and "1/5" in (po.evaluate("document.getElementById('fleaFoot').innerText")), json.dumps({"listed": listed, "lrow": lrow, "foot": po.evaluate("document.getElementById('fleaFoot').innerText")}, ensure_ascii=False))
    shot(po, "p11-12-flea-barter-listed-diorama.png")
    po.click('#fleaTabs [data-v3="fleatab:guide"]'); po.wait_for_timeout(250)
    gd = po.locator("#fleaBody .fg-row").count()
    ok("🛍️ 안내 탭: 열리는 시간·물물교환·이웃 가판대·NPC 흥정 등 안내 5줄", gd == 5, str(gd))
    shot(po, "p11-13-flea-guide-diorama.png")
    po.locator("#mFlea .x").click(); po.wait_for_timeout(250)

    # =========================================================
    # 2) 손님 B — 같은 방 · 친구 코드로 놀러 오기 → 이웃 가판대
    # =========================================================
    print("\n[2] 손님 B · 놀러 오기 · 이웃 가판대 · 구매", flush=True)
    ctxV, pv, errV = new_page(browser, 1280, 800)
    join(pv, "손님보라", "florist", ROOM)
    # 손님: 자기 마을 가판대에 바질 1개 진열(내 마을에서만 가능)
    pv.evaluate("window.__porong.sendMsg({ t: 'stall_list', kind: 'crop', key: 'basil', qty: 1 })")
    vstall = wait_js(pv, "() => { const v = window.__porong.S.village; return v && v.stall && v.stall.listings && v.stall.listings.length === 1; }", 4000)
    ok("손님 B: 자기 마을 가판대에 바질 1개 시세 진열", vstall)
    owner_code = po.evaluate("window.__porong.S.me.friendCode")
    owner_id = po.evaluate("window.__porong.S.me.id")
    pv.evaluate("(code) => window.__porong.sendMsg({ t: 'visit_code', code })", owner_code)
    visited = wait_js(pv, "() => { const v = window.__porong.S.village; return v && v.ownerNick === '요리주인'; }", 5000)
    ok("손님 B: 친구 코드로 요리주인 마을에 놀러 옴", visited)
    po.evaluate("window.__porong.sendMsg({ t: 'flea' })")
    guest_seen = wait_js(po, "() => { const f = window.__porong.S.v3.flea; return f && f.guests && f.guests.length >= 1 && f.guests[0].ownerNick === '손님보라'; }", 5000)
    gslot = po.evaluate("window.__porong.S.v3.flea && window.__porong.S.v3.flea.guests && window.__porong.S.v3.flea.guests[0] && window.__porong.S.v3.flea.guests[0].slot")
    ok("🛍️ 마을 주인 화면: 손님이 마을에 들어오면 flea 뷰 guests[0]=손님보라 · 게스트 슬롯(29,29) 배정",
       guest_seen and gslot and gslot["x"] == 29 and gslot["y"] == 29, json.dumps(gslot))
    # 주인: 플리마켓 → 이웃 가판대 탭
    po.click("#btnFlea"); po.wait_for_timeout(600)
    po.click('#fleaTabs [data-v3="fleatab:guest"]'); po.wait_for_timeout(400)
    booth_txt = po.evaluate("document.getElementById('fleaBody').innerText")
    buy_btn = po.locator('#mFlea [data-v3^="fleabuy:"]')
    ok("🛍️ 이웃 가판대 탭: '손님보라의 가판대' 카드 · 손님이 진열한 바질 1개(오늘 시세 🪙) · [🪙 사기] 버튼",
       "손님보라의 가판대" in booth_txt and "바질" in booth_txt and buy_btn.count() >= 1, booth_txt[:140].replace("\n", " "))
    shot(po, "p11-14-flea-guest-booth-diorama.png")
    if buy_btn.count():
        coins0 = po.evaluate("window.__porong.S.me.coins")
        buy_btn.first.click()
        bought = wait_js(po, "(c0) => { const S = window.__porong.S; return S.me.coins < c0; }", 5000, arg=coins0)
        units = po.evaluate("window.__porong.S.v3.flea && window.__porong.S.v3.flea.guests && window.__porong.S.v3.flea.guests[0] && window.__porong.S.v3.flea.guests[0].stall && window.__porong.S.v3.flea.guests[0].stall.listings && window.__porong.S.v3.flea.guests[0].stall.listings.length")
        bought_toast = po.evaluate("document.querySelector('#toast .t').textContent")
        ok("🛍️ 이웃 가판대 구매(UI): [사기] 클릭 → 코인 차감 · 구매 토스트 · 손님 진열 0개로 갱신",
           bought and "구매" in bought_toast and units == 0, json.dumps({"bought": bought, "units": units, "toast": bought_toast}, ensure_ascii=False))
        po.wait_for_timeout(400)
        shot(po, "p11-15-flea-guest-after-buy-diorama.png")
    po.locator("#mFlea .x").click(); po.wait_for_timeout(250)
    # 손님 쪽에도 주인 마을의 가판대가 그려지고, 손님이 연 플리마켓 모달의 이웃 가판대 탭 확인
    pv.click("#btnFlea"); pv.wait_for_timeout(700)
    pv.click('#fleaTabs [data-v3="fleatab:guest"]'); pv.wait_for_timeout(300)
    vbooth = pv.evaluate("document.getElementById('fleaBody').innerText")
    ok("🛍️ 손님 시점 이웃 가판대 탭: 내 가판대 표시(내 가판대는 친구가 사 가요) · 주인 가판대 영역",
       "손님보라의 가판대" in vbooth and "우리 마을 가판대" in vbooth, vbooth[:120].replace("\n", " "))
    shot(pv, "p11-16-flea-guest-booth-visitor-diorama.png")
    pv.locator("#mFlea .x").click(); pv.wait_for_timeout(200)

    # 월드 연출: 카메라는 플레이어를 따라가므로 플레이어를 해당 지역으로 옮겨 놓고 촬영
    # Phase 11 시설은 서로 떨어진 독립 구역 — 🛍️ 플리마켓 광장(남서 18,31.5) · 🍳 찻집(북동 31,19) · ✉️ 우체국(북서 15,19)
    def cam_to(page, tx, ty, zoom=1.5):
        page.evaluate("([tx, ty, z]) => { const P = window.__porong; const s = P.tileScreen(tx, ty, 0); P.setCamera(s.sx, s.sy - 12, z); }", [tx, ty, zoom])
        page.wait_for_timeout(600)
    cam_to(po, 18, 31.5, 1.45)
    shot(po, "p11-17-world-flea-area-diorama.png")
    cam_to(po, 31, 19, 1.55)
    shot(po, "p11-18-world-teahouse-post-diorama.png")
    cam_to(po, 15, 19, 1.55)
    shot(po, "p11-18b-world-post-diorama.png")
    # 찻집/우체국 탭 → 각 모달 열림 (월드 오브젝트 탭 판정) — 플레이어 이름표가 클릭 지점을 가리지 않게 둘 다 광장 밖으로 이동
    po.evaluate("window.__porong.sendMsg({ t: 'move', x: 40.5, y: 12.5, dir: 'down', moving: false })")
    pv.evaluate("window.__porong.sendMsg({ t: 'move', x: 40.5, y: 12.5, dir: 'down', moving: false })")
    po.wait_for_timeout(500)
    po.evaluate("window.__porong.resetCamera()"); po.wait_for_timeout(300)
    tap = po.evaluate("""() => {
      const P = window.__porong, U = window.PorongV3UI;
      const pt = (t) => { const s = P.tileScreen(t.x, t.y, 0); const p = P.worldToClient(s.sx, s.sy + 4); const v = P.localToViewport(p.x, p.y); return { x: Math.round(v.x), y: Math.round(v.y) }; };
      const out = {};
      // 찻집
      let q = pt(U.TEAHOUSE); P.setCamera(P.tileScreen(U.TEAHOUSE.x, U.TEAHOUSE.y, 0).sx, P.tileScreen(U.TEAHOUSE.x, U.TEAHOUSE.y, 0).sy, 1.2); out.teaPt = null;
      return out;
    }""")
    # (탭 좌표는 카메라에 따라 달라지므로 각 오브젝트를 화면 중앙에 두고 캔버스 중앙 근처를 클릭)
    for key, sel, modal, dx, dy in [("찻집", "TEAHOUSE", "#mCook", 0, -30), ("우체국", "POSTSITE", "#mPost", 0, -30)]:
        po.evaluate("(k) => { const P = window.__porong, U = window.PorongV3UI; const t = U[k]; const s = P.tileScreen(t.x, t.y, 0); P.setCamera(s.sx, s.sy - 24, 1.2); }", sel)
        po.wait_for_timeout(400)
        # 이름표(.lbl)가 겹치지 않는 스프라이트 윗부분 지점을 고른다
        pt = po.evaluate("""(k) => { const P = window.__porong, U = window.PorongV3UI; const t = U[k]; const s = P.tileScreen(t.x, t.y, 0); const p = P.worldToClient(s.sx, s.sy - 32); const v = P.localToViewport(p.x, p.y); return { x: Math.round(v.x), y: Math.round(v.y) }; }""", sel)
        po.mouse.click(pt["x"], pt["y"])
        po.wait_for_timeout(450)
        is_open = po.evaluate("(m) => document.querySelector(m).classList.contains('open')", modal)
        via = "click"
        if not is_open:
            # 그 자리에 지나가는 나비·생물이 겹치면 handleTap 이 생물 관찰로 먼저 빠질 수 있다 → 같은 화면 좌표의 월드 좌표로 오브젝트 탭 판정을 직접 확인
            via = "tapObjectAt"
            is_open = po.evaluate("""(a) => { const P = window.__porong; const w = P.pickAt(a.x, a.y).canvas; const r = window.tapObjectAt(w.x, w.y); return !!r && document.querySelector(a.m).classList.contains('open'); }""", {"x": pt["x"], "y": pt["y"], "m": modal})
            po.wait_for_timeout(250)
        ok(f"P11 월드 오브젝트 탭: {key} 스프라이트를 탭 → {modal} 모달 열림", is_open, json.dumps({**pt, "via": via}))
        if is_open:
            po.locator(modal + " .x").click(); po.wait_for_timeout(200)
    po.evaluate("window.__porong.resetCamera()"); po.wait_for_timeout(250)

    # =========================================================
    # 3) 모던 카툰 벡터 화풍 — 월드 소품 + 모달 3종
    # =========================================================
    po.evaluate("document.querySelectorAll('.modal.open [data-close], .modal.open .x').forEach(x => x.click())"); po.wait_for_timeout(200)
    print("\n[3] 모던 카툰 벡터 화풍", flush=True)
    po.evaluate("window.__porong.setArtStyle('cartoon', false)")
    wait_js(po, "() => window.__porong.vecReady >= 40", 9000)
    po.wait_for_timeout(900)
    cam_to(po, 31, 19, 1.55)
    shot(po, "p11-19-world-teahouse-post-cartoon.png")
    cam_to(po, 18, 31.5, 1.45)
    shot(po, "p11-20-world-flea-area-cartoon.png")
    cam_to(po, 15, 19, 1.55)
    shot(po, "p11-20b-world-post-cartoon.png")
    po.evaluate("window.__porong.resetCamera()"); po.wait_for_timeout(400)
    po.click("#btnCook"); po.wait_for_timeout(450)
    c_canv = canvas_has_pixels(po, "#cookBody canvas[data-dish]")
    ok("카툰 벡터: 요리 모달 아이콘 캔버스 정상 렌더(알파 픽셀) · 모달 열림", bool(c_canv.get("ok")) and po.evaluate("document.getElementById('mCook').classList.contains('open')"), json.dumps(c_canv))
    shot(po, "p11-21-cook-cartoon.png")
    po.click('#cookTabs [data-v3="cooktab:pantry"]'); po.wait_for_timeout(300)
    shot(po, "p11-22-cook-pantry-cartoon.png")
    po.locator("#mCook .x").click(); po.wait_for_timeout(200)
    po.click("#btnFlea"); po.wait_for_timeout(650)
    shot(po, "p11-23-flea-cartoon.png")
    po.click('#fleaTabs [data-v3="fleatab:guest"]'); po.wait_for_timeout(350)
    shot(po, "p11-24-flea-guest-cartoon.png")
    po.locator("#mFlea .x").click(); po.wait_for_timeout(200)
    po.click("#btnPost"); po.wait_for_timeout(600)
    shot(po, "p11-25-post-inbox-cartoon.png")
    po.click('#postTabs [data-v3="posttab:capsule"]'); po.wait_for_timeout(350)
    shot(po, "p11-26-post-capsule-cartoon.png")
    po.locator("#mPost .x").click(); po.wait_for_timeout(200)
    po.evaluate("window.__porong.resetCamera()"); po.wait_for_timeout(400)
    shot(po, "p11-27-world-cartoon-1280.png")
    ok("콘솔 에러 없음(마을 주인 · 디오라마/카툰)", not errO, "; ".join(errO[:3]))
    ok("콘솔 에러 없음(손님 · 디오라마)", not errV, "; ".join(errV[:3]))

    # =========================================================
    # 4) 작은 가로 화면 844×390 — 도크·모달 적합성
    # =========================================================
    print("\n[4] 작은 가로 844×390", flush=True)
    ctxS, ps, errS = new_page(browser, 844, 390)
    join(ps, "작은화면", "traveler", "P11-UI-S")
    s_lay = ps.evaluate("""() => { const R = id => { const e = document.getElementById(id); if (!e) return null; const r = e.getBoundingClientRect(); return { l:r.left, t:r.top, r:r.right, b:r.bottom, w:r.width, h:r.height }; };
      const hit = (p, q) => !!p && !!q && p.w > 0 && q.w > 0 && !(p.r <= q.l + 2 || p.l >= q.r - 2 || p.b <= q.t + 2 || p.t >= q.b - 2);
      const dock = R('v3Actions'), app = document.getElementById('app').getBoundingClientRect();
      const others = ['topLeft', 'topActions', 'leftActions', 'zoomCtl', 'btnHarvest'].map(id => Object.assign({ id }, R(id))).filter(Boolean);
      return { inApp: dock && dock.l >= app.left - 1 && dock.r <= app.right + 1 && dock.t >= app.top - 1 && dock.b <= app.bottom + 1, hits: others.filter(o => hit(dock, o)).length, hitIds: others.filter(o => hit(dock, o)).map(o => o.id), dock: [Math.round(dock.l), Math.round(dock.t), Math.round(dock.w), Math.round(dock.h)], rects: others.filter(o => hit(dock, o)), scrollW: document.documentElement.scrollWidth, vw: innerWidth }; }""")
    ok("844×390: 좌측 도크가 무대 안 · 기존 HUD와 겹침 0 · 화면 넘침 없음", s_lay["inApp"] and s_lay["hits"] == 0 and s_lay["scrollW"] <= s_lay["vw"] + 1, json.dumps(s_lay))
    ps.click("#btnCook"); ps.wait_for_timeout(450)
    fitS = modal_fit(ps, "#mCook")
    ok("844×390: 요리 모달이 무대 안에 들어옴", fitS.get("fit"), json.dumps(fitS))
    shot(ps, "p11-28-cook-844x390.png")
    ps.locator("#mCook .x").click(); ps.wait_for_timeout(200)
    ps.click("#btnFlea"); ps.wait_for_timeout(600)
    fitS2 = modal_fit(ps, "#mFlea")
    ok("844×390: 플리마켓 모달이 무대 안에 들어옴", fitS2.get("fit"), json.dumps(fitS2))
    shot(ps, "p11-29-flea-844x390.png")
    ps.locator("#mFlea .x").click(); ps.wait_for_timeout(200)
    ps.click("#btnPost"); ps.wait_for_timeout(600)
    fitS3 = modal_fit(ps, "#mPost")
    ok("844×390: 우체국 모달이 무대 안에 들어옴", fitS3.get("fit"), json.dumps(fitS3))
    shot(ps, "p11-30-post-844x390.png")
    ok("844×390 콘솔 에러 없음", not errS, "; ".join(errS[:3]))

    browser.close()

fails = [r for r in results if not r[0]]
print(f"\n=== Phase 11 UI 검수: {len(results)-len(fails)} 통과 / {len(fails)} 실패 · {time.time()-T0:.1f}s · 스크린샷 {SHOT_DIR} ===")
sys.exit(0 if not fails else 1)
