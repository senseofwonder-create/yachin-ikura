import { loadProperties, esc, fmtMan } from '../_lib/data.js';
import { page, crumbs, ekiPath, groupByStation, ekiItems, EKI_MIN_ITEMS } from '../_lib/page.js';

// 駅ごとの家賃まとめページ（「◯◯駅 家賃」で検索した人向け）
export async function onRequestGet({ params, request }) {
  let station = String(params.name || '');
  try { station = decodeURIComponent(station); } catch (_) { /* そのまま使う */ }
  station = station.replace(/駅$/, '');

  let items;
  try { items = await loadProperties(); } catch (e) { return page('読み込みエラー', `<p class="empty">${esc(e.message)}</p>`, request, { status: 500 }); }
  const groups = groupByStation(ekiItems(items));
  const list = groups.get(station);
  if (!list || !list.length) {
    return page('ページが見つかりません', '<p class="empty">この駅の物件はまだありません。<br><a href="/eki/">駅の一覧へ</a></p>', request, { status: 404 });
  }

  const origin = new URL(request.url).origin;
  const bc = crumbs([{ name: 'ホーム', path: '/' }, { name: '駅から探す', path: '/eki/' }, { name: `${station}駅` }], origin);
  const rents = list.map(p => p.rent).filter(n => n != null);
  const min = rents.length ? Math.min(...rents) : null;
  const max = rents.length ? Math.max(...rents) : null;
  const rentRange = min == null ? '' : min === max ? fmtMan(min) : `${fmtMan(min)}〜${fmtMan(max)}`;
  const endedCount = list.filter(p => p.ended).length;

  // 間取りごとの家賃（件数が2件以上なら平均、1件ならその家賃）
  const byPlan = new Map();
  list.forEach(p => {
    if (p.rent == null || !p.plan) return;
    if (!byPlan.has(p.plan)) byPlan.set(p.plan, []);
    byPlan.get(p.plan).push(p.rent);
  });
  // 1R → 1K → 1DK → 1LDK → 1SLDK → 2K …の順
  const planOrder = s => { const m = String(s).match(/^(\d+)(.*)$/) || [0, 0, s]; const kind = ['R', 'K', 'DK', 'LDK', 'SK', 'SDK', 'SLDK'].indexOf(String(m[2]).replace(/[+＋].*$/, '')); return (+m[1] || 0) * 10 + (kind < 0 ? 9 : kind); };
  const planRows = [...byPlan.entries()].sort((a, b) => planOrder(a[0]) - planOrder(b[0])).map(([plan, rs]) => {
    const avg = Math.round(rs.reduce((s, n) => s + n, 0) / rs.length);
    return `<div class="cost-row"><div><span>${esc(plan)}</span><small>${rs.length}件${rs.length > 1 ? 'の平均' : ''}</small></div><b>${fmtMan(avg)}</b></div>`;
  }).join('');

  // 一覧は家賃の安い順（家賃がわからない物件は最後）
  const sorted = [...list].sort((a, b) => (a.rent ?? Infinity) - (b.rent ?? Infinity));
  const others = [...groups.entries()].filter(([s]) => s !== station).sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], 'ja'));

  const intro = `${station}駅の近くで、TikTokの部屋ツアー動画に出てきた物件を${list.length}件まとめています。`
    + (rentRange ? `家賃は${rentRange}（当サイト調べ）です。` : '')
    + (endedCount ? `そのうち${endedCount}件は、動画の部屋の募集が終わっている可能性があります。その場合は、同じ建物で募集中の部屋や、似た部屋も物件ページで紹介しています。` : '');

  const body = `
  ${bc.html}
  <h1 class="b-title">${esc(station)}駅の家賃まとめ</h1>
  <p class="b-sub">TikTokの部屋ツアーに出てきた物件 ${list.length}件</p>

  <section class="b-card"><p class="memo" style="background:none;border:0;padding:0">${esc(intro)}</p></section>

  ${planRows ? `<section><h2>間取りごとの家賃 <small>当サイト調べ</small></h2>
    <div class="cost-box">${planRows}</div>
    <p class="note">動画に出てきた部屋の家賃です。募集が終わっている部屋は、募集していたときの家賃です。</p>
  </section>` : ''}

  <section><h2>${esc(station)}駅の物件</h2>
    <div class="eki-list">${sorted.map(p => `
      <a class="eki-row" href="/bukken/${esc(p.id)}">
        <span class="eki-name">${esc(p.name)}</span>
        <span class="eki-rent">${p.rent == null ? '建物ページで確認' : fmtMan(p.rent)}${p.ended && p.rent != null ? '<small>（募集時）</small>' : ''}</span>
        <span class="eki-meta">${esc([p.plan, p.area != null ? `${p.area}㎡` : '', p.walk != null ? `徒歩${p.walk}分` : '', p.age != null ? (p.age === 0 ? '新築' : `築${p.age}年`) : ''].filter(Boolean).join(' · '))}${p.ended ? ' <span class="chip ended">募集終了の可能性</span>' : ''}</span>
      </a>`).join('')}
    </div>
  </section>

  ${others.length ? `<section><h2>ほかの駅から探す</h2><div class="eki-chips">${others.map(([s, l]) => `<a href="${esc(ekiPath(s))}">${esc(s)}駅<small>${l.length}</small></a>`).join('')}</div></section>` : ''}

  <p class="note disclaimer">※家賃などは当サイトが独自に確認した情報です。投稿者・TikTokとは関係ありません。募集状況は変わることがあります。お申し込みの前に、必ず不動産会社に最新の情報を確認してください。</p>`;

  const desc = `${station}駅の近くでTikTokの部屋ツアーに出てきた物件${list.length}件の家賃まとめ。${rentRange ? `家賃は${rentRange}。` : ''}間取りごとの家賃と、初期費用の目安を紹介します。`;
  const ld = {
    '@context': 'https://schema.org', '@type': 'ItemList', name: `${station}駅の家賃まとめ`,
    itemListElement: sorted.map((p, i) => ({ '@type': 'ListItem', position: i + 1, url: `${origin}/bukken/${p.id}`, name: p.name })),
  };
  return page(`${station}駅の家賃まとめ｜TikTokの部屋ツアー${list.length}件｜家賃いくら？`, body, request, {
    description: desc, jsonLd: [bc.ld, ld], noindex: list.length < EKI_MIN_ITEMS,
  });
}
