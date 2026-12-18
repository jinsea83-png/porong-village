"""포롱 온실 마을 — 상점(선물)·마을회관·NPC 대화·공사·설정·재접속·토큰만료 플로우 검수 (48×48)"""
import os, sys, json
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
        pg.goto(BASE, wait_until="networkidle")
        pg.wait_for_timeout(500)
        # 스플래시/타이틀 화면: '터치하여 시작'을 눌러야 로비가 보인다 (강제 가로 회전 상태)
        ok("첫 실행: 스플래시/타이틀 화면", pg.is_visible("#splash") and pg.is_visible("#splashStart") and "포롱 온실 마을" in pg.inner_text("#splash .splash-title"))
        ok("로비는 스플래시에 가려져 있음", pg.evaluate("(()=>{const r=document.getElementById('joinBtn').getBoundingClientRect(); const el=document.elementFromPoint(r.left+r.width/2, r.top+r.height/2); return !!(el && el.closest('#splash'));})()") is True)
        pg.screenshot(path=os.path.join(OUT, "flow-splash.png"))
        pg.click("#splashStart"); pg.wait_for_timeout(450)
        ok("터치하여 시작 → 스플래시 닫히고 로비", pg.is_visible("#joinBtn") and not pg.is_visible("#splash"))
        ok("세로 폰 412×915: 강제 가로 회전 유지(로비)", pg.evaluate("document.documentElement.classList.contains('forced-landscape')"))
        pg.wait_for_timeout(300)
        pg.fill("#roomCode", ROOM)
        pg.fill("#nickInput", "플로우")
        pg.click('.style-card[data-style="leaf"]')
        pg.click("#joinBtn")
        pg.wait_for_selector("#game:not(.hidden)", timeout=8000)
        pg.wait_for_timeout(800)
        pg.screenshot(path=os.path.join(OUT, "flow-joined.png"))
        first_id = pg.evaluate("window.__porong.S.me.id")
        ok("로비에서 자유 닉네임 입장", pg.evaluate("window.__porong.S.me.nick") == "플로우" and first_id.startswith("p_"), first_id)
        ok("세로 폰 412×915: 강제 가로 회전 유지(게임)", pg.evaluate("document.documentElement.classList.contains('forced-landscape')") and pg.evaluate("(()=>{const c=document.getElementById('world'); return c.clientWidth > c.clientHeight})()"))
        ok("관계 태그 UI·배지 없음", pg.locator("#relChips, #relCustom, .rel-chip, .rel-badge").count() == 0
           and "관계" not in pg.inner_text("#game") and "관계" not in pg.inner_text("#joinScreen"))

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

        pg.click('#shopTabs .tab[data-tab="coupon"]'); pg.wait_for_timeout(300)
        pg.fill("#couponInput", "PORONGHOME")
        coin2 = pg.evaluate("window.__porong.S.me.coins")
        pg.click("#couponBtn"); pg.wait_for_timeout(800)
        coin3 = pg.evaluate("window.__porong.S.me.coins")
        ok("쿠폰 사용 (+200 코인)", coin3 == coin2 + 200, f"{coin2} → {coin3}")
        pg.click("#mShop .mfoot .btn.ghost"); pg.wait_for_timeout(300)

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

        # 4) ⚙️ 설정 모달: 테마 저장 + 닉네임/관계 변경 (어린이/취침 설정 없음) + 친구 코드
        pg.click("#btnSettings"); pg.wait_for_timeout(300)
        settings_text = pg.inner_text("#mSettings")
        ok("설정에 어린이/취침/부모확인 없음", all(k not in settings_text for k in ["어린이", "취침", "부모", "이용 시간"]))
        ok("설정에 내 친구 코드 표시", pg.inner_text("#myFriendCode").strip().startswith("PRG-"), pg.inner_text("#myFriendCode").strip())
        pg.click("#copyFriendCode"); pg.wait_for_timeout(400)
        ok("친구코드 복사 버튼 → 안내", "복사" in pg.inner_text("#toast .t"), pg.inner_text("#toast .t"))
        pg.click('#themeGrid .theme-card[data-theme="cbb"]'); pg.wait_for_timeout(300)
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
        ok("만료 후 다시 입장 성공(새 플레이어)",
           str(pg.evaluate("window.__porong.S.me && window.__porong.S.me.nick") or "").startswith("플로우2")
           and pg.evaluate("window.__porong.S.me.id") != first_id,
           str(pg.evaluate("window.__porong.S.me && [window.__porong.S.me.id, window.__porong.S.me.nick]")))

        # 7) 마을 나가기
        pg.click("#btnSettings"); pg.wait_for_timeout(300)
        pg.click("#btnLeave"); pg.wait_for_timeout(900)
        ok("마을 나가기 → 로비 복귀", pg.is_visible("#joinScreen") and not pg.is_visible("#game"))
        ok("나가기 후 토큰 제거", pg.evaluate("localStorage.getItem('porong_token')") is None)

        ok("콘솔 에러 없음", not errs, "; ".join(errs[:3]))
        b.close()

    fails = [r for r in results if not r[0]]
    for good, name, detail in results:
        print(f"  {'✓' if good else '✗'} {name}" + (f" — {detail}" if not good and detail else ""))
    print(f"\n결과: {len(results)-len(fails)} 통과 / {len(fails)} 실패")
    sys.exit(0 if not fails else 1)

main()
