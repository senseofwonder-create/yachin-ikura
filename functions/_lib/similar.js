import { esc, fmtMan, stationText } from './data.js';

const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (_) { return ''; } };
export const site = u => ({ 'suumo.jp': 'SUUMO', 'homes.co.jp': "LIFULL HOME'S", 'athome.co.jp': 'at home', 'chintai.net': 'CHINTAI', 'realestate.yahoo.co.jp': 'Yahoo!不動産', 'house.goo.ne.jp': 'goo住宅・不動産', 'eheya.net': 'いい部屋ネット', 'apamanshop.com': 'アパマンショップ', 'able.co.jp': 'エイブル', 'minimini.jp': 'ミニミニ' }[host(u)] || host(u) || '掲載サイト');

// 似た物件のカード：何が似ているかを一緒に見せる
export const candidateCards = list => list.map(c => `
      <div class="sim-item">
        <p class="sim-name">${esc(c.name)}</p>
        ${c.notes.map(n => `<p class="sim-note">${esc(n.note)}</p>`).join('')}
        <a href="${esc(c.url)}" target="_blank" rel="noopener nofollow">${esc(site(c.url))}でこの物件を見る</a>
      </div>`).join('');

export const searchLink = url => url ? `<a class="search" href="${esc(url)}" target="_blank" rel="noopener nofollow"><span>同じような条件で探す</span><small>${esc(site(url))}で見る</small></a>` : '';

// 当サイトで紹介中の、近い部屋（区・駅・間取り・家賃が近い順）。中身がいつでもあるように、サイトの中から選ぶ
const ward = a => (String(a || '').replace(/^(東京都|神奈川県|千葉県|埼玉県)/, '').match(/^(.+?[区市])/) || [])[1] || '';
export function nearbyItems(items, p, n = 6) {
  const ref = p.rent ?? (p.bldgRange && p.bldgRange.min) ?? null;
  const w = ward(p.address);
  const scored = items
    .filter(x => x.id !== p.id && !x.similar && x.tier === 'room' && x.rent != null)
    .map(x => {
      let s = 0;
      if (p.station && x.station === p.station) s += 4;
      if (w && ward(x.address) === w) s += 3;
      if (p.plan && x.plan === p.plan) s += 2;
      const gap = ref ? Math.abs(x.rent - ref) / ref : 1;
      if (gap <= 0.25) s += 2; else if (gap <= 0.5) s += 1;
      return { x, s, gap };
    })
    .sort((a, b) => b.s - a.s || a.gap - b.gap);
  return { list: scored.slice(0, n).map(v => v.x), area: w };
}
export const nearbyTiles = list => `<div class="near-grid">${list.map(x => `
    <a class="near" href="/bukken/${esc(x.id)}"><span class="near-media"><span class="tile-ph">${esc(x.name)}</span><img src="/api/cover?id=${esc(x.videoId)}" alt="" loading="lazy" decoding="async" onerror="this.remove()"></span>
      <span class="near-info"><b>${fmtMan(x.rent)}</b><span>${esc([x.plan, stationText(x)].filter(Boolean).join(' · '))}</span><small>${esc(x.name)}</small></span></a>`).join('')}</div>`;
