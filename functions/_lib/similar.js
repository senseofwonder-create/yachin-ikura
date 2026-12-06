import { esc } from './data.js';

const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (_) { return ''; } };
export const site = u => ({ 'suumo.jp': 'SUUMO', 'homes.co.jp': "LIFULL HOME'S", 'athome.co.jp': 'at home', 'chintai.net': 'CHINTAI' }[host(u)] || host(u));

// 似た物件のカード：何が似ているかを一緒に見せる
export const candidateCards = list => list.map(c => `
      <div class="sim-item">
        <p class="sim-name">${esc(c.name)}${c.building ? '<small>（建物の募集中の部屋）</small>' : ''}</p>
        ${c.notes.map(n => `<p class="sim-note">${esc(n.note)}</p>`).join('')}
        <a href="${esc(c.url)}" target="_blank" rel="noopener nofollow">${esc(site(c.url))}でこの物件を見る</a>
      </div>`).join('');

export const searchLink = url => url ? `<a class="search" href="${esc(url)}" target="_blank" rel="noopener nofollow"><span>同じような条件で探す</span><small>${esc(site(url))}で見る</small></a>` : '';
