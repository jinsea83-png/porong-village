/* 포롱 온실 마을 — 🐾 따라다니는 펫 3종 (Phase 9)
   - 꽃 요정 · 아기 오리 · 아기 시바견: 상점 🐾 펫 탭에서 코인으로 입양
   - ⚙️ 설정(또는 상점 펫 탭)에서 바꿔 끼우기 · 언제든 해제 가능
   - 장착한 펫은 마을을 걸어 다닐 때 주인 뒤를 부드럽게 따라다니고, presence 로 놀러 온 친구에게도 보인다
   서버 권위(소유·장착 검증, 코인 차감) · 그리기/따라오기 보간은 클라이언트(app.js)가 맡는다. */

export const PETS = {
  fairy: {
    id: 'fairy', name: '꽃 요정', emoji: '🧚', sprite: 'pet_fairy', price: 240,
    desc: '꽃잎을 흩날리며 폴짝폴짝 뒤따라와요'
  },
  duck: {
    id: 'duck', name: '아기 오리', emoji: '🐤', sprite: 'pet_duck', price: 320,
    desc: '머리에 잎 리본을 단 보송보송 아기 오리'
  },
  shiba: {
    id: 'shiba', name: '아기 시바견', emoji: '🐕', sprite: 'pet_shiba', price: 420,
    desc: '빨간 목걸이와 방울이 달린 씩씩한 시바견'
  }
};
export const PET_ORDER = ['fairy', 'duck', 'shiba'];

export function freshPetState() {
  return { owned: [], equipped: null, boughtAt: {} };
}

export function ensurePets(p) {
  if (!p.pets || typeof p.pets !== 'object' || Array.isArray(p.pets)) p.pets = freshPetState();
  const s = p.pets;
  if (!Array.isArray(s.owned)) s.owned = [];
  s.owned = [...new Set(s.owned.filter(id => !!PETS[id]))];
  if (!s.boughtAt || typeof s.boughtAt !== 'object' || Array.isArray(s.boughtAt)) s.boughtAt = {};
  if (s.equipped && !s.owned.includes(s.equipped)) s.equipped = null;
  if (!s.equipped) s.equipped = null;
  return s;
}

/** 지금 함께 걷는 펫 id (없으면 null) — presence/publicPlayers 에 싣는다 */
export function equippedPetOf(p) {
  if (!p || !p.pets) return null;
  const eq = p.pets.equipped;
  return eq && PETS[eq] ? eq : null;
}

export function petView(p) {
  const s = ensurePets(p);
  return {
    owned: s.owned.slice(),
    equipped: s.equipped || null,
    pets: PET_ORDER.map(id => {
      const d = PETS[id];
      return {
        ...d,
        owned: s.owned.includes(id),
        equipped: s.equipped === id,
        boughtAt: s.boughtAt[id] || 0
      };
    })
  };
}

export function petsMeta() {
  return {
    order: PET_ORDER.slice(),
    pets: PET_ORDER.map(id => ({ ...PETS[id] }))
  };
}

/** 상점에서 펫 입양 — 코인 차감 · 처음 산 펫은 아직 아무 펫도 없으면 자동 장착 */
export function buyPet(p, petId) {
  const s = ensurePets(p);
  const d = PETS[String(petId || '')];
  if (!d) return { ok: false, code: 'bad-pet', error: '그런 펫이 없어요.' };
  if (s.owned.includes(d.id)) {
    return { ok: false, code: 'owned', error: `${d.emoji} ${d.name}은(는) 이미 내 펫이에요! ⚙️ 설정에서 바꿔 낄 수 있어요.` };
  }
  if ((p.coins || 0) < d.price) {
    return { ok: false, code: 'no-coins', error: `온실 코인이 부족해요. (${d.emoji} ${d.name} · 필요 🪙${d.price})` };
  }
  p.coins = (p.coins || 0) - d.price;
  s.owned.push(d.id);
  s.boughtAt[d.id] = Date.now();
  const autoEquipped = !s.equipped;
  if (autoEquipped) s.equipped = d.id;
  return { ok: true, pet: { ...d }, autoEquipped, view: petView(p), coinsAfter: p.coins };
}

/** 펫 장착/해제 — petId 가 null/'none' 이면 해제 */
export function equipPet(p, petId) {
  const s = ensurePets(p);
  const id = petId === null || petId === undefined ? null : String(petId);
  if (!id || id === 'none' || id === '') {
    const prev = s.equipped;
    s.equipped = null;
    return { ok: true, equipped: null, prev, view: petView(p) };
  }
  const d = PETS[id];
  if (!d) return { ok: false, code: 'bad-pet', error: '그런 펫이 없어요.' };
  if (!s.owned.includes(id)) {
    return { ok: false, code: 'not-owned', error: `아직 ${d.emoji} ${d.name}을(를) 가지고 있지 않아요. 🛒 상점 > 🐾 펫 탭에서 만나요!` };
  }
  const prev = s.equipped;
  s.equipped = id;
  return { ok: true, equipped: id, prev, view: petView(p) };
}
