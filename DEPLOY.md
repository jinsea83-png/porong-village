# 배포 메모

Render 블루프린트(`render.yaml`): `porong-village` Free Web Service · singapore · Node 20 · healthCheckPath `/api/health`.
GitHub `jinsea83-png/porong-village` `main` 에 푸시하면 Render Auto-Deploy가 자동으로 새 커밋을 배포합니다.

## 배포 확인
1. `curl https://porong-village.onrender.com/api/health` → `{"ok":true, … "map":{"n":24,"tiles":576,"blocks":8}}`
2. `python3 test/remote_smoke.py https://porong-village.onrender.com` — 커스텀 닉네임·외형·관계(선택)·24×24·만료 토큰 거부·나가기 정리까지 확인
3. Render Free는 15분 무접속 시 슬립하고 디스크가 휘발성이라 재배포·슬립 시 마을 상태가 초기화됩니다.
   이때 기존 접속 기기가 새로고침하면 저장 토큰이 만료돼 **로비로 돌아오며**(저장해 둔 닉네임·외형·관계가 미리 채워짐) ‘손님’으로 자동 입장하지 않습니다.

## 플레이 방법
- 주소를 열면 **스플래시/타이틀 화면** → ‘터치하여 시작’을 누르면 로비로 들어갑니다 (세로로 열어도 강제 90° 가로 무대로 펼쳐져요)
- 로비: 방 코드 `PORONG-HOME` → 닉네임 → 캐릭터 외형(사람 4종 + 새싹 슬라임·버섯 요정·아기 여우)과 색 → 마을 입장 (관계 태그 설정은 없음)
- 캔버스 드래그 이동, 두 손가락 핀치·마우스 휠·＋/－/전체 버튼으로 줌(0.45×~2.5×)
- 나무·자재(통나무·돌·꽃씨)·온실을 톡 누르면 그 옆까지 걸어가서 수확해요. 물 건너는 갈 수 없으니 🛠 공사로 길(나무 다리)·매립을 놓아 건너가세요
- 왼쪽 아래 🛠 공사 · 😊 감정, 오른쪽 아래 🌾 수확, 위쪽 👥 참여자 · 💬 채팅 · ⛶ 전체화면 · ⚙️ 설정
