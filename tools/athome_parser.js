// at homeの一覧ページで使う。AT(間取り,最小㎡,最大㎡,階の正規表現) → 条件に合う部屋の一覧
// 内蔵ブラウザの javascript_tool で、このファイルの中身をそのまま実行する（表示中のページを読むだけで、新しくデータは取りに行かない）。
// 実行後、同じサイトの別ページでは localStorage から読み直せる： eval(localStorage.getItem('ccAT'))
window.AT=(md,aMin,aMax,fl)=>{const n=s=>(s||'').replace(/\s+/g,' ').trim();const out=[];for(const c of document.querySelectorAll('.property-card')){const ct=n(c.innerText);const name=ct.split(' ')[0];const age=(ct.match(/(\d{4}年\d+月)/)||[])[1]||'';const st=(ct.match(/「([^」]+)」駅 徒歩\d+分/)||[])[0]||'';for(const a of c.querySelectorAll('a[href*="/chintai/1"]')){const row=a.closest('tr,li,.room-info-section,div');const t=n(row?row.innerText:'');const m=t.match(/(ワンルーム|\d[SLDK]+) ([\d.]+)m²/);if(!m)continue;if(md&&m[1]!==md)continue;const ar=+m[2];if(ar<aMin||ar>aMax)continue;const f=(t.match(/^(\S+)/)||[])[1];if(fl&&!new RegExp(fl).test(f))continue;out.push([name,age,f,(t.match(/[\d.]+万円/)||[])[0],m[1],ar,st,a.href.split('?')[0].split('/chintai/')[1]].join('|'));}}const u=[...new Set(out)];return JSON.stringify({cnt:(document.body.innerText.match(/[\d,]+件/)||[])[0],hits:u})};
localStorage.setItem('ccAT', AT.toString().replace(/^/, 'window.AT='));
'ok'
