import { loadProperties, costBreakdown, esc, fmtMan, fmtYen, stationText } from '../_lib/data.js';
import { page, crumbs, ekiPath } from '../_lib/page.js';
import { site, candidateCards } from '../_lib/similar.js';

// 物件ごとのページ（検索から来る人向け）
export async function onRequestGet({ params, request }) {
  let items;
  try { items = await loadProperties(); } catch (e) { return page('読み込みエラー', `<p class="empty">${esc(e.message)}</p>`, request, { status: 500 }); }
  const p = items.find(x => x.id === params.id);
  if (!p) return page('ページが見つかりません', '<p class="empty">この物件は掲載を終了したか、URLが間違っています。<br><a href="/">トップへ戻る</a>・<a href="/eki/">駅から探す</a></p>', request, { status: 404 });

  if (p.similar) return similarPage(p, items, request);
  const cost = costBreakdown(p);
  const related = items.filter(x => x.id !== p.id && !x.similar && x.station && x.station === p.station).slice(0, 6);
  const rows = [
    ['家賃', fmtYen(p.rent)], ['管理費・共益費', p.fee != null ? fmtYen(p.fee) : '—'],
    ['敷金 / 礼金', `${p.deposit ?? '—'}ヶ月 / ${p.keyMoney ?? '—'}ヶ月`], ['間取り', p.plan || '—'],
    ['専有面積', p.area != null ? `${p.area}㎡` : '—'], ['築年数', p.age != null ? (p.age === 0 ? '新築' : `築${p.age}年`) : '—'],
    ['最寄駅', stationText(p) || '—'], ['所在地', p.address || '—'],
    ['確認日', p.checkedAt || '—'], ['出典', p.sourceUrl ? `<a href="${esc(p.sourceUrl)}" target="_blank" rel="noopener nofollow">${esc(site(p.sourceUrl))}で確認する${p.ended ? '（建物のページ）' : ''}</a>` : '—'],
  ];
  const desc = p.rent == null ? `${p.name}（${p.plan}${p.station ? `・${p.station}駅` : ''}）。TikTokの部屋ツアー動画と、同じ建物で募集中の部屋へのリンクを紹介します。` : `${p.name}の家賃は${fmtMan(p.rent)}（${p.plan}${p.station ? `・${p.station}駅` : ''}）。初期費用の目安は約${fmtMan(cost?.total)}。TikTokの部屋ツアー動画と一緒に紹介します。`;

  const origin = new URL(request.url).origin;
  const bc = crumbs([{ name: 'ホーム', path: '/' }, ...(p.station ? [{ name: `${p.station}駅`, path: ekiPath(p.station) }] : []), { name: p.name }], origin);
  const body = `
  ${bc.html}
  <h1 class="b-title">${esc(p.name)}${p.tier === 'building' ? 'の家賃（募集中の部屋）' : 'の家賃・初期費用'}</h1>
  <p class="b-sub">${esc([stationText(p), p.plan, p.area != null ? `${p.area}㎡` : ''].filter(Boolean).join(' · '))}</p>

  <section class="b-info"><h2>物件情報</h2>
    <div class="info-grid">${rows.map(([k, v]) => `<div><span>${k}</span><b>${k === '出典' ? v : esc(v)}</b></div>`).join('')}</div>
  </section>

  <section class="b-card">
    <div class="b-chiprow"><span><span class="tier ${p.tier === 'building' ? 'bldg' : 'room'}">${p.tier === 'building' ? '掲載終了の可能性' : '同じ部屋の掲載'}</span></span><span>${esc((p.tier === 'building' && p.bldgCheckedAt) || p.checkedAt)}時点</span></div>
    ${p.tier === 'building' ? `<p class="note">動画と同じ建物の掲載です。動画のお部屋そのものは、募集が終わっている場合があります。${p.bldgRange ? '下は、同じ建物で今募集中の部屋の家賃です。' : p.rent != null ? '家賃は募集していたときの目安です。' : ''}</p>` : ''}
    ${p.tier === 'building' && p.bldgRange ? `<p class="b-rangelabel">この建物の家賃（募集中${p.bldgRange.count}室）</p>
    <div class="b-rent"><strong>${p.bldgRange.min === p.bldgRange.max ? fmtMan(p.bldgRange.min) : `${fmtMan(p.bldgRange.min).replace('万円', '')}〜${fmtMan(p.bldgRange.max)}`}</strong></div>
    ${p.bldgNote ? `<p class="b-bnote">${esc(p.bldgNote)}</p>` : ''}
    <div class="room-list">${p.bldgRooms.map(x => `<${x.url ? `a href="${esc(x.url)}" target="_blank" rel="noopener nofollow"` : 'div'} class="room-row"><span>${esc(x.floor)}</span><span>${esc(x.plan)}</span><span>${x.area != null ? esc(String(x.area)) + '㎡' : ''}</span><b>${fmtMan(x.rent)}</b>${x.url ? '<i>›</i>' : ''}</${x.url ? 'a' : 'div'}>`).join('')}</div>`
    : p.tier === 'building' && p.bldgNote ? `<p class="b-bnote">${esc(p.bldgNote)}</p>` : ''}
    ${p.tier === 'building' && p.bldgRange ? '' : p.rent != null ? `<div class="b-rent"><strong>${fmtMan(p.rent)}</strong><span>管理費 ${p.fee != null ? fmtYen(p.fee) : '—'}</span></div>
    ${cost ? `<a class="b-cost" href="#cost">初期費用の目安 <strong>約${fmtMan(cost.total)}</strong><span class="b-cost-go">内訳を見る ›</span></a>` : ''}` : '<div class="b-rent"><strong style="font-size:20px">家賃は建物のページで確認</strong></div>'}
    ${p.tier === 'building' ? `<a class="b-bldg b-sim" href="/niteru/${encodeURIComponent(p.id)}">似た物件を見る</a>` : ''}
    ${p.ended && p.bldgPage ? `<a class="b-bldg" href="${esc(p.bldgPage)}" target="_blank" rel="noopener nofollow">この建物の募集中の部屋を見る</a>`
      : p.buildingUrl ? `<a class="b-bldg b-other" href="${esc(p.buildingUrl)}" target="_blank" rel="noopener nofollow">この建物の他の部屋を見る（賃貸）</a>` : ''}
    <div class="b-actions">
      <button class="btn-ghost b-like" id="likeBtn" type="button" data-id="${esc(p.id)}" aria-pressed="false"><svg width="20" height="20" viewBox="0 0 24 24" stroke-width="1.8" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-9.2-9.3C1.7 8 3.9 4.5 7.3 4.5c2 0 3.4 1.1 4.7 2.7 1.3-1.6 2.7-2.7 4.7-2.7 3.4 0 5.6 3.5 4.5 6.7-1.7 4.7-9.2 9.3-9.2 9.3z"/></svg><span>いいね</span></button>
      <button class="btn-ghost" id="shareBtn" type="button">シェア</button>
    </div>
  </section>

  <section class="b-video">
    <div class="b-videohead"><span>TikTokの投稿 · ${esc(p.creator)}</span><a href="${esc(p.tiktokUrl)}" target="_blank" rel="noopener">元の投稿を見る</a></div>
    <div class="player-box" id="playerBox">
      <img class="cover" src="/api/cover?id=${esc(p.videoId)}" alt="" decoding="async" onerror="this.remove()">
      <iframe class="pf" src="https://www.tiktok.com/player/v1/${esc(p.videoId)}?autoplay=1&amp;muted=1&amp;loop=1&amp;rel=0&amp;description=0&amp;music_info=0" title="TikTokの動画：${esc(p.name)}" allow="fullscreen; autoplay"></iframe>
    </div>
    <script>(function(){var b=document.getElementById('playerBox');if(!b)return;var f=b.querySelector('iframe'),ok=false,n=0;
function show(){f.classList.add('show');}
window.addEventListener('message',function(e){if(e.source!==f.contentWindow)return;var d=e.data;if(typeof d==='string'){try{d=JSON.parse(d)}catch(_){return}}if(!d)return;
if(d.type==='onPlayerReady'){ok=true;setTimeout(show,700);}if(d.type==='onStateChange'&&d.value===1)show();});
(function retry(){setTimeout(function(){if(ok||n>=3)return;n++;f.src=f.src.replace(/&_=\d+/,'')+'&_='+Date.now();retry();},3500+n*2000);})();})();</script>
  </section>


  ${cost ? `<section id="cost"><h2>初期費用の概算 <small>あくまで目安です</small></h2>
    <div class="cost-box">${cost.items.map(i => `<div class="cost-row"><div><span>${i.label}</span><small>${esc(i.note)}</small></div><b>${fmtYen(i.value)}</b></div>`).join('')}
      <div class="cost-total"><span>合計の目安</span><b>約${fmtMan(cost.total)}</b></div></div>
    <p class="note">日割り家賃は入居日で変わるので含めていません。保証会社や不動産会社によって金額は変わります。正確な金額は申し込み前に確認してください。</p>
  </section>` : ''}

  ${p.candidates && p.candidates.length ? `<section><h2>この部屋に似た物件</h2><p class="note">調べる中で見つかった、動画の部屋とよく似た物件です（動画の部屋とは別の物件です）。</p><div class="sim-list">${candidateCards(p.candidates)}</div></section>` : ''}

  ${p.memo ? `<section><h2>ひとことメモ</h2><p class="memo">${esc(p.memo)}</p></section>` : ''}

  ${related.length ? `<section><h2>${esc(p.station)}駅のほかの物件</h2><p class="note" style="margin:-4px 0 10px"><a href="${esc(ekiPath(p.station))}">${esc(p.station)}駅の家賃まとめを見る</a></p><div class="rel-grid">${related.map(x => `
    <a class="tile" href="/bukken/${esc(x.id)}"><span class="t-plan">${esc(x.plan)}</span><span class="t-rent">${fmtMan(x.rent)}</span><span class="t-st">${esc(x.name)}</span></a>`).join('')}</div></section>` : ''}

  <p class="note disclaimer">※家賃などは当サイトが独自に確認した情報です（${esc(p.checkedAt)}時点）。投稿者・TikTokとは関係ありません。募集状況は変わることがあります。</p>

  <script>
    (function () {
      var box = document.getElementById('playerBox'), frame = box.querySelector('iframe'), retry = 0;
      function send(type) { frame && frame.contentWindow && frame.contentWindow.postMessage({ 'x-tiktok-player': true, type: type, value: null }, '*'); }
      function play() { send('mute'); send('play'); }   // 自動再生は音なしのときだけ許される
      // iPhoneはページに1回触れるまで自動再生させてくれないことがあるので、最初に触れたときに再生する
      ['touchend', 'click', 'keydown'].forEach(function (ev) { window.addEventListener(ev, play, { once: true, passive: true }); });
      window.addEventListener('message', function (e) {
        if (!frame || e.source !== frame.contentWindow) return;
        var d = e.data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch (_) { return; } }
        if (d && d.type === 'onPlayerReady') play();
        if (d && d.type === 'onPlayerError' && d.value && d.value.errorCode === 3002 && retry++ < 3) setTimeout(play, 300);
        if (d && d.type === 'onPlayerError' && d.value && d.value.errorCode === 1001) {
          box.innerHTML = '<p class="gone">この動画は見られなくなりました</p>';
        }
      });
      var KEY = 'yi_likes', btn = document.getElementById('likeBtn'), id = btn.dataset.id;
      function get() { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (_) { return []; } }
      function paint() { var on = get().indexOf(id) >= 0; btn.querySelector('span').textContent = on ? 'いいね済み' : 'いいね'; btn.classList.toggle('on', on); btn.setAttribute('aria-pressed', on); }
      btn.addEventListener('click', function () {
        var l = get(), i = l.indexOf(id); if (i >= 0) l.splice(i, 1); else l.push(id);
        try { localStorage.setItem(KEY, JSON.stringify(l)); } catch (_) {}
        paint();
      });
      paint();
      document.getElementById('shareBtn').addEventListener('click', function () {
        var data = { title: document.title, text: ${JSON.stringify(`${p.name}、家賃いくらだと思う？`).replace(/</g, '\\u003c')}, url: location.href };
        if (navigator.share) navigator.share(data).catch(function () {});
        else if (navigator.clipboard) navigator.clipboard.writeText(location.href).then(function () { alert('URLをコピーしました'); });
      });
    })();
  </script>`;

  return page(`${p.name}の家賃・初期費用｜家賃いくら？`, body, request, { description: desc, jsonLd: [bc.ld] });
}

// 部屋は特定できなかった動画：似ている物件と、同じ条件の検索へ案内する
function similarPage(p, items, request) {
  const bc = crumbs([{ name: 'ホーム', path: '/' }, { name: '似た物件' }], new URL(request.url).origin);
  const body = `
  ${bc.html}
  <h1 class="b-title">${esc(p.name)}</h1>
  <section class="b-card">
    <div class="b-chiprow"><span><span class="tier sim">似ている物件</span></span></div>
    <p class="note">この動画のお部屋の掲載は、まだ見つかっていません。下は、動画のお部屋と雰囲気の似ている物件です（動画と同じお部屋ではありません）。</p>
    <div class="sim-list">
      ${candidateCards(p.candidates)}
      ${p.similarSearch ? `<a class="search" href="${esc(p.similarSearch)}" target="_blank" rel="noopener nofollow"><span>同じような条件で探す</span><small>${esc(site(p.similarSearch))}で見る</small></a>` : ''}
    </div>
  </section>
  <section class="b-video">
    <div class="b-videohead"><span>TikTokの投稿 · ${esc(p.creator)}</span><a href="${esc(p.tiktokUrl)}" target="_blank" rel="noopener">元の投稿を見る</a></div>
    <div class="player-box" id="playerBox">
      <img class="cover" src="/api/cover?id=${esc(p.videoId)}" alt="" decoding="async" onerror="this.remove()">
      <iframe class="pf" src="https://www.tiktok.com/player/v1/${esc(p.videoId)}?autoplay=1&amp;muted=1&amp;loop=1&amp;rel=0&amp;description=0&amp;music_info=0" title="TikTokの動画" allow="fullscreen; autoplay; encrypted-media; picture-in-picture" loading="eager"></iframe>
    </div>
    <script>(function(){var b=document.getElementById('playerBox');if(!b)return;var f=b.querySelector('iframe'),ok=false,n=0;
function show(){f.classList.add('show');}
window.addEventListener('message',function(e){if(e.source!==f.contentWindow)return;var d=e.data;if(typeof d==='string'){try{d=JSON.parse(d)}catch(_){return}}if(!d)return;
if(d.type==='onPlayerReady'){ok=true;setTimeout(show,700);}if(d.type==='onStateChange'&&d.value===1)show();});
(function retry(){setTimeout(function(){if(ok||n>=3)return;n++;f.src=f.src.replace(/&_=\d+/,'')+'&_='+Date.now();retry();},3500+n*2000);})();})();</script>
  </section>
  <p class="note disclaimer">※似た物件は当サイトが独自に選んだものです。投稿者・TikTokとは関係ありません。募集状況は変わることがあります。</p>`;
  const names = p.candidates.map(c => c.name).join('、');
  return page(`${p.name}｜TikTok部屋ツアーと似た物件｜家賃いくら？`, body, request, { description: `TikTokの部屋ツアー動画と、よく似た物件（${names}）を、何が似ているかと一緒に紹介します。`, jsonLd: [bc.ld] });
}
