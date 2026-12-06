// Yahoo!不動産の一覧ページで使う。TX(最小㎡,最大㎡) → 「建物｜所在地｜築年｜階｜間取り｜広さ」の一覧
// 一覧URL：https://realestate.yahoo.co.jp/rent/search/03/13/<区コード>/?ma_from=<最小㎡>&ma_to=<最大㎡>&age=<築年数>  2ページ目以降は &page=2
//   ma_from/ma_to は整数なら1㎡刻みで指定できる（小数は400エラー）。age は 1(新築),2,5,10,15,20,25,30。
//   1ページ30棟。「さらに物件を見る」で隠れた部屋は読めないので、広さを1㎡幅に絞ると取りこぼしが減る。
window.TX=(aMin,aMax)=>{const L=(document.querySelector('main')||document.body).innerText.split('\n').map(s=>s.trim()).filter(Boolean);const out=[];let b='',ad='',age='',fl='';for(let i=0;i<L.length;i++){const s=L[i];if(/^(アパート|マンション|一戸建て|テラスハウス)$/.test(s)&&i>0){b=L[i-1];}if(/^東京都/.test(s))ad=s;if(/^築.*階建/.test(s))age=s.split('/')[0];if(/^\d+階$/.test(s))fl=s;const m=s.match(/^([\d.]+) ?(m2|m²|㎡)$/);if(m){const ar=+m[1];if(ar>=aMin&&ar<=aMax)out.push([b.slice(0,22),ad.slice(3,16),age,fl,L[i-1],ar].join('|'));}}const more=L.filter(s=>/さらに物件を見る/.test(s)).length;return JSON.stringify({total:(L.join(' ').match(/(\d[\d,]*) 件/)||[])[1],more,hits:[...new Set(out)].slice(0,20)})};
localStorage.setItem('ccTX','window.TX='+TX.toString());
'ok'
