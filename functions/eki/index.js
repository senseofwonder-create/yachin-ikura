import { loadProperties, esc, fmtMan } from '../_lib/data.js';
import { page, crumbs, ekiPath, groupByStation, ekiItems } from '../_lib/page.js';

// 駅の一覧ページ
export async function onRequestGet({ request }) {
  let items;
  try { items = await loadProperties(); } catch (e) { return page('読み込みエラー', `<p class="empty">${esc(e.message)}</p>`, request, { status: 500 }); }
  const groups = [...groupByStation(ekiItems(items)).entries()]
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], 'ja'));
  const bc = crumbs([{ name: 'ホーム', path: '/' }, { name: '駅から探す' }], new URL(request.url).origin);

  const body = `
  ${bc.html}
  <h1 class="b-title">駅から探す</h1>
  <p class="b-sub">TikTokの部屋ツアーに出てきた物件を、最寄駅ごとにまとめています</p>
  ${groups.length ? `<div class="eki-list">${groups.map(([s, l]) => {
    const rents = l.map(p => p.rent).filter(n => n != null);
    const range = rents.length ? (Math.min(...rents) === Math.max(...rents) ? fmtMan(rents[0]) : `${fmtMan(Math.min(...rents))}〜${fmtMan(Math.max(...rents))}`) : '';
    return `
    <a class="eki-row" href="${esc(ekiPath(s))}">
      <span class="eki-name">${esc(s)}駅</span>
      <span class="eki-rent">${l.length}件</span>
      <span class="eki-meta">${range ? `家賃 ${range}` : ''}</span>
    </a>`;
  }).join('')}</div>` : '<p class="empty">まだ物件がありません。</p>'}
  <p class="note disclaimer">※家賃などは当サイトが独自に確認した情報です。募集状況は変わることがあります。</p>`;

  return page('駅から探す｜TikTokの部屋ツアーの家賃まとめ｜家賃いくら？', body, request, {
    description: 'TikTokの部屋ツアー動画に出てきた物件の家賃を、最寄駅ごとにまとめています。駅ごとの家賃の幅と、物件ごとの初期費用の目安がわかります。',
    jsonLd: [bc.ld],
  });
}
