import { loadProperties, esc, fmtMan } from '../_lib/data.js';
import { page, crumbs } from '../_lib/page.js';
import { site, candidateCards, searchLink, nearbyItems, nearbyTiles } from '../_lib/similar.js';

// 似た物件のページ：元の動画とは別に、検討できる物件だけをまとめる
//  1. 同じ建物で募集中のお部屋（掲載終了の可能性がある物件のとき）
//  2. 条件が近い別の物件（ClaudeとMuseが見つけたもの・SUUMOの条件検索）
//  3. 当サイトで紹介中の近いお部屋（いつでも中身があるように、サイトの中から選ぶ）
export async function onRequestGet({ params, request }) {
  let items;
  try { items = await loadProperties(); } catch (e) { return page('読み込みエラー', `<p class="empty">${esc(e.message)}</p>`, request, { status: 500 }); }
  const p = items.find(x => x.id === params.id && (x.similar || x.tier === 'building'));
  if (!p) return page('ページが見つかりません', '<p class="empty">このページは見つかりませんでした。<br><a href="/">トップへ戻る</a></p>', request, { status: 404 });

  const bldg = p.tier === 'building' && !p.similar;
  const title = bldg ? `${p.name}に近い物件` : '動画のお部屋に近い物件';
  const lead = bldg
    ? '動画のお部屋は、募集が終わっている可能性があります。同じ建物でいま募集中のお部屋や、条件が近い物件をまとめました。'
    : '動画のお部屋の掲載は見つかっていません。間取りや雰囲気が近い物件をまとめました。';
  const bc = crumbs([{ name: 'ホーム', path: '/' }, { name: '近い物件' }], new URL(request.url).origin);

  const roomRows = rooms => `<div class="room-list">${rooms.map(x => `<${x.url ? `a href="${esc(x.url)}" target="_blank" rel="noopener nofollow"` : 'div'} class="room-row"><span>${esc(x.floor)}</span><span>${esc(x.plan)}</span><span>${x.area != null ? esc(String(x.area)) + '㎡' : ''}</span><b>${fmtMan(x.rent)}</b>${x.url ? '<i>›</i>' : ''}</${x.url ? 'a' : 'div'}>`).join('')}</div>`;
  const sameBuilding = bldg ? `
  <section><h2>同じ建物で募集中のお部屋${p.bldgCheckedAt ? `<small>${esc(p.bldgCheckedAt)}時点</small>` : ''}</h2>
    ${p.bldgRooms.length
      ? roomRows(p.bldgRooms)
      : `<p class="sec-note">いま募集中のお部屋は、${esc(site(p.bldgPage) || 'ポータルサイト')}の建物ページでまとめて見られます。</p>`}
    ${p.bldgPage ? `<a class="btn-line" href="${esc(p.bldgPage)}" target="_blank" rel="noopener nofollow">${esc(site(p.bldgPage))}で${esc(p.name)}の募集を見る ›</a>` : ''}
  </section>` : '';
  const others = p.candidates.length || p.similarSearch ? `
  <section><h2>条件が近い別の物件</h2>
    <div class="sim-list">${candidateCards(p.candidates)}${searchLink(p.similarSearch)}</div>
  </section>` : '';
  const near = nearbyItems(items, p);
  const nearSec = near.list.length ? `
  <section><h2>当サイトで紹介中の近いお部屋</h2>
    <p class="sec-note">${near.area ? `${esc(near.area)}周辺や、` : ''}間取り・家賃が近い部屋ツアーです。</p>
    ${nearbyTiles(near.list)}
  </section>` : '';

  const body = `
  ${bc.html}
  <h1 class="b-title">${esc(title)}</h1>
  <p class="b-lead">${lead}</p>
  ${sameBuilding}
  ${others}
  ${nearSec}
  <p class="note disclaimer">※当サイトが独自に選んだ物件です。募集状況や家賃は変わることがあります。お問い合わせ前に各サイトでご確認ください。</p>`;
  return page(`${title}｜家賃いくら？`, body, request, { description: `${title}。同じ建物の募集中のお部屋や、間取り・家賃が近い物件を紹介します。`, jsonLd: [bc.ld], noindex: !p.candidates.length && !p.bldgRooms.length });
}
