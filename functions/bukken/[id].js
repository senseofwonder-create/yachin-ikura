import { loadProperties, costBreakdown, esc, fmtMan, fmtYen, stationText } from '../_lib/data.js';

// 物件ごとのページ（検索から来る人向け）
export async function onRequestGet({ params, request }) {
  let items;
  try { items = await loadProperties(); } catch (e) { return page('読み込みエラー', `<p class="empty">${esc(e.message)}</p>`, request, 500); }
  const p = items.find(x => x.id === params.id);
  if (!p) return page('ページが見つかりません', '<p class="empty">この物件は掲載を終了したか、URLが間違っています。<br><a href="/">トップへ戻る</a></p>', request, 404);

  if (p.similar) return similarPage(p, items, request);
  const cost = costBreakdown(p);
  const related = items.filter(x => x.id !== p.id && !x.similar && x.station && x.station === p.station).slice(0, 6);
  const rows = [
    ['家賃', fmtYen(p.rent)], ['管理費・共益費', p.fee != null ? fmtYen(p.fee) : '—'],
    ['敷金 / 礼金', `${p.deposit ?? '—'}ヶ月 / ${p.keyMoney ?? '—'}ヶ月`], ['間取り', p.plan || '—'],
    ['専有面積', p.area != null ? `${p.area}㎡` : '—'], ['築年数', p.age != null ? `築${p.age}年` : '—'],
    ['最寄駅', stationText(p) || '—'], ['所在地', p.address || '—'],
    ['確認日', p.checkedAt || '—'], ['出典', p.sourceUrl ? `<a href="${esc(p.sourceUrl)}" target="_blank" rel="noopener nofollow">${p.ended ? '建物のページ（この部屋は募集終了の可能性）' : '掲載サイト'}</a>` : '—'],
  ];
  const desc = p.rent == null ? `${p.name}（${p.plan}${p.station ? `・${p.station}駅` : ''}）。TikTokの部屋ツアー動画と、同じ建物で募集中の部屋へのリンクを紹介します。` : `${p.name}の家賃は${fmtMan(p.rent)}（${p.plan}${p.station ? `・${p.station}駅` : ''}）。初期費用の目安は約${fmtMan(cost?.total)}。TikTokの部屋ツアー動画と一緒に紹介します。`;

  const body = `
  <nav class="crumbs" aria-label="パンくずリスト"><a href="/">ホーム</a><span>›</span>${p.station ? `<span>${esc(p.station)}駅</span><span>›</span>` : ''}<span>${esc(p.name)}</span></nav>
  <h1 class="b-title">${esc(p.name)}の家賃・初期費用</h1>
  <p class="b-sub">${esc([stationText(p), p.plan, p.area != null ? `${p.area}㎡` : ''].filter(Boolean).join(' · '))}</p>

  <section class="b-card">
    <div class="b-chiprow"><span><span class="chip">当サイト調べ</span>${p.ended ? '<span class="chip ended">募集終了の可能性</span>' : ''}</span><span>${esc(p.checkedAt)}時点</span></div>
    ${p.ended ? `<p class="note">建物は特定できましたが、動画の部屋は募集が終わっている可能性があります。${p.rent != null ? '家賃は募集していたときの目安です。' : ''}同じ建物で今募集中の部屋は、下のボタンから見られます。</p>` : ''}
    ${p.rent != null ? `<div class="b-rent"><strong>${fmtMan(p.rent)}</strong><span>管理費 ${p.fee != null ? fmtYen(p.fee) : '—'}</span></div>
    <p class="b-cost">初期費用の目安 <strong>約${fmtMan(cost?.total)}</strong></p>` : '<div class="b-rent"><strong style="font-size:20px">家賃は建物のページで確認</strong></div>'}
    ${p.buildingUrl ? `<a class="b-bldg b-other" href="${esc(p.buildingUrl)}" target="_blank" rel="noopener nofollow">この建物の他の部屋を見る</a>` : ''}
    ${p.ended && p.sourceUrl ? `<a class="b-bldg" href="${esc(p.sourceUrl)}" target="_blank" rel="noopener nofollow">この建物の募集中の部屋を見る</a>` : ''}
    <div class="b-actions">
      <button class="btn-ghost" id="likeBtn" type="button" data-id="${esc(p.id)}">いいね</button>
      <button class="btn-ghost" id="shareBtn" type="button">シェア</button>
    </div>
  </section>

  <section class="b-video">
    <div class="b-videohead"><span>TikTokの投稿 · ${esc(p.creator)}</span><a href="${esc(p.tiktokUrl)}" target="_blank" rel="noopener">元の投稿を見る</a></div>
    <div class="player-box" id="playerBox">
      <iframe src="https://www.tiktok.com/player/v1/${esc(p.videoId)}?autoplay=1&amp;muted=1&amp;loop=1&amp;rel=0&amp;description=0&amp;music_info=0" title="TikTokの動画：${esc(p.name)}" allow="fullscreen; autoplay"></iframe>
    </div>
  </section>

  <section><h2>物件情報</h2>
    <div class="info-grid">${rows.map(([k, v]) => `<div><span>${k}</span><b>${k === '出典' ? v : esc(v)}</b></div>`).join('')}</div>
  </section>

  ${cost ? `<section><h2>初期費用の概算 <small>あくまで目安です</small></h2>
    <div class="cost-box">${cost.items.map(i => `<div class="cost-row"><div><span>${i.label}</span><small>${esc(i.note)}</small></div><b>${fmtYen(i.value)}</b></div>`).join('')}
      <div class="cost-total"><span>合計の目安</span><b>約${fmtMan(cost.total)}</b></div></div>
    <p class="note">日割り家賃は入居日で変わるので含めていません。保証会社や不動産会社によって金額は変わります。正確な金額は申し込み前に確認してください。</p>
  </section>` : ''}

  ${p.candidates && p.candidates.length ? `<section><h2>この部屋に似た物件</h2><p class="note">調べる中で見つかった、動画の部屋とよく似た物件です（動画の部屋とは別の物件です）。</p><div class="sim-list">${candidateCards(p.candidates)}</div></section>` : ''}

  ${p.memo ? `<section><h2>ひとことメモ</h2><p class="memo">${esc(p.memo)}</p></section>` : ''}

  ${related.length ? `<section><h2>${esc(p.station)}駅のほかの物件</h2><div class="rel-grid">${related.map(x => `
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
      function paint() { var on = get().indexOf(id) >= 0; btn.textContent = on ? 'いいね済み' : 'いいね'; btn.classList.toggle('on', on); }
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

  return page(`${p.name}の家賃・初期費用｜家賃いくら？`, body, request, 200, desc);
}

const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (_) { return ''; } };
const site = u => ({ 'suumo.jp': 'SUUMO', 'homes.co.jp': "LIFULL HOME'S", 'athome.co.jp': 'at home', 'chintai.net': 'CHINTAI' }[host(u)] || host(u));
// 似た物件のカード：どのAIが挙げたか、何が似ているか（調査メモ）を一緒に見せる
const candidateCards = list => list.map(c => `
      <div class="sim-item">
        <p class="sim-name">${esc(c.name)}${c.building ? '<small>（建物の募集中の部屋）</small>' : ''}</p>
        ${c.who ? `<p class="sim-who">${esc(c.who)}が見つけた物件</p>` : ''}
        ${c.notes.map(n => `<p class="sim-note">${n.who ? `<b>${esc(n.who)}の調査メモ：</b>` : ''}${esc(n.note)}</p>`).join('')}
        <a href="${esc(c.url)}" target="_blank" rel="noopener nofollow">${esc(site(c.url))}でこの物件を見る</a>
      </div>`).join('');

// 部屋は特定できなかった動画：似ている物件と、同じ条件の検索へ案内する
function similarPage(p, items, request) {
  const body = `
  <nav class="crumbs" aria-label="パンくずリスト"><a href="/">ホーム</a><span>›</span><span>似た物件</span></nav>
  <h1 class="b-title">${esc(p.name)}</h1>
  <section class="b-card">
    <div class="b-chiprow"><span><span class="chip sim">部屋は未特定</span></span></div>
    <p class="note">この動画の部屋は、当サイトではまだ特定できていません。下は、動画の部屋とよく似ている物件です（動画と同じ部屋ではありません）。</p>
    <div class="sim-list">
      ${candidateCards(p.candidates)}
      ${p.similarSearch ? `<a class="search" href="${esc(p.similarSearch)}" target="_blank" rel="noopener nofollow"><span>同じような条件で探す</span><small>${esc(site(p.similarSearch))}で見る</small></a>` : ''}
    </div>
  </section>
  <section class="b-video">
    <div class="b-videohead"><span>TikTokの投稿 · ${esc(p.creator)}</span><a href="${esc(p.tiktokUrl)}" target="_blank" rel="noopener">元の投稿を見る</a></div>
    <div class="player-box" id="playerBox">
      <iframe src="https://www.tiktok.com/player/v1/${esc(p.videoId)}?autoplay=1&amp;muted=1&amp;loop=1&amp;rel=0&amp;description=0&amp;music_info=0" title="TikTokの動画" allow="fullscreen; autoplay; encrypted-media; picture-in-picture" loading="eager"></iframe>
    </div>
  </section>
  <p class="note disclaimer">※似た物件は当サイトが独自に選んだものです。投稿者・TikTokとは関係ありません。募集状況は変わることがあります。</p>`;
  const names = p.candidates.map(c => c.name).join('、');
  return page(`${p.name}｜TikTok部屋ツアーと似た物件｜家賃いくら？`, body, request, 200, `TikTokの部屋ツアー動画と、よく似た物件（${names}）を、何が似ているかの調査メモ付きで紹介します。`);
}

function page(title, body, request, status = 200, description = '') {
  const url = new URL(request.url);
  const html = `<!doctype html>
<html lang="ja"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
${description ? `<meta name="description" content="${esc(description)}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}">
<meta property="og:type" content="article"><meta property="og:url" content="${esc(url.origin + url.pathname)}">` : ''}
<link rel="canonical" href="${esc(url.origin + url.pathname)}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://www.tiktok.com">
<link rel="stylesheet" href="/assets/style.css">
</head><body class="page">
<header class="top"><a class="logo" href="/">家賃いくら<span>？</span></a><span class="tag">家賃がわかる部屋ツアー</span></header>
<main class="b-main">${body}</main>
<footer class="foot"><a href="/">ホーム</a><a href="/about.html">このサイトについて</a><a href="/about.html#contact">お問い合わせ</a><small>© 家賃いくら？</small></footer>
</body></html>`;
  return new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=120' } });
}
