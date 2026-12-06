// CHINTAIの一覧ページで使う。CT(最小㎡,最大㎡) → 「建物｜階｜家賃｜間取り 広さ｜部屋ID」の一覧と、最後のページ番号(maxpg)
// 一覧URL：https://www.chintai.net/list/area/tokyo/<区コード>/?sf=<最小㎡>&st=<最大㎡>&cn=<築年数>  2ページ目以降は &p=2
//   sf/st は 10,15,20,25,30,35,40,45,50,55,60,70,80,90,100… のどれか。cn は 0(新築),1,2,3,5,7,10,15,20…
// 部屋ページ：https://www.chintai.net/detail/bk/<部屋ID>
window.CT=(aMin,aMax)=>{const n=s=>(s||'').replace(/\s+/g,' ').trim();const M={};for(const a of document.querySelectorAll('a[href*="/detail/bk/"]')){let r=a;while(r&&!/(㎡|m²)/.test(r.innerText||''))r=r.parentElement;if(!r)continue;const t=n(r.innerText);if(t.length>400)continue;const m=t.match(/([\d.]+) ?(㎡|m²)/);const ar=+m[1];if(ar<aMin||ar>aMax)continue;let c=r;while(c&&!(/築/.test(c.innerText||'')&&/徒歩/.test(c.innerText||'')))c=c.parentElement;const ct=c?n(c.innerText):'';const k=a.href.split('?')[0];M[k]=ct.slice(0,45)+'|'+((t.match(/(\d+)階/)||[])[0]||'')+'|'+((t.match(/[\d.]+ ?万円/)||[])[0]||'')+'|'+((t.match(/(\d?[SLDKR]+|ワンルーム) [\d.]+ ?(㎡|m²)/)||[])[0]||ar)+'|'+k.split('/bk/')[1]}const pg=[...document.querySelectorAll('a')].map(a=>+(a.href.match(/[?&]p=(\d+)|\/page\/(\d+)|[?&]page=(\d+)/)||[]).slice(1).find(Boolean)||0);return JSON.stringify({cnt:(document.body.innerText.match(/[\d,]+件/)||[])[0],maxpg:Math.max(0,...pg),hits:Object.values(M).slice(0,15)})};
localStorage.setItem('ccCT','window.CT='+CT.toString());
'ok'
