import { loadProperties, esc, fmtMan } from '../_lib/data.js';
import { page, crumbs } from '../_lib/page.js';
import { site, candidateCards, searchLink } from '../_lib/similar.js';

// 似た物件のページ：元の動画とは別に、検討できる物件だけをまとめる
// ・掲載終了の可能性がある物件：同じ建物で募集中の部屋 → 条件の近い別の物件
// ・似ている物件：条件の近い別の物件
export async function onRequestGet({ params, request }) {
  let items;
  try { items = await loadProperties(); } catch (e) { return page('読み込みエラー', `<p class="empty">${esc(e.message)}</p>`, request, { status: 500 }); }
  const p = items.find(x => x.id === params.id && (x.similar || x.tier === 'building'));
  if (!p) return page('ページが見つかりません', '<p class="empty">このページは見つかりませんでした。<br><a href="/">トップへ戻る</a></p>', request, { status: 404 });

  const base = p.similar ? '' : p.name;
  const title = base ? `${base}と似た物件` : '似た物件';
  const bc = crumbs([{ name: 'ホーム', path: '/' }, { name: '似た物件' }], new URL(request.url).origin);
  const sameBuilding = p.tier === 'building' && !p.similar ? `
  <section><h2>${esc(p.name)}で募集中の部屋${p.bldgCheckedAt ? `<small>${esc(p.bldgCheckedAt)}時点</small>` : ''}</h2>
    ${p.bldgRooms.length ? `<div class="room-list">${p.bldgRooms.map(x => `<${x.url ? `a href="${esc(x.url)}" target="_blank" rel="noopener nofollow"` : 'div'} class="room-row"><span>${esc(x.floor)}</span><span>${esc(x.plan)}</span><span>${x.area != null ? esc(String(x.area)) + '㎡' : ''}</span><b>${fmtMan(x.rent)}</b>${x.url ? '<i>›</i>' : ''}</${x.url ? 'a' : 'div'}>`).join('')}</div>` : ''}
    ${p.bldgPage ? `<a class="b-bldg" href="${esc(p.bldgPage)}" target="_blank" rel="noopener nofollow">この建物の募集中の部屋を${esc(site(p.bldgPage))}で見る</a>` : ''}
  </section>` : '';
  const others = p.candidates.length || p.similarSearch ? `
  <section><h2>条件の近い別の物件</h2>
    <div class="sim-list">${candidateCards(p.candidates)}${searchLink(p.similarSearch)}</div>
  </section>` : (!sameBuilding ? '<p class="empty">いまご紹介できる物件はありません。</p>' : '');

  const body = `
  ${bc.html}
  <h1 class="b-title">${esc(title)}</h1>
  <p class="b-lead">お目当てのお部屋の募集が終わっていたときに、あわせて検討できる物件をまとめました。</p>
  ${sameBuilding}
  ${others}
  <p class="note disclaimer">※当サイトが独自に選んだ物件です。募集状況や家賃は変わることがあります。お問い合わせ前に各サイトでご確認ください。</p>`;
  return page(`${title}｜家賃いくら？`, body, request, { description: `${title}。募集中の部屋や、間取り・広さ・雰囲気の近い物件を、似ている点と一緒に紹介します。`, jsonLd: [bc.ld], noindex: !p.candidates.length && !p.bldgRooms.length });
}
