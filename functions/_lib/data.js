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

// 「物件名｜URL」の形の1セルを {name, url} にする
function splitCandidate(v) {
  const s = String(v || '').trim();
  const i = s.lastIndexOf('｜');
  if (i < 0) return null;
  const url = s.slice(i + 1).trim();
  if (!/^https?:\/\//.test(url)) return null;
  return { name: s.slice(0, i).replace(/（(候補|建物のみ)）/g, '').trim() || '似た物件', url, building: isBuildingPage(url) };
}

function normalize(r) {
  const p = {
    id: String(r.video_id || '').trim(),
    videoId: String(r.video_id || '').trim(),
    tiktokUrl: r.tiktok_url || '',
    creator: r.creator || '',
    name: r.name || '',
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
    const seen = new Set();
    p.similar = true;
    p.candidates = [r.similar1, r.similar2].map(splitCandidate).filter(c => c && !seen.has(c.url) && seen.add(c.url));
    p.similarSearch = /^https:\/\//.test(String(r.similar_search || '').trim()) ? String(r.similar_search).trim() : '';
    p.name = p.candidates.length ? `${p.candidates[0].name}に似た部屋` : '似た物件あり';
    Object.assign(p, { rent: null, fee: null, deposit: null, keyMoney: null, area: null, age: null, sourceUrl: '', ended: false, checkedAt: '', initialCost: null });
    p.similarLink = p.candidates.length === 1 && !p.similarSearch ? p.candidates[0].url : (p.candidates.length ? '' : p.similarSearch);
    return p;
  }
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
