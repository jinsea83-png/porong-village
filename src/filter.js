/* 채팅 3등급 필터 + 한/영/일 자동 번역 사전
   - 필터는 반드시 서버에서 검증합니다(클라이언트 우회 무력화).
   - 번역은 ①정형 문구·단어 사전(비용 0) ②사전에 없으면 원문 유지 + "원문" 태그.
     (정식 번역 API는 사업자·예산 확보 후 연결. MVP는 사전 번역으로 동작) */

/* ---------- 1. 3등급 필터 ---------- */

// 차단: 욕설·혐오·성적 표현
const BLOCK_WORDS = [
  // 한국어
  '시발', '씨발', '씨팔', '시팔', 'ㅅㅂ', 'ㅆㅂ', 'ㅄ', '좆', '좃', '존나', '존니', '지랄', '개새끼', '개색기',
  '새끼', '병신', '븅신', '엿먹', '니미럴', '미친놈', '미친년', '창녀', '걸레', '섹스', '자위', '강간', '딸딸이',
  // 영어
  'fuck', 'fuk', 'shit', 'bitch', 'bastard', 'asshole', 'dick', 'pussy', 'slut', 'whore', 'rape', 'nigger', 'nigga',
  // 일본어
  '死ね', 'しね', 'くそ', 'クソ', 'きもい', 'キモい', 'うざい', 'ウザい', 'ばかやろう', '馬鹿野郎', 'ちんこ', 'まんこ', 'レイプ'
];

// 마스킹: 경미한 비속어 → ** 치환 후 전송
const MASK_WORDS = [
  '바보', '멍청', '똥멍청', '등신', '한심', '꺼져', '닥쳐', '지옥',
  'idiot', 'stupid', 'dumb', 'dork', 'shut up',
  'あほ', 'アホ', 'ばか', 'バカ', 'うるさい', '黙れ'
];

const norm = s => String(s || '')
  .normalize('NFKC')
  .toLowerCase()
  .replace(/[\s\u200b\u200c\u200d._\-~!@#$%^&*()[\]{}'"“”‘’<>/\\|+=:;,?`·…、。！？]/g, '')
  .replace(/(.)\1{2,}/g, '$1$1');

const PERSONAL = [
  /01[016789][\s\-.]?\d{3,4}[\s\-.]?\d{4}/,                    // 휴대폰
  /0\d{1,2}[\s\-.]?\d{3,4}[\s\-.]?\d{4}/,                      // 일반 전화
  /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i,                    // 이메일
  /\b\d{3}[\s\-]?\d{2,6}[\s\-]?\d{4,6}\b/                      // 계좌·카드처럼 보이는 숫자열
];

function findWord(text, words) {
  const n = norm(text);
  for (const w of words) {
    const nw = norm(w);
    if (nw && n.includes(nw)) return w;
  }
  return null;
}

function maskWord(text, words) {
  let out = text;
  for (const w of words) {
    const chars = [...w].map(c => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const re = new RegExp(chars.join('[\\s._\\-]*'), 'gi');
    out = out.replace(re, '**');
  }
  return out;
}

/**
 * @returns {{ok:false, code:'blocked'|'private', reason:string} | {ok:true, text:string, masked:boolean}}
 */
export function checkChat(raw) {
  const text = String(raw || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 90);
  if (!text) return { ok: false, code: 'empty', reason: '메시지를 입력해 주세요.' };

  if (findWord(text, BLOCK_WORDS)) {
    return { ok: false, code: 'blocked', reason: '욕설·혐오·성적 표현은 보낼 수 없어요. (차단)' };
  }
  if (PERSONAL.some(re => re.test(text))) {
    return { ok: false, code: 'private', reason: '전화번호·이메일·계좌 같은 개인정보는 올릴 수 없어요. (경고)' };
  }
  const maskedHit = findWord(text, MASK_WORDS);
  if (maskedHit) {
    return { ok: true, text: maskWord(text, MASK_WORDS), masked: true };
  }
  return { ok: true, text, masked: false };
}

/* ---------- 2. 자동 번역 사전 ---------- */

const L = ['ko', 'en', 'ja'];
const PHRASES = [
  ['안녕', 'Hello!', 'こんにちは！'],
  ['안녕하세요', 'Hello!', 'こんにちは！'],
  ['하이', 'Hi!', 'やあ！'],
  ['좋은 아침', 'Good morning', 'おはよう'],
  ['잘 자', 'Good night', 'おやすみ'],
  ['잘자', 'Good night', 'おやすみ'],
  ['고마워', 'Thanks!', 'ありがとう！'],
  ['고마워요', 'Thank you!', 'ありがとうございます！'],
  ['사랑해', 'I love you', '愛してる'],
  ['미안', 'Sorry', 'ごめん'],
  ['미안해', 'Sorry', 'ごめん'],
  ['괜찮아', "It's okay", '大丈夫'],
  ['뭐 해', 'What are you doing?', '何してる？'],
  ['뭐해', 'What are you doing?', '何してる？'],
  ['같이 하자', "Let's play together", '一緒にやろう'],
  ['같이 놀자', "Let's play together", '一緒に遊ぼう'],
  ['이리 와', 'Come here', 'こっち来て'],
  ['이리와', 'Come here', 'こっち来て'],
  ['밥 먹자', "Let's eat", 'ご飯食べよう'],
  ['맛있어', 'Delicious!', 'おいしい！'],
  ['재밌어', 'So fun!', '楽しい！'],
  ['재밌다', 'So fun!', '楽しい！'],
  ['예뻐', 'Pretty!', 'きれい！'],
  ['예쁘다', 'Pretty!', 'きれい！'],
  ['멋져', 'Cool!', 'かっこいい！'],
  ['힘내', 'Cheer up!', '頑張って！'],
  ['축하해', 'Congrats!', 'おめでとう！'],
  ['생일 축하해', 'Happy birthday!', 'お誕生日おめでとう！'],
  ['왔어', "I'm here", '来たよ'],
  ['왔어?', 'You are here?', '来た？'],
  ['온실 봐', 'Look at the greenhouse', '温室見て'],
  ['꽃 심었어', 'I planted flowers', '花を植えたよ'],
  ['물 줬어', 'I watered it', '水をあげたよ'],
  ['소식꾼 보냈어', 'I sent my messenger', '使いを送ったよ'],
  ['소식꾼 왔어', 'Your messenger arrived', '使いが来たよ'],
  ['마을 예쁘다', 'Your village is pretty', '村がきれい'],
  ['사진 찍자', "Let's take a photo", '写真を撮ろう']
];

const WORDS = [
  ['엄마', 'mom', 'ママ'], ['아빠', 'dad', 'パパ'], ['하준', 'Hajun', 'ハジュン'],
  ['아들', 'son', '息子'], ['가족', 'family', '家族'], ['할머니', 'grandma', 'おばあちゃん'],
  ['할아버지', 'grandpa', 'おじいちゃん'],
  ['마을', 'village', '村'], ['온실', 'greenhouse', '温室'], ['정원', 'garden', '庭'],
  ['광장', 'plaza', '広場'], ['연못', 'pond', '池'], ['강', 'river', '川'], ['바다', 'sea', '海'],
  ['나무', 'tree', '木'], ['꽃', 'flower', '花'], ['돌', 'stone', '石'], ['목재', 'wood', '木材'],
  ['꽃씨', 'seed', '種'], ['자재', 'material', '材料'], ['코인', 'coin', 'コイン'], ['보석', 'gem', '宝石'],
  ['소식꾼', 'messenger', '使い'], ['파견', 'dispatch', '派遣'], ['선물', 'gift', 'プレゼント'],
  ['편지', 'letter', '手紙'], ['소식', 'news', '知らせ'],
  ['안녕', 'hello', 'こんにちは'], ['고마워', 'thanks', 'ありがとう'], ['사랑', 'love', '愛'],
  ['예뻐', 'pretty', 'きれい'], ['귀여워', 'cute', 'かわいい'], ['재밌어', 'fun', '楽しい'],
  ['맛있어', 'tasty', 'おいしい'], ['좋아', 'good', 'いいね'], ['싫어', 'no', 'いや'],
  ['가자', "let's go", '行こう'], ['하자', "let's do it", 'やろう'], ['놀자', "let's play", '遊ぼう'],
  ['먹자', "let's eat", '食べよう'], ['자자', "let's sleep", '寝よう'],
  ['응', 'yes', 'うん'], ['아니', 'no', 'ううん'], ['잠깐', 'wait', 'ちょっと'],
  ['지금', 'now', '今'], ['내일', 'tomorrow', '明日'], ['오늘', 'today', '今日'],
  ['진짜', 'really', '本当'], ['너무', 'very', 'とても'], ['조금', 'a little', '少し'],
  ['크다', 'big', '大きい'], ['작다', 'small', '小さい'],
  ['하트', 'heart', 'ハート'], ['웃어', 'smile', '笑って'], ['춤', 'dance', 'ダンス']
];

const byLang = () => {
  const phrase = new Map(), word = new Map();
  const normKey = s => norm(s);
  for (const row of PHRASES) {
    row.forEach((v, i) => {
      const key = normKey(v);
      if (!key) return;
      const obj = {};
      L.forEach((lang, li) => { obj[lang] = row[li]; });
      phrase.set(key, obj);
    });
  }
  for (const row of WORDS) {
    row.forEach((v, i) => {
      const key = normKey(v);
      if (!key) return;
      const obj = {};
      L.forEach((lang, li) => { obj[lang] = row[li]; });
      if (!word.has(key)) word.set(key, obj);
    });
  }
  return { phrase, word };
};
const DICT = byLang();

export const LANGS = ['ko', 'en', 'ja'];
export const LANG_NAME = { ko: '한국어', en: 'English', ja: '日本語' };

/**
 * 사전 번역. 번역문이 없으면 null.
 * @returns {null | {ko:string,en:string,ja:string,partial:boolean}}
 */
export function translate(text, fromLang = 'ko') {
  const key = norm(text);
  if (!key) return null;
  const hit = DICT.phrase.get(key);
  if (hit) return { ...hit, partial: false };

  const tokens = String(text).split(/(\s+)/);
  let changed = false;
  const out = { ko: [], en: [], ja: [] };
  for (const tok of tokens) {
    if (!tok.trim()) {
      L.forEach(l => out[l].push(tok));
      continue;
    }
    const tkey = norm(tok);
    const w = DICT.word.get(tkey);
    if (w) {
      changed = true;
      L.forEach(l => out[l].push(w[l]));
    } else {
      L.forEach(l => out[l].push(tok));
    }
  }
  if (!changed) return null;
  return { ko: out.ko.join(''), en: out.en.join(''), ja: out.ja.join(''), partial: true };
}

/** 내 언어가 아니면 번역문, 없으면 null */
export function translationFor(text, fromLang, toLang) {
  if (!fromLang || !toLang || fromLang === toLang) return null;
  const tr = translate(text, fromLang);
  if (!tr) return null;
  return tr[toLang] && tr[toLang] !== text ? tr[toLang] : null;
}
