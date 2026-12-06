import { CONFIG } from './config.js';

// CSVを読み込む（引用符・カンマ・改行入りのセルに対応）
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else { quoted = false; }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      row.push(cell); cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim() !== ''));
}

const num = v => {
  const n = Number(String(v ?? '').replace(/[,円\s]/g, ''));
  return Number.isFinite(n) && String(v).trim() !== '' ? n : null;
};

// 初期費用の内訳（日割り家賃は入居日で変わるので含めない）
export function costBreakdown(p) {
  const c = CONFIG.COST;
  if (p.rent == null) return null;
  const monthly = p.rent + (p.fee || 0);
  const items = [
    { label: '敷金', note: `家賃×${p.deposit ?? 0}ヶ月`, value: p.rent * (p.deposit || 0) },
    { label: '礼金', note: `家賃×${p.keyMoney ?? 0}ヶ月`, value: p.rent * (p.keyMoney || 0) },
    { label: '仲介手数料', note: `家賃の${c.brokerMonths}ヶ月分＋税`, value: Math.round(p.rent * c.brokerMonths * (1 + c.taxRate)) },
    { label: '前家賃', note: '入居翌月分の家賃＋管理費', value: monthly },
    { label: '保証会社', note: `家賃＋管理費の${Math.round(c.guaranteeRate * 100)}%`, value: Math.round(monthly * c.guaranteeRate) },
    { label: '火災保険', note: '2年分の目安', value: c.fireInsurance },
    { label: '鍵交換', note: '目安', value: c.keyChange },
  ];
  return { items, total: items.reduce((s, i) => s + i.value, 0) };
}

// 「似た物件」の1セル（AI名｜物件名｜URL｜確度｜根拠。古い形は 物件名｜URL）を読む
// 公開用の調査メモ：社内向けの文（行番号・確認日・Ryuさん・URL・ほかの候補など）を文ごと取り除く
const cleanNote = t => String(t || '')
  .replace(/【[^】]*】/g, '')
  .split('。')
  .map(x => x.trim())
  .filter(x => x && !/行目|確認日|Ryu|https?:\/\/|建物ページ：|他の候補|ほかの候補|根拠に含めず|書き換えて/.test(x))
  .join('。')
  .replace(/一致した点/g, '似ている点').replace(/一致/g, '共通')
  .replace(/（\d{4}[/-]\d{1,2}[/-]\d{1,2}[^）]*）/g, '')
  .replace(/\s+/g, ' ').trim()
  .replace(/([^。])$/, '$1。')
  .slice(0, 400);
const cleanName = n => String(n || '').replace(/（(候補|建物のみ)）/g, '').trim();
const roomKey = u => (String(u).match(/bc[=_](\d+)/) || [])[1] || String(u).replace(/[?#].*$/, '').replace(/\/$/, '');
function splitCandidate(v) {
  const parts = String(v || '').split('｜').map(x => x.trim());
  let who = '';
  if (/^(Claude|Muse)$/.test(parts[0])) who = parts.shift();
  const [name, url, conf, ...ev] = parts;
  if (!/^https?:\/\//.test(url || '')) return null;
  if (BUILDING_ONLY.test(url)) return null;   // 似た物件は「部屋のページ」だけ（建物のページはAIが部屋のページに直すまで出さない）
  return { name: cleanName(name) || '似た物件', url, notes: who || ev.length ? [{ who, note: cleanNote(ev.join('｜')) }] : [] };
}
// 似た物件1（Claude）・2（Muse）のうち、確認ページで「載せる」に選ばれたものだけ（空欄なら両方）
function chosenCandidates(r) {
  const show = String(r.similar_show || '').trim();
  const allow = show === '' ? null : show === 'なし' ? [] : show.split(/[,、]/).map(s => s.trim());
  return [['Claude', r.similar1], ['Muse', r.similar2]].filter(([slot]) => !allow || allow.includes(slot)).map(([, v]) => splitCandidate(v));
}
// 同じ物件（同じURL・同じ建物名）は1件にまとめる
function mergeCandidates(list) {
  const out = [];
  list.filter(Boolean).forEach(c => {
    const same = out.find(o => roomKey(o.url) === roomKey(c.url) || (o.name && o.name === c.name));
    if (same) same.notes.push(...c.notes); else out.push({ ...c, notes: [...c.notes] });
  });
  // どのAIが挙げたかはサイトには出さない（公開データにも含めない）
  out.forEach(c => { c.notes = c.notes.filter(n => n.note).map(n => ({ note: n.note })); });
  return out;
}

// 「（2026/12/06確認・SUUMO）」の1行目と、「階｜間取り｜㎡｜家賃｜管理費｜URL」の行を読む
function parseBuildingRooms(v) {
  const lines = String(v || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const head = lines.length && /確認/.test(lines[0]) && !lines[0].includes('｜') ? lines.shift() : '';
  const checkedAt = ((head.match(/(\d{4})[/-](\d{1,2})[/-](\d{1,2})/) || []).slice(1).map((x, i) => i ? x.padStart(2, '0') : x).join('-')) || '';
  const yen = x => { const n = Number(String(x || '').replace(/[,円\s]/g, '')); return Number.isFinite(n) && n > 0 ? (n < 1000 ? Math.round(n * 10000) : n) : null; };
  const rooms = lines.filter(l => l.includes('｜')).map(l => {
    const [floor, plan, area, rent, fee, url] = l.split('｜').map(s => s.trim());
    return { floor: floor || '', plan: plan || '', area: Number(area) || null, rent: yen(rent), fee: yen(fee), url: /^https?:\/\//.test(url || '') ? url : '' };
  }).filter(x => x.rent != null).slice(0, 20);
  return { rooms, checkedAt };
}

// 建物のページ（SUUMOライブラリー・HOME'Sの建物ページ）。SUUMOの jnc_…/ は「同じ部屋」のページなので含めない
const BUILDING_ONLY = /suumo\.jp\/library\/|homes\.co\.jp\/archive\//;
function rentalBuildingPage(u) {
  const s = String(u || '').trim();
  if (!/^https?:\/\//.test(s) || !BUILDING_ONLY.test(s)) return '';
  return /suumo\.jp\/library\//.test(s) ? s.replace(/#.*$/, '') + '#chintai' : s;   // 売買ではなく賃貸の欄へ
}

const PREF_CODE = { '東京都': 13, '神奈川県': 14, '千葉県': 12, '埼玉県': 11 };
function suumoBuildingSearch(name, address) {
  const n = String(name || '').replace(/（[^）]*）/g, '').normalize('NFKC').replace(/\s+/g, ' ').trim();
  if (!n) return '';
  const pref = Object.keys(PREF_CODE).find(k => String(address || '').startsWith(k));
  return `https://suumo.jp/jj/chintai/ichiran/FR301FC001/?ar=030&bs=040&ta=${pref ? PREF_CODE[pref] : 13}&fw2=${encodeURIComponent(n)}`;
}

function normalize(r) {
  const p = {
    id: String(r.video_id || '').trim(),
    videoId: String(r.video_id || '').trim(),
    tiktokUrl: r.tiktok_url || '',
    creator: r.creator || '',
    name: String(r.name || '').replace(/（建物のみ）/g, '').trim(),
    rent: num(r.rent),
    fee: num(r.fee),
    deposit: num(r.deposit_months),
    keyMoney: num(r.key_money_months),
    plan: r.plan || '',
    area: num(r.area_m2),
    age: num(r.age_years),
    station: (r.station || '').replace(/駅$/, ''),
    walk: num(r.walk_min),
    address: r.address || '',
    sourceUrl: r.source_url || '',
    // 出典が「建物のページ」＝建物までは特定、部屋は募集終了の可能性（家賃は空のこともある）
    ended: isBuildingPage(r.source_url),
    // 確認日が空なら、募集状況の確認日を使う（日付は 2026-12-04 の形にそろえる）
    checkedAt: String(r.checked_at || r.recruit_checked_at || r.published_at || '').replace(/\//g, '-'),
    publishedAt: r.published_at || '',
    memo: r.memo || '',
  };
  // 部屋は特定できなかったが「似た物件」として載せる動画（Ryuさんが確認ページで選んだもの）
  const truthy = v => /^true$/i.test(String(v ?? '').trim());
  const ready = r.publish_check === '公開OK' && truthy(r.show);
  if (truthy(r.similar) && !ready) {
    p.similar = true;
    p.candidates = mergeCandidates(chosenCandidates(r));
    p.similarSearch = /^https:\/\//.test(String(r.similar_search || '').trim()) ? String(r.similar_search).trim() : '';
    p.name = p.candidates.length ? `${p.candidates[0].name}に似た部屋` : '似た物件あり';
    Object.assign(p, { rent: null, fee: null, deposit: null, keyMoney: null, area: null, age: null, sourceUrl: '', ended: false, checkedAt: '', initialCost: null });
    p.tier = 'similar';
    p.similarLink = p.candidates.length === 1 && !p.similarSearch ? p.candidates[0].url : (p.candidates.length ? '' : p.similarSearch);
    return p;
  }
  // 特定のレベル：room＝部屋まで特定／building＝建物まで特定
  p.tier = p.ended ? 'building' : 'room';
  // 建物の募集中の部屋（AIがSUUMOライブラリーなどから集めた一覧）。建物まで特定の物件で、家賃の幅として出す
  const br = parseBuildingRooms(r.bldg_rooms);
  p.bldgRooms = br.rooms;
  p.bldgCheckedAt = br.checkedAt;
  const rents = br.rooms.map(x => x.rent).filter(x => x != null);
  p.bldgRange = rents.length ? { min: Math.min(...rents), max: Math.max(...rents), count: br.rooms.length } : null;
  p.bldgNote = cleanNote(r.bldg_note).replace(/。$/, '').slice(0, 40);
  // 同じ建物のほかの部屋：SUUMOを建物名で検索した一覧（その建物の募集中の部屋が並ぶ）
  // ※SUUMOの jnc_…/ のページは建物ではなく「同じ部屋」のページなので使わない
  // 同じ建物の他の部屋は「建物のページ（賃貸）」へ：SUUMOライブラリーは賃貸の欄（#chintai）を開く
  p.buildingPageUrl = rentalBuildingPage(r.building_page) || rentalBuildingPage(p.ended ? p.sourceUrl : '');
  p.buildingUrl = p.buildingPageUrl;
  // 建物のみの物件の「募集中の部屋を見る」：本当の建物ページ（ライブラリー・HOME'S）ならそこ、それ以外は建物名の検索
  p.bldgPage = p.ended ? p.buildingPageUrl : '';
  // 特定できた物件にも、採用されなかった方の答えを「似た物件」として付ける（掲載している部屋と同じものは除く）
  p.similarSearch = /^https:\/\//.test(String(r.similar_search || '').trim()) ? String(r.similar_search).trim() : '';
  p.candidates = mergeCandidates(chosenCandidates(r)).filter(c => roomKey(c.url) !== roomKey(p.sourceUrl) && c.name !== cleanName(p.name));
  const cost = costBreakdown(p);
  p.initialCost = cost ? cost.total : null;
  return p;
}

// 公開用タブのデータを取ってくる（5分キャッシュ）
export async function loadProperties() {
  if (!/^https:\/\//.test(CONFIG.SHEET_CSV_URL)) {
    throw new Error('config.js の SHEET_CSV_URL がまだ設定されていません');
  }
  const res = await fetch(CONFIG.SHEET_CSV_URL, { cf: { cacheTtl: 300, cacheEverything: true } });
  if (!res.ok) throw new Error(`スプレッドシートを読めませんでした（${res.status}）`);
  const rows = parseCsv(await res.text());
  if (rows.length < 2) return [];
  const head = rows[0].map(h => h.trim());
  return rows.slice(1)
    .map(cols => Object.fromEntries(head.map((h, i) => [h, (cols[i] ?? '').trim()])))
    .map(normalize)
    .filter(p => p.videoId && (p.similar ? (p.candidates.length || p.similarSearch) : (p.name && (p.rent != null || p.ended))))
    .sort((a, b) => String(b.publishedAt).localeCompare(String(a.publishedAt)));
}

// 部屋の募集が終わったあとに使う「建物のページ」かどうか
export const isBuildingPage = u => /homes\.co\.jp\/archive\/|suumo\.jp\/library\/|suumo\.jp\/chintai\/jnc_\d+\/?(\?|#|$)/.test(String(u || '').trim()) && !/[?&]bc=/.test(String(u || ''));
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const fmtMan = n => (n == null ? '—' : `${(Math.round(n / 1000) / 10).toFixed(1).replace(/\.0$/, '')}万円`);
export const fmtYen = n => (n == null ? '—' : `${n.toLocaleString('ja-JP')}円`);
export const stationText = p => (p.station ? `${p.station}駅${p.walk != null ? ` 徒歩${p.walk}分` : ''}` : '');
