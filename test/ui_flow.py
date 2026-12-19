"""포롱 온실 마을 — 상점(선물)·마을회관·NPC 대화·공사·설정·재접속·토큰만료 플로우 검수 (48×48)"""
import os, sys, json, re
from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE", "http://127.0.0.1:4328")
OUT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "browser", "porong"))
os.makedirs(OUT, exist_ok=True)
ROOM = "FLOW-TEST"
results = []
def ok(name, cond, detail=""):
    results.append((bool(cond), name, detail))

def main():
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={"width": 412, "height": 915}, device_scale_factor=2, is_mobile=True, has_touch=True, locale="ko-KR")
        pg = ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "Failed to load resource" not in m.text else None)
        pg.goto(BASE + f"/?room={ROOM}", wait_until="networkidle")
        pg.wait_for_timeout(500)
        # 스플래시/타이틀 화면: '터치하여 시작'을 눌러야 로비가 보인다 (강제 가로 회전 상태)
        ok("첫 실행: 스플래시/타이틀 화면", pg.is_visible("#splash") and pg.is_visible("#splashStart") and "포롱 온실 마을" in pg.inner_text("#splash .splash-title"))
        ok("로비는 스플래시에 가려져 있음", pg.evaluate("(()=>{const r=document.getElementById('joinBtn').getBoundingClientRect(); const el=document.elementFromPoint(r.left+r.width/2, r.top+r.height/2); return !!(el && el.closest('#splash'));})()") is True)
        pg.screenshot(path=os.path.join(OUT, "flow-splash.png"))
        pg.click("#splashStart"); pg.wait_for_timeout(450)
        ok("터치하여 시작 → 스플래시 닫히고 로비", pg.is_visible("#joinBtn") and not pg.is_visible("#splash"))
        ok("세로 폰 412×915: 강제 가로 회전 유지(로비)", pg.evaluate("document.documentElement.classList.contains('forced-landscape')"))
        pg.wait_for_timeout(300)
        pg.fill("#nickInput", "플로우")
        pg.click('.style-card[data-style="leaf"]')
        pg.click("#joinBtn")
        pg.wait_for_selector("#game:not(.hidden)", timeout=8000)
        pg.wait_for_timeout(800)
        # 새 마을 첫 입장 튜토리얼 → 건너뛰기로 닫고 계속
        if pg.locator("#tutorial").is_visible():
            pg.click("#tutSkip"); pg.wait_for_timeout(300)
        pg.screenshot(path=os.path.join(OUT, "flow-joined.png"))
        first_id = pg.evaluate("window.__porong.S.me.id")
        ok("로비에서 자유 닉네임 입장", pg.evaluate("window.__porong.S.me.nick") == "플로우" and first_id.startswith("p_"), first_id)
        ok("세로 폰 412×915: 강제 가로 회전 유지(게임)", pg.evaluate("document.documentElement.classList.contains('forced-landscape')") and pg.evaluate("(()=>{const c=document.getElementById('world'); return c.clientWidth > c.clientHeight})()"))
        ok("관계 태그 UI·배지 없음", pg.locator("#relChips, #relCustom, .rel-chip, .rel-badge").count() == 0
           and "관계" not in pg.inner_text("#game") and "관계" not in pg.inner_text("#joinScreen"))

        # 0) 😊 감정(이모지) 팝오버: 감정 버튼을 누르면 실제로 보이고, 고르면 내 머리 위에 이모지가 뜬다
        ok("처음에는 감정 팝오버가 보이지 않음", not pg.is_visible("#emoteBar"))
        pg.click("#btnEmote"); pg.wait_for_timeout(260)
        ebox = pg.locator("#emoteBar").bounding_box()
        ok("😊 감정 버튼 → 팝오버가 실제로 보임", pg.is_visible("#emoteBar") and bool(ebox) and ebox["width"] > 10 and ebox["height"] > 10
           and pg.locator("#emoteBar .emote").count() == 5, json.dumps(ebox))
        pg.screenshot(path=os.path.join(OUT, "flow-emote-open.png"))
        pg.click('#emoteBar .emote[data-emote="✨"]'); pg.wait_for_timeout(420)
        em = pg.evaluate("""() => { const P = window.__porong; const e = P.S.emotes.get(P.S.me.id); return e ? { emoji: e.emoji, age: performance.now() - e.at } : null; }""")
        ok("감정 선택 → 내 이모지 ✨ 표시(S.emotes)", bool(em) and em["emoji"] == "✨" and em["age"] < 2000, json.dumps(em))
        ok("감정 선택 후 팝오버 닫힘", not pg.evaluate("document.getElementById('emoteBar').classList.contains('open')")
           and not pg.is_visible("#emoteBar"))
        pg.screenshot(path=os.path.join(OUT, "flow-emote-popped.png"))

        # 1) 상점: 별빛 충전 → 코인 교환 → 자재 구매 → 쿠폰
        gem0 = pg.evaluate("window.__porong.S.me.gems")
        pg.click("#gemChip"); pg.wait_for_timeout(400)
        pg.screenshot(path=os.path.join(OUT, "flow-shop-gem.png"))
        pg.click("#gemGrid .shop-item:nth-child(1) .btn"); pg.wait_for_timeout(700)
        gem1 = pg.evaluate("window.__porong.S.me.gems")
        ok("별빛 모의 충전 (+100)", gem1 == gem0 + 100, f"{gem0} → {gem1}")

        pg.click('#shopTabs .tab[data-tab="coin"]'); pg.wait_for_timeout(300)
        coin0 = pg.evaluate("window.__porong.S.me.coins")
        pg.click("#coinGrid .shop-item:nth-child(1) .btn"); pg.wait_for_timeout(700)
        coin1 = pg.evaluate("window.__porong.S.me.coins")
        ok("보석 → 코인 교환 (+100)", coin1 == coin0 + 100, f"{coin0} → {coin1}")
        ok("일일 교환 한도 기록", pg.evaluate("window.__porong.S.me.exchange.spent") == 100,
           str(pg.evaluate("window.__porong.S.me.exchange.spent")))

        pg.click('#shopTabs .tab[data-tab="mat"]'); pg.wait_for_timeout(300)
        wood0 = pg.evaluate("window.__porong.S.me.mats.wood")
        pg.click("#matGrid .shop-item:nth-child(1) .btn"); pg.wait_for_timeout(700)
        wood1 = pg.evaluate("window.__porong.S.me.mats.wood")
        ok("자재 구매 (+30 목재)", wood1 == wood0 + 30, f"{wood0} → {wood1}")

        # 🎟 쿠폰은 상점 → ⚙️ 설정으로 옮겼다 (상점에는 쿠폰 탭·입력 없음)
        ok("상점에 쿠폰 탭 없음", pg.locator('#shopTabs .tab[data-tab="coupon"]').count() == 0
           and pg.locator("#mShop #couponInput").count() == 0, str(pg.locator("#mShop #couponInput").count()))
        pg.click("#mShop .mfoot .btn.ghost"); pg.wait_for_timeout(300)
        pg.click("#btnSettings"); pg.wait_for_timeout(450)
        ok("⚙️ 설정에 쿠폰 입력이 있음", pg.locator("#mSettings #couponInput").count() == 1)
        pg.evaluate("window.__porong.setSettingsTab('coupon')"); pg.wait_for_timeout(250)
        pg.fill("#couponInput", "PORONGHOME")
        coin2 = pg.evaluate("window.__porong.S.me.coins")
        pg.click("#couponBtn"); pg.wait_for_timeout(900)
        coin3 = pg.evaluate("window.__porong.S.me.coins")
        ok("쿠폰 사용 (+200 코인)", coin3 == coin2 + 200, f"{coin2} → {coin3}")
        pg.click("#mSettings .x"); pg.wait_for_timeout(300)

        # 1-2) 상점 🎁 선물 탭 → 선물 구매
        pg.click("#gemChip"); pg.wait_for_timeout(300)
        pg.click('#shopTabs .tab[data-tab="gift"]'); pg.wait_for_timeout(300)
        ok("상점 🎁 선물 탭 · 선물 6종", pg.locator("#giftGrid .gift-item").count() == 6, str(pg.locator("#giftGrid .gift-item").count()))
        cake0 = pg.evaluate("(window.__porong.S.me.gifts && window.__porong.S.me.gifts.carrot_cake) || 0")
        pg.click('#giftGrid .gift-item:nth-child(1) .btn'); pg.wait_for_timeout(700)
        cake1 = pg.evaluate("(window.__porong.S.me.gifts && window.__porong.S.me.gifts.carrot_cake) || 0")
        ok("당근 케이크 선물 구매 (+1 · 🪙40)", cake1 == cake0 + 1, f"{cake0} → {cake1}")
        pg.screenshot(path=os.path.join(OUT, "flow-shop-gift.png"))
        pg.click("#mShop .x"); pg.wait_for_timeout(250)

        # 1-3) 🏛 마을회관 모달 · 🙂 주민 NPC 대화 · 🎁 선물 주기 · 📬 우편함
        pg.evaluate("window.__porong.openTownHall()"); pg.wait_for_timeout(400)
        ok("🏛 마을회관 모달(마을 소식 · 파티 버튼)", pg.is_visible("#thPartyBtn") and pg.locator("#thNews .th-news-row").count() >= 8,
           str(pg.locator("#thNews .th-news-row").count()))
        pg.screenshot(path=os.path.join(OUT, "flow-townhall.png"))
        pg.click("#mTownhall .x"); pg.wait_for_timeout(200)

        pg.evaluate("""() => {
          const P = window.__porong; const n = P.npcs[0];
          P.S.pos.x = n.x + 0.5; P.S.pos.y = n.y + 0.5; P.sendMove(true);
          P.S.ws.send(JSON.stringify({ t: 'npc_talk', npcId: n.id }));
        }""")
        pg.wait_for_selector("#mNpc.open", timeout=5000); pg.wait_for_timeout(300)
        ok("주민 NPC 대화 모달(선택지 2 · 호감도 0)", pg.locator("#npcChoices .npc-choice").count() == 2 and pg.inner_text("#npcAffNum").strip() == "0",
           pg.inner_text("#npcTitle"))
        pg.click('#npcChoices .npc-choice[data-choice="warm"]'); pg.wait_for_timeout(700)
        aff1 = pg.inner_text("#npcAffNum").strip()
        ok("다정한 대답 → 호감도 상승(+8~15)", aff1 not in ("0", "") and pg.is_visible("#npcDelta"), aff1)
        pg.click("#npcGiftToggle"); pg.wait_for_timeout(250)
        ok("🎁 선물 주기 목록에 보유 선물 표시", pg.locator("#npcGifts .npc-gift-item").count() >= 1,
           str(pg.locator("#npcGifts .npc-gift-item").count()))
        pg.click("#npcGifts .npc-gift-item .btn"); pg.wait_for_timeout(800)
        aff2 = pg.inner_text("#npcAffNum").strip()
        ok("NPC에게 선물 주기 → 호감도 추가 상승", aff2 != aff1, f"{aff1} → {aff2}")
        pg.screenshot(path=os.path.join(OUT, "flow-npc-dialogue.png"))
        pg.click("#mNpc .x"); pg.wait_for_timeout(200)
        pg.evaluate("window.__porong.openMailbox()"); pg.wait_for_timeout(300)
        ok("📬 우편함 모달 열림(선물 없을 때 안내)", "선물" in pg.inner_text("#mailBody"), pg.inner_text("#mailBody")[:40])
        pg.click("#mMailbox .x"); pg.wait_for_timeout(200)

        # 2) 테라포밍: 🛠 버튼 → 공사 드로어 → 도구 → 블록 선택 → 공사 실행
        ok("공사 드로어 기본 닫힘", not pg.evaluate("document.getElementById('buildDrawer').classList.contains('open')"))
        pg.click("#btnBuild"); pg.wait_for_timeout(300)
        ok("🛠 버튼으로 공사 드로어 펼침", pg.evaluate("document.getElementById('buildDrawer').classList.contains('open')"))
        pg.click('#toolWrap .tool[data-op="path"]'); pg.wait_for_timeout(350)
        ok("공사 도구 선택 시 드로어 자동 접힘(맵 가리지 않음)",
           not pg.evaluate("document.getElementById('buildDrawer').classList.contains('open')"))
        ok("공사 도구 안내 pill 표시", pg.is_visible("#buildPill") and "길" in pg.inner_text("#buildPill"))
        vis = pg.evaluate("""() => {
          const P = window.__porong; const r = document.getElementById('world').getBoundingClientRect();
          const N = P.MAP_N;
          const lm = [[23,23],[24,23],[23,24],[24,24],[22,23],[25,23],[22,24],[25,24],[23,22],[24,22],[23,25],[24,25]];
          const protectedBlock = (bx, by) => lm.some(([x, y]) => Math.floor(x / 3) === bx && Math.floor(y / 3) === by);
          const hasHouse = (bx, by) => P.T.buildings.some(b => (Math.floor(b.x / 3) === bx && Math.floor(b.y / 3) === by) || (Math.floor(b.door.x / 3) === bx && Math.floor(b.door.y / 3) === by));
          const hasChange = (bx, by) => {
            for (let y = by * 3; y < by * 3 + 3; y++) for (let x = bx * 3; x < bx * 3 + 3; x++) {
              const t = P.T.tiles[y * N + x]; if (t === 'g' || t === 's' || t === 'w') return true;
            }
            return false;
          };
          const cands = [];
          for (let ty = 16; ty < 34; ty++) for (let tx = 16; tx < 34; tx++) {
            const bx = Math.floor(tx / 3), by = Math.floor(ty / 3);
            if (protectedBlock(bx, by) || hasHouse(bx, by) || !hasChange(bx, by)) continue;
            const c = P.centerOf(tx, ty);
            if (!(c.x > r.left + 30 && c.x < r.right - 30 && c.y > r.top + 90 && c.y < r.bottom - 190)) continue;
            const el = document.elementFromPoint(c.x, c.y);
            if (!el || el.id !== 'world') continue;
            cands.push([tx, ty]);
          }
          return cands[0] || null;
        }""")
        ok("공사할 수 있는 보이는 타일 찾음", vis is not None, str(vis))
        c = pg.evaluate(f"window.__porong.centerOf({vis[0]}, {vis[1]})")
        pg.mouse.click(c["x"], c["y"])
        pg.wait_for_timeout(300)
        ok("블록 선택(탭)", pg.evaluate("!!window.__porong.S.blockSel"), str(pg.evaluate("window.__porong.S.blockSel")))
        ok("공사 실행 버튼이 pill에 표시", pg.is_visible("#buildPillApply"))
        coins_before = pg.evaluate("window.__porong.S.me.coins")
        pg.click("#buildPillApply"); pg.wait_for_timeout(900)
        coins_after = pg.evaluate("window.__porong.S.me.coins")
        ok("길 공사로 코인 차감(60)", coins_after == coins_before - 60, f"{coins_before} → {coins_after}")
        ok("공사 후 되돌리기 활성", pg.evaluate("!document.getElementById('btnUndo').disabled"))
        pg.screenshot(path=os.path.join(OUT, "flow-terra.png"))
        pg.click("#btnBuild"); pg.wait_for_timeout(250)   # 되돌리기는 공사 드로어 안에 있다
        pg.click("#btnUndo"); pg.wait_for_timeout(800)
        ok("되돌리기 후 재화 50% 환급", pg.evaluate("window.__porong.S.me.coins") == coins_after + 30,
           str(pg.evaluate("window.__porong.S.me.coins")))
        ok("공사 후 도구·선택 해제", pg.evaluate("window.__porong.S.tool") is None and pg.evaluate("window.__porong.S.blockSel") is None)

        # 2-1) 📋 미션: 공사 1회 → 데일리 미션 보상 → 출석 체크
        pg.click("#btnMission"); pg.wait_for_timeout(400)
        ok("미션 모달 3탭", pg.locator("#missionTabs .tab").count() == 3)
        daily_rows = pg.locator("#missionBody .mission-row").count()
        ok("데일리 미션 4종 표시", daily_rows == 4, str(daily_rows))
        terra_claim = pg.evaluate("""() => {
          const items = window.__porong.S.me.missions.daily.items;
          const t = items.find(i => i.id === 'terra');
          return t ? { progress: t.progress, claimable: t.claimable } : null;
        }""")
        ok("지형 공사 → 데일리 미션 달성", bool(terra_claim) and terra_claim["progress"] >= 1, json.dumps(terra_claim))
        coins_m0 = pg.evaluate("window.__porong.S.me.coins")
        if terra_claim and terra_claim["claimable"]:
            pg.click('#missionBody .mission-row.ready .btn'); pg.wait_for_timeout(900)
        coins_m1 = pg.evaluate("window.__porong.S.me.coins")
        ok("데일리 미션 보상 수령(+60)", coins_m1 == coins_m0 + 60, f"{coins_m0} → {coins_m1}")
        ok("보상 받은 미션은 완료 표시", pg.locator("#missionBody .mission-row.done").count() >= 1)
        pg.click('#missionTabs .tab[data-mtab="attend"]'); pg.wait_for_timeout(300)
        ok("출석판 20칸", pg.locator("#missionBody .attend-cell").count() == 20)
        pg.click("#attendBtn"); pg.wait_for_timeout(900)
        ok("오늘 출석 체크 → 1일차 도장", pg.evaluate("window.__porong.S.me.missions.attend.count") == 1
           and pg.locator("#missionBody .attend-cell.on").count() == 1,
           str(pg.evaluate("window.__porong.S.me.missions.attend.count")))
        ok("출석 후 버튼 비활성(중복 방지)", pg.evaluate("document.getElementById('attendBtn').disabled") is True)
        pg.screenshot(path=os.path.join(OUT, "flow-mission-attend.png"))
        pg.click("#mMission .x"); pg.wait_for_timeout(250)

        # 3) 채팅: 💬 버튼 → 퀵 문구 + 일본어 번역
        pg.click("#btnChat"); pg.wait_for_timeout(300)
        pg.select_option("#chatLang", "ja"); pg.wait_for_timeout(600)
        pg.click('#quickPhrases button:nth-child(3)'); pg.wait_for_timeout(800)
        log = pg.inner_text("#chatLog")
        ok("일본어 번역 표시", "ありがとう" in log, log[-60:])
        pg.select_option("#chatLang", "en"); pg.wait_for_timeout(600)
        pg.fill("#chatInput", "바보 같은 실수였어"); pg.click("#chatSend"); pg.wait_for_timeout(700)
        ok("마스킹 전송", "**" in pg.inner_text("#chatLog"), pg.inner_text("#chatLog")[-60:])
        pg.screenshot(path=os.path.join(OUT, "flow-chat.png"))
        pg.click("#btnChat"); pg.wait_for_timeout(300)

        # 3-2) 🌿 온실 3단계: ① 화단(씨앗 심기) → ② 교배소(이슬딸기) → ③ 선물 제작(이슬딸기 잼) → 주민에게 선물
        pg.evaluate("(() => { const P = window.__porong; P.S.pos.x = 22.5; P.S.pos.y = 25.5; P.S.path = []; P.S.pending = null; P.sendMove(true); })()")
        pg.wait_for_timeout(250)
        pg.evaluate("window.__porong.openGreenhouse('beds')"); pg.wait_for_timeout(400)
        ok("온실 모달 4탭(화단·교배소·선물 제작·도감·💌 추억의 편지) · 흐름 배너",
           pg.locator("#ghTabs .tab").count() == 4 and "① 화단 키우기" in pg.inner_text("#ghFlow") and "추억의 편지" in pg.inner_text("#ghTabs"))
        ok("온실 환경 프리셋 3종 · 레벨 배지(Lv.1 · 6칸) · 증축 버튼",
           pg.locator("#ghPresets .gh-preset").count() == 3 and "Lv.1" in pg.inner_text("#ghLevelBadge")
           and "6칸" in pg.inner_text("#ghLevelBadge") and "증축" in pg.inner_text("#ghUpgradeBtn"))
        pg.click('#ghPresets .gh-preset[data-preset="star"]'); pg.wait_for_timeout(550)
        ok("온실 프리셋 원터치 변경(🌙 별빛 보온) → 계속 유지",
           pg.evaluate("window.__porong.S.me.garden.preset") == "star"
           and pg.locator('#ghPresets .gh-preset[data-preset="star"].on').count() == 1,
           str(pg.evaluate("window.__porong.S.me.garden.preset")))
        pg.click("#ghPlots .gh-plot.empty"); pg.wait_for_timeout(250)
        ok("빈 화분 탭 → 씨앗 고르기 4종", pg.locator("#ghSeedPick .gsp-seed").count() == 4)
        pg.locator("#ghSeedPick .gsp-seed").first.click(); pg.wait_for_timeout(800)
        ok("화분에 바질 심기", pg.evaluate("window.__porong.S.me.garden.plots[0].crop") == "basil")
        pg.screenshot(path=os.path.join(OUT, "flow-gh-beds.png"))
        pg.click('#ghTabs .tab[data-ghtab="breed"]'); pg.wait_for_timeout(300)
        pg.click('#ghPickRow .gh-pick-chip[data-pick="basil"]'); pg.wait_for_timeout(180)
        pg.click('#ghPickRow .gh-pick-chip[data-pick="strawberry"]'); pg.wait_for_timeout(220)
        pv = pg.inner_text("#ghPreview").replace("\n", " ")
        ok("교배 미리보기: 이슬딸기 · 100% · 미발견 도감", "이슬딸기" in pv and "100%" in pv and "미발견 도감" in pv, pv)
        pg.screenshot(path=os.path.join(OUT, "flow-gh-breed.png"))
        pg.click("#ghBreedBtn"); pg.wait_for_timeout(950)
        ok("첫 교배 성공 → 이슬딸기 도감 등록", "dewberry" in (pg.evaluate("window.__porong.S.me.garden.discovered") or []))
        pg.click('#ghTabs .tab[data-ghtab="craft"]'); pg.wait_for_timeout(300)
        ok("선물 제작 4종 · 희귀 도감 24칸(1/24)", pg.locator("#ghGiftList .gh-gift-row").count() == 4
           and "1 / 24" in pg.inner_text("#ghPaneCraft .gh-progress"))
        pg.screenshot(path=os.path.join(OUT, "flow-gh-craft.png"))
        pg.click('#ghGiftList .gh-craft-btn[data-gift="dewberry_jam"]'); pg.wait_for_timeout(900)
        ok("이슬딸기 잼 제작 → 보유 선물 +1",
           pg.evaluate("(window.__porong.S.me.gifts && window.__porong.S.me.gifts.dewberry_jam) || 0") == 1)
        # 💌 추억의 편지 탭 (아직 0/16 · 잠금 16칸) + 미발견 변이 조건 힌트
        pg.click('#ghTabs .tab[data-ghtab="letters"]'); pg.wait_for_timeout(320)
        ok("💌 추억의 편지 탭 — 16칸 · 0/16 수집 · 잠금 안내",
           pg.locator("#ghLetterGrid .gh-letter-card").count() == 16
           and pg.locator("#ghLetterGrid .gh-letter-card.locked").count() == 16
           and "0 / 16" in pg.inner_text("#ghLetterProgress"))
        pg.click('#ghTabs .tab[data-ghtab="craft"]'); pg.wait_for_timeout(320)
        ok("도감 변이 힌트에 온실 프리셋·날씨 조건 표시", "조건" in pg.inner_text("#ghCollHint") and "교배하면" in pg.inner_text("#ghCollHint"),
           pg.inner_text("#ghCollHint")[:100])
        # 📋 오늘의 의뢰판 — 온실 푸터에서 열기
        pg.click("#ghReqBtn"); pg.wait_for_timeout(500)
        ok("온실에서 📋 오늘의 의뢰판 열림 · 3건 카드",
           pg.locator("#mRequests.open").count() == 1 and pg.locator("#reqList .req-card-item").count() == 3)
        pg.click("#mRequests .x"); pg.wait_for_timeout(200)
        pg.click("#mGreenhouse .x"); pg.wait_for_timeout(200)

        # 3-2-1) 📋 의뢰판 — 마을회관·상점에서도 열리고, 가능하면 UI로 납품→보상 받기
        pg.evaluate("window.__porong.openTownHall()"); pg.wait_for_timeout(350)
        pg.click("#thReqBtn"); pg.wait_for_timeout(500)
        ok("🏛 마을회관 버튼으로 📋 의뢰판 열림 · 주민·상점·마을회관 3건",
           pg.locator("#mRequests.open").count() == 1 and pg.locator("#reqList .req-card-item").count() == 3
           and all(t in pg.inner_text("#reqList") for t in ("주민 부탁", "상점 주문", "마을회관 의뢰")))
        pg.screenshot(path=os.path.join(OUT, "flow-requests.png"))
        req_items = pg.evaluate("window.__porong.S.me.requests.items")
        d_idx = next((i for i, it in enumerate(req_items) if it.get("canDeliver")), -1)
        if d_idx >= 0:
            pg.click(f"#reqList .req-card-item:nth-child({d_idx + 1}) .req-deliver"); pg.wait_for_timeout(700)
            ok("의뢰 납품 → 보상 받기 버튼 활성", pg.locator(f"#reqList .req-card-item:nth-child({d_idx + 1}) .req-claim").count() == 1)
            coins_q = pg.evaluate("window.__porong.S.me.coins")
            pg.click(f"#reqList .req-card-item:nth-child({d_idx + 1}) .req-claim"); pg.wait_for_timeout(700)
            ok("의뢰 보상 수령 → 완료 표시 · 코인 지급",
               pg.locator(f"#reqList .req-card-item:nth-child({d_idx + 1}) .req-done").count() == 1
               and pg.evaluate("window.__porong.S.me.coins") > coins_q,
               f"{coins_q} → {pg.evaluate('window.__porong.S.me.coins')}")
        else:
            ok("의뢰 카드 — 보유 부족 시 납품 버튼 비활성 · 부족 수량 안내",
               pg.locator("#reqList .req-deliver[disabled]").count() >= 1 and "필요" in pg.inner_text("#reqList"))
        pg.click("#mRequests .x"); pg.wait_for_timeout(150)
        pg.click("#mTownhall .x"); pg.wait_for_timeout(150)
        pg.evaluate("window.__porong.openShopModal('gift')"); pg.wait_for_timeout(300)
        pg.click("#shopReqBtn"); pg.wait_for_timeout(500)
        ok("🛒 상점에서도 📋 의뢰판 열림", pg.locator("#mRequests.open").count() == 1 and pg.locator("#reqList .req-card-item").count() == 3)
        pg.click("#mRequests .x"); pg.wait_for_timeout(150); pg.click("#mShop .x"); pg.wait_for_timeout(150)
        # 만든 선물을 좋아하는 주민에게 선물 → 호감도 상승
        lover = pg.evaluate("(() => { const r = (window.__porong.S.me.garden.recipes || []).find(x => x.id === 'dewberry_jam'); return r && r.lovers && r.lovers[0] ? r.lovers[0].npcId : null; })()")
        target_npc = lover or pg.evaluate("window.__porong.npcs[0].id")
        aff_before = pg.evaluate(f"(() => {{ const n = window.__porong.npcs.find(x => x.id === '{target_npc}'); return n ? n.affinity : null; }})()")
        pg.evaluate(f"""() => {{
          const P = window.__porong; const n = P.npcs.find(x => x.id === '{target_npc}');
          P.S.pos.x = n.x + 0.5; P.S.pos.y = n.y + 0.5; P.sendMove(true);
          P.S.ws.send(JSON.stringify({{ t: 'npc_talk', npcId: n.id }}));
        }}""")
        pg.wait_for_selector("#mNpc.open", timeout=5000); pg.wait_for_timeout(350)
        aff_txt_before = pg.inner_text("#npcAffNum").strip()
        pg.click("#npcGiftToggle"); pg.wait_for_timeout(250)
        ok("선물 주기 목록에 제작한 이슬딸기 잼 표시",
           pg.locator("#npcGifts .npc-gift-item:has-text('이슬딸기 잼')").count() == 1)
        pg.click("#npcGifts .npc-gift-item:has-text('이슬딸기 잼') .btn"); pg.wait_for_timeout(800)
        aff_txt_after = pg.inner_text("#npcAffNum").strip()
        try:
            d_aff = int(aff_txt_after) - int(aff_txt_before)
        except Exception:
            d_aff = None
        ok("제작 선물 선물 → 보유 선물 소모 · 호감도 상승(최애 +18~25)",
           ((pg.evaluate("(window.__porong.S.me.gifts && window.__porong.S.me.gifts.dewberry_jam) || 0") == 0))
           and (d_aff is not None and d_aff > 0) and (not lover or (18 <= d_aff <= 25)),
           f"{aff_txt_before} → {aff_txt_after} (lover={bool(lover)})")
        pg.screenshot(path=os.path.join(OUT, "flow-gh-gift.png"))
        pg.click("#mNpc .x"); pg.wait_for_timeout(200)

        # 3-3) 🌾 야외 밭: 다 자란 작물 탭 → 걸어가서 수확 · 빈 밭에 씨앗 심기
        # 대표 밭(중앙 광장 옆 4×2 두 곳 — 주민 집 밭 확장과 무관하게 늘 비어 있는 대로변 밭)에서 다 자란 작물을 고른다
        idx = pg.evaluate("""(() => { const P = window.__porong; const base = k => { const x = Number(k) % 48, y = Math.floor(Number(k) / 48); return y >= 25 && y <= 26 && ((x >= 13 && x <= 16) || (x >= 31 && x <= 34)); };
          const keys = Object.keys(P.farm).filter(k => base(k) && P.farm[k].readyAt === 0);
          return keys.length ? Number(keys[0]) : Number(Object.keys(P.farm).find(k => P.farm[k].readyAt === 0)); })()""")
        crop_key = pg.evaluate(f"window.__porong.farm['{idx}'].crop")
        fx0, fy0 = idx % 48, idx // 48
        pg.evaluate(f"""() => {{ const P = window.__porong;
          const opts = [[{fx0}+1,{fy0}],[{fx0}-1,{fy0}],[{fx0},{fy0}+1],[{fx0},{fy0}-1],[{fx0},{fy0}]];
          for (const [x, y] of opts) {{ if (x < 0 || y < 0 || x >= 48 || y >= 48) continue; const t = P.T.tiles[y * 48 + x]; if (t === 'w' || t === 'g' || t === 's' || t === 'p' || t === 'd') {{ P.S.pos.x = x + 0.5; P.S.pos.y = y + 0.5; P.S.path = []; P.sendMove(true); break; }} }}
          const t = P.tileScreen({fx0}, {fy0}, P.T.heights[{fy0} * 48 + {fx0}] || 0); P.setCamera(t.sx, t.sy, 1.7);
        }}""")
        pg.wait_for_timeout(400)
        pt = pg.evaluate(f"window.__porong.farmPoint({idx})")
        before_crop = pg.evaluate(f"(window.__porong.S.me.garden.crops || {{}}).{crop_key} || 0")
        pg.mouse.click(pt["x"], pt["y"])
        harvested = False
        for _ in range(28):
            pg.wait_for_timeout(300)
            if (pg.evaluate(f"(window.__porong.S.me.garden.crops || {{}}).{crop_key} || 0")) > before_crop:
                harvested = True; break
        ok("야외 밭 작물 탭 → 걸어가서 수확(작물 +1 · 다시 자람)", harvested and pg.evaluate(f"window.__porong.farm['{idx}'].regrow") is True,
           f"{crop_key} {before_crop}→{pg.evaluate(f'(window.__porong.S.me.garden.crops || {{}}).{crop_key}')}")
        pg.screenshot(path=os.path.join(OUT, "flow-farm-harvest.png"))
        empty_idx = pg.evaluate("""(() => { const P = window.__porong; const f = P.farm || {}; const empties = [];
          for (let i = 0; i < P.T.tiles.length; i++) { const x = i % 48, y = Math.floor(i / 48); if (P.T.tiles[i] === 'd' && !(i in f) && y >= 25 && y <= 26 && ((x >= 13 && x <= 16) || (x >= 31 && x <= 34))) empties.push(i); }
          if (!empties.length) for (let i = 0; i < P.T.tiles.length; i++) if (P.T.tiles[i] === 'd' && !(i in f)) empties.push(i);
          if (!empties.length) return -1;
          const clear = empties.find(i => { const x = i % 48, y = Math.floor(i / 48); return !f[(y + 1) * 48 + x + 1] && !f[y * 48 + x + 1] && !f[(y + 1) * 48 + x]; });
          return clear !== undefined ? clear : empties[0]; })()""")
        if empty_idx >= 0:
            ex, ey = empty_idx % 48, empty_idx // 48
            pg.evaluate(f"""() => {{ const P = window.__porong;
              const opts = [[{ex}+1,{ey}],[{ex}-1,{ey}],[{ex},{ey}+1],[{ex},{ey}-1],[{ex},{ey}]];
              for (const [x, y] of opts) {{ if (x < 0 || y < 0 || x >= 48 || y >= 48) continue; const t = P.T.tiles[y * 48 + x]; if (t === 'w' || t === 'g' || t === 's' || t === 'p' || t === 'd') {{ P.S.pos.x = x + 0.5; P.S.pos.y = y + 0.5; P.S.path = []; P.sendMove(true); break; }} }}
              const t = P.tileScreen({ex}, {ey}, P.T.heights[{ey} * 48 + {ex}] || 0); P.setCamera(t.sx, t.sy, 1.7);
            }}""")
            pg.wait_for_timeout(350)
            ec = pg.evaluate(f"window.__porong.centerOf({ex}, {ey})")
            pg.mouse.click(ec["x"], ec["y"])
            pg.wait_for_timeout(2400)
            ok("빈 밭 탭 → 씨앗 심기 모달", pg.is_visible("#mFarmPick .modal-card") and pg.locator("#farmPickGrid .farm-seed").count() == 4)
            if pg.is_visible("#mFarmPick .modal-card"):
                pg.screenshot(path=os.path.join(OUT, "flow-farm-pick.png"))
                pg.click('#farmPickGrid .farm-seed[data-crop="basil"]'); pg.wait_for_timeout(800)
                ok("빈 밭에 바질 심기", pg.evaluate(f"(window.__porong.farm['{empty_idx}'] || {{}}).crop") == "basil")

        # 4) ⚙️ 설정 모달: 테마 저장 + 닉네임/관계 변경 (어린이/취침 설정 없음) + 친구 코드
        pg.click("#btnSettings"); pg.wait_for_timeout(300)
        settings_text = pg.inner_text("#mSettings")
        ok("설정에 어린이/취침/부모확인 없음", all(k not in settings_text for k in ["어린이", "취침", "부모", "이용 시간"]))
        pg.evaluate("window.__porong.setSettingsTab('friend')"); pg.wait_for_timeout(200)
        ok("설정에 내 친구 코드 표시", pg.inner_text("#myFriendCode").strip().startswith("PRG-"), pg.inner_text("#myFriendCode").strip())
        pg.click("#copyFriendCode"); pg.wait_for_timeout(400)
        ok("친구코드 복사 버튼 → 안내", "복사" in pg.inner_text("#toast .t"), pg.inner_text("#toast .t"))
        pg.evaluate("window.__porong.setSettingsTab('theme')"); pg.wait_for_timeout(200)
        pg.click('#themeGrid .theme-card[data-theme="cbb"]'); pg.wait_for_timeout(300)
        pg.evaluate("window.__porong.setSettingsTab('profile')"); pg.wait_for_timeout(200)
        pg.fill("#setNick", "플로우2")
        pg.select_option("#setStyle", "slime")
        pg.click("#setSave"); pg.wait_for_timeout(900)
        ok("테마 저장(localStorage)", pg.evaluate("localStorage.getItem('porong_theme')") == "cbb")
        ok("닉네임 변경 반영", pg.evaluate("window.__porong.S.me.nick") == "플로우2", str(pg.evaluate("window.__porong.S.me.nick")))
        ok("외형 변경 반영", pg.evaluate("window.__porong.S.me.style") == "slime", str(pg.evaluate("window.__porong.S.me.style")))
        ok("설정에 관계 항목·배지 없음", pg.locator("#setRel, #setRelChips, .rel-badge").count() == 0
           and "관계" not in pg.inner_text("#peopleList"))
        pg.screenshot(path=os.path.join(OUT, "flow-cbb-phone.png"))

        # 5) 새로고침 후 자동 재입장(토큰 + 저장 프로필 유지)
        pg.reload(wait_until="networkidle")
        pg.wait_for_selector("#game:not(.hidden)", timeout=8000)
        pg.wait_for_timeout(900)
        ok("새로고침 후 자동 재입장(같은 플레이어)", pg.evaluate("window.__porong.S.me && window.__porong.S.me.id") == first_id,
           str(pg.evaluate("window.__porong.S.me && window.__porong.S.me.id")))
        ok("유효 세션 새로고침은 스플래시를 건너뛰고 바로 게임", not pg.is_visible("#splash") and pg.is_visible("#game"))
        ok("재입장 후 닉네임·외형 유지",
           pg.evaluate("window.__porong.S.me.nick") == "플로우2" and pg.evaluate("window.__porong.S.me.style") == "slime")
        ok("테마 유지", pg.evaluate("document.body.dataset.theme") == "cbb", pg.evaluate("document.body.dataset.theme"))
        ok("재입장 후 코인 유지", pg.evaluate("window.__porong.S.me.coins") > 0)

        # 6) 서버 휴면·재배포 시나리오: 저장 토큰이 만료 → 손님으로 몰래 입장하지 않고 로비로 복귀
        pg.evaluate("localStorage.setItem('porong_token', 'stale-token-after-sleep')")
        pg.reload(wait_until="networkidle")
        pg.wait_for_timeout(1200)
        ok("만료 토큰 새로고침 → 게임 대신 로비 화면", pg.is_visible("#joinScreen") and not pg.is_visible("#game"))
        ok("만료 토큰으로 '손님' 자동 입장하지 않음", pg.evaluate("window.__porong.S.me") is None)
        ok("로비에 만료 안내 문구", "만료" in pg.inner_text("#joinErr"), pg.inner_text("#joinErr"))
        ok("로비에 저장했던 닉네임·외형 미리 채워짐",
           pg.input_value("#nickInput") == "플로우2" and pg.evaluate("document.querySelector('#styleGrid .style-card.on').dataset.style") == "slime",
           f"{pg.input_value('#nickInput')}")
        pg.screenshot(path=os.path.join(OUT, "flow-token-expired-lobby.png"))
        # 다시 입장하면 새 토큰으로 정상 입장
        pg.click("#joinBtn")
        pg.wait_for_selector("#game:not(.hidden)", timeout=8000)
        pg.wait_for_timeout(700)
        if pg.locator("#tutorial").is_visible():
            pg.click("#tutSkip"); pg.wait_for_timeout(300)
        ok("만료 후 다시 입장 성공(새 플레이어)",
           str(pg.evaluate("window.__porong.S.me && window.__porong.S.me.nick") or "").startswith("플로우2")
           and pg.evaluate("window.__porong.S.me.id") != first_id,
           str(pg.evaluate("window.__porong.S.me && [window.__porong.S.me.id, window.__porong.S.me.nick]")))

        # 7) 마을 나가기
        pg.click("#btnSettings"); pg.wait_for_timeout(300)
        pg.evaluate("window.__porong.setSettingsTab('etc')"); pg.wait_for_timeout(200)
        pg.click("#btnLeave"); pg.wait_for_timeout(900)
        ok("마을 나가기 → 로비 복귀", pg.is_visible("#joinScreen") and not pg.is_visible("#game"))
        ok("나가기 후 토큰 제거", pg.evaluate("localStorage.getItem('porong_token')") is None)

        # 8) 🤝 Phase 8 — 개인 고유 마을 자동 생성 · 첫 시작 튜토리얼 · 협동 패널 · NPC 선제 접근 (가로 폰 915×412)
        ctx8 = b.new_context(viewport={"width": 915, "height": 412}, device_scale_factor=1, is_mobile=True, has_touch=True, locale="ko-KR")
        p8 = ctx8.new_page(); err8 = []
        p8.on("console", lambda m: err8.append(m.text) if m.type == "error" else None)
        p8.on("pageerror", lambda e: err8.append(str(e)))
        p8.goto(BASE, wait_until="networkidle"); p8.wait_for_timeout(500)
        if p8.locator("#splashStart").is_visible():
            p8.click("#splashStart"); p8.wait_for_timeout(400)
        lob8 = p8.evaluate("""(() => {
          const el = document.getElementById('roomCode');
          const vis = el.checkVisibility ? el.checkVisibility() : (el.getBoundingClientRect().width > 0);
          const shown = (id) => { const e = document.getElementById(id); if (!e) return false; const r = e.getBoundingClientRect(); return getComputedStyle(e).display !== 'none' && r.width > 1 && r.height > 1; };
          const DOCK_BTNS = ['btnShop', 'btnCook', 'btnPost', 'btnFlea'];
          return { vis: vis, adv: document.getElementById('roomAdv').open, val: el.value, btn: document.getElementById('joinBtn').innerText.trim(),
            advBox: shown('roomAdvBox'), dock: shown('v3Actions'), dockBtns: DOCK_BTNS.filter(shown), p11: window.__PORONG_PHASE11__ === true };
        })()""")
        ok("Phase8: 로비 — 방 코드 입력칸은 고급 옵션에 접혀 숨고 기본값 없음 · 버튼 '내 마을 시작하기'",
           lob8["vis"] is False and lob8["adv"] is False and lob8["val"] == "" and "내 마을 시작하기" in lob8["btn"], json.dumps(lob8, ensure_ascii=False))
        ok("로비: 고급 옵션(#roomAdvBox) 숨김 · 좌하단 인게임 도크(#v3Actions — 상점·요리·우체국·장터) 로비 위 노출 0",
           lob8["advBox"] is False and lob8["dock"] is False and lob8["dockBtns"] == [], json.dumps(lob8, ensure_ascii=False))
        p8.screenshot(path=os.path.join(OUT, "flow-lobby-clean.png"))
        p8.fill("#nickInput", "플로우P")
        p8.click('.style-card[data-style="gardener"]')
        p8.click("#joinBtn")
        p8.wait_for_selector("#game:not(.hidden)", timeout=8000)
        p8.wait_for_selector("#tutorial:not(.hidden)", timeout=5000)
        t8 = p8.evaluate("({room: window.__porong.S.room, step: document.getElementById('tutStep').innerText.trim(), title: document.getElementById('tutTitle').innerText.trim(), skip: document.getElementById('tutSkip').innerText.trim(), dots: document.querySelectorAll('#tutDots i').length})")
        dock8 = p8.evaluate("""() => { const e = document.getElementById('v3Actions'); if (!e) return null; const r = e.getBoundingClientRect(); return { vis: getComputedStyle(e).display !== 'none' && r.width > 1 && r.height > 1, btns: [...e.querySelectorAll('.v3-act')].map(b => b.innerText.replace(/[\\s\\u00a0]+/g, ' ').trim()) }; }""")
        exp_dock = ["상점", "요리", "우체국", "장터"] if lob8.get("p11") else ["상점"]
        ok("입장 후: 좌하단 도크(#v3Actions — " + ("상점·요리·우체국·장터" if lob8.get("p11") else "상점만 · Phase 11 숨김") + ") 정상 표시",
           bool(dock8) and dock8["vis"] is True and len(dock8["btns"]) == len(exp_dock) and all(k in " ".join(dock8["btns"]) for k in exp_dock), json.dumps(dock8, ensure_ascii=False))
        ok("Phase8: 방 코드 없이 입장 → 내 고유 마을 자동 생성(V-코드 · '플로우P의 온실 마을') · 토토 할머니 튜토리얼 1/4 자동 표시",
           re.match(r"^V-[A-Z0-9]{6}$", t8["room"].get("code", "")) and t8["room"].get("name") == "플로우P의 온실 마을" and t8["room"].get("personal") is True
           and t8["step"] == "1 / 4" and "밭" in t8["title"] and t8["dots"] == 4, json.dumps(t8, ensure_ascii=False))
        ok("Phase8: 튜토리얼 [건너뛰기] 버튼 표시", "건너뛰기" in t8["skip"])
        p8.screenshot(path=os.path.join(OUT, "flow-phase8-tutorial.png"))
        for i in range(3):
            p8.click("#tutNext"); p8.wait_for_timeout(220)
        last8 = p8.evaluate("({step: document.getElementById('tutStep').innerText.trim(), title: document.getElementById('tutTitle').innerText.trim(), rewardVis: !document.getElementById('tutReward').classList.contains('hidden'), reward: document.getElementById('tutReward').innerText})")
        ok("Phase8: 튜토리얼 4단계(친구 코드로 놀러가기) · 마지막에 환영 보상(🪙+100 🪵+20 🌸+15 🌰+1) 표시",
           last8["step"] == "4 / 4" and "친구" in last8["title"] and last8["rewardVis"] and "🪙+100" in last8["reward"] and "🌰+1" in last8["reward"], json.dumps(last8, ensure_ascii=False))
        c8 = p8.evaluate("window.__porong.S.me.coins")
        p8.click("#tutNext"); p8.wait_for_timeout(800)
        done8 = p8.evaluate("({c: window.__porong.S.me.coins, done: window.__porong.S.me.tutorial.done, local: localStorage.getItem('porong_tutorial_done'), open: window.__porong.tutorialOpen, toast: document.querySelector('#toast .t').innerText})")
        ok("Phase8: 튜토리얼 완료 → 환영 보상 🪙+100 지급 · 완료 저장(서버+기기) · 완료 토스트",
           done8["c"] == c8 + 100 and done8["done"] is True and done8["local"] == "1" and done8["open"] is False and "튜토리얼 완료" in done8["toast"], json.dumps(done8, ensure_ascii=False))
        rid = p8.evaluate("window.__porong.S.me.id"); rcode = p8.evaluate("window.__porong.S.room.code")
        p8.reload(wait_until="networkidle"); p8.wait_for_selector("#game:not(.hidden)", timeout=8000); p8.wait_for_timeout(1100)
        rl8 = p8.evaluate("({id: window.__porong.S.me.id, room: window.__porong.S.room.code, tut: window.__porong.tutorialOpen})")
        ok("Phase8: 새로고침 → 같은 내 마을·같은 플레이어 자동 재입장 · 튜토리얼 반복 안 함",
           rl8["id"] == rid and rl8["room"] == rcode and rl8["tut"] is False, json.dumps(rl8, ensure_ascii=False))
        p8.click("#btnPeople"); p8.wait_for_timeout(350)
        cp8 = p8.evaluate("({t: document.getElementById('coopPanel').innerText, cnt: document.getElementById('coopPeerCount').innerText, btns: document.querySelectorAll('#coopQuick .btn').length, barHidden: document.getElementById('coopMissionBar').classList.contains('hidden')})")
        ok("Phase8: 참여자 드로어 — '🤝 이 마을에 함께' 패널 · 혼자 · 빠른 버튼 4개 · 상단 협동 미션바 숨김",
           "이 마을에 함께" in cp8["t"] and cp8["cnt"] == "혼자" and cp8["btns"] == 4 and cp8["barHidden"] is True, json.dumps(cp8, ensure_ascii=False)[:220])
        p8.click("#btnCoopPhoto"); p8.wait_for_timeout(700)
        ph8 = p8.evaluate("({open: document.getElementById('mPhoto').classList.contains('open'), src: (document.getElementById('photoImg').src || '').slice(0, 22), nw: document.getElementById('photoImg').naturalWidth})")
        ok("Phase8: [📸 기념사진] → 폴라로이드 엽서 PNG 미리보기 모달", ph8["open"] and ph8["src"].startswith("data:image/png") and ph8["nw"] >= 300, json.dumps(ph8))
        p8.click("#mPhoto .x"); p8.wait_for_timeout(250)
        p8.evaluate("window.__porong.openTownHall()"); p8.wait_for_timeout(350)
        p8.click('#thTabs .tab[data-thtab="guestbook"]'); p8.wait_for_timeout(350)
        gb8 = p8.evaluate("({rows: document.querySelectorAll('#thGuestList .gb-row').length, txt: document.getElementById('thGuestList').innerText})")
        ok("Phase8: 마을회관 📖 방명록 탭 — 기념사진 스탬프 1개(플로우P)", gb8["rows"] == 1 and "플로우P" in gb8["txt"], json.dumps(gb8, ensure_ascii=False)[:160])
        p8.click("#mTownhall .x"); p8.wait_for_timeout(200)
        if not p8.evaluate("document.querySelector('#peopleDrawer').classList.contains('open')"):
            p8.click("#btnPeople"); p8.wait_for_timeout(280)
        p8.click("#btnCoopTreasure"); p8.wait_for_timeout(350)
        ok("Phase8: 혼자 [💎 보물찾기] → 2명 이상 모였을 때 시작할 수 있다는 안내", "2명" in p8.inner_text("#toast .t"), p8.inner_text("#toast .t"))
        # NPC 선제 접근 (훅이 있으면 즉시, 없으면 기본 6초 첫 접근을 기다린다)
        p8.evaluate("""() => { const P = window.__porong; if (P.npcAsk) P.sendMsg({ t: 'npc_ask_respond', id: P.npcAsk.id, choice: 'accept' }); P.sendMsg({ t: 'npc_approach_now' }); }""")
        p8.wait_for_timeout(400)
        if p8.evaluate("document.querySelectorAll('.npc-bubble').length") == 0:
            try:
                p8.wait_for_selector(".npc-bubble", timeout=14000)
            except Exception:
                pass
        nb8 = p8.evaluate("({n: document.querySelectorAll('.npc-bubble').length, ask: window.__porong.npcAsk && {kind: window.__porong.npcAsk.kind, npc: window.__porong.npcAsk.npcName}, txt: (document.querySelector('.npc-bubble') || {}).innerText || ''})")
        ok("Phase8: 주민 NPC 선제 접근 — 다가와 말풍선 제안(인사·퀴즈·부탁·응원 선물) 표시", nb8["n"] >= 1 and isinstance(nb8["ask"], dict) and "탭" in nb8["txt"], json.dumps(nb8, ensure_ascii=False))
        coinsA = p8.evaluate("window.__porong.S.me.coins")
        ok("Phase8: NPC 제안 받기 전 현재 코인 기록", isinstance(coinsA, int))
        if nb8["n"] >= 1:
            p8.locator(".npc-bubble").first.click(); p8.wait_for_timeout(450)
            ok("Phase8: 말풍선 탭 → 주민 제안 모달(대사·선택지)", p8.is_visible("#mNpcAsk .modal-card") and p8.locator("#askOptions .ask-opt").count() >= 1)
            p8.screenshot(path=os.path.join(OUT, "flow-phase8-npc-ask.png"))
            p8.locator("#askOptions .ask-opt").first.click(); p8.wait_for_timeout(800)
            res8 = p8.evaluate("({c: window.__porong.S.me.coins, res: window.__porong.S.lastAskResult && {granted: window.__porong.S.lastAskResult.granted}})")
            ok("Phase8: 주민 제안 응답 → 응원 선물 🪙+10 지급", res8["c"] == coinsA + 10 and (res8["res"] or {}).get("granted") is True, json.dumps(res8, ensure_ascii=False))
        p8.screenshot(path=os.path.join(OUT, "flow-phase8.png"))
        ok("Phase8 콘솔 에러 없음", not err8, "; ".join(err8[:3]))
        ctx8.close()

        # 9) 🧺 시세·가판대 · 🎆 주말 축제 불꽃놀이 · 🐾 따라다니는 펫 (Phase 9 플로우 · 가로 폰 915×412)
        ctx9 = b.new_context(viewport={"width": 915, "height": 412}, device_scale_factor=1, is_mobile=True, has_touch=True, locale="ko-KR")
        p9 = ctx9.new_page(); err9 = []
        p9.on("console", lambda m: err9.append(m.text) if m.type == "error" else None)
        p9.on("pageerror", lambda e: err9.append(str(e)))
        p9.goto(BASE + "/?room=FLOW-P9", wait_until="networkidle"); p9.wait_for_timeout(500)
        if p9.locator("#splashStart").is_visible():
            p9.click("#splashStart"); p9.wait_for_timeout(350)
        rl9 = p9.evaluate("""() => { const b = document.getElementById('roomAdvBox'); const r = b.getBoundingClientRect(); return { advBox: getComputedStyle(b).display !== 'none' && r.width > 1 && r.height > 1, open: document.getElementById('roomAdv').open, val: document.getElementById('roomCode').value, dock: getComputedStyle(document.getElementById('v3Actions')).display !== 'none' }; }""")
        ok("?room= 링크 로비: 방 코드 칸(#roomAdvBox)만 노출되고 방 코드가 채워짐 · 인게임 도크는 숨김",
           rl9["advBox"] is True and rl9["open"] is True and rl9["val"] == "FLOW-P9" and rl9["dock"] is False, json.dumps(rl9, ensure_ascii=False))
        p9.evaluate("() => { const d = document.getElementById('roomAdv'); if (d) d.open = true; }")
        p9.fill("#nickInput", "플로우9"); p9.click('.style-card[data-style="florist"]')
        p9.click("#joinBtn"); p9.wait_for_selector("#game:not(.hidden)", timeout=8000); p9.wait_for_timeout(800)
        ok("?room= 링크로 입장하면 그 방 코드로 합류", p9.evaluate("window.__porong.S.room && window.__porong.S.room.code") == "FLOW-P9", str(p9.evaluate("window.__porong.S.room")))
        if p9.locator("#tutorial").is_visible():
            p9.click("#tutSkip"); p9.wait_for_timeout(300)
        p9.evaluate("() => { const e = document.getElementById('wpSkip'); if (e && e.offsetParent !== null) e.click(); }"); p9.wait_for_timeout(250)
        # 마을회관 → 시세·가판대 → 시세 팔기 → 가판대 진열
        p9.evaluate("window.__porong.openTownHall()"); p9.wait_for_timeout(400)
        th9 = p9.evaluate("({card: document.getElementById('thFest').innerText, mbtn: document.getElementById('thMarketBtn').innerText})")
        ok("Phase9: 마을회관에 🎆 주말 축제 카드와 [🧺 시세·가판대] 버튼", "주말 축제" in th9["card"] and "불꽃놀이" in th9["card"] and "시세" in th9["mbtn"], json.dumps(th9, ensure_ascii=False))
        p9.click("#thMarketBtn"); p9.wait_for_timeout(500)
        m9 = p9.evaluate("({open: document.getElementById('mMarket').classList.contains('open'), cards: document.querySelectorAll('#marketTrend .mt-card').length, tab: window.__porong.marketTab})")
        ok("Phase9: [🧺 시세·가판대] → 오늘의 시세 모달(오른 품목 카드 2~3개)", m9["open"] and 2 <= m9["cards"] <= 3 and m9["tab"] == "prices", json.dumps(m9))
        c9 = p9.evaluate("window.__porong.S.me.coins")
        p9.click("#marketPricesPane .mk-sell[data-sell='crop:basil']"); p9.wait_for_timeout(650)
        m9b = p9.evaluate("({coins: window.__porong.S.me.coins, used: window.__porong.S.me.marketDaily.sellUsed})")
        ok("Phase9: 시세 [팔기] → 코인 증가 · 일일 판매 1회", m9b["coins"] > c9 and m9b["used"] == 1, json.dumps(m9b))
        p9.click("#marketTabs .tab[data-mtab='stall']"); p9.wait_for_timeout(350)
        p9.click("#marketStallPane [data-pick='crop:strawberry']"); p9.wait_for_timeout(250)
        p9.click("#stallListBtn"); p9.wait_for_timeout(650)
        l9 = p9.evaluate("({n: window.__porong.stall.listings.length, key: (window.__porong.stall.listings[0]||{}).key, used: window.__porong.S.me.marketDaily.listUsed})")
        ok("Phase9: 가판대에 딸기 1개 진열(오늘 시세 단가) · 등록 1회", l9["n"] == 1 and l9["key"] == "strawberry" and l9["used"] == 1, json.dumps(l9))
        p9.click("#mMarket .x"); p9.wait_for_timeout(250)
        # 마을회관 → 불꽃놀이 보기(회관 모달 닫고 오버레이) → 닫기
        p9.evaluate("window.__porong.openTownHall()"); p9.wait_for_timeout(400)
        fv9 = p9.evaluate("window.__porong.festival")
        if not fv9.get("active"):
            p9.click("#thFestStartBtn"); p9.wait_for_timeout(700)
        p9.evaluate("window.__porong.closeFireworks()"); p9.wait_for_timeout(200)
        p9.evaluate("window.__porong.openTownHall()"); p9.wait_for_timeout(400)
        p9.click("#thFestViewBtn"); p9.wait_for_timeout(600)
        f9 = p9.evaluate("({open: window.__porong.fireworksOpen, shots: window.__porong.fireworksShots, loop: window.__porong.fireworksLoopSec, thOpen: document.getElementById('mTownhall').classList.contains('open'), layer: !document.getElementById('fireworksLayer').classList.contains('hidden'), pill: !document.getElementById('festivalPill').classList.contains('hidden'), noBar: !document.getElementById('fwBar'), pillTxt: document.getElementById('festivalPill').innerText})")
        ok("Phase9: 마을회관 [불꽃놀이 보기] → 회관 모달 닫히고 28초 47발 불꽃놀이 시작 · 상단 토글 버튼 '끄기' 표시(하단 바 없음)", f9["open"] and f9["shots"] == 47 and f9["loop"] == 28 and not f9["thOpen"] and f9["layer"] and f9["pill"] and f9["noBar"] and "끄기" in f9["pillTxt"], json.dumps(f9, ensure_ascii=False))
        p9.screenshot(path=os.path.join(OUT, "flow-phase9-fireworks.png"))
        p9.click("#festivalPill"); p9.wait_for_timeout(300)
        ok("Phase9: 상단 토글 [불꽃놀이 끄기] → 불꽃놀이 종료 · 월드 복귀 · 버튼 표시 복귀", p9.evaluate("!!window.__porong.fireworksOpen") is False and "보기" in p9.evaluate("document.getElementById('festivalPill').innerText"))
        # 상점 🐾 펫 입양 → 설정 옷장 → 따라오기
        p9.click("#btnShop"); p9.wait_for_timeout(400)
        p9.click("#shopTabs .tab[data-tab='pet']"); p9.wait_for_timeout(400)
        p9.click("#petShopGrid .pet-shop-card[data-pet='fairy'] button"); p9.wait_for_timeout(650)
        pt9 = p9.evaluate("({eq: window.__porong.pets.equipped, follow: window.__porong.petFollow.get('me') || null})")
        ok("Phase9: 상점 🐾 펫 [입양] → 꽃 요정 장착 · 따라오기 시작", pt9["eq"] == "fairy" and isinstance(pt9["follow"], dict), json.dumps({"eq": pt9["eq"]}))
        # 상점 🐾 펫 탭에서 바로 해제/장착
        wd9 = p9.evaluate("({cards: document.querySelectorAll('#petShopGrid .pet-shop-card').length, on: [...document.querySelectorAll('#petShopGrid .pet-shop-card.on')].map(c => c.dataset.pet), act: [...document.querySelectorAll('#petShopGrid button')].map(b => b.dataset.petAct)})")
        ok("Phase9: 상점 🐾 펫 탭 — 3종 카드 · 꽃 요정 장착 강조 · [쉬게 하기] 버튼", wd9["cards"] == 3 and wd9["on"] == ["fairy"] and wd9["act"][0] == "unequip", json.dumps(wd9))
        p9.click("#mShop .x"); p9.wait_for_timeout(250)
        # 내 캐릭터 탭 → 내 캐릭터 카드(#mMe) → 🐾 쉬게 하기 / 함께 걷기
        mp9 = p9.evaluate("window.__porong.myCharPoint()")
        p9.mouse.click(mp9["x"], mp9["y"]); p9.wait_for_timeout(650)
        me9 = p9.evaluate("({open: document.getElementById('mMe').classList.contains('open'), cards: document.querySelectorAll('#mePetGrid .pet-card').length, on: [...document.querySelectorAll('#mePetGrid .pet-card.on')].map(c => c.dataset.pet), acts: [...document.querySelectorAll('#mePetGrid button')].map(b => b.dataset.mePetAct)})")
        ok("Phase9: 맵에서 내 캐릭터 탭 → 👤 내 캐릭터 카드(#mMe) · 🐾 펫 3종 카드 · 꽃 요정 장착 표시", me9["open"] and me9["cards"] == 3 and me9["on"] == ["fairy"] and me9["acts"][0] == "unequip", json.dumps(me9))
        p9.click("#mePetGrid .pet-card[data-pet='fairy'] button[data-me-pet-act='unequip']"); p9.wait_for_timeout(600)
        ok("Phase9: 내 캐릭터 카드 [🐾 쉬게 하기] → 펫 해제", p9.evaluate("window.__porong.pets.equipped") is None, "")
        p9.click("#mePetGrid .pet-card[data-pet='fairy'] button[data-me-pet-act='equip']"); p9.wait_for_timeout(600)
        ok("Phase9: 내 캐릭터 카드 [🐾 함께 걷기] → 다시 장착", p9.evaluate("window.__porong.pets.equipped") == "fairy", "")
        p9.click("#mMe .x"); p9.wait_for_timeout(250)
        # 설정에는 펫 섹션이 없다
        p9.click("#btnSettings"); p9.wait_for_timeout(450)
        ok("Phase9: ⚙️ 설정에서 🐾 펫 섹션 제거(#setPetGrid 없음)", p9.evaluate("!document.getElementById('setPetGrid') && !document.getElementById('mSettings').innerText.includes('따라다니는 펫')"), "")
        p9.click("#mSettings .x"); p9.wait_for_timeout(250)
        ok("Phase9 콘솔 에러 없음", not err9, "; ".join(err9[:3]))
        ctx9.close()

        ok("콘솔 에러 없음", not errs, "; ".join(errs[:3]))
        b.close()

    fails = [r for r in results if not r[0]]
    for good, name, detail in results:
        print(f"  {'✓' if good else '✗'} {name}" + (f" — {detail}" if not good and detail else ""))
    print(f"\n결과: {len(results)-len(fails)} 통과 / {len(fails)} 실패")
    sys.exit(0 if not fails else 1)

try:
    main()
except SystemExit:
    raise
except Exception as _e:
    print("EXCEPTION:", repr(_e))
    for good, name, detail in results:
        if not good:
            print("  ✗ (중단 전 실패)", name, "—", detail)
    print(f"중단: {len(results)} 검사 · 실패 {sum(1 for r in results if not r[0])}")
    raise
