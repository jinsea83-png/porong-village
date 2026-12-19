/* 포롱 온실 마을 — 주민 NPC · 호감도 · 대화 · 선물 · 마을회관 · 이사 시스템
   - NPC 템플릿 16종 (사람·귀여운 동물·자연 요정) — 저마다 성격·말투·좋아하는 선물·싫어하는 주제
   - 호감도 -150 ~ +200: 서먹 / 이웃 / 친구(+50) / 절친(+120)
   - 호감도 +50 이상이면 먼저 말을 걸고 선물을 보내옴 (우편함에서 받기)
   - 호감도 -100 이하이면 즉시 이사(빈집) → 다음 날 새 NPC가 이사 옴 */
import crypto from 'node:crypto';
import { LETTER_TEMPLATES } from './letters.js';
import { affinityGain, coinGain, gemGainMul } from './job_buffs.js';

/* ---------- 호감도 구간 ---------- */
export const AFFINITY_MIN = -150;
export const AFFINITY_MAX = 200;
export const MOVE_OUT_AT = -100;
export const FRIEND_AT = 50;
export const CLOSE_AT = 120;
/* 일반 상호작용(대화·파티)으로 하루에 오를 수 있는 호감도 상한 — NPC당 하루 +20 (날짜가 바뀌면 리셋)
   선물 지급만은 이 상한과 무관하게 계속 호감도를 올릴 수 있다 */
export const DAILY_TALK_CAP = 20;
export const DAILY_CAP_MSG = '오늘은 충분히 친해졌어요! 선물로 마음을 더 전할 수 있어요';
/* 최고 호감도(+200) 달성 보상 — '캐릭터 사진이 들어간 편지' 수집품 (NPC당 1회 · 템플릿 기준) */
export const LETTER_REWARD_AT = AFFINITY_MAX;

export const TIERS = [
  { key: 'seomeok', label: '서먹', emoji: '🌫️', min: AFFINITY_MIN, max: -1, desc: '서먹서먹한 사이' },
  { key: 'iut', label: '이웃', emoji: '🙂', min: 0, max: 49, desc: '반갑게 인사하는 이웃' },
  { key: 'chingu', label: '친구', emoji: '💛', min: 50, max: 119, desc: '먼저 말을 거는 친구' },
  { key: 'jeolchin', label: '절친', emoji: '💖', min: 120, max: AFFINITY_MAX, desc: '둘도 없는 절친' }
];

export function tierOf(affinity) {
  const a = Number(affinity) || 0;
  return TIERS.find(t => a >= t.min && a <= t.max) || TIERS[0];
}

/* ---------- 상점에서 파는 선물 아이템 ---------- */
export const GIFT_ITEMS = {
  carrot_cake: { id: 'carrot_cake', name: '당근 케이크', emoji: '🥕', price: 40, desc: '당근 향이 솔솔 나는 폭신한 케이크' },
  honey_jar: { id: 'honey_jar', name: '꿀단지', emoji: '🍯', price: 35, desc: '숲의 꿀이 가득 담긴 작은 단지' },
  flower_bouquet: { id: 'flower_bouquet', name: '꽃다발', emoji: '💐', price: 45, desc: '마을 꽃밭에서 갓 꺾은 꽃다발' },
  starry_tea: { id: 'starry_tea', name: '별빛 차', emoji: '🍵', price: 50, desc: '밤하늘 향이 은은하게 퍼지는 차' },
  berry_basket: { id: 'berry_basket', name: '베리 바구니', emoji: '🫐', price: 30, desc: '새콤달콤한 열매가 한가득' },
  shiny_pebble: { id: 'shiny_pebble', name: '반짝이는 조약돌', emoji: '💎', price: 60, desc: '빛에 따라 색이 변하는 신기한 돌' }
};
export const GIFT_ORDER = Object.keys(GIFT_ITEMS);

/* ---------- 온실에서 희귀 작물로 만드는 NPC 최애 선물 4종 (상점에서 팔지 않는다) ---------- */
export const CRAFT_GIFT_ITEMS = {
  dewberry_jam: { id: 'dewberry_jam', name: '이슬딸기 잼', emoji: '🍓', desc: '이슬딸기로 만든 달콤한 수제 잼', crafted: true },
  moontea: { id: 'moontea', name: '달빛 라벤더 차', emoji: '🍵', desc: '달빛 라벤더와 별빛 민트를 우린 차', crafted: true },
  goldberry_tart: { id: 'goldberry_tart', name: '황금딸기 타르트', emoji: '🥧', desc: '황금딸기와 유리 라벤더를 올린 타르트', crafted: true },
  rainbow_wreath: { id: 'rainbow_wreath', name: '무지개 왕관 화환', emoji: '🌈', desc: '무지개 왕관으로 엮은 전설의 화환 — 모든 주민이 좋아해요!', crafted: true }
};
export const CRAFT_GIFT_ORDER = Object.keys(CRAFT_GIFT_ITEMS);
/* 상점 선물 + 제작 선물 전체 (주민에게 선물할 때 조회) */
export const ALL_GIFT_ITEMS = { ...GIFT_ITEMS, ...CRAFT_GIFT_ITEMS };

/* ---------- 주민 NPC 템플릿 16종 ---------- */
export const NPC_TEMPLATES = [
  {
    id: 'rabbit', name: '토토 할머니', species: '토끼', gender: '여', role: '정원사', sprite: 'npc_rabbit',
    personality: '다정하고 잔소리 많은 할머니',
    speechStyle: '다정한 존댓말 · "~란다"',
    favoriteGifts: ['carrot_cake', 'flower_bouquet', 'dewberry_jam', 'rainbow_wreath'],
    dislikedTopics: ['시끄러운 음악', '서두르는 것'],
    firstMeet: '어머, 새로 온 이웃이구나! 나는 토토 할머니란다. 이 정원은 내가 오십 년째 돌보고 있지.',
    openings: {
      seomeok: '…흠, 요즘 젊은 친구들은 인사성이 없어서 탈이란다. 어 그래, 왔니.',
      iut: '어서 오렴. 오늘은 바람이 참 좋구나.',
      chingu: '아이고, 우리 친구 왔구나! 마침 네 생각을 하고 있었단다.',
      jeolchin: '아이고 내 둘도 없는 손주야! 얼른 이리 와서 앉아 보렴.'
    },
    topic: {
      q: '요즘 내 정원에 새로 핀 꽃들이 있는데, 한번 구경해 보겠니?',
      choices: {
        warm: '물론이죠! 할머니가 가꾼 꽃이라면 더 보고 싶어요.',
        playful: '꽃보다 할머니 미소가 더 예쁘던데요 ㅎㅎ',
        neutral: '아… 네, 나중에 시간 되면요.',
        rude: '꽃에는 별로 관심 없어요. 용건이나 하죠.'
      }
    },
    replies: {
      warm: '호호, 말 한마디가 참 곱구나. 덕분에 어깨가 절로 펴진단다.',
      playful: '아이 참, 재롱도 피우고! 그래도 듣기 좋으니 한 번은 봐 주지.',
      neutral: '그래, 바쁘면 어쩔 수 없지. 그래도 반갑게 인사해 줘서 고맙다.',
      rude: '…어머나. 어른 앞에서는 그런 말투는 안 된단다. 조금만 다정하게 말해 보렴.'
    },
    topicReplies: {
      warm: '그렇지! 꽃은 마음을 담아 쳐다봐 주면 더 예쁘게 피어난단다.',
      playful: '호호호, 입이 참 좋아졌네. 그 말에 꽃도 웃고 있구나.',
      neutral: '그래, 시간 될 때 천천히 와도 좋아. 꽃은 기다려 주니까.',
      rude: '…정원은 마음이 급한 사람에겐 문을 닫는단다. 다음엔 다정하게 오렴.'
    },
    close: {
      high: '오늘 얘기 참 좋았단다. 이따가 당근 케이크 구우면 한 조각 놓아 둘게.',
      mid: '그럼 이따가 정원에서 또 보자꾸나.',
      low: '…할 일이 있으면 보자꾸나.'
    },
    proactive: [
      '아이고 우리 친구, 밥은 먹었니? 할머니가 딸기잼을 담갔단다. 가져가렴!',
      '정원에 새싹이 났는데, 네 얼굴 보고 싶어서 불러 봤단다. 이거 받아 가렴!'
    ],
    giftThanks: {
      favorite: '어머, 이걸 데리고 왔니? 정말 고맙구나! 할머니가 오래오래 아껴 먹을게.',
      normal: '호호, 선물까지 챙겨 오다니 마음이 참 고와.'
    },
    farewell: '정원의 꽃들은 부탁하마. 나는 마음이 아파서 더는 못 있겠구나…'
  },
  {
    id: 'cat', name: '도토', species: '고양이', gender: '남', role: '목수', sprite: 'npc_cat',
    personality: '까칠하지만 속정 깊은 츤데레',
    speechStyle: '까칠한 반말 · "흥, 어쩔 수 없지"',
    favoriteGifts: ['shiny_pebble', 'starry_tea', 'moontea', 'rainbow_wreath'],
    dislikedTopics: ['잘난 척', '시끄러운 인사'],
    firstMeet: '흥, 새로 온 녀석이냐? 나는 목수 고양이 도토다. …인사는 됐고, 발 밟지 마라.',
    openings: {
      seomeok: '…뭐야, 볼일 없으면 가. 나는 바빠.',
      iut: '흥, 왔냐. 오늘은 목재 냄새가 꽤 괜찮지.',
      chingu: '…어, 왔어. 딱히 기다린 건 아니지만.',
      jeolchin: '흥, 이 녀석! 오늘은 좀 늦었잖아. …뭐, 온 것만 해도 됐지.'
    },
    topic: {
      q: '…이 의자 말이야, 등받이를 조금 더 둥글게 깎을까 고민 중인데. 뭐가 나을 것 같아?',
      choices: {
        warm: '네 손이 최고예요. 등받이가 둥글면 앉는 사람 마음까지 편해질 것 같아요.',
        playful: '음, 둥글게 깎으면 고양이 엉덩이 모양이랑 닮아서 귀엽겠네요 ㅎㅎ',
        neutral: '글쎄요… 어떤 쪽이든 다 좋지 않을까요?',
        rude: '의자 하나에 그렇게 고민할 거 있나요? 대충 만들죠.'
      }
    },
    replies: {
      warm: '…흥. 그렇게 진심으로 말하면 내가 뭐라 못 하잖아. 고맙다고는 안 할 거다.',
      playful: '뭐야, 말이 되네. 흥, 조금 웃었으니 봐 주지.',
      neutral: '그래, 뭐, 아무렇지도 않은 반응이겠지.',
      rude: '…쳇. 그럼 네가 직접 깎아 보든가. 시간 낭비였군.'
    },
    topicReplies: {
      warm: '…그 말 들으니까 손이 더 잘 움직인다. 고맙다는 말, 한 번쯤 해도 될 것 같군.',
      playful: '푸, 웃기네. 그래, 둥글게 깎아 줄 테니 앉아 보라고.',
      neutral: '…뭐, 그런 말도 나쁘지 않네. 참고할게.',
      rude: '흥. 마음 상해서 등받이 각지게 깎아 버릴지도 모르겠다.'
    },
    close: {
      high: '…이따가 다시 와. 차 한 잔 정도는 내가 내 주지. …딱 한 잔이야.',
      mid: '흥, 그럼 모레쯤 보자.',
      low: '…가 봐. 생각 좀 해야겠어.'
    },
    proactive: [
      '흥, 이 녀석. 목공소에 새 의자가 완성됐다. …자, 앉아 봐라. 내가 만든 거니까 감사해라.',
      '…어이. 밤에 자꾸 생각나서 그러는데. 이거, 네 거다. 받아라.'
    ],
    giftThanks: {
      favorite: '…이걸 어디서 구했냐? 흥, 마음에 든다. 고맙다고는… 안 할 거다. 진짜 안 한다.',
      normal: '…선물이라니. 흥, 받긴 받겠다.'
    },
    farewell: '…쳇. 내 손이 부족했나 보지. 쓸 만한 집이 되도록 부탁한다…'
  },
  {
    id: 'corgi', name: '코코', species: '웰시코기', gender: '남', role: '제빵사', sprite: 'npc_corgi',
    personality: '수다스럽고 에너지 넘치는 제빵사',
    speechStyle: '신나는 반말 · "~했지롱!"',
    favoriteGifts: ['honey_jar', 'berry_basket', 'dewberry_jam', 'rainbow_wreath'],
    dislikedTopics: ['조용한 침묵', '다이어트'],
    firstMeet: '안녕안녕! 나는 제빵사 코코라고 해! 냄새가 좋지롱? 방금 갓 구운 식빵이 나왔다구!',
    openings: {
      seomeok: '어… 안녕? 요즘 안 보이던데, 내 빵이 그렇게 별로야…?',
      iut: '안녕안녕! 오늘은 어떤 빵 냄새가 좋을 것 같아?',
      chingu: '와아, 우리 단짝 왔어! 마침 네 생각하며 체리 파이 구웠다구!',
      jeolchin: '세상에, 내 최고의 빵 친구잖아! 얼른 와서 오늘의 신메뉴 시식해 봐!'
    },
    topic: {
      q: '있잖아, 이번에 새로 별사탕 빵을 만들어 봤는데… 어떻게 만든 게 더 맛있을까?',
      choices: {
        warm: '코코가 고민한다면 어떤 빵이든 맛있을 거야. 네 정성이 들어가니까!',
        playful: '빵 위에 웃는 얼굴 그려 넣는 건 어때? 코코 닮아서 귀엽겠다!',
        neutral: '음… 그냥 평소처럼 만들면 되지 않을까?',
        rude: '빵은 빵이죠. 별사탕이든 뭐든 빨리 만들고 말죠.'
      }
    },
    replies: {
      warm: '히히, 그런 말 들으면 빵이 더 달콤해질 것 같아! 고마워!',
      playful: '오오, 그거 좋은데? 눈에 띄는 얼굴 빵! 역시 발상력이 넘친다!',
      neutral: '으음, 그런가? 확신이 없는 게 좀 아쉽네…',
      rude: '헉… 맛은 마음이 담긴 건데. 조금 서운하지만 다음엔 더 맛있게 해 줄게!'
    },
    topicReplies: {
      warm: '와아, 그 말 들으니까 자신감이 빵빵 솟아! 별사탕 왕창 넣어야겠다!',
      playful: '좋았어! 웃는 별사탕 빵 도전! 실패하면 나 혼자 다 먹지롱!',
      neutral: '그래도 평소 것도 사랑받으니까 그대로도 잘 팔릴 거야!',
      rude: '흐이잉… 그렇게 말하면 시험작 망한 것 같잖아. 다음엔 다정하게 말해 주기!'
    },
    close: {
      high: '오늘도 와 줘서 고마워! 내일은 네 몫으로 특대 식빵 구워 둘게! 약속!',
      mid: '그럼 다음에 또 와서 빵 냄새 맡아 가기! 안녕안녕!',
      low: '…으, 다음엔 기분 좋게 인사하자!'
    },
    proactive: [
      '야호! 갓 구운 버터 롤이 나왔어! 우리 친구 몫으로 한 봉지 싸 뒀으니 얼른 가져가!',
      '코코의 깜짝 선물! 오늘은 딸기 잼이랑 함께 먹으라고 모닝빵을 보내는 거야! 냠냠!'
    ],
    giftThanks: {
      favorite: '으아아! 이거 내가 제일 좋아하는 건데!! 고마워, 오늘 빵이 두 배로 맛있어질 거야!',
      normal: '앗, 선물까지? 히히, 고마워! 내일 빵에 올려 먹을게!'
    },
    farewell: '으앙… 내가 너무 수다스러워서 그랬나 봐. 빵은 정말 맛있었는데… 그럼 안녕…'
  },
  {
    id: 'raccoon', name: '밤손', species: '너구리', gender: '남', role: '천문학자', sprite: 'npc_raccoon',
    personality: '시적이고 감성적인 천문학자',
    speechStyle: '시적인 존댓말 · 별 이야기',
    favoriteGifts: ['starry_tea', 'shiny_pebble', 'moontea', 'rainbow_wreath'],
    dislikedTopics: ['환한 낮', '조급함'],
    firstMeet: '고요한 밤의 산책자여, 안녕하세요. 저는 너구리 천문학자 밤손이라 합니다. 별빛이 머무는 곳을 지키고 있지요.',
    openings: {
      seomeok: '…구름이 잔뜩 끼었군요. 별을 보려면 마음부터 맑아야 하는데.',
      iut: '오늘 밤의 하늘은 어떤 색으로 물들었을까요? 당신의 마음은요.',
      chingu: '별이 반짝였다고… 오늘 당신이 올 것 같았어요. 정말로요.',
      jeolchin: '오늘 밤 가장 밝은 별 앞에 당신이 서 있군요. 선명한 빛입니다.'
    },
    topic: {
      q: '당신은 밤하늘을 보면 어떤 생각이 드나요? 저는 사라진 별이 보낸 편지처럼 느껴집니다.',
      choices: {
        warm: '별은 밤이 깊을수록 빛난다고 생각해요. 제 마음에도 별이 있고요.',
        playful: '별이 이렇게 많으니 이름을 다 지어 주면 하루가 모자라겠어요 ㅎㅎ',
        neutral: '그냥… 작고 예쁘다 정도로 생각해요.',
        rude: '별에 무슨 감정까지 붙여요? 그냥 돌덩이죠.'
      }
    },
    replies: {
      warm: '…당신의 말에서도 별빛이 느껴집니다. 참으로 다정한 사람이군요.',
      playful: '후후, 한 번 별 이름을 지어 보시겠어요? 저는 「수다스러운 별」로 하겠습니다.',
      neutral: '…그렇군요. 별은 이렇게도 저 멀리 있는데 말입니다.',
      rude: '…별은 돌덩이일지도 모르지요. 하지만 돌덩이도 오래도록 빛나고 있답니다.'
    },
    topicReplies: {
      warm: '당신의 마음에 별이 있다면, 어느 밤이든 함께 보러 갈 수 있겠군요.',
      playful: '하루가 모자라면 여름 내내 지어 주세요. 별이 탄생하는 소리까지 들릴 듯합니다.',
      neutral: '…작고 예쁜 것. 참 단순하고 소중한 시선입니다.',
      rude: '…그렇다면 오늘 밤은 별을 보지 말아 주세요. 별도 상처받을 수 있으니까요.'
    },
    close: {
      high: '…오늘의 대화는 오래도록 남을 것 같습니다. 이따 밤에 별이 당신을 찾아갈 거예요.',
      mid: '…고요한 밤이 당신을 감싸 주길 바랍니다.',
      low: '…구름이 걷히면 다시 이야기하시지요.'
    },
    proactive: [
      '오늘 밤 별이 유난히 밝게 빛나길래요. 당신에게도 이 빛을 나눠 드립니다.',
      '별을 헤다가 당신 생각이 났습니다. 이 작은 선물이 고요한 밤에 닿기를 바라요.'
    ],
    giftThanks: {
      favorite: '…아, 별빛이 이렇게 손안에 담기는군요. 오래도록 간직하겠습니다.',
      normal: '…당신의 마음이 담긴 선물이군요. 밤하늘에 답신을 띄우겠습니다.'
    },
    farewell: '…별을 보던 내가 마음의 밤을 맞았나 봅니다. 더는 이 마을에 머물지 않겠습니다…'
  },
  {
    id: 'fox', name: '루미', species: '아기 여우', gender: '여', role: '상인', sprite: 'char_fox',
    personality: '장난꾸러기 말썽꾸러기 상인',
    speechStyle: '장난스러운 반말 · "~하실 분, 이리 오세용!"',
    favoriteGifts: ['berry_basket', 'honey_jar', 'goldberry_tart', 'rainbow_wreath'],
    dislikedTopics: ['깎아 달라는 요구'],
    firstMeet: '야호! 손님이다, 손님! 나는 꼬마 상인 루미! 안 파는 물건이 없는 가게라고~ 손님, 뭐 살래? ㅎㅎ',
    openings: {
      seomeok: '흐음… 손님, 내 좌판을 뒤로하고 가기엔 아직 마음이 먼가 보네요.',
      iut: '어서 오세요 손님! 오늘은 진짜 희귀한 물건이 들어왔어요~',
      chingu: '앗, 나의 최고 단골! 오늘은 특별히 비밀 물건 보여 줄게!',
      jeolchin: '우와! 내 보물 상인이 왔어! 오늘은 나한테 뭐 필요한 거야? 뭐든 말만 해!'
    },
    topic: {
      q: '내가 이번에 신기한 열매를 들여왔는데… 이걸 뭐로 바꿔서 팔면 좋을까?',
      choices: {
        warm: '루미가 좋아하는 걸로 바꾸면 돼. 손님들이 루미의 취향을 좋아할걸?',
        playful: '열매에 「깜짝 상자」 링크 걸어서 판매하는 건 어때? 두근두근!',
        neutral: '그냥… 평소처럼 말랑한 젤리로 만들면 되지 않을까?',
        rude: '열매는 열매잖아. 그냥 있는 그대로 팔면 되지.'
      }
    },
    replies: {
      warm: '히히, 역시 내 감각을 알아주는 사람이라니까! 내 취향 쪽으로 가 볼게!',
      playful: '아하하! 깜짝 상자! 손님들 심장 두근거리게 해야지! 역시 발상이 좋다니까!',
      neutral: '음… 젤리는 좀 재미없지 않나? 뭐, 무난하니까 괜찮겠지!',
      rude: '쳇, 재미없는 손님! 상인은 꿈을 파는 거란 말이야!'
    },
    topicReplies: {
      warm: '좋아! 루미의 번쩍번쩍 열매 젤리! 손님들이 줄을 설 것 같은 예감!',
      playful: '결정! 깜짝 열매 상자 출시! 겉포장은 내가 예쁘게 그릴게!',
      neutral: '그래도 젤리는 잘 팔리니까… 무난하게 가 볼게, 히힛!',
      rude: '흥, 그렇다면 손님 몫은 값이 두 배야! 장난이 아니고 진짜!'
    },
    close: {
      high: '오늘은 손님 덕분에 장사 수완이 쑥쑥! 이따가 비밀 간식 줄 테니 또 와! ㅎㅎ',
      mid: '그럼 다음에 또 봐 손님! 좋은 물건 쟁여 둘게~',
      low: '…흥, 다음엔 좀 더 재미있는 손님으로 와!'
    },
    proactive: [
      '어이 손님! 오늘만 특별히 이걸 공짜로 줄게! 아무한테도 말하지 마세요~',
      '루미의 깜짝 배달! 단골 손님에게만 드리는 비밀 선물이라고!'
    ],
    giftThanks: {
      favorite: '우와아! 내가 제일 좋아하는 거잖아! 손님, 오늘 진짜 감동했어!',
      normal: '오, 선물 받는 입장이 된 건 처음인데! 기분 좋으니까 두 배로 챙겨 줄게!'
    },
    farewell: '쳇… 손님들이 내 물건 마음을 그렇게 모르니… 다른 마을에서 장사해야겠어…'
  },
  {
    id: 'deer', name: '다래', species: '사슴', gender: '여', role: '약초사', sprite: 'npc_deer',
    personality: '차분하고 상냥한 약초사',
    speechStyle: '차분한 존댓말',
    favoriteGifts: ['flower_bouquet', 'starry_tea', 'moontea', 'rainbow_wreath'],
    dislikedTopics: ['약 무시', '과한 소음'],
    firstMeet: '안녕하세요… 저는 약초사 다래라고 합니다. 이 숲의 풀과 꽃은 모두 약이 된답니다.',
    openings: {
      seomeok: '…오시는 발소리가 조금 무거우셨네요. 기운이 없으신가 봐요.',
      iut: '오늘은 어디가 편찮으세요? 아니면… 그냥 차라도 한 잔 하러 오셨나요?',
      chingu: '와 주셔서 고마워요. 방금 캐낸 감초로 차를 우렸거든요.',
      jeolchin: '…오늘도 와 주셨네요. 당신 얼굴만 보면 저도 마음이 맑아집니다.'
    },
    topic: {
      q: '요즘 밤에 잠이 잘 오지 않는 이웃이 많은데… 어떤 약초가 좋을까요?',
      choices: {
        warm: '다래가 늘 마음을 써 주니까 이웃들이 괜찮아질 거예요. 라벤더 향이 좋겠어요.',
        playful: '잠이 안 오면… 다래의 이야기를 들려주면 되겠네요! 엄청 차분하니까요 ㅎㅎ',
        neutral: '음… 카모마일 같은 게 좋지 않을까요?',
        rude: '그냥 안 잔다고 하면 돼요. 약초에도 정도가 있죠.'
      }
    },
    replies: {
      warm: '…그런 말씀을 듣고 싶었나 봐요. 고개가 절로 숙여집니다.',
      playful: '후후, 제 이야기라니… 그럼 오늘부터 자장가를 지어 봐야겠어요.',
      neutral: '카모마일도 좋은 선택이에요. 차분한 향이 마음을 가라앉히니까요.',
      rude: '…약은 마음이 급할수록 손에 안 잡히는 법이지요. 조금 쉬어 가셔도 좋아요.'
    },
    topicReplies: {
      warm: '라벤더… 좋아요. 향기를 맡으며 잠드는 밤이 되시길 바랄게요.',
      playful: '자장가라니, 쑥스럽네요. 하지만 이웃들이 편히 쉬신다면 해 볼게요.',
      neutral: '네, 카모마일은 제가 자주 드리는 차예요. 편안하게 해 드릴게요.',
      rude: '…그렇게 말씀하시면 약을 드릴 마음도 함께 아껴야겠어요.'
    },
    close: {
      high: '오늘 말씀 나눠 주셔서 감사합니다. 아프실 때면 언제든 이곳으로 오세요.',
      mid: '그럼 건강한 하루 보내세요. 필요하시면 언제든 부르세요.',
      low: '…마음이 차분해질 때 다시 이야기해요.'
    },
    proactive: [
      '오늘은 날씨가 조금 쌀쌀하네요. 따뜻하게 몸을 녹일 수 있게 약초 주머니를 준비했어요.',
      '약재를 정리하다가 당신에게 좋을 것 같은 차를 담아 두었어요. 부드러운 하루 되세요.'
    ],
    giftThanks: {
      favorite: '…이런 꽃과 차라니, 제 마음을 정확히 아시는군요. 정말 고맙습니다.',
      normal: '…선물까지 챙겨 주시다니. 따뜻한 마음이 느껴져요.'
    },
    farewell: '…제 약초가 누군가를 상하게 했나 봅니다. 조용히 이거리를 떠나야겠어요…'
  },
  {
    id: 'mushroom', name: '송이', species: '버섯 요정', gender: '중성', role: '숲지기', sprite: 'char_mushroom',
    personality: '엉뚱하고 사랑스러운 버섯 요정',
    speechStyle: '엉뚱한 존댓말 · "버섯버섯!"',
    favoriteGifts: ['berry_basket', 'honey_jar', 'goldberry_tart', 'rainbow_wreath'],
    dislikedTopics: ['우산', '소금 뿌리기'],
    firstMeet: '버섯버섯! 안녕하세요, 송이입니다! 비 오는 날이 제일 기분 좋아요. 물이 스며드는 촉감이 버섯버섯하거든요!',
    openings: {
      seomeok: '버섯… 요즘 비가 안 와서 제가 쪼글쪼글해졌어요. 마음도 조금 그래요.',
      iut: '버섯버섯! 오늘의 습도는 68%! 저는 아주 신나요!',
      chingu: '버섯버섯! 친구가 오면 갓을 활짝 펴야죠! 저 지금 최고의 컨디션이에요!',
      jeolchin: '버섯버섯! 내 세상에서 제일 반짝이는 친구! 오늘은 갓을 세 번 흔들 정도로 기뻐요!'
    },
    topic: {
      q: '친구여, 저는 오늘 물웅덩이에 이끼를 키울까 고민 중입니다. 이끼는 어느 색이 예쁠까요?',
      choices: {
        warm: '맑은 연둣빛 이끼가 좋을 것 같아요. 송이의 초록빛 갓과도 잘 어울려요!',
        playful: '무지갯빛 이끼는 어때요? 뻐꾹이도 깜짝 놀랄걸요, 버섯버섯!',
        neutral: '그냥… 흔한 초록색 이끼면 되지 않을까요?',
        rude: '이끼가 무슨 색이든 신경이나 쓰나요? 돈도 안 되는 거.'
      }
    },
    replies: {
      warm: '버섯버섯! 그렇군요! 제 갓과 어울리는 색이라니, 역시 친구는 눈이 달라요!',
      playful: '무지갯빛 이끼! 그거 엄청 특별한 버섯버섯 아이디어네요! 해 볼게요!',
      neutral: '음, 초록색 이끼… 무난하지만 어쩐지 밤에는 잘 안 보이겠어요.',
      rude: '버섯… 이끼는 돈이 아니라 마음으로 키우는 거예요! 그럼 조금 서운해요.'
    },
    topicReplies: {
      warm: '연둣빛 이끼 정원! 친구가 오면 제일 먼저 보여 줄게요, 버섯버섯!',
      playful: '뻐꾹이도 놀랄 무지갯빛 이끼! 이름을 「송이의 무지개」로 지을래요!',
      neutral: '그래도 초록 이끼는 튼튼해서 오래오래 살 거예요. 버섯버섯!',
      rude: '버섯버섯… 마음이 소금 뿌려진 것처럼 짠해졌어요. 이끼도 울고 싶대요.'
    },
    close: {
      high: '버섯버섯! 오늘은 갓이 후끈후끈할 만큼 행복해요! 다음에 또 놀러 와요!',
      mid: '그럼 내일 비가 오면 또 이야기해요! 버섯버섯!',
      low: '…버섯. 내일은 조금 더 다정하게 이야기해요.'
    },
    proactive: [
      '버섯버섯! 빗방울이 맺힌 열매를 드셔 보세요! 제가 가장 아끼는 것들이에요!',
      '친구여! 제 갓에서 떨어진 반짝이 가루를 모아 왔어요. 이걸 받으면 기분이 몽글몽글해질 거예요!'
    ],
    giftThanks: {
      favorite: '버섯버섯!! 이건 제가 꿈에서도 먹고 싶던 거예요! 정말 고마워요!',
      normal: '버섯버섯, 선물이라니! 제 갓 색이 더 빨개졌어요!'
    },
    farewell: '버섯… 제 갓이 시들었나 봐요. 습기가 없는 곳으로 가야겠어요… 안녕…'
  },
  {
    id: 'painter', name: '피오나', species: '인간', gender: '여', role: '화가', sprite: 'char_florist',
    personality: '열정 넘치는 화가',
    speechStyle: '열정적인 반말 · "와, 이건 예술이야!"',
    favoriteGifts: ['flower_bouquet', 'carrot_cake', 'goldberry_tart', 'rainbow_wreath'],
    dislikedTopics: ['작품 무시', '회색빛 하루'],
    firstMeet: '와! 새 얼굴이다! 나는 화가 피오나! 지금 이 마을 색감에 완전 반했어. 너도 그림 좋아해?',
    openings: {
      seomeok: '…흠, 요즘 캔버스가 회색으로만 칠해져. 영감이 안 내려와.',
      iut: '안녕! 오늘 햇살 색 진짜 예쁘지 않아? 나는 벌써 세 장째 그리는 중이야!',
      chingu: '와, 왔구나! 마침 네 얼굴을 그리려고 물감을 준비하고 있었어!',
      jeolchin: '내 뮤즈! 와 주었구나! 오늘은 네가 내 화보의 주인공이야!'
    },
    topic: {
      q: '이번에 마을 풍경을 한 폭 그리려고 하는데… 어떤 시간대가 제일 아름다울까?',
      choices: {
        warm: '해 질 무렵의 노을이요. 피오나의 따뜻한 색감이랑 정말 잘 어울릴 것 같아요!',
        playful: '별이 쏟아지는 한밤중! 반짝반짝 물감이 흘러내릴지도 몰라 ㅎㅎ',
        neutral: '낮이면… 색이 잘 보이지 않을까요?',
        rude: '아무 때나 그려요. 풍경이 무슨 거창한 거라고.'
      }
    },
    replies: {
      warm: '와! 딱 내 마음속 색이야! 너 진짜 감각 있어! 나 지금 소름 돋았어!',
      playful: '한밤중이라니! 도전적인데? 밤하늘 물감이 제일 비싼데 ㅎㅎ 해 볼 만하겠어!',
      neutral: '낮이면 당연히 잘 보이지… 뭐, 기본에 충실한 것도 좋지!',
      rude: '…쳇, 예술을 모르는 눈이군. 그래도 내가 한번 그려 볼 테니 지켜봐.'
    },
    topicReplies: {
      warm: '좋아! 노을 풍경으로 결정! 너도 붓 들고 같이 그려 보자!',
      playful: '한밤중 별빛 풍경! 역시 네 상상력은 최고야! 물감 아껴 가며 그려 볼게!',
      neutral: '그래, 낮 풍경도 좋지! 햇살 아래서 그리면 색이 쨍하게 살아나!',
      rude: '흥, 그렇게 말해도 내 그림은 예쁠 거야! 두고 봐!'
    },
    close: {
      high: '와, 오늘 대화가 완전히 영감 폭발이었어! 그린 그림 완성되면 제일 먼저 보여 줄게!',
      mid: '좋아, 다음에 또 와서 오늘의 색 이야기하자!',
      low: '…오늘은 물감이 잘 안 발리네. 다음엔 웃으며 보자.'
    },
    proactive: [
      '와! 방금 노을을 그렸는데 너도 꼭 봐야 해! 이 예쁜 물감을 나눠 줄게!',
      '내가 아껴 둔 반짝이 물감을 너에게 줄게! 그리면 무슨 색이 나올까?'
    ],
    giftThanks: {
      favorite: '와아아! 이 색감, 완전 내 취향이야! 당장 캔버스에 칠하고 싶어!',
      normal: '와, 선물이라니! 너 덕분에 오늘 그림 색이 더 진해지겠어!'
    },
    farewell: '…캔버스에 회색만 칠해지네. 다른 색을 찾아 떠나야겠어. 그동안 고마웠어…'
  },
  {
    id: 'otter', name: '몽글', species: '수달', gender: '남', role: '낚시꾼', sprite: 'npc_otter',
    personality: '수줍고 조용한 낚시꾼',
    speechStyle: '수줍은 더듬는 존댓말',
    favoriteGifts: ['berry_basket', 'honey_jar', 'dewberry_jam', 'rainbow_wreath'],
    dislikedTopics: ['소란', '물 낭비'],
    firstMeet: '아… 안, 안녕하세요. 저는 낚시꾼 수달 몽글이라고 해요. 저, 저기… 반가워요.',
    openings: {
      seomeok: '…윽, 저기… 요즘 인사할 타이밍이 어려워서요. 죄송해요.',
      iut: '아, 안녕하세요…! 오늘… 강물이 참 맑아요, 그게…',
      chingu: '으, 왔구나…! 오늘은… 네가 올 줄 알았어요, 그게…',
      jeolchin: '…어, 안녕…! 오늘도 와 줘서… 정말 기뻐요. 낚싯줄이 풀릴 정도로요.'
    },
    topic: {
      q: '저, 저기… 오늘 물고기가 너무 안 잡혀서요… 어떤 미끼가 좋을까요…?',
      choices: {
        warm: '천천히 기다리면 꼭 잡힐 거예요, 몽글 씨. 마음이 편해야 물고기도 오니까요.',
        playful: '몽글 씨의 예쁜 미소를 미끼로 달면 물고기가 줄 서겠네요 ㅎㅎ',
        neutral: '음… 지렁이 같은 게 무난하지 않을까요?',
        rude: '미끼가 뭐가 중요해요. 그냥 다 던져 버리면 되죠.'
      }
    },
    replies: {
      warm: '…아, 저… 그렇게 말씀해 주시면… 기다려 볼게요. 고맙… 고마워요.',
      playful: '으앙, 그, 그런 말… 부끄러워요…! 하지만… 웃었어요, 조금요.',
      neutral: '지렁이라… 네, 그게… 좋겠어요. 뭐, 뭐든 시도해 볼게요.',
      rude: '…헉, 죄, 죄송해요… 제가 말을 잘못했나 봐요. 그냥 조용히 있을게요.'
    },
    topicReplies: {
      warm: '…네! 마음 편히 기다려 볼게요. 오늘은 꼭… 잡힐 것 같아요.',
      playful: '자, 저의 미소를… 미끼로… 으, 이런 말 부끄러워요! 그래도 해 볼게요…',
      neutral: '지렁이를… 한번 써 볼게요. 잡히면… 제일 큰 걸 드릴게요.',
      rude: '…흑, 그냥… 저기… 가 볼게요. 미, 미안해요.'
    },
    close: {
      high: '오, 오늘… 정말 감사했어요. 내일… 물고기 잡아서… 꼭 선물할게요.',
      mid: '그, 그럼… 조용히 물가에서 기다릴게요. 안녕히…',
      low: '…저는… 그냥 물가에 있을게요…'
    },
    proactive: [
      '…어, 저기… 오늘 잡은 물고기… 최고로 신선해요. 받아 주실… 수 있나요?',
      '그, 그게요… 물가에 예쁜 조약돌이 있어서요… 하나 주우면 좋을 것 같아서요…'
    ],
    giftThanks: {
      favorite: '아… 이, 이걸 제가 받아도 되나요? 정말… 정말 감사해요…!',
      normal: '…와, 선물… 감사해요…! 마음이… 따뜻해졌어요.'
    },
    farewell: '…저는… 말을 잘 못해서 그랬나요… 죄송해요… 조용한 곳으로 가 볼게요…'
  },
  {
    id: 'swan', name: '세레나', species: '백조', gender: '여', role: '음악가', sprite: 'npc_swan',
    personality: '도도하고 우아한 음악가',
    speechStyle: '도도한 존댓말',
    favoriteGifts: ['flower_bouquet', 'starry_tea', 'moontea', 'rainbow_wreath'],
    dislikedTopics: ['음치 소리', '흐트러진 깃'],
    firstMeet: '흐음, 당신이 새로 온 사람이군요. 저는 백조 음악가 세레나입니다. 발걸음 소리가 조금 시끄럽네요.',
    openings: {
      seomeok: '…아직 제 우아함을 알아보지 못하셨군요. 시간이 필요하겠어요.',
      iut: '오늘은 조금 우아한 걸음이군요. 마음에 들어요.',
      chingu: '당신이 오는 발걸음이 선율 같네요. 오늘은 어떤 이야기를 해 주실 건가요?',
      jeolchin: '아, 나의 가장 소중한 청중이여. 당신이 오면 제 하프 소리도 더 빛나요.'
    },
    topic: {
      q: '다음 연주회의 곡을 고민 중입니다. 잔잔한 호숫가의 밤, 어울리는 선율은 무엇일까요?',
      choices: {
        warm: '고요한 달빛 아래 흐르는 자장가 같은 선율이 좋을 것 같아요.',
        playful: '경쾌한 왈츠도 어울릴 것 같아요! 백조의 우아한 춤사위와 함께요!',
        neutral: '음… 잔잔한 곡이면 다 괜찮지 않을까요.',
        rude: '아무거나 하세요. 연주회가 무슨 대단한 건가요?'
      }
    },
    replies: {
      warm: '…당신, 보는 눈이 있군요. 달빛 자장가… 참으로 우아한 선택입니다.',
      playful: '왈츠라니, 흥미롭군요. 제 날개로 춤추는 모습도 상상해 보세요.',
      neutral: '흠, 무난한 선택이군요. 화려함이 부족하지만요.',
      rude: '…흥, 우아함을 모르는 발걸음이군요. 제 발끝에도 흙이 묻을 듯하네요.'
    },
    topicReplies: {
      warm: '좋아요. 달빛 자장가로 결정하죠. 당신을 가장 앞자리에 초대하겠어요.',
      playful: '흐음, 왈츠… 꽤 근사한 발상이군요. 우아함에 경쾌함이 더해지겠어요.',
      neutral: '흠… 잔잔함도 나쁘지 않죠. 조용한 밤에 어울릴지도 모르겠네요.',
      rude: '…오늘 연주는 취소하겠어요. 기분이 흐트러졌으니까요.'
    },
    close: {
      high: '오늘 대화는 참으로 우아했어요. 다음 연주회에 꼭 당신을 초대하겠습니다.',
      mid: '그럼 우아한 하루 보내세요. 다음에 또 이야기해요.',
      low: '…제 깃을 정리해야겠어요. 그럼 이만.'
    },
    proactive: [
      '오늘의 연주회에 당신을 초대합니다. 이 선물이 초대장 대신이에요.',
      '우아한 호수 위 달빛을 담아 왔어요. 당신에게 어울리는 작은 선물이에요.'
    ],
    giftThanks: {
      favorite: '…이 꽃과 차, 제 무대를 더 빛나게 해 줄 안목이군요. 고맙습니다.',
      normal: '…선물이라니, 발걸음만큼 마음씨도 고운 분이군요. 감사합니다.'
    },
    farewell: '…흐트러진 깃으로는 무대에 오를 수 없어요. 조용히 날아가 보겠습니다…'
  },
  {
    id: 'bear', name: '우람', species: '곰', gender: '남', role: '대장장이', sprite: 'npc_bear',
    personality: '씩씩하고 믿음직한 대장장이',
    speechStyle: '씩씩한 반말 · "하하! 맡겨 둬!"',
    favoriteGifts: ['honey_jar', 'carrot_cake', 'dewberry_jam', 'rainbow_wreath'],
    dislikedTopics: ['힘빼는 말'],
    firstMeet: '하하하! 새 친구구나! 나는 대장장이 곰 우람이라고 한다! 뭐든 고장 나면 나한테 가져와!',
    openings: {
      seomeok: '…흠, 요즘은 화덕 앞에만 앉아 있게 되네. 기운이 좀 빠진 것 같아.',
      iut: '오! 왔구나! 오늘 화덕 불이 아주 잘 타오르고 있다!',
      chingu: '하하! 내 든든한 친구 왔구나! 어깨 좀 펴 보라고, 내가 한 대 쳐 줄까?',
      jeolchin: '와하하! 세상에 내 최고의 단짝이 왔네! 오늘은 뭐든 해 줄 테니 말만 해!'
    },
    topic: {
      q: '이번에 쇠망치를 새로 벼리는 중인데… 무게를 더 나가게 할까 고민 중이야. 어떻게 생각해?',
      choices: {
        warm: '우람이 손에 맞는 무게가 좋겠지! 너무 무겁지도 가볍지도 않게요!',
        playful: '한 번에 바위도 깨는 초대형 망치로 만들자! 하하!',
        neutral: '음… 그냥 쓰던 무게가 제일 낫지 않을까?',
        rude: '망치 무게가 뭐가 중요해요. 대충 두드리면 되죠.'
      }
    },
    replies: {
      warm: '하하! 역시 내 손을 믿어 주는구나! 그 말이 제일 힘이 된다!',
      playful: '커다란 망치라! 오냐, 지금 당장 벼려 보자! 내 팔이 터질 때까지!',
      neutral: '하하, 그렇지 않아도 그게 무난하긴 하지. 좋아, 그대로 가자!',
      rude: '…흠, 대충 두드리면 어떻게든 되긴 하지. 하지만 내 손은 그걸 못 참는다.'
    },
    topicReplies: {
      warm: '좋아! 내 손에 딱 맞는 망치로 벼려야겠다! 고맙다, 친구!',
      playful: '초대형 망치! 이름을 「우람 쇠바위 깨기」로 짓자! 와하하!',
      neutral: '그래, 익숙한 무게가 제일 좋지. 안정감을 잃지 않는 법이니까.',
      rude: '…쳇. 대충이라니. 내 쇠는 대충 못 버틴다. 마음이 조금 상했군.'
    },
    close: {
      high: '하하! 오늘 대화도 시원시원했다! 내일은 쇠 단추 하나 만들어 줄게!',
      mid: '그럼 다음에 또 술 한 잔 하자고! 하하!',
      low: '…오늘은 화덕 불도 좀 약하네. 다음에 기분 좋게 보자.'
    },
    proactive: [
      '오늘 사과 꿀을 잔뜩 들여왔다! 친구 몫으로 한 단지 챙겨 뒀으니 가져가라! 하하!',
      '힘낼 수 있는 작은 선물을 준비했어. 내 고마운 친구에게 특별히 주는 거다!'
    ],
    giftThanks: {
      favorite: '하하하! 이거 내가 제일 좋아하는 거 아니냐! 고맙다, 오늘 하루 완전 신난다!',
      normal: '오, 선물이라니! 내 마음에도 불이 활활 붙었다! 고맙다!'
    },
    farewell: '…흠. 내 쇠소리가 마음에 안 들었나 보군. 더 뜨거운 곳을 찾아 떠나야겠다…'
  },
  {
    id: 'owl', name: '올리버', species: '부엉이', gender: '남', role: '사서', sprite: 'npc_owl',
    personality: '몽상가 같은 부엉이 사서',
    speechStyle: '몽상가 존댓말 · "후후, 책 속에서 읽은 것처럼…"',
    favoriteGifts: ['starry_tea', 'shiny_pebble', 'moontea', 'rainbow_wreath'],
    dislikedTopics: ['책 접기', '울음소리 흉내'],
    firstMeet: '부엉, 안녕하세요. 저는 사서 부엉이 올리버입니다. 세상의 모든 이야기는 이 서재에 잠들어 있지요.',
    openings: {
      seomeok: '…흠, 요즘은 책장을 넘기는 소리조차 낯설군요. 이야기꽃이 시들었나 봅니다.',
      iut: '어서 오세요. 오늘은 어떤 이야기가 당신을 기다리고 있을까요?',
      chingu: '후후, 마침 당신에게 들려줄 책을 펼쳐 두었답니다. 귀를 기울여 보세요.',
      jeolchin: '아, 나의 가장 사랑하는 독자여! 오늘은 별처럼 반짝이는 이야기를 준비했어요.'
    },
    topic: {
      q: '이번에 옛날이야기 책을 새로 정리하고 있어요. 어떤 이야기를 첫 장에 둘까 고민입니다.',
      choices: {
        warm: '용기 내어 첫걸음을 떼는 아이의 이야기가 좋겠어요. 따뜻한 시작이 될 거예요.',
        playful: '하늘을 나는 고양이 탐험대 이야기는 어때요? 부엉이도 깜짝 놀랄 모험이에요!',
        neutral: '음… 아무 이야기나 첫 장이면 되지 않을까요?',
        rude: '책 정리는 무슨. 다 찢어서 버리면 깔끔하죠.'
      }
    },
    replies: {
      warm: '…아, 따뜻한 시작. 그 말이 제 서재에 별빛을 뿌리네요. 좋은 선택입니다.',
      playful: '후후, 하늘을 나는 고양이라니. 제가 상상하지 못한 이야기군요. 흥미롭습니다.',
      neutral: '…아무 이야기라니. 첫 장은 책의 얼굴인데 말이죠. 조금 더 생각해 보겠습니다.',
      rude: '…책을 찢다니, 앗! 심장이 쿵 내려앉았습니다. 제발 그 말은 거두어 주세요.'
    },
    topicReplies: {
      warm: '좋아요. 용기 있는 아이의 이야기로 시작해야겠습니다. 당신에게도 그 용기를 나눠 드려요.',
      playful: '고양이 탐험대, 참 좋군요! 제가 삽화까지 그려 넣어야겠어요. 후후.',
      neutral: '…흠, 무난하지만 나쁘지 않네요. 차분한 첫 장이 될 것 같습니다.',
      rude: '…책은 찢는 것이 아니라 펼쳐 읽는 것이랍니다. 오늘은 조금 지쳤나 봐요.'
    },
    close: {
      high: '오늘 나눈 이야기는 제 서재에 오래 남을 것 같군요. 다음에 또 한 권 추천해 드릴게요.',
      mid: '그럼 평안한 밤 되세요. 책은 언제나 이곳에서 기다립니다.',
      low: '…서재가 조금 어두워졌네요. 다음에 밝은 이야기로 만나요.'
    },
    proactive: [
      '어느 책에서 읽은 멋진 차를 직접 우려 봤어요. 당신에게 한 잔 건네고 싶군요.',
      '별빛을 닮은 이야기가 담긴 선물을 준비했습니다. 조용한 밤, 함께 나눠요.'
    ],
    giftThanks: {
      favorite: '…이것은 제가 오래 찾던 물건이군요! 어떤 책보다 값진 선물입니다.',
      normal: '…이야기 대신 선물이라니. 오늘도 좋은 장이 시작되겠군요. 고맙습니다.'
    },
    farewell: '…제 서재의 책들이 슬퍼하고 있군요. 조용한 숲으로 돌아가 보겠습니다…'
  },
  {
    id: 'frog', name: '토실', species: '개구리', gender: '남', role: '탐험가', sprite: 'npc_frog',
    personality: '호기심 많은 탐험가',
    speechStyle: '호기심 많은 반말 · "개굴! 이건 뭐지?"',
    favoriteGifts: ['berry_basket', 'shiny_pebble', 'goldberry_tart', 'rainbow_wreath'],
    dislikedTopics: ['집에만 있자'],
    firstMeet: '개굴! 안녕! 나는 탐험가 개구리 토실이야! 이 마을에도 신기한 게 엄청 많아 보여서 두근두근거려!',
    openings: {
      seomeok: '개굴… 탐험해 본 적 있어? 안 가 봤으면 이야기할 게 없겠는데.',
      iut: '개굴! 오늘은 새로운 길을 찾아냈어! 같이 가 볼래?',
      chingu: '개굴개굴! 동료 탐험가 왔구나! 오늘은 어떤 보물을 찾아볼까!',
      jeolchin: '개굴! 나의 최고 탐험 파트너! 오늘은 절벽 너머 비밀 동굴을 발견했어!'
    },
    topic: {
      q: '개굴, 이 마을에서 아직 안 가 본 곳은 어디일까? 나는 아직 다 못 가 봤어!',
      choices: {
        warm: '숲속 깊은 오솔길이요. 조용히 걸으면 새로운 걸 많이 만날 수 있어요!',
        playful: '구름 위 호숫가까지 가 보는 건 어때? 개굴, 날개라도 달면 좋겠다!',
        neutral: '글쎄… 그냥 동네 한 바퀴면 충분하지 않을까?',
        rude: '탐험이 무슨 대단한 거예요. 집에나 있죠.'
      }
    },
    replies: {
      warm: '개굴! 맞아! 숲길에는 신기한 버섯도 많아! 역시 탐험가의 직감이야!',
      playful: '구름 위 호숫가라니! 개굴개굴! 그건 엄청난 신기록이 될 거야!',
      neutral: '동네 한 바퀴도 탐험인 거야! 하지만 뭔가 부족한데…',
      rude: '개굴… 집에만 있으면 다리를 못 써! 아깝잖아!'
    },
    topicReplies: {
      warm: '좋아! 오늘의 탐험은 숲속 오솔길로 결정! 개굴, 내가 앞장설게!',
      playful: '구름 위 호숫가 탐험! 개굴개굴, 목표로 정해 놓고 가 보자!',
      neutral: '동네 한 바퀴도 좋지! 새로운 간판이라도 발견할지 모르잖아! 개굴!',
      rude: '개굴… 탐험가한테 집에 있으라고 하다니. 그 말은 못 참아!'
    },
    close: {
      high: '개굴개굴! 오늘 탐험은 대성공이야! 내일은 비밀 지도를 가져올게!',
      mid: '그럼 다음에 새로운 곳으로 함께 탐험 가자! 개굴!',
      low: '…개굴. 다음엔 더 신나게 모험 이야기하자.'
    },
    proactive: [
      '개굴! 탐험 중에 신기한 열매를 발견했어! 지도에 표시해 둔 곳에서 하나 주웠다!',
      '개굴개굴! 비밀 보물을 찾았어! 반짝반짝한 걸 나눠 줄게!'
    ],
    giftThanks: {
      favorite: '개굴!! 이거 내가 찾던 보물이야! 진짜 고마워!',
      normal: '개굴, 선물까지 챙겨 주다니! 너 진짜 좋은 탐험 동료야!'
    },
    farewell: '개굴… 이 마을은 다 탐험했어… 더 새로운 곳을 찾아 떠나야겠어…'
  },
  {
    id: 'sheep', name: '몽실', species: '양', gender: '여', role: '직조공', sprite: 'npc_sheep',
    personality: '다정하고 포근한 직조공',
    speechStyle: '다정한 존댓말',
    favoriteGifts: ['flower_bouquet', 'honey_jar', 'goldberry_tart', 'rainbow_wreath'],
    dislikedTopics: ['거친 말'],
    firstMeet: '안녕하세요… 저는 직조공 양 몽실이라고 합니다. 이 마을의 따뜻한 담요는 제가 짜는 거예요.',
    openings: {
      seomeok: '…오늘은 마음의 실이 조금 엉켰네요. 천천히 풀어 봐야겠어요.',
      iut: '어서 오세요. 오늘은 포근한 색의 실을 새로 준비했답니다.',
      chingu: '아, 우리 다정한 친구 오셨네요! 마침 당신에게 어울리는 실을 골라 두었어요.',
      jeolchin: '몽실몽실…! 당신이 오면 마음이 솜사탕처럼 부풀어요. 얼른 앉아요.'
    },
    topic: {
      q: '이번에 겨울 담요를 새로 짜려는데… 어떤 무늬가 좋을까요? 당신 생각이 궁금해요.',
      choices: {
        warm: '따뜻한 햇살 무늬가 좋을 것 같아요. 보기만 해도 포근해질 것 같아요!',
        playful: '구름이 뭉게뭉게 피어난 무늬는 어때요? 몽실 씨 이름처럼요 ㅎㅎ',
        neutral: '무늬는 깔끔한 줄무늬가 무난하지 않을까요?',
        rude: '담요 무늬가 뭐 대수예요. 그냥 아무렇게나 짜면 되지.'
      }
    },
    replies: {
      warm: '아, 햇살 무늬… 생각만 해도 마음이 따뜻해지네요. 정말 좋아요.',
      playful: '후후, 구름 무늬라니. 제 이름을 닮아 귀엽네요. 따라 해 보고 싶어요.',
      neutral: '줄무늬… 단정하고 차분하네요. 천천히 격자로 짜 볼게요.',
      rude: '…아무렇게나 짜면 금세 풀리고 말아요. 한 코 한 코 정성이 들어가야 하거든요.'
    },
    topicReplies: {
      warm: '햇살 무늬로 결정! 당신에게도 작은 햇살 담요를 선물하고 싶어요.',
      playful: '구름 무늬 담요! 실을 구름처럼 부드럽게 준비해 볼게요.',
      neutral: '줄무늬 담요, 좋아요. 깔끔해서 어디에나 어울릴 것 같아요.',
      rude: '…조금 서운하지만, 천천히 다시 이야기해요. 실은 기다려 줄 테니까요.'
    },
    close: {
      high: '오늘 이야기 참 포근했어요. 이따가 따뜻한 담요 한 장 두르고 보내 드릴게요.',
      mid: '그럼 포근한 하루 보내세요. 필요하시면 언제든 오세요.',
      low: '…실을 정리하고 나면 다시 이야기해요.'
    },
    proactive: [
      '오늘은 햇살처럼 포근한 담요를 짜 봤어요. 당신에게도 한 장 나눠 드려요.',
      '몽실몽실 구름처럼 부드러운 선물을 준비했어요. 마음이 녹으면 좋겠어요.'
    ],
    giftThanks: {
      favorite: '아아, 이 포근한 마음… 정말 감사해요. 제 담요보다 따뜻해요.',
      normal: '선물이라니… 마음이 몽실몽실 부풀어요. 고맙습니다.'
    },
    farewell: '…제 실이 자꾸만 엉망으로 풀리네요. 조용한 곳에서 마음을 정리하고 올게요…'
  },
  {
    id: 'squirrel', name: '도담', species: '다람쥐', gender: '여', role: '우체부', sprite: 'npc_squirrel',
    personality: '명랑하고 성급한 우체부',
    speechStyle: '명랑하고 빠른 반말',
    favoriteGifts: ['carrot_cake', 'berry_basket', 'dewberry_jam', 'rainbow_wreath'],
    dislikedTopics: ['느림', '십 년 후 이야기'],
    firstMeet: '빠샤! 안녕! 나는 우체부 다람쥐 도담! 편지 배달은 내가 세상에서 제일 빨라! 빨리빨리!',
    openings: {
      seomeok: '에휴, 요즘 편지가 안 와서 심심해 죽겠어! 인사 좀 빨리빨리 해!',
      iut: '와! 왔구나! 오늘도 편지 배달하느라 바빴지롱! 뭐 재밌는 소식 있어?',
      chingu: '야호, 우리 친구 왔어! 마침 네게 전할 소식이 있었는데! 빠샤!',
      jeolchin: '내 최고의 단골 친구! 오늘은 특급 배달 같은 소식을 준비했어! 두근두근!'
    },
    topic: {
      q: '지금 마을 소식을 담은 편지를 한 통 쓸까 하는데… 무슨 이야기를 담으면 좋을까?',
      choices: {
        warm: '이웃들의 고마운 이야기를 담아요. 편지를 받는 사람이 웃을 거예요!',
        playful: '내일 간식은 뭐가 맛있을까 같은 소식! 짧고 달콤한 거야!',
        neutral: '그냥 날씨 소식 같은 게 무난하지 않을까?',
        rude: '편지 쓸 시간에 그냥 메시지를 보내지 뭐.'
      }
    },
    replies: {
      warm: '빠샤! 고마운 이야기라니! 그거 완전 내 스타일이야! 얼른 써야지!',
      playful: '히히, 달콤한 간식 소식! 그거 읽으면 군침 돌겠다! 바로 쓸래!',
      neutral: '날씨 소식도 괜찮지! 하지만… 뭔가 재미있는 게 빠졌어!',
      rude: '쳇, 편지는 기다리는 설렘이 있는 거야! 빨리 갈 거면 그냥 만나서 말하지!'
    },
    topicReplies: {
      warm: '좋아! 고마운 소식으로 한 편 가득 채워야겠다! 받는 사람이 울 수도 있겠다, 빠샤!',
      playful: '결정! 「오늘의 맛있는 소식」 특집이야! 내일 아침에 다들 받아 보겠지!',
      neutral: '날씨 소식… 나쁘지 않아. 하지만 역시 나는 더 신나는 이야기를 좋아해!',
      rude: '흥! 편지를 무시하면 다람쥐의 심장이 상해! 빨리 다음 이야기하자!'
    },
    close: {
      high: '빠샤! 오늘 이야기 완전 신나! 내일도 제일 먼저 네 소식 배달해 줄게!',
      mid: '그럼 다음에 또 신나는 소식 들려줘! 아니면 내가 배달 갈게! 빠샤!',
      low: '…에휴, 오늘은 편지 배달이나 더 해야겠다.'
    },
    proactive: [
      '빠샤! 특급 배달이야! 네게만 주는 달콤한 소포를 배달 왔어! 얼른 받아!',
      '빠샤! 오늘의 랜덤 선물! 다람쥐의 주머니에서 굴러나온 귀여운 것들이야!'
    ],
    giftThanks: {
      favorite: '빠샤아! 이거 내가 제일 좋아하는 거잖아! 빠르게 먹어 치울게! 고마워!',
      normal: '우와, 선물까지! 오늘은 배달 내내 엉덩이가 흔들리겠다! 고마워!'
    },
    farewell: '에휴… 편지 배달도 안 따라오고… 더 빠른 마을을 찾아 떠나야겠어… 안녕!'
  },
  {
    id: 'hedgehog', name: '가시', species: '고슴도치', gender: '남', role: '조각가', sprite: 'npc_hedgehog',
    personality: '무뚝뚝하지만 속정 깊은 조각가',
    speechStyle: '무뚝뚝한 반말 · "…뭐."',
    favoriteGifts: ['shiny_pebble', 'flower_bouquet', 'moontea', 'rainbow_wreath'],
    dislikedTopics: ['서두름', '만지려는 손'],
    firstMeet: '…나? 조각가 고슴도치 가시다. …가시 조심해라. 다치기 싫으면 뒤에서 보면 돼.',
    openings: {
      seomeok: '…뭐야. 지금 조각 중이니까 말 걸지 마라.',
      iut: '…왔냐. 돌이 조금 미끄럽다. 조심해라.',
      chingu: '…어, 왔어. 마침 네가 보면 좋을 작품이 나왔다.',
      jeolchin: '…왔어. 흥, 안 왔으면 섭섭했을 뻔했다. …별 말 아니다.'
    },
    topic: {
      q: '…이 돌, 뭘 새길까 고민 중이다. 네가 이 조각의 주인이면 뭘 원하겠나.',
      choices: {
        warm: '따뜻한 햇살 같은 모양이 좋을 것 같아요. 가시 씨 마음처럼요.',
        playful: '웃는 고슴도치 얼굴! 가시 씨 닮아 귀여울 거예요!',
        neutral: '글쎄… 둥근 모양이면 무난하지 않을까요.',
        rude: '돌에 뭘 새기든 대충 하세요. 시간이 아깝네요.'
      }
    },
    replies: {
      warm: '…그런 말, 아무한테나 쉽게 하는 사람이 아니면 좋겠군. …고맙다고 해 둔다.',
      playful: '…푸. 내 얼굴을 조각한다고? …입꼬리가 자꾸 올라간다. 이상한 날이군.',
      neutral: '둥근 모양… 무난하다. …하지만 조각은 무난함으로 하는 게 아니다.',
      rude: '…가시에 찔려 보고 싶나. …시간이 아깝다면 말을 걸지 말았어야지.'
    },
    topicReplies: {
      warm: '…햇살 모양. 평생 어두운 돌만 만졌는데. …한번 새겨 보지.',
      playful: '…흥, 웃는 고슴도치라니. …어린애 같지만. …나쁘지 않아.',
      neutral: '…그래. 둥근 모양. 손에 쥐기 좋겠군. …그렇게 하지.',
      rude: '…쳇. 그렇게 말하면 조각에 흠집이 난다. …가 봐라.'
    },
    close: {
      high: '…오늘 대화, 생각보다 나쁘지 않았다. …다음에 작품 완성되면 보여 주지. 와라.',
      mid: '…그럼 가 봐라. …조심히.',
      low: '…오늘은 조각에 집중해야겠다. …나중에 보자.'
    },
    proactive: [
      '…받아라. 조각하다 나온 반짝이는 돌조각이다. …네가 가질 만하다.',
      '…흥. 이게 조각에 어울릴 것 같아서 주웠다. …네 거다.'
    ],
    giftThanks: {
      favorite: '…이걸! …마음에 든다. …고맙다는 말, 이번만 한 거다.',
      normal: '…선물. …받았으니 고맙다고 해 둔다. …뭐, 안 받을 수도 없고.'
    },
    farewell: '…흠. 내 조각이 마음에 안 들었나 보군. …조용한 산으로 가겠다…'
  }
];

export const NPC_BY_ID = Object.fromEntries(NPC_TEMPLATES.map(t => [t.id, t]));

/* ---------- 첫 대화 선택지 (공통 · 2가지 태도) ---------- */
export const ROUND1_CHOICES = [
  { key: 'warm', tone: '다정', emoji: '💚', hint: '호감 ↑', text: '안녕하세요! 오늘 하루도 좋은 일만 가득하시길 바라요 😊' },
  { key: 'rude', tone: '퉁명', emoji: '😒', hint: '호감 ↓', text: '어… 바빠서요. 용건만 짧게 말해 주세요.' }
];
const CHOICE_KEYS = ['warm', 'rude'];

/* ---------- 마을회관 파티 ---------- */
export const PARTY_COST = { coins: 120, wood: 15, seed: 15, stone: 15 };
export const PARTY_BOOST = 12;

const TALK_RANGE = 2.8;

function kstDate(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
export function effectiveDay(p, now = Date.now()) {
  const shift = Math.max(0, Math.floor(Number(p.npcDayShift) || 0));
  return kstDate(new Date(now + shift * 86400000));
}
function pick(arr) { return arr[crypto.randomInt(0, arr.length)]; }
function clampAffinity(v) { return Math.max(AFFINITY_MIN, Math.min(AFFINITY_MAX, Math.round(v))); }
function addMats(p, kind, n) { if (!p.mats[kind]) p.mats[kind] = 0; p.mats[kind] += n; }

export function templateOf(npc) {
  return NPC_BY_ID[npc && npc.templateId] || NPC_TEMPLATES[0];
}

export function npcView(npc, p = null) {
  const t = templateOf(npc);
  const tier = tierOf(npc.affinity);
  const day = p ? effectiveDay(p) : kstDate();
  const used = (npc.dailyGain && npc.dailyGain.date === day) ? Math.max(0, Number(npc.dailyGain.amount) || 0) : 0;
  return {
    id: npc.id, templateId: t.id, name: t.name, species: t.species, gender: t.gender, role: t.role,
    personality: t.personality, speechStyle: t.speechStyle, sprite: t.sprite,
    favoriteGifts: t.favoriteGifts, dislikedTopics: t.dislikedTopics,
    houseId: npc.houseId, x: npc.x, y: npc.y,
    affinity: npc.affinity, tier: { key: tier.key, label: tier.label, emoji: tier.emoji, desc: tier.desc },
    talkCount: npc.talkCount || 0,
    dailyGain: used, dailyRemaining: Math.max(0, DAILY_TALK_CAP - used), dailyCap: DAILY_TALK_CAP,
    letterCollected: !!(p && Array.isArray(p.letters) && p.letters.some(l => l.templateId === t.id)),
    letterAt: LETTER_REWARD_AT
  };
}

export function npcPublicList(p) {
  return (p.npcs || []).map(n => npcView(n, p));
}

/* ---------- 일일 대화 상한 도우미 ---------- */
function dailyGainOf(npc, p, now) {
  const day = effectiveDay(p, now);
  if (!npc.dailyGain || npc.dailyGain.date !== day) return 0;
  return Math.max(0, Number(npc.dailyGain.amount) || 0);
}
function addDailyGain(npc, p, now, amt) {
  const day = effectiveDay(p, now);
  npc.dailyGain = { date: day, amount: dailyGainOf(npc, p, now) + amt };
  return npc.dailyGain.amount;
}

/* ---------- 💌 추억의 편지 수집 뷰 (전체 16종 · 미발견 칸 포함) ---------- */
export function lettersView(p) {
  const owned = new Map((p.letters || []).map(l => [l.templateId, l]));
  const items = NPC_TEMPLATES.map(t => {
    const got = owned.get(t.id);
    const lt = LETTER_TEMPLATES[t.id] || { title: `${t.name}의 편지`, body: '' };
    return {
      templateId: t.id, name: t.name, species: t.species, gender: t.gender, role: t.role,
      personality: t.personality, sprite: t.sprite,
      title: lt.title, body: lt.body,
      acquired: !!got,
      date: got ? got.date : null,
      at: got ? got.at : null,
      npcId: got ? got.npcId : null
    };
  });
  return { total: items.length, count: items.filter(i => i.acquired).length, items };
}

/** 호감도가 최고(+200)에 닿았으면 NPC당 1회 '추억의 편지'를 지급하고 우편함에 도착 알림을 보낸다 */
export function maybeAwardLetter(p, npc, now = Date.now()) {
  ensureNpcState(p, now);
  if ((npc.affinity || 0) < LETTER_REWARD_AT) return [];
  if (p.letters.some(l => l.templateId === npc.templateId)) return [];
  const t = templateOf(npc);
  const lt = LETTER_TEMPLATES[t.id] || { title: `${t.name}의 편지`, body: '' };
  const date = effectiveDay(p, now);
  p.letters.push({ templateId: t.id, npcId: npc.id, name: t.name, at: now, date });
  const notice = {
    id: crypto.randomUUID().slice(0, 8), kind: 'letter', letter: true,
    templateId: t.id, fromNpcId: npc.id, fromName: t.name, sprite: t.sprite,
    line: `최고 호감도 +${LETTER_REWARD_AT} 달성! ${t.name}의 추억의 편지가 도착했어요.`,
    items: null, at: now
  };
  p.mailbox.push(notice);
  if (p.mailbox.length > 30) p.mailbox.splice(0, p.mailbox.length - 30);
  addNews(p, 'letter', '💌', `${t.name}와(과) 최고 호감도 +${LETTER_REWARD_AT} 달성! 추억의 편지가 우편함에 도착했어요.`, now);
  return [
    { toPlayer: p.id, msg: { t: 'letter-achieved', letter: { templateId: t.id, name: t.name, sprite: t.sprite, title: lt.title, date }, mailboxCount: p.mailbox.length } },
    { toPlayer: p.id, msg: { t: 'toast', text: `💌 최고 호감도 +${LETTER_REWARD_AT}! ${t.name}의 추억의 편지가 우편함에 도착했어요. 📖 도감 > 💌 추억의 편지에서 열어 보세요!`, kind: 'good' } },
    { toPlayer: p.id, msg: { t: 'mailbox', mailbox: p.mailbox } }
  ];
}

/* ---------- 상태 초기화 / 마이그레이션 ---------- */
export function addNews(p, type, emoji, text, now = Date.now()) {
  if (!p.townhall) p.townhall = { news: [], lastPartyAt: 0 };
  if (!Array.isArray(p.townhall.news)) p.townhall.news = [];
  p.townhall.news.push({ id: crypto.randomUUID().slice(0, 8), at: now, type, emoji, text });
  if (p.townhall.news.length > 40) p.townhall.news.splice(0, p.townhall.news.length - 40);
}

export function initNpcState(map, seed, now = Date.now()) {
  const rnd = (() => {
    let a = ((seed >>> 0) * 2654435761 + 97) >>> 0;
    return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  })();
  const pool = NPC_TEMPLATES.map(t => t.id);
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  // 안내 NPC '토토 할머니'(rabbit)와 키 큰 NPC '피오나'(painter → char_florist)는 첫 마을 주민 8명에 항상 포함한다
  const putInFirst8 = (id, slot) => {
    const at = pool.indexOf(id);
    if (at > 7) { const j = Math.min(slot, 7); [pool[j], pool[at]] = [pool[at], pool[j]]; }
  };
  putInFirst8('rabbit', 0);
  putInFirst8('painter', 1);
  const houses = (map.buildings || []).filter(b => b.kind === 'house');
  const npcs = [];
  houses.forEach((h, i) => {
    const t = NPC_BY_ID[pool[i % pool.length]];
    const npc = {
      id: `npc_${h.id}_1`, templateId: t.id, houseId: h.id,
      affinity: 0, talkCount: 0, giftCount: 0, nextProactiveAt: 0,
      x: h.door.x, y: h.door.y, joinedAt: now
    };
    npcs.push(npc);
    h.npcId = npc.id;
  });
  return npcs;
}

export function ensureNpcState(p, now = Date.now()) {
  if (!Array.isArray(p.npcs)) {
    p.npcs = initNpcState(p.map, p.seed || 1, now);
    if (!p.townhall) {
      p.townhall = { news: [], lastPartyAt: 0 };
      addNews(p, 'movein', '🌱', '포롱 온실 마을에 첫 이웃들이 입주했어요!', now);
      for (const n of p.npcs) {
        const t = templateOf(n);
        addNews(p, 'movein', '🏡', `${t.name}(${t.species}·${t.role})이(가) ${n.houseId} 집에 이사 왔어요.`, now);
      }
    }
  }
  if (!p.mailbox) p.mailbox = [];
  if (!p.gifts) p.gifts = {};
  if (!Array.isArray(p.letters)) p.letters = [];
  if (!p.townhall) p.townhall = { news: [], lastPartyAt: 0 };
  if (!Array.isArray(p.townhall.news)) p.townhall.news = [];
  if (!Number.isFinite(p.npcDayShift)) p.npcDayShift = 0;
  if (!Number.isFinite(p.npcSeq)) p.npcSeq = 1;
  return p;
}

/* ---------- 우편함(선물) · 마을회관 뷰 ---------- */
export function townhallView(p) {
  const houses = ((p.map && p.map.buildings) || []).filter(b => b.kind === 'house');
  return {
    news: (p.townhall?.news || []).slice().reverse().slice(0, 30),
    partyCost: PARTY_COST,
    partyBoost: PARTY_BOOST,
    lastPartyAt: p.townhall?.lastPartyAt || 0,
    residents: (p.npcs || []).length,
    vacant: houses.filter(h => !h.npcId).length,
    houses: houses.map(h => ({ id: h.id, npcId: h.npcId || null, vacantDate: h.vacantDate || null }))
  };
}

function rollGiftItems() {
  const items = { coins: 20 + crypto.randomInt(0, 26), gems: 0, mats: {} };
  const kinds = ['wood', 'seed', 'stone'];
  const k1 = kinds[crypto.randomInt(0, 3)];
  items.mats[k1] = 4 + crypto.randomInt(0, 7);
  if (crypto.randomInt(0, 2) === 1) {
    const k2 = kinds[crypto.randomInt(0, 3)];
    items.mats[k2] = (items.mats[k2] || 0) + 3 + crypto.randomInt(0, 6);
  }
  if (crypto.randomInt(0, 100) < 25) items.gems = 1 + crypto.randomInt(0, 3);
  return items;
}

export function giftItemsText(items) {
  if (!items) return '';
  const parts = [];
  if (items.coins) parts.push(`🪙${items.coins}`);
  if (items.gems) parts.push(`✦${items.gems}`);
  for (const [k, v] of Object.entries(items.mats || {})) {
    if (!v) continue;
    const ic = k === 'wood' ? '🪵' : k === 'seed' ? '🌸' : '🪨';
    parts.push(`${ic}${v}`);
  }
  return parts.join(' ');
}

/* ---------- NPC에게 말 걸기 / 대화 선택 / 선물 ---------- */
function nearNpc(npc, pos, npcPos) {
  if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.y)) return false;
  if (Math.abs(pos.x - (npc.x + 0.5)) <= TALK_RANGE && Math.abs(pos.y - (npc.y + 0.5)) <= TALK_RANGE) return true;
  /* 주민이 마을 곳곳으로 외출 중일 때(돌아다니며 밭·물가·가판대·소품을 살펴볼 때)에는 그 주민의 지금 자리 곁에서도 말을 걸 수 있다 */
  if (npcPos && Number.isFinite(npcPos.x) && Number.isFinite(npcPos.y)) {
    const inVillage = npcPos.x >= 0 && npcPos.x <= 48 && npcPos.y >= 0 && npcPos.y <= 48;
    const nearHome = Math.abs(npcPos.x - (npc.x + 0.5)) <= 22 && Math.abs(npcPos.y - (npc.y + 0.5)) <= 22;
    const nearBody = Math.abs(pos.x - npcPos.x) <= TALK_RANGE && Math.abs(pos.y - npcPos.y) <= TALK_RANGE;
    if (inVillage && nearHome && nearBody) return true;
  }
  return false;
}
function findNpc(p, npcId) {
  return (p.npcs || []).find(n => n.id === npcId) || null;
}

export function talkToNpc(p, r, npcId, pos, meView, cfg = {}, now = Date.now(), npcPos = null) {
  ensureNpcState(p, now);
  const npc = findNpc(p, npcId);
  if (!npc) return { ok: false, code: 'no-npc', error: '그 주민은 지금 마을에 없어요.' };
  if (!nearNpc(npc, pos, npcPos)) return { ok: false, code: 'too-far', error: '주민에게 가까이 걸어가야 말을 걸 수 있어요.' };
  const t = templateOf(npc);
  const tier = tierOf(npc.affinity);
  const first = (npc.talkCount || 0) === 0;
  const line = first ? t.firstMeet : pick(t.openings[tier.key]);
  p.npcTalk = { npcId: npc.id, round: 1, at: now };
  return {
    ok: true,
    events: [{
      toPlayer: p.id,
      msg: {
        t: 'npc-dialogue', npc: npcView(npc, p), first, phase: 'open', round: 1,
        line, question: null, choices: ROUND1_CHOICES.map(c => ({ key: c.key, tone: c.tone, emoji: c.emoji, hint: c.hint, text: c.text })),
        delta: 0, closed: false, movedOut: false,
        used: dailyGainOf(npc, p, now), dailyCap: DAILY_TALK_CAP, dailyRemaining: Math.max(0, DAILY_TALK_CAP - dailyGainOf(npc, p, now)),
        capped: dailyGainOf(npc, p, now) >= DAILY_TALK_CAP, capNotice: dailyGainOf(npc, p, now) >= DAILY_TALK_CAP ? DAILY_CAP_MSG : null
      }
    }]
  };
}

export function chooseNpcReply(p, r, npcId, choiceKey, meView, cfg = {}, now = Date.now()) {
  ensureNpcState(p, now);
  const npc = findNpc(p, npcId);
  if (!npc) return { ok: false, code: 'no-npc', error: '그 주민은 지금 마을에 없어요.' };
  if (!p.npcTalk || p.npcTalk.npcId !== npcId || now - p.npcTalk.at > 10 * 60 * 1000) {
    return { ok: false, code: 'no-talk', error: '대화가 끊겼어요. 다시 말을 걸어 주세요.' };
  }
  if (!CHOICE_KEYS.includes(choiceKey)) return { ok: false, code: 'bad-choice', error: '알 수 없는 대답이에요.' };
  const t = templateOf(npc);
  const round = p.npcTalk.round;
  let delta;
  if (choiceKey === 'warm') delta = 8 + crypto.randomInt(0, 8);        // +8 ~ +15
  else if (choiceKey === 'playful') delta = 3 + crypto.randomInt(0, 3); // +3 ~ +5
  else if (choiceKey === 'neutral') delta = 3 + crypto.randomInt(0, 3); // +3 ~ +5
  else delta = -(25 + crypto.randomInt(0, 16));                        // -25 ~ -40
  /* 바람 손님: 주민 호감도 획득 +20% (감소는 그대로) */
  if (delta > 0) delta = affinityGain(p, delta);

  /* 일일 대화 상한: 긍정 호감도는 NPC당 하루 +20까지 — 상한에 닿으면 대화는 되지만 호감도는 오르지 않고 안내를 띄운다
     (부정 호감도는 상한과 무관하게 그대로 적용) */
  const before = npc.affinity;
  let capped = false;
  let capNotice = null;
  if (delta > 0) {
    const room = Math.max(0, DAILY_TALK_CAP - dailyGainOf(npc, p, now));
    const allowed = Math.min(delta, room);
    npc.affinity = clampAffinity(npc.affinity + allowed);
    const gained = npc.affinity - before;
    if (gained > 0) addDailyGain(npc, p, now, gained);
    if (delta > allowed) { capped = true; capNotice = DAILY_CAP_MSG; }
  } else {
    npc.affinity = clampAffinity(npc.affinity + delta);
  }
  const actualDelta = npc.affinity - before;
  npc.talkCount = (npc.talkCount || 0) + 1;
  const tierAfter = tierOf(npc.affinity);
  if (npc.affinity < FRIEND_AT) npc.nextProactiveAt = 0;
  else if (npc.affinity >= FRIEND_AT && !npc.nextProactiveAt) npc.nextProactiveAt = now + (cfg.npcProactiveMs || 120000);

  const events = [];
  let line = '';
  let question = null;
  let choices = [];
  let closed = false;
  let movedOut = false;

  if (round === 1) {
    line = t.replies[choiceKey];
    question = t.topic.q;
    choices = CHOICE_KEYS.map(key => ({ key, tone: ROUND1_CHOICES.find(c => c.key === key).tone, emoji: ROUND1_CHOICES.find(c => c.key === key).emoji, hint: ROUND1_CHOICES.find(c => c.key === key).hint, text: t.topic.choices[key] }));
    p.npcTalk = { npcId: npc.id, round: 2, at: now };
  } else {
    const closeKey = npc.affinity >= FRIEND_AT ? 'high' : npc.affinity >= 0 ? 'mid' : 'low';
    line = `${t.topicReplies[choiceKey]} ${t.close[closeKey]}`;
    closed = true;
    p.npcTalk = null;
  }

  if (npc.affinity <= MOVE_OUT_AT) {
    movedOut = true;
    closed = true;
    line = `${line} ${t.farewell}`;
    choices = [];
    p.npcTalk = null;
    events.push(...moveOut(p, r, npc, t, now));
  }

  events.unshift({
    toPlayer: p.id,
    msg: {
      t: 'npc-dialogue', npc: npcView(npc, p), phase: closed ? 'close' : 'reply', round,
      line, question, choices, delta: actualDelta, affinity: npc.affinity,
      tier: { key: tierAfter.key, label: tierAfter.label, emoji: tierAfter.emoji, desc: tierAfter.desc },
      closed, movedOut,
      used: dailyGainOf(npc, p, now), dailyCap: DAILY_TALK_CAP, dailyRemaining: Math.max(0, DAILY_TALK_CAP - dailyGainOf(npc, p, now)),
      capped, capNotice
    }
  });
  if (!movedOut) events.push(...maybeAwardLetter(p, npc, now));
  if (meView) events.push({ toPlayer: p.id, msg: { t: 'you', me: meView(p) } });
  return { ok: true, delta: actualDelta, affinity: npc.affinity, movedOut, capped, capNotice, events };
}

/* ---------- 놀러온 친구 마을 주민과 인사하기 (방문 대화) ----------
   방문객(visitor)은 호스트(owner) 마을의 주민과 2지선다로 대화한다.
   호감도는 호스트 주민에게 반영되고, 대화 진행 상태(visitTalk)는 방문객에게 둔다.
   방문 대화에서는 이사(moveOut)가 일어나지 않는다. */
export function visitTalkToNpc(owner, visitor, npcId, pos, now = Date.now(), npcPos = null) {
  ensureNpcState(owner, now);
  const npc = (owner.npcs || []).find(n => n.id === npcId);
  if (!npc) return { ok: false, code: 'no-npc', error: '그 주민은 지금 마을에 없어요.' };
  if (!nearNpc(npc, pos, npcPos)) {
    return { ok: false, code: 'too-far', error: '주민에게 가까이 걸어가야 말을 걸 수 있어요.' };
  }
  const t = templateOf(npc);
  const tier = tierOf(npc.affinity);
  const first = (npc.talkCount || 0) === 0;
  const line = first ? t.firstMeet : pick(t.openings[tier.key]);
  visitor.visitTalk = { ownerId: owner.id, npcId: npc.id, round: 1, at: now };
  const usedV = dailyGainOf(npc, owner, now);
  return {
    ok: true,
    events: [{
      toPlayer: visitor.id,
      msg: {
        t: 'npc-dialogue', visit: true, visitorId: visitor.id, npc: npcView(npc, owner), first, phase: 'open', round: 1,
        line, question: null, choices: ROUND1_CHOICES.map(c => ({ key: c.key, tone: c.tone, emoji: c.emoji, hint: c.hint, text: c.text })),
        delta: 0, closed: false, movedOut: false,
        used: usedV, dailyCap: DAILY_TALK_CAP, dailyRemaining: Math.max(0, DAILY_TALK_CAP - usedV),
        capped: usedV >= DAILY_TALK_CAP, capNotice: usedV >= DAILY_TALK_CAP ? DAILY_CAP_MSG : null
      }
    }]
  };
}

export function visitChooseNpcReply(owner, visitor, npcId, choiceKey, now = Date.now()) {
  ensureNpcState(owner, now);
  const npc = (owner.npcs || []).find(n => n.id === npcId);
  if (!npc) return { ok: false, code: 'no-npc', error: '그 주민은 지금 마을에 없어요.' };
  const vt = visitor.visitTalk;
  if (!vt || vt.ownerId !== owner.id || vt.npcId !== npcId || now - vt.at > 10 * 60 * 1000) {
    return { ok: false, code: 'no-talk', error: '대화가 끊겼어요. 다시 말을 걸어 주세요.' };
  }
  if (!CHOICE_KEYS.includes(choiceKey)) return { ok: false, code: 'bad-choice', error: '알 수 없는 대답이에요.' };
  const t = templateOf(npc);
  const round = vt.round;
  let delta;
  if (choiceKey === 'warm') delta = 8 + crypto.randomInt(0, 8);        // +8 ~ +15
  else if (choiceKey === 'playful' || choiceKey === 'neutral') delta = 3 + crypto.randomInt(0, 3);
  else delta = -(25 + crypto.randomInt(0, 16));                        // -25 ~ -40
  /* 바람 손님: 방문객의 주민 호감도 획득 +20% */
  if (delta > 0) delta = affinityGain(visitor, delta);
  const before = npc.affinity;
  let capped = false;
  let capNotice = null;
  if (delta > 0) {
    const room = Math.max(0, DAILY_TALK_CAP - dailyGainOf(npc, owner, now));
    const allowed = Math.min(delta, room);
    npc.affinity = clampAffinity(npc.affinity + allowed);
    const gained = npc.affinity - before;
    if (gained > 0) addDailyGain(npc, owner, now, gained);
    if (delta > allowed) { capped = true; capNotice = DAILY_CAP_MSG; }
  } else {
    npc.affinity = clampAffinity(npc.affinity + delta);
  }
  const actualDelta = npc.affinity - before;
  npc.talkCount = (npc.talkCount || 0) + 1;
  if (npc.affinity >= FRIEND_AT && !npc.nextProactiveAt) npc.nextProactiveAt = now + 120000;
  const tierAfter = tierOf(npc.affinity);
  const events = [];
  let line = '';
  let question = null;
  let choices = [];
  let closed = false;
  if (round === 1) {
    line = t.replies[choiceKey];
    question = t.topic.q;
    choices = CHOICE_KEYS.map(key => {
      const c = ROUND1_CHOICES.find(x => x.key === key);
      return { key, tone: c.tone, emoji: c.emoji, hint: c.hint, text: t.topic.choices[key] };
    });
    visitor.visitTalk = { ownerId: owner.id, npcId: npc.id, round: 2, at: now };
  } else {
    const closeKey = npc.affinity >= FRIEND_AT ? 'high' : npc.affinity >= 0 ? 'mid' : 'low';
    line = `${t.topicReplies[choiceKey]} ${t.close[closeKey]}`;
    closed = true;
    visitor.visitTalk = null;
  }
  events.push({
    toPlayer: visitor.id,
    msg: {
      t: 'npc-dialogue', visit: true, visitorId: visitor.id, npc: npcView(npc, owner), phase: closed ? 'close' : 'reply', round,
      line, question, choices, delta: actualDelta, affinity: npc.affinity,
      tier: { key: tierAfter.key, label: tierAfter.label, emoji: tierAfter.emoji, desc: tierAfter.desc },
      closed, movedOut: false,
      used: dailyGainOf(npc, owner, now), dailyCap: DAILY_TALK_CAP, dailyRemaining: Math.max(0, DAILY_TALK_CAP - dailyGainOf(npc, owner, now)),
      capped, capNotice
    }
  });
  events.push(...maybeAwardLetter(owner, npc, now));
  return { ok: true, delta: actualDelta, affinity: npc.affinity, capped, capNotice, events };
}

export function giveNpcGift(p, r, npcId, itemId, pos, meView, cfg = {}, now = Date.now(), npcPos = null) {
  ensureNpcState(p, now);
  const npc = findNpc(p, npcId);
  if (!npc) return { ok: false, code: 'no-npc', error: '그 주민은 지금 마을에 없어요.' };
  if (!nearNpc(npc, pos, npcPos)) return { ok: false, code: 'too-far', error: '주민에게 가까이 걸어가야 선물을 줄 수 있어요.' };
  const item = ALL_GIFT_ITEMS[itemId];
  if (!item) return { ok: false, error: '알 수 없는 선물이에요.' };
  if (!p.gifts || !p.gifts[itemId]) return { ok: false, code: 'no-item', error: item && item.crafted ? '그 선물이 없어요. 🌿 온실의 🎁 선물 제작에서 만들 수 있어요.' : '그 선물이 없어요. 상점의 🎁 선물 탭에서 살 수 있어요.' };
  const t = templateOf(npc);
  p.gifts[itemId] -= 1;
  if (p.gifts[itemId] <= 0) delete p.gifts[itemId];
  const favorite = t.favoriteGifts.includes(itemId);
  /* 선물은 일일 대화 상한과 무관하게 계속 호감도를 올린다 — 밸런스: 온실에서 만든 최애 선물이 가장 효율적,
     상점 선물은 조금씩(최애 +10~14 · 보통 +3~5) 올려 +200까지 천천히 닿게 한다 */
  const crafted = !!item.crafted;
  const rawDelta = favorite
    ? (crafted ? 18 + crypto.randomInt(0, 8) : 10 + crypto.randomInt(0, 5))
    : (crafted ? 5 + crypto.randomInt(0, 4) : 3 + crypto.randomInt(0, 3));
  const delta = affinityGain(p, rawDelta);
  const before = npc.affinity;
  npc.affinity = clampAffinity(npc.affinity + delta);
  const actualDelta = npc.affinity - before;
  npc.giftCount = (npc.giftCount || 0) + 1;
  if (npc.affinity >= FRIEND_AT && !npc.nextProactiveAt) npc.nextProactiveAt = now + (cfg.npcProactiveMs || 120000);
  const tier = tierOf(npc.affinity);
  const line = favorite ? t.giftThanks.favorite : t.giftThanks.normal;
  const events = [
    {
      toPlayer: p.id,
      msg: {
        t: 'npc-gift', npc: npcView(npc, p), item: { id: item.id, name: item.name, emoji: item.emoji },
        favorite, line, delta: actualDelta, affinity: npc.affinity,
        tier: { key: tier.key, label: tier.label, emoji: tier.emoji, desc: tier.desc }, movedOut: false
      }
    },
    {
      toPlayer: p.id,
      msg: { t: 'toast', text: `🎁 ${t.name}에게 ${item.emoji} ${item.name} 선물! 호감도 ${actualDelta >= 0 ? '+' : ''}${actualDelta}${favorite ? ' (최애 선물!)' : ''}`, kind: 'good' }
    }
  ];
  events.push(...maybeAwardLetter(p, npc, now));
  if (meView) events.push({ toPlayer: p.id, msg: { t: 'you', me: meView(p) } });
  return { ok: true, delta: actualDelta, favorite, events };
}

/* ---------- 🎣 낚시한 생선을 주민에게 선물 — 선호 생선은 최애급(+18~25) · 보통(+5~8) ---------- */
export function giveNpcFishGift(p, r, npcId, fish, pos, meView, cfg = {}, now = Date.now(), npcPos = null) {
  ensureNpcState(p, now);
  const npc = findNpc(p, npcId);
  if (!npc) return { ok: false, code: 'no-npc', error: '그 주민은 지금 마을에 없어요.' };
  if (!nearNpc(npc, pos, npcPos)) return { ok: false, code: 'too-far', error: '주민에게 가까이 걸어가야 선물을 줄 수 있어요.' };
  if (!fish || !fish.id) return { ok: false, code: 'bad-item', error: '알 수 없는 생선이에요.' };
  const bag = p.fishing && p.fishing.bag ? p.fishing.bag[fish.id] : null;
  if (!bag || bag.count < 1) return { ok: false, code: 'no-item', error: `${fish.name}이(가) 보관함에 없어요. 물가에서 낚아 보세요!` };
  const t = templateOf(npc);
  const favorite = (fish.lovers || []).includes(t.id) || t.id === 'otter';
  bag.count -= 1;
  if (bag.count <= 0) delete p.fishing.bag[fish.id];
  const delta = affinityGain(p, favorite ? 18 + crypto.randomInt(0, 8) : 5 + crypto.randomInt(0, 4));
  const before = npc.affinity;
  npc.affinity = clampAffinity(npc.affinity + delta);
  const actualDelta = npc.affinity - before;
  npc.giftCount = (npc.giftCount || 0) + 1;
  if (npc.affinity >= FRIEND_AT && !npc.nextProactiveAt) npc.nextProactiveAt = now + (cfg.npcProactiveMs || 120000);
  const tier = tierOf(npc.affinity);
  const polite = /존댓말/.test(t.speechStyle || '');
  const line = favorite
    ? (t.id === 'otter' ? `아… 이, 이건 정말 싱싱한 ${fish.name}이네요…! 정말 고마워요…!`
      : polite ? `와, 제가 제일 좋아하는 ${fish.name}이에요! 정말 고마워요!`
      : `오, 내가 제일 좋아하는 ${fish.name}이잖아! 진짜 고마워!`)
    : t.giftThanks.normal;
  const events = [
    {
      toPlayer: p.id,
      msg: {
        t: 'npc-gift', npc: npcView(npc, p), item: { id: fish.id, name: fish.name, emoji: fish.emoji, fish: true },
        favorite, line, delta: actualDelta, affinity: npc.affinity,
        tier: { key: tier.key, label: tier.label, emoji: tier.emoji, desc: tier.desc }, movedOut: false
      }
    },
    {
      toPlayer: p.id,
      msg: { t: 'toast', text: `🎣 ${t.name}에게 ${fish.emoji} ${fish.name} 선물! 호감도 ${actualDelta >= 0 ? '+' : ''}${actualDelta}${favorite ? ' (선호 생선!)' : ''}`, kind: 'good' }
    }
  ];
  events.push(...maybeAwardLetter(p, npc, now));
  if (meView) events.push({ toPlayer: p.id, msg: { t: 'you', me: meView(p) } });
  return { ok: true, delta: actualDelta, favorite, events };
}

/* ---------- 🍳 요리 대접 (Phase 11) — 조리한 요리를 주민에게 대접 · dish = { id, name, emoji, delta, favorite, line } (world.js 가 cooking.js 로 계산해 넘긴다) ---------- */
export function giveNpcDishGift(p, r, npcId, dish, pos, meView, cfg = {}, now = Date.now()) {
  ensureNpcState(p, now);
  const npc = findNpc(p, npcId);
  if (!npc) return { ok: false, code: 'no-npc', error: '그 주민은 지금 마을에 없어요.' };
  if (!nearNpc(npc, pos)) return { ok: false, code: 'too-far', error: '주민에게 가까이 걸어가야 대접할 수 있어요.' };
  if (!dish || !dish.id) return { ok: false, code: 'bad-item', error: '알 수 없는 요리예요.' };
  const have = p.cooking && p.cooking.dishes ? (p.cooking.dishes[dish.id] || 0) : 0;
  if (have < 1) return { ok: false, code: 'no-item', error: `${dish.name}이(가) 보관함에 없어요. 요리를 먼저 만들어 주세요!` };
  const t = templateOf(npc);
  p.cooking.dishes[dish.id] -= 1;
  if (p.cooking.dishes[dish.id] <= 0) delete p.cooking.dishes[dish.id];
  p.cooking.npcServed = (p.cooking.npcServed || 0) + 1;
  const before = npc.affinity;
  npc.affinity = clampAffinity(npc.affinity + affinityGain(p, Number(dish.delta) || 0));
  const actualDelta = npc.affinity - before;
  npc.giftCount = (npc.giftCount || 0) + 1;
  if (npc.affinity >= FRIEND_AT && !npc.nextProactiveAt) npc.nextProactiveAt = now + (cfg.npcProactiveMs || 120000);
  const tier = tierOf(npc.affinity);
  const line = dish.line || t.giftThanks.normal;
  const events = [
    {
      toPlayer: p.id,
      msg: {
        t: 'npc-gift', npc: npcView(npc, p), item: { id: dish.id, name: dish.name, emoji: dish.emoji, dish: true },
        favorite: !!dish.favorite, line, delta: actualDelta, affinity: npc.affinity,
        tier: { key: tier.key, label: tier.label, emoji: tier.emoji, desc: tier.desc }, movedOut: false
      }
    },
    {
      toPlayer: p.id,
      msg: { t: 'toast', text: `🍲 ${t.name}에게 ${dish.emoji} ${dish.name} 대접! 호감도 ${actualDelta >= 0 ? '+' : ''}${actualDelta}${dish.favorite ? ' (최애 요리!)' : ''}`, kind: 'good' }
    }
  ];
  events.push(...maybeAwardLetter(p, npc, now));
  if (meView) events.push({ toPlayer: p.id, msg: { t: 'you', me: meView(p) } });
  return { ok: true, delta: actualDelta, favorite: !!dish.favorite, line, events };
}

/* ---------- 우편함 선물 받기 ---------- */
export function claimNpcGift(p, r, giftId, meView, now = Date.now()) {
  ensureNpcState(p, now);
  const idx = (p.mailbox || []).findIndex(g => g.id === giftId);
  if (idx < 0) return { ok: false, error: '이미 받았거나 없는 선물이에요.' };
  const gift = p.mailbox.splice(idx, 1)[0];
  if (gift.letter) {
    /* 추억의 편지 도착 알림 — 확인하면 우편함에서 사라지고, 편지는 📖 도감 > 💌 추억의 편지에 영구 보관된다 */
    const events = [
      { toPlayer: p.id, msg: { t: 'letter-open', templateId: gift.templateId, letters: lettersView(p) } },
      { toPlayer: p.id, msg: { t: 'mailbox', mailbox: p.mailbox } },
      { toPlayer: p.id, msg: { t: 'toast', text: `💌 ${gift.fromName}의 추억의 편지를 열었어요. 📖 도감 > 💌 추억의 편지에 보관했어요.`, kind: 'good' } }
    ];
    if (meView) events.push({ toPlayer: p.id, msg: { t: 'you', me: meView(p) } });
    return { ok: true, gift, letter: true, events };
  }
  if (gift.items.coins) p.coins += coinGain(p, gift.items.coins);
  if (gift.items.gems) p.gems = (p.gems || 0) + Math.round(gift.items.gems * gemGainMul(p));
  for (const [k, v] of Object.entries(gift.items.mats || {})) addMats(p, k, v);
  const text = giftItemsText(gift.items);
  const events = [
    { toPlayer: p.id, msg: { t: 'toast', text: `🎁 ${gift.fromName}의 선물을 받았어요! ${text}`, kind: 'good' } },
    { toPlayer: p.id, msg: { t: 'mailbox', mailbox: p.mailbox } }
  ];
  if (meView) events.push({ toPlayer: p.id, msg: { t: 'you', me: meView(p) } });
  return { ok: true, gift, events };
}

/* ---------- 이사 나가기 (호감도 -100 이하) ---------- */
export function moveOut(p, r, npc, t, now = Date.now()) {
  const house = (p.map.buildings || []).find(b => b.id === npc.houseId);
  if (house) { house.npcId = null; house.vacantDate = effectiveDay(p, now); }
  p.npcs = (p.npcs || []).filter(n => n.id !== npc.id);
  if (p.npcTalk && p.npcTalk.npcId === npc.id) p.npcTalk = null;
  addNews(p, 'moveout', '📦', `${t.name}(${t.species})이(가) 마음 상한 채 짐을 쌌어요. “${t.farewell}” — 빈집은 다음 날 새 이웃이 이사 와요.`, now);
  return [
    { toPlayer: p.id, msg: { t: 'toast', text: `📦 ${t.name}이(가) 마을을 떠났어요… 집이 빈집이 됐어요. 다음 날 새 이웃이 이사 와요.`, kind: 'bad' } },
    { toPlace: p.id, msg: { t: 'village', village: null, ownerId: p.id } }, // server.js에서 실제 villageView로 채움
    { toPlayer: p.id, msg: { t: 'townhall', townhall: townhallView(p) } },
    { toPlayer: p.id, msg: { t: 'npc-moved-out', npcId: npc.id, name: t.name, houseId: npc.houseId } }
  ];
}

/* ---------- 다음 날: 빈집에 새 NPC 이사 오기 ---------- */
export function checkMoveIns(p, r, meView, now = Date.now()) {
  const events = [];
  const today = effectiveDay(p, now);
  const houses = (p.map.buildings || []).filter(b => b.kind === 'house' && !b.npcId && b.vacantDate);
  for (const h of houses) {
    if (!(today > h.vacantDate)) continue;
    const resident = new Set((p.npcs || []).map(n => n.templateId));
    let pool = NPC_TEMPLATES.filter(t => !resident.has(t.id));
    if (!pool.length) pool = NPC_TEMPLATES.slice();
    const t = pick(pool);
    p.npcSeq = (Number(p.npcSeq) || 1) + 1;
    const npc = {
      id: `npc_${h.id}_${p.npcSeq}`, templateId: t.id, houseId: h.id,
      affinity: 0, talkCount: 0, giftCount: 0, nextProactiveAt: 0,
      x: h.door.x, y: h.door.y, joinedAt: now
    };
    if (!Array.isArray(p.npcs)) p.npcs = [];
    p.npcs.push(npc);
    h.npcId = npc.id;
    h.vacantDate = null;
    addNews(p, 'movein', '🏡', `빈집에 새 이웃 ${t.name}(${t.species}·${t.role})이(가) 이사 왔어요! 호감도 0부터 다시 시작해요.`, now);
    events.push({ toPlayer: p.id, msg: { t: 'toast', text: `🏡 새 이웃 ${t.name}(${t.species})이(가) ${h.id} 집에 이사 왔어요!`, kind: 'good' } });
    events.push({ toPlayer: p.id, msg: { t: 'npc-moved-in', npc: npcView(npc), houseId: h.id } });
    events.push({ toPlayer: p.id, msg: { t: 'townhall', townhall: townhallView(p) } });
  }
  if (events.length && meView) events.push({ toPlayer: p.id, msg: { t: 'you', me: meView(p) } });
  return events;
}

/** 테스트/검증용: 날짜를 하루(또는 n일) 넘겨 다음 날 이사가 바로 일어나게 한다 */
export function advanceNpcDays(p, r, days = 1, meView, now = Date.now()) {
  ensureNpcState(p, now);
  p.npcDayShift = (Number(p.npcDayShift) || 0) + Math.max(1, Math.floor(days));
  return checkMoveIns(p, r, meView, now);
}

/* ---------- 마을회관 파티 ---------- */
export function hostParty(p, r, meView, cfg = {}, now = Date.now()) {
  ensureNpcState(p, now);
  if (!p.npcs || !p.npcs.length) return { ok: false, code: 'no-npc', error: '함께 파티할 이웃이 없어요.' };
  const c = PARTY_COST;
  if (p.coins < c.coins) return { ok: false, error: `온실 코인이 부족해요. (필요 🪙${c.coins})` };
  for (const k of ['wood', 'seed', 'stone']) {
    if ((p.mats[k] || 0) < c[k]) {
      const nm = k === 'wood' ? '목재' : k === 'seed' ? '꽃씨' : '돌';
      return { ok: false, error: `${nm}이(가) 부족해요. (필요 ${c[k]})` };
    }
  }
  p.coins -= c.coins;
  for (const k of ['wood', 'seed', 'stone']) p.mats[k] -= c[k];
  let boosted = 0;
  const partyBoost = affinityGain(p, PARTY_BOOST);
  const letterEvents = [];
  for (const npc of p.npcs) {
    const before = npc.affinity;
    /* 파티도 일반 상호작용 — 일일 대화 상한(+20) 안에서만 오른다 */
    const room = Math.max(0, DAILY_TALK_CAP - dailyGainOf(npc, p, now));
    const allow = Math.min(partyBoost, room);
    npc.affinity = clampAffinity(npc.affinity + allow);
    const gained = npc.affinity - before;
    if (gained > 0) addDailyGain(npc, p, now, gained);
    if (npc.affinity !== before) boosted++;
    if (npc.affinity >= FRIEND_AT && !npc.nextProactiveAt) npc.nextProactiveAt = now + (cfg.npcProactiveMs || 120000);
    letterEvents.push(...maybeAwardLetter(p, npc, now));
  }
  p.townhall.lastPartyAt = now;
  addNews(p, 'party', '🎉', `마을회관 파티 성공! 모든 이웃의 호감도가 +${partyBoost} 올랐어요.`, now);
  const events = [
    { toPlayer: p.id, msg: { t: 'toast', text: `🎉 마을회관 파티! 모든 이웃 호감도 +${partyBoost} (🪙${c.coins} · 🪵${c.wood} 🌸${c.seed} 🪨${c.stone})`, kind: 'good' } },
    { toPlayer: p.id, msg: { t: 'townhall', townhall: townhallView(p) } },
    { toPlayer: p.id, msg: { t: 'npc-party', boost: partyBoost } },
    ...letterEvents
  ];
  if (meView) events.push({ toPlayer: p.id, msg: { t: 'you', me: meView(p) } });
  return { ok: true, boost: partyBoost, boosted, events };
}

/* ---------- 호감도 +50 이상: 먼저 말 걸기 + 선물 보내기 / 다음 날 이사 오기 (틱) ---------- */
export function tickNpcs(r, now, meView, cfg = {}) {
  const events = [];
  const proactiveMs = cfg.npcProactiveMs || 120000;
  for (const p of Object.values(r.players || {})) {
    if (!p || !p.map) continue;
    ensureNpcState(p, now);
    // 1) 빈집에 다음 날 새 이웃 이사 오기
    const moveIns = checkMoveIns(p, r, null, now);
    if (moveIns.length) {
      events.push({ room: r.code, toPlace: p.id, msg: { t: 'villageRef', ownerId: p.id } });
      for (const ev of moveIns) events.push({ room: r.code, ...ev });
    }
    // 2) 호감도 +50 이상 이웃의 선 proactive 대화 + 선물
    for (const npc of p.npcs) {
      if (npc.affinity < FRIEND_AT) { npc.nextProactiveAt = 0; continue; }
      if (!npc.nextProactiveAt) { npc.nextProactiveAt = now + proactiveMs; continue; }
      if (now < npc.nextProactiveAt) continue;
      npc.nextProactiveAt = now + proactiveMs;
      const t = templateOf(npc);
      const gift = {
        id: crypto.randomUUID().slice(0, 8),
        fromNpcId: npc.id, fromName: t.name, sprite: t.sprite,
        line: pick(t.proactive),
        items: rollGiftItems(), at: now
      };
      p.mailbox.push(gift);
      if (p.mailbox.length > 30) p.mailbox.splice(0, p.mailbox.length - 30);
      events.push({ room: r.code, toPlayer: p.id, msg: { t: 'npc-proactive', npcId: npc.id, name: t.name, sprite: t.sprite, line: gift.line, gift, mailboxCount: p.mailbox.length } });
      events.push({ room: r.code, toPlayer: p.id, msg: { t: 'toast', text: `💌 ${t.name}이(가) 먼저 말을 걸어왔어요! 우편함에 선물이 도착했어요.`, kind: 'good' } });
      events.push({ room: r.code, toPlayer: p.id, msg: { t: 'mailbox', mailbox: p.mailbox } });
      if (meView) events.push({ room: r.code, toPlayer: p.id, msg: { t: 'you', me: meView(p) } });
    }
  }
  return events;
}
