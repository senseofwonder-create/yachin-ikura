import { CONFIG } from './_lib/config.js';
import { parseCsv, esc } from './_lib/data.js';

// Ryuさん専用の確認ページ：動画と調べた情報を並べて、一目で見比べられるようにする。
// 本公開したあとも、合言葉で入った人（yi_preview クッキー）にしか見せない。
export async function onRequestGet({ request }) {
  const cookie = request.headers.get('Cookie') || '';
  if (!/(?:^|;\s*)yi_preview=1/.test(cookie)) return new Response('Not found', { status: 404 });

  const url = new URL(request.url);
  const show = url.searchParams.get('show') || 'todo';   // todo=未確認だけ / done=確認済み / all=すべて
  const csvUrl = CONFIG.SHEET_CSV_URL.replace(/gid=\d+/, 'gid=' + CONFIG.CHECK_GID);

  let rows = [], error = '';
  try {
    const res = await fetch(csvUrl + '&t=' + Date.now(), { cf: { cacheTtl: 0 } });
    if (res.status === 400 || res.status === 401 || res.status === 403 || res.status === 404) throw new Error('スプレッドシートの「確認用」タブが、まだウェブに公開されていません。');
    if (!res.ok) throw new Error('確認用タブを読み込めませんでした（' + res.status + '）');
    const text = await res.text();
    if (/<html/i.test(text.slice(0, 200))) throw new Error('「確認用」タブがウェブに公開されていません');
    const [head, ...body] = parseCsv(text);
    rows = body.map(r => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
  } catch (e) { error = e.message; }

  const checked = r => /^true$/i.test(r.ryu_checked);
  const counts = { todo: rows.filter(r => !checked(r)).length, done: rows.filter(checked).length, all: rows.length };
  const list = rows.filter(r => show === 'all' || (show === 'done' ? checked(r) : !checked(r)));

  const yen = v => { const n = Number(String(v).replace(/[^\d.]/g, '')); return v && Number.isFinite(n) ? n.toLocaleString('ja-JP') + '円' : '—'; };
  const months = v => (v === '' ? '—' : `${v}ヶ月`);
  const sheetLink = row => `https://docs.google.com/spreadsheets/d/${CONFIG.SHEET_ID}/edit#gid=${CONFIG.SHEET_LIST_GID}&range=F${encodeURIComponent(row)}`;
  const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (_) { return ''; } };
  const portal = u => ({ 'suumo.jp': 'SUUMO', 'homes.co.jp': "HOME'S", 'athome.co.jp': 'at home', 'chintai.net': 'CHINTAI' }[host(u)] || host(u) || '出典');
  const stateBadge = s => s ? `<span class="b ${/掲載中/.test(s) ? 'ok' : /終了|見つから/.test(s) ? 'ng' : 'warn'}">${esc(s)}</span>` : '';
  const confBadge = c => c ? `<span class="b ${c === '高' ? 'ok' : c === '中' ? 'warn' : 'ng'}">確度 ${esc(c)}</span>` : '';

  const cards = list.map(r => `
  <article class="c">
    <div class="v">${r.video_id ? `<iframe src="https://www.tiktok.com/player/v1/${esc(r.video_id)}?muted=1&amp;rel=0&amp;description=0&amp;music_info=0" allow="fullscreen" loading="lazy" title="TikTokの動画"></iframe>` : '<p class="ph">動画IDなし</p>'}</div>
    <div class="i">
      <div class="top"><span class="row">${esc(r.row)}行目</span>${confBadge(r.confidence)}${stateBadge(r.listing_state)}${checked(r) ? '<span class="b ok">確認済み</span>' : ''}</div>
      <h2>${esc(r.name || '（建物名なし）')}</h2>
      <p class="rent">${yen(r.rent)}<small>管理費 ${yen(r.fee)}</small></p>
      <dl>
        <div><dt>敷金/礼金</dt><dd>${months(r.deposit_months)} / ${months(r.key_money_months)}</dd></div>
        <div><dt>間取り</dt><dd>${esc(r.plan || '—')}</dd></div>
        <div><dt>広さ</dt><dd>${r.area_m2 ? esc(r.area_m2) + '㎡' : '—'}</dd></div>
        <div><dt>築年数</dt><dd>${r.age_years !== '' ? esc(r.age_years) + '年' : '—'}</dd></div>
        <div><dt>駅</dt><dd>${esc(r.station ? r.station + '駅' + (r.walk_min ? ' 徒歩' + r.walk_min + '分' : '') : '—')}</dd></div>
        <div><dt>所在地</dt><dd>${esc(r.address || '—')}</dd></div>
      </dl>
      <details open><summary>動画と合っている理由</summary><p>${esc(r.evidence || '—')}</p></details>
      ${r.memo ? `<p class="memo">${esc(r.memo)}</p>` : ''}
      ${CONFIG.CHECK_WEBAPP_URL && !checked(r) ? `<div class="judge">
        <a class="btn ok" href="${esc(CONFIG.CHECK_WEBAPP_URL)}?action=ok&amp;row=${encodeURIComponent(r.row)}">OK（サイトに出す）</a>
        <a class="btn ng" href="${esc(CONFIG.CHECK_WEBAPP_URL)}?action=ng&amp;row=${encodeURIComponent(r.row)}" onclick="return confirm('動画と違う、で調べ直しに回しますか？')">違う</a>
      </div>` : ''}
      <div class="btns">
        ${r.source_url ? `<a class="btn main" href="${esc(r.source_url)}" target="_blank" rel="noopener">${esc(portal(r.source_url))}で見る</a>` : ''}
        ${r.source_url2 ? `<a class="btn" href="${esc(r.source_url2)}" target="_blank" rel="noopener">${esc(portal(r.source_url2))}で見る</a>` : ''}
        <a class="btn" href="${sheetLink(r.row)}" target="_blank" rel="noopener">シートのこの行を開く</a>
      </div>
    </div>
  </article>`).join('');

  const tab = (key, label) => `<a href="?show=${key}" class="${show === key ? 'on' : ''}">${label}（${counts[key]}）</a>`;
  const html = `<!doctype html><html lang="ja"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>確認ページ｜家賃いくら？</title>
<link rel="preconnect" href="https://www.tiktok.com">
<style>
:root{--a:#E8453C;--card:#141414;--line:#2a2a2a;--sub:#bbb;--mut:#8a8a8a}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:#000;color:#fff;font:15px/1.6 -apple-system,"Hiragino Sans",sans-serif}
header{position:sticky;top:0;z-index:5;background:#000;border-bottom:1px solid var(--line);padding:10px 14px}
header h1{margin:0 0 6px;font-size:17px}header h1 span{color:var(--a)}
nav{display:flex;gap:6px;flex-wrap:wrap}nav a{color:#ddd;text-decoration:none;border:1px solid #444;border-radius:16px;padding:4px 12px;font-size:13px}nav a.on{background:#fff;color:#111;border-color:#fff}
main{padding:12px;display:grid;gap:14px;max-width:1100px;margin:0 auto}
.c{background:var(--card);border:1px solid var(--line);border-radius:14px;overflow:hidden;display:grid;grid-template-columns:1fr}
.v{background:#0a0a0a;display:flex;justify-content:center}
.v iframe{width:min(340px,100%);aspect-ratio:9/16;max-height:68vh;border:0;display:block}
.ph{color:var(--mut);padding:40px}
.i{padding:12px 14px 14px}
.top{display:flex;gap:6px;flex-wrap:wrap;align-items:center;font-size:12px}.row{color:var(--mut)}
.b{border-radius:6px;padding:1px 8px;font-weight:700;font-size:12px}.b.ok{background:#173d22;color:#7be08f}.b.warn{background:#3d3412;color:#f2cf5b}.b.ng{background:#45181a;color:#ff8a80}
h2{margin:6px 0 2px;font-size:19px;line-height:1.3}
.rent{margin:0 0 8px;font-size:26px;font-weight:900}.rent small{font-size:13px;color:var(--sub);font-weight:400;margin-left:8px}
dl{margin:0 0 10px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 12px}dl div{display:flex;flex-direction:column}dt{font-size:11px;color:var(--mut)}dd{margin:0;font-size:14px}
details{background:#0d0d0d;border:1px solid var(--line);border-radius:10px;padding:8px 10px;margin-bottom:8px}summary{font-size:13px;color:var(--sub);cursor:pointer}details p{margin:6px 0 0;font-size:13px;color:#ddd}
.memo{font-size:12px;color:var(--sub);margin:0 0 10px}
.btns{display:flex;flex-wrap:wrap;gap:8px}.btn{flex:1 1 140px;text-align:center;min-height:44px;display:flex;align-items:center;justify-content:center;border-radius:10px;border:1px solid #444;color:#fff;text-decoration:none;font-weight:700;font-size:14px;padding:0 10px}.btn.main{background:var(--a);border-color:var(--a)}
.judge{display:flex;gap:8px;margin-bottom:8px}.judge .ok{flex:3;background:#1f8f4a;border-color:#1f8f4a;font-size:16px;min-height:52px}.judge .ng{flex:1;border-color:#7a2a2a;color:#ff8a80;min-height:52px}
.empty,.err{color:var(--sub);text-align:center;padding:40px 10px}.err{color:#ff8a80}
@media(min-width:760px){.c{grid-template-columns:340px 1fr}.v iframe{max-height:none}}
</style></head><body>
<header><h1>確認ページ <span>（Ryuさん専用）</span></h1>
<nav>${tab('todo', 'まだ確認していない')}${tab('done', '確認済み')}${tab('all', 'すべて')}<a href="/add" style="border-color:#E8453C;color:#ff8a80">＋ 動画を追加</a></nav></header>
<main>${error ? `<p class="err">${esc(error)}</p>` : cards || '<p class="empty">ここに表示する物件はありません。</p>'}</main>
</body></html>`;
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' } });
}
