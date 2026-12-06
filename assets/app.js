(() => {
  'use strict';

  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const man = n => (n == null ? '—' : `${(Math.round(n / 1000) / 10).toFixed(1).replace(/\.0$/, '')}万円`);
  const stationText = p => (p.station ? `${p.station}駅${p.walk != null ? `${p.walk}分` : ''}` : '');
  const HEART = '<path d="M12 20.5s-7.5-4.6-9.2-9.3C1.7 8 3.9 4.5 7.3 4.5c2 0 3.4 1.1 4.7 2.7 1.3-1.6 2.7-2.7 4.7-2.7 3.4 0 5.6 3.5 4.5 6.7-1.7 4.7-9.2 9.3-9.2 9.3z"/>';

  // ---- いいね（この端末に保存） ----
  const LIKE_KEY = 'yi_likes', A2HS_KEY = 'yi_a2hs_done';
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* 保存できない環境では何もしない */ } },
  };
  const liked = new Set(store.get(LIKE_KEY, []));

  const state = { items: [], view: 'feed', filter: 'all', sort: 'new', layout: 'grid' };

  // ---- 読み込み ----
  async function load() {
    try {
      // ページに最初から入っている物件データがあれば、それを使う（通信を1回減らして速くする）
      const data = window.__ITEMS ? { items: window.__ITEMS } : await (await fetch('/api/properties')).json();
      if (data.error) throw new Error(data.error);
      state.items = data.items || [];
    } catch (e) {
      $('#feed').innerHTML = `<p class="empty">物件データを読み込めませんでした。<br>${esc(e.message)}</p>`;
      return;
    }
    renderFeed();
    renderList();
    updateLikeCount();
    // 物件ページなどの下メニューから来たとき（?view=list / ?view=liked）は、その画面を開く
    const view = new URLSearchParams(location.search).get('view');
    if (view === 'list' || view === 'liked') { setView(view); history.replaceState(null, '', '/'); }
    const want = new URLSearchParams(location.search).get('v');
    if (want) scrollToItem(want);
  }

  // ---- フィード ----
  function renderFeed() {
    const feed = $('#feed');
    if (!state.items.length) { feed.innerHTML = '<p class="empty">まだ物件がありません。</p>'; return; }
    // 建物・似た物件へのリンク（1件につき多くても1つ）。家賃カードの中に小さく置いて、画面からはみ出さないようにする
    // 同じ部屋の掲載がある物件には出さない（物件ページにだけ出す）
    // 掲載終了の可能性がある物件・似ている物件は、当サイトの「似た物件」ページへ
    const subLink = p => p.similar || p.tier === 'building'
      ? `<a class="sub-link ${p.similar ? 'sim' : 'bldg'}" href="/niteru/${encodeURIComponent(p.id)}">似た物件を見る ›</a>` : '';
    const range = r => `${man(r.min).replace('万円', '')}${r.max !== r.min ? '〜' + man(r.max) : '万円'}`;
    const rentBlock = p => p.similar
      ? `<div class="rent-line"><span class="was">この動画のお部屋の掲載は見つかっていません</span></div>`
      : p.tier === 'building'
        ? (p.bldgRange
          ? `<div class="rent-sub">この建物の家賃（募集中${p.bldgRange.count}室）</div><div class="rent-line range"><strong>${range(p.bldgRange)}</strong><span>${esc([[...new Set(p.bldgRooms.map(x => x.plan).filter(Boolean))].slice(0, 3).join('・'), stationText(p)].filter(Boolean).join(' · '))}</span></div>`
          : `<div class="rent-line"><strong>${p.rent == null ? '<small class="was">家賃は建物ページで</small>' : man(p.rent) + '<small class="was">（募集時）</small>'}</strong><span>${esc([p.plan, stationText(p)].filter(Boolean).join(' · '))}</span></div>`)
          + (p.bldgNote ? `<div class="rent-note">${esc(p.bldgNote)}</div>` : '')
        : `<div class="rent-line"><strong>${man(p.rent)}</strong><span>${esc([p.plan, stationText(p)].filter(Boolean).join(' · '))}</span></div>`;
    const TIER = { room: ['同じ部屋の掲載', 'room'], building: ['掲載終了の可能性', 'bldg'], similar: ['似ている物件', 'sim'] };
    const when = p => (p.tier === 'building' && p.bldgCheckedAt) || p.checkedAt;
    feed.innerHTML = state.items.map(p => `
      <article class="card${subLink(p) ? ' has-link' : ''}${p.tier === 'building' && (p.bldgRange || p.bldgNote) ? ' tall' : ''}" data-id="${esc(p.id)}">
        <div class="card-head"><span>TikTokの投稿 · ${esc(p.creator)}</span><a href="${esc(p.tiktokUrl)}" target="_blank" rel="noopener">元の投稿を見る</a></div>
        <div class="player-box" data-video="${esc(p.videoId)}"><img class="cover" src="${coverSrc(p)}" alt="" decoding="async" onerror="this.remove()"></div>
        <section class="rent-card t-${TIER[p.tier || 'room'][1]}" role="link" tabindex="0" aria-label="${esc(p.name)}の物件ページを開く" data-href="/bukken/${encodeURIComponent(p.id)}">
          <div class="rent-main">
            <div class="rent-meta"><span class="tier ${TIER[p.tier || 'room'][1]}">${TIER[p.tier || 'room'][0]}</span>${when(p) ? `<span>${esc(when(p))}時点</span>` : ''}</div>
            <div class="rent-name">${esc(p.name.replace(/（建物のみ）/, ''))}</div>
            ${rentBlock(p)}
            ${subLink(p)}
          </div>
          <button type="button" class="icon-btn like${liked.has(p.id) ? ' on' : ''}" aria-label="いいね" aria-pressed="${liked.has(p.id)}" data-like="${esc(p.id)}"><svg width="20" height="20" viewBox="0 0 24 24" stroke-width="1.8" aria-hidden="true">${HEART}</svg></button>
          <span class="go" aria-hidden="true">›</span>
        </section>
      </article>`).join('');
    // 1本目は画面の位置判定を待たずに、すぐ読み込み始める
    const first = feed.querySelector('.card');
    if (first) { currentCard = first; ensurePlayer(first); command(first, 'play'); preloadNext(first); }
    observeCards();
  }

  // 画面に入った動画だけ再生、外れたら一時停止
  // iPhoneは「外から再生の合図を送る」方法を受け付けないことがあるので、
  // 再生が始まらなければ、自動再生つきでプレーヤーを読み込み直す
  const PLAYER_Q = 'autoplay=1&muted=1&loop=1&rel=0&description=0&music_info=0';
  const players = new Map();   // card -> { iframe, ready, wantPlay, state, timer }
  let io, currentCard = null;
  function observeCards() {
    io?.disconnect();
    io = new IntersectionObserver(entries => {
      entries.forEach(en => {
        const card = en.target;
        if (en.isIntersecting && en.intersectionRatio >= 0.6) {
          currentCard = card;
          pruneFeedPlayers(card);
          ensurePlayer(card);
          command(card, 'play');
          preloadNext(card);   // 次の動画は、今の動画の準備ができてから読み込む（同時に読み込むと両方遅くなる）
        } else {
          command(card, 'pause');
        }
      });
    }, { root: $('#feed'), threshold: [0, 0.6] });
    document.querySelectorAll('.card').forEach(c => io.observe(c));
  }

  // iPhoneは動画プレーヤーをたくさん同時に持つと、あとのものが真っ黒になる。
  // 今見ている動画の前後1本ずつだけ残して、それ以外は片付ける（戻ってきたらまた読み込む）
  function pruneFeedPlayers(current) {
    const cards = [...document.querySelectorAll('#feed .card')];
    const i = cards.indexOf(current);
    for (const [card, pl] of players) {
      if (Math.abs(cards.indexOf(card) - i) > 1) {
        clearTimeout(pl.timer); clearTimeout(pl.loadTimer);
        pl.iframe.remove();
        players.delete(card);
      }
    }
  }

  function playerSrc(id, bust) {
    return `https://www.tiktok.com/player/v1/${encodeURIComponent(id)}?${PLAYER_Q}${bust ? '&_=' + Date.now() : ''}`;
  }

  function ensurePlayer(card) {
    if (!card || !card.classList.contains('card') || players.has(card)) return;
    const box = card.querySelector('.player-box');
    const iframe = document.createElement('iframe');
    iframe.src = playerSrc(box.dataset.video);
    iframe.title = 'TikTokの動画';
    iframe.allow = 'autoplay; fullscreen';
    iframe.className = 'pf';            // 再生の準備ができるまでは見せない（下の表紙が見えている）
    box.querySelectorAll('iframe').forEach(f => f.remove());
    box.appendChild(iframe);
    const pl = { iframe, ready: false, wantPlay: false, state: null, timer: 0, reloaded: false, loadTimer: 0, tries: 0 };
    // TikTok側が「Please wait…」のまま止まることがある。準備の合図が来なければ、間隔をあけて読み込み直す（最大3回）
    const retry = () => {
      if (pl.ready || players.get(card) !== pl || pl.tries >= 3) return;
      pl.tries++;
      iframe.src = playerSrc(box.dataset.video, true);
      pl.loadTimer = setTimeout(retry, 4000 + pl.tries * 2000);
    };
    pl.loadTimer = setTimeout(retry, 3500);
    players.set(card, pl);
  }

  // 次の動画の先読み：今の動画の準備ができたら（遅くても3秒後に）始める
  let preloadTimer = 0;
  function preloadNext(card) {
    clearTimeout(preloadTimer);
    const next = card && card.nextElementSibling;
    if (!next || players.has(next)) return;
    const go = () => { if (currentCard === card && state.view === 'feed') ensurePlayer(next); };
    const pl = players.get(card);
    if (pl && pl.ready) { preloadTimer = setTimeout(go, 300); return; }
    preloadTimer = setTimeout(go, 3000);
  }

  function send(pl, type, value = null) {
    pl.iframe.contentWindow?.postMessage({ 'x-tiktok-player': true, type, value }, '*');
  }

  function command(card, type) {
    const pl = players.get(card);
    if (!pl) return;
    pl.wantPlay = type === 'play';
    clearTimeout(pl.timer);
    if (!pl.ready) return;
    if (type === 'play') {
      send(pl, 'mute'); send(pl, 'play');
      // 1.5秒たっても再生が始まらなければ、自動再生つきで読み込み直す
      pl.timer = setTimeout(() => {
        if (pl.wantPlay && pl.state !== 1 && !pl.reloaded) {
          pl.reloaded = true; pl.ready = false;
          pl.iframe.src = playerSrc(card.querySelector('.player-box').dataset.video, true);
        }
      }, 1500);
    } else {
      send(pl, 'pause');
    }
  }

  // iPhoneは、ページに1回触れるまで自動再生させてくれないことがある（低電力モードなど）。
  // どこかに触れた最初の1回で、いま見えている動画を再生する
  const kick = () => { if (currentCard && state.view === 'feed') { const pl = players.get(currentCard); if (pl) pl.reloaded = false; command(currentCard, 'play'); } };
  ['touchend', 'click', 'keydown'].forEach(ev => window.addEventListener(ev, kick, { once: true, passive: true }));

  // プレーヤーからの合図（準備完了・再生状態・エラー）
  window.addEventListener('message', e => {
    if (!/tiktok\.com$/.test(new URL(e.origin || 'http://x').hostname)) return;
    let d = e.data;
    if (typeof d === 'string') { try { d = JSON.parse(d); } catch (_) { return; } }
    if (!d || !d.type) return;
    for (const [card, pl] of players) {
      if (pl.iframe.contentWindow !== e.source) continue;
      if (d.type === 'onPlayerReady') {
        pl.ready = true;
        clearTimeout(pl.loadTimer);
        setTimeout(() => pl.iframe.classList.add('show'), 700);   // 遅くても少し後には見せる
        command(card, pl.wantPlay ? 'play' : 'pause');
        if (card === currentCard) preloadNext(card);
      }
      if (d.type === 'onStateChange') {
        pl.state = d.value;
        if (d.value === 1) pl.iframe.classList.add('show');
        if (d.value === 1 && !pl.wantPlay) send(pl, 'pause');   // 裏で勝手に流れたら止める
      }
      if (d.type === 'onPlayerError' && d.value && d.value.errorCode === 1001) {
        removeItem(card.dataset.id);   // 削除・非公開になった動画は隠す
      }
    }
  });

  function removeItem(id) {
    state.items = state.items.filter(p => p.id !== id);
    const card = document.querySelector(`.card[data-id="${CSS.escape(id)}"]`);
    if (card) { players.delete(card); card.remove(); }
    renderList();
  }

  function scrollToItem(id) {
    const card = document.querySelector(`.card[data-id="${CSS.escape(id)}"]`);
    if (card) card.scrollIntoView({ block: 'start' });
  }

  // ---- 一覧 ----
  const FILTERS = [
    ['all', 'すべて', () => true],
    ['small', '1R・1K・1DK', p => /^(1R|1K|1DK)$/.test(p.plan)],
    ['one', '1LDK', p => p.plan === '1LDK'],
    ['two', '2LDK以上', p => /^[2-9]/.test(p.plan)],
    ['liked', 'いいね済み', p => liked.has(p.id)],
  ];
  const SORTS = [
    ['new', '新着順', (a, b) => String(b.publishedAt).localeCompare(String(a.publishedAt))],
    ['cheap', '家賃が安い順', (a, b) => (a.rent ?? 1e12) - (b.rent ?? 1e12)],
    ['high', '家賃が高い順', (a, b) => (b.rent ?? -1) - (a.rent ?? -1)],
  ];

  function chips(el, list, current, key) {
    el.innerHTML = list.map(([id, label]) => `<button type="button" data-${key}="${id}" aria-pressed="${id === current}">${label}</button>`).join('');
  }

  function renderList() {
    chips($('#filters'), FILTERS, state.filter, 'filter');
    chips($('#sorts'), SORTS, state.sort, 'sort');
    document.querySelectorAll('[data-layout]').forEach(b => b.setAttribute('aria-pressed', b.dataset.layout === state.layout));
    const f = FILTERS.find(x => x[0] === state.filter)[2];
    const s = SORTS.find(x => x[0] === state.sort)[2];
    const list = state.items.filter(f).sort(s);
    $('#listTitle').textContent = state.filter === 'liked' ? 'いいねした物件' : '物件一覧';
    $('#listCount').textContent = `${list.length}件`;
    const body = $('#listBody');
    if (!list.length) {
      body.innerHTML = `<p class="empty">${state.filter === 'liked' ? 'まだいいねした物件はありません。<br>動画のハートを押すとここに集まります。' : 'この条件の物件はまだありません。'}</p>`;
      return;
    }
    if (state.layout === 'grid') {
      body.innerHTML = `<div class="grid">${list.map(p => `
        <button type="button" class="tile" data-watch="${esc(p.id)}" data-video="${esc(p.videoId)}" aria-label="${esc(p.name)}の動画を見る">
          <span class="tile-media"><span class="tile-ph">${esc(p.name)}</span><img src="${coverSrc(p)}" alt="" loading="lazy" decoding="async" draggable="false" onerror="this.remove()"></span>
          
          <svg class="play" width="16" height="16" viewBox="0 0 24 24" fill="#fff" aria-hidden="true"><path d="M7 4v16l13-8z"/></svg>
          ${liked.has(p.id) ? `<svg class="liked" width="16" height="16" viewBox="0 0 24 24" fill="#E8453C" aria-hidden="true">${HEART}</svg>` : ''}
          <span class="tile-info"><span class="t-plan">${esc(p.plan)}</span><span class="t-rent">${p.similar ? '似た物件' : p.tier === 'building' && p.bldgRange ? man(p.bldgRange.min) + '〜' : p.rent == null ? '建物のみ' : man(p.rent)}</span><span class="t-st">${esc(stationText(p))}</span></span>
        </button>`).join('')}</div>`;
      observePreviews();
    } else {
      body.innerHTML = `<div class="rows">${list.map(p => `
        <div class="row">
          <button type="button" class="row-main" data-watch="${esc(p.id)}">
            <span class="row-thumb">${esc(p.plan)}<small>▶ 動画</small><img src="${coverSrc(p)}" alt="" loading="lazy" decoding="async" onerror="this.remove()"></span>
            <span class="row-text"><b>${esc(p.name.replace(/（建物のみ）/, ''))}</b><strong>${p.similar ? '似た物件' : p.tier === 'building' ? (p.bldgRange ? `${man(p.bldgRange.min).replace('万円', '')}〜${man(p.bldgRange.max)}` : '建物のみ') : man(p.rent)}</strong><span>${esc(stationText(p))}</span><small><span class="tier ${p.similar ? 'sim' : p.tier === 'building' ? 'bldg' : 'room'}">${p.similar ? '似ている物件' : p.tier === 'building' ? '掲載終了の可能性' : '同じ部屋の掲載'}</span>${p.checkedAt ? ` ${esc(p.checkedAt)}時点` : ''}</small></span>
          </button>
          <button type="button" class="icon-btn like${liked.has(p.id) ? ' on' : ''}" aria-label="いいね" aria-pressed="${liked.has(p.id)}" data-like="${esc(p.id)}"><svg width="20" height="20" viewBox="0 0 24 24" stroke-width="1.8" aria-hidden="true">${HEART}</svg></button>
        </div>`).join('')}</div>`;
    }
  }

  // 一覧の表紙画像（TikTok公式の埋め込み用の窓口から、サーバーで1回だけ取って7日間とっておく）
  function coverSrc(p) { return `/api/cover?id=${encodeURIComponent(p.videoId)}`; }

  // 一覧の小さなプレビュー：画面に入ったマスだけ、音なしで動画を流す（画面から外れたら消して軽くする）
  const PREVIEW_Q = 'autoplay=1&muted=1&loop=1&controls=0&progress_bar=0&play_button=0&volume_control=0&fullscreen_button=0&timestamp=0&music_info=0&description=0&rel=0&native_context_menu=0&closed_caption=0';
  let pio;
  const MAX_PREVIEWS = 3;             // 1本で数MBあるので、同時に動かすのは3マスまで（多いと全部真っ黒になる）
  let previewTimer = 0;
  const visiblePreviews = new Set();
  function observePreviews() {
    pio?.disconnect();
    visiblePreviews.clear();
    pio = new IntersectionObserver(entries => {
      entries.forEach(en => en.isIntersecting ? visiblePreviews.add(en.target) : visiblePreviews.delete(en.target));
      syncPreviews();
    }, { rootMargin: '0px' });
    document.querySelectorAll('[data-preview]').forEach(b => pio.observe(b));
  }
  function syncPreviews() {
    const all = [...document.querySelectorAll('[data-preview]')];
    const keep = new Set(all.filter(b => visiblePreviews.has(b)).slice(0, MAX_PREVIEWS));
    all.forEach(box => { if (!keep.has(box) && box.firstChild) box.replaceChildren(); });
    // 読み込みは1マスずつ、少し間を空けて順番に（同時に始めると全部遅くなる）
    clearTimeout(previewTimer);
    const pump = () => {
      const box = [...keep].find(b => !b.firstChild && b.isConnected);
      if (!box) return;
      const f = document.createElement('iframe');
      f.src = `https://www.tiktok.com/player/v1/${encodeURIComponent(box.dataset.preview)}?${PREVIEW_Q}`;
      f.title = 'TikTokの動画のプレビュー';
      f.allow = 'autoplay';
      f.tabIndex = -1;
      box.appendChild(f);
      previewTimer = setTimeout(pump, 900);
    };
    pump();
  }
  function clearPreviews() { clearTimeout(previewTimer); pio?.disconnect(); visiblePreviews.clear(); document.querySelectorAll('[data-preview]').forEach(b => b.replaceChildren()); }

  // 一覧の表紙に触れているマスだけ、音なしでプレビューを流す
  //  ・スマホ：マスに触れた瞬間（スクロールで指が触れたときも）流れ始める。別のマスに触れるか、画面から出るまで流れ続ける
  //  ・パソコン：マウスを乗せると流れる
  //  ・タップ（短く押す）は今まで通り、その動画を開く
  let pv = null, pvTimer = 0, pvSuppressClick = false;
  function stopPreview() {
    clearTimeout(pvTimer);
    if (pv) { pv.iframe.remove(); pv.tile.classList.remove('previewing'); pv = null; }
  }
  function startPreview(tile) {
    if (pv && pv.tile === tile) return;
    stopPreview();
    const media = tile.querySelector('.tile-media');
    const id = tile.dataset.video;
    if (!media || !id) return;
    const iframe = document.createElement('iframe');
    iframe.src = `https://www.tiktok.com/player/v1/${encodeURIComponent(id)}?${PREVIEW_Q}`;
    iframe.title = 'TikTokの動画のプレビュー';
    iframe.allow = 'autoplay';
    iframe.tabIndex = -1;
    iframe.className = 'pf';
    media.appendChild(iframe);
    tile.classList.add('previewing');
    pv = { tile, iframe };
  }
  window.addEventListener('message', e => {
    if (!pv || e.source !== pv.iframe.contentWindow) return;
    let d = e.data;
    if (typeof d === 'string') { try { d = JSON.parse(d); } catch (_) { return; } }
    if (!d) return;
    const post = type => pv.iframe.contentWindow?.postMessage({ 'x-tiktok-player': true, type, value: null }, '*');
    if (d.type === 'onPlayerReady') { post('mute'); post('play'); setTimeout(() => pv && pv.iframe.classList.add('show'), 700); }
    if (d.type === 'onStateChange' && d.value === 1) pv.iframe.classList.add('show');
  });
  document.addEventListener('pointerdown', e => {
    const tile = e.target.closest('.grid .tile');
    clearTimeout(pvTimer);
    if (!tile) return;
    if (e.pointerType === 'mouse') return;
    startPreview(tile);
  });
  ['pointerup', 'pointercancel'].forEach(ev => document.addEventListener(ev, () => clearTimeout(pvTimer)));
  document.addEventListener('pointerover', e => {
    if (e.pointerType !== 'mouse') return;
    const tile = e.target.closest('.grid .tile');
    if (tile) startPreview(tile); else if (pv && !e.target.closest('.grid')) stopPreview();
  });
  // 長押しのあとの「タップ」で動画を開かないようにする
  document.addEventListener('click', e => {
    if (pvSuppressClick && e.target.closest('.grid .tile')) { e.preventDefault(); e.stopImmediatePropagation(); }
    pvSuppressClick = false;
  }, true);
  document.addEventListener('contextmenu', e => { if (e.target.closest('.grid .tile')) e.preventDefault(); });
  // プレビュー中のマスが画面から出たら止める（スクロールしただけでは止めない）
  document.addEventListener('scroll', () => {
    if (!pv) return;
    const r = pv.tile.getBoundingClientRect();
    if (r.bottom < 0 || r.top > window.innerHeight) stopPreview();
  }, { capture: true, passive: true });

  // ---- 画面の切り替え ----
  function setView(view) {
    state.view = view;
    if (view === 'liked') { state.filter = 'liked'; }
    else if (view === 'list' && state.filter === 'liked') { state.filter = 'all'; }
    $('#feed').hidden = view !== 'feed';
    $('#list').hidden = view === 'feed';
    document.querySelectorAll('[data-view]').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === view));
    if (view !== 'feed') {
      // 一覧を見ているあいだは、フィードのプレーヤーを全部片付けて軽くする
      clearTimeout(preloadTimer);
      for (const [card, pl] of players) { clearTimeout(pl.timer); clearTimeout(pl.loadTimer); card.querySelector('.player-box').innerHTML = '<span class="ph">読み込み中…</span>'; }
      players.clear();
      renderList();
    } else {
      clearPreviews(); stopPreview();
      if (currentCard) { ensurePlayer(currentCard); command(currentCard, 'play'); preloadNext(currentCard); }
    }
  }

  function toggleLike(id) {
    const on = !liked.has(id);
    on ? liked.add(id) : liked.delete(id);
    store.set(LIKE_KEY, [...liked]);
    document.querySelectorAll(`[data-like="${CSS.escape(id)}"]`).forEach(b => { b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    updateLikeCount();
    if (state.view !== 'feed') renderList();
    if (on && !store.get(A2HS_KEY, false) && !matchMedia('(display-mode: standalone)').matches) $('#a2hs').hidden = false;
  }

  function updateLikeCount() { $('#likeCount').textContent = liked.size ? `(${liked.size})` : ''; }

  // 物件の枠をタップしたら物件ページへ（中のボタン・リンクはそれぞれの動きを優先）
  const openCard = e => {
    const card = e.target.closest('.rent-card[data-href]');
    if (!card || e.target.closest('a, button')) return false;
    location.href = card.dataset.href;
    return true;
  };
  document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.rent-card[data-href]')) { e.preventDefault(); location.href = e.target.dataset.href; } });
  document.addEventListener('click', e => {
    if (openCard(e)) return;
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.like) toggleLike(t.dataset.like);
    else if (t.dataset.view) setView(t.dataset.view);
    else if (t.dataset.filter) { state.filter = t.dataset.filter; renderList(); }
    else if (t.dataset.sort) { state.sort = t.dataset.sort; renderList(); }
    else if (t.dataset.layout) { state.layout = t.dataset.layout; renderList(); }
    else if (t.dataset.watch) { setView('feed'); scrollToItem(t.dataset.watch); }
    else if (t.id === 'a2hsLater') { store.set(A2HS_KEY, true); $('#a2hs').hidden = true; }
    else if (t.id === 'a2hsHow') { store.set(A2HS_KEY, true); $('#a2hs').hidden = true; $('#howto').showModal(); }
  });

  load();
})();
