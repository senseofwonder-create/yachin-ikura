import { CONFIG } from './_lib/config.js';
import { parseCsv, esc, isBuildingPage } from './_lib/data.js';
import { readLater } from './api/later.js';

// Ryuさん専用の確認ページ：動画と調べた情報を並べて、一目で見比べられるようにする。
// 本公開したあとも、合言葉で入った人（yi_preview クッキー）にしか見せない。
// 保存しておいたTikTokのコメント（1行1件。「【投稿者】」で始まる行は投稿者本人の返信）
const commentsBlock = (r, esc) => {
  const lines = String(r.comments || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  if (!lines.length) return '';
  const head = /^（.*保存.*）$/.test(lines[0]) ? lines.shift() : '';
  const own = lines.filter(l => l.startsWith('【投稿者】')).length;
  return `<details class="cmt"><summary>コメント（${lines.length}件${own ? `・投稿者の返信${own}件` : ''}）${head ? `<small>${esc(head)}</small>` : ''}</summary><ul>${lines.map(l => `<li class="${l.startsWith('【投稿者】') ? 'own' : ''}">${esc(l)}</li>`).join('')}</ul></details>`;
};

export async function onRequestGet({ request, env }) {
  const cookie = request.headers.get('Cookie') || '';
  if (!/(?:^|;\s*)yi_preview=1/.test(cookie)) return new Response('Not found', { status: 404 });

  const url = new URL(request.url);
  const show = url.searchParams.get('show') || 'todo';   // todo=未確認だけ / done=確認済み / all=すべて
  const csvUrl = CONFIG.SHEET_CSV_URL.replace(/gid=\d+/, 'gid=' + CONFIG.CHECK_GID);

  let rows = [], error = '';
  try {
    const res = await fetch(csvUrl + '&t=' + Date.now(), { cf: { cacheTtl: 0 } });
    if (res.status === 400 || res.status === 401 || res.status === 403 || res.status === 404) throw new Error('スプレッドシートの「確認用」タブが、まだウェブに公開されていません。');
    if (!res.ok) throw new Error('確認用タブを読み込めませんでした（' + res.status + '）');
    const text = await res.text();
    if (/<html/i.test(text.slice(0, 200))) throw new Error('「確認用」タブがウェブに公開されていません');
    const [head, ...body] = parseCsv(text);
    rows = body.map(r => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
  } catch (e) { error = e.message; }

  let frames = {};
  try { const fr = await env.ASSETS.fetch(new URL('/frames/index.json', url.origin)); if (fr.ok) frames = await fr.json(); } catch (_) {}
  const doubt = r => /【違う可能性/.test((r.c_evidence || '') + (r.m_evidence || ''));
  const held = r => r.adopted === '保留';
  const checked = r => !held(r) && (/^true$/i.test(r.ryu_checked) || !!r.adopted) && !doubt(r);
  // 「あとで」に回した動画（判定前のものだけ。判定や保留をしたら自然に外れる）
  const laterMap = await readLater(env);
  // まだシートに書かれていないボタン操作（Apps Script が5分ごとに取りに来る）
  let pending = [];
  try { if (env.ACT_QUEUE) pending = (await env.ACT_QUEUE.list({ prefix: 'a:', limit: 100 })).keys.map(k => Number(k.name.split(':')[1]) || 0); } catch (_) {}
  const oldestMin = pending.length ? Math.floor((Date.now() - Math.min(...pending)) / 60000) : 0;
  const lkey = r => (r.video_id ? String(r.video_id) : 'row' + r.row);
  // 「似た物件として載せる」を押した、判定前の動画は「似た物件で掲載中」タブにまとめる
  const simOn = r => /^true$/i.test(r.similar || '');
  const simTab = r => simOn(r) && !checked(r) && !held(r);
  const later = r => !!laterMap[lkey(r)] && !checked(r) && !held(r) && !simOn(r);
  const todo = r => !checked(r) && !held(r) && !later(r) && !simTab(r);
  // 投稿者で絞り込む（?p=@名前）。動画が増えても見やすいように1ページ20件ずつ
  const posterOf = r => (String(r.tiktok_url || '').match(/tiktok\.com\/(@[^/?#\s]+)/) || [])[1] || '（不明）';
  const poster = url.searchParams.get('p') || '';
  // 投稿日は動画IDから分かる（IDの上位ビット＝投稿した時刻）。?m=4 なら直近4ヶ月の動画だけ
  const postedAt = r => { try { const id = String(r.video_id || '').trim(); return /^\d{16,}$/.test(id) ? new Date(Number(BigInt(id) >> 32n) * 1000) : null; } catch (_) { return null; } };
  const mon = Math.max(0, parseInt(url.searchParams.get('m') || '0', 10) || 0);
  const since = mon ? (() => { const d = new Date(); d.setMonth(d.getMonth() - mon); return d; })() : null;
  const inPeriod = r => { if (!since) return true; const d = postedAt(r); return !!d && d >= since; };
  const ymd = d => d ? new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d) : '';
  const PER = 20;
  const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
  const inTab = r => show === 'all' || (show === 'done' ? checked(r) : show === 'hold' ? held(r) : show === 'later' ? later(r) : show === 'sim' ? simTab(r) : todo(r));
  const byPoster = rows.filter(r => (!poster || posterOf(r) === poster) && inPeriod(r));
  const counts = { todo: byPoster.filter(todo).length, later: byPoster.filter(later).length, sim: byPoster.filter(simTab).length, done: byPoster.filter(checked).length, hold: byPoster.filter(held).length, all: byPoster.length };
  // 確度：ClaudeとMuseのうち高いほう。?c=高/中/低/特定できず で絞り込み、?o=new で新しい順（ふだんは確度の高い順）
  const RANK = { '高': 3, '中': 2, '低': 1, '特定できず': 0 };
  const best = r => Math.max(RANK[r.c_conf] ?? -1, RANK[r.m_conf] ?? -1);
  const LABEL = { 3: '高', 2: '中', 1: '低', 0: '特定できず', '-1': 'まだ' };
  // 分析のそろい具合：両方終わった／片方だけ／まだ（「調査中」は終わっていない扱い）
  const fin = (r, k) => !!r[k + '_conf'] && !/調査中/.test(r[k + '_conf']);
  const nDone = r => (fin(r, 'c') ? 1 : 0) + (fin(r, 'm') ? 1 : 0);
  const DONE_KEY = { 2: 'both', 1: 'one', 0: 'none' };
  const ana = url.searchParams.get('a') || '';
  const conf = url.searchParams.get('c') || '';
  const order = url.searchParams.get('o') || '';
  const confCounts = {};
  byPoster.filter(inTab).forEach(r => { const k = LABEL[best(r)]; confCounts[k] = (confCounts[k] || 0) + 1; });
  const anaCounts = { both: 0, one: 0, none: 0 };
  byPoster.filter(inTab).forEach(r => { anaCounts[DONE_KEY[nDone(r)]]++; });
  const filtered = byPoster.filter(inTab).filter(r => !conf || LABEL[best(r)] === conf).filter(r => !ana || DONE_KEY[nDone(r)] === ana);
  // ふだんの並び：ClaudeとMuseの両方が終わったもの → 片方 → まだ、の順。その中で確度の高い順
  if (order !== 'new') filtered.sort((a, b) => nDone(b) - nDone(a) || best(b) - best(a) || (Number(a.row) - Number(b.row)));
  const pages = Math.max(1, Math.ceil(filtered.length / PER));
  const list = filtered.slice((Math.min(page, pages) - 1) * PER, Math.min(page, pages) * PER);
  const posterCounts = {};
  rows.filter(r => inTab(r) && inPeriod(r)).forEach(r => { const k = posterOf(r); posterCounts[k] = (posterCounts[k] || 0) + 1; });
  const qs = o => '?' + new URLSearchParams(Object.entries({ show, p: poster, m: mon || '', a: ana, c: conf, o: order, ...o }).filter(([, v]) => v !== '' && v != null)).toString();

  const yen = v => { const n = Number(String(v).replace(/[^\d.]/g, '')); return v && Number.isFinite(n) ? n.toLocaleString('ja-JP') + '円' : '—'; };
  const months = v => (v === '' ? '—' : `${v}ヶ月`);
  const sheetLink = row => `https://docs.google.com/spreadsheets/d/${CONFIG.SHEET_ID}/edit#gid=${CONFIG.SHEET_LIST_GID}&range=F${encodeURIComponent(row)}`;
  const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (_) { return ''; } };
  const portal = u => isBuildingPage(u) ? '建物のページ' : ({ 'suumo.jp': 'SUUMO', 'homes.co.jp': "HOME'S", 'athome.co.jp': 'at home', 'chintai.net': 'CHINTAI' }[host(u)] || host(u) || '出典');
  const stateBadge = s => s ? `<span class="b ${/掲載中/.test(s) ? 'ok' : /終了|見つから/.test(s) ? 'ng' : 'warn'}">${esc(s)}</span>` : '';
  const confBadge = c => c ? `<span class="b ${c === '高' ? 'ok' : c === '中' ? 'warn' : 'ng'}">確度 ${esc(c)}</span>` : '';

  const cmpBadge = c => {
    if (!c) return '';
    const cls = /同じ部屋|同じ建物/.test(c) ? 'ok' : /食い違い/.test(c) ? 'ng' : 'warn';
    return `<span class="b ${cls}">${esc(c)}</span>`;
  };
  const side = (r, who) => {
    const k = who === 'Claude' ? 'c' : 'm';
    const name = r[k + '_name'], u = r[k + '_url'], conf = r[k + '_conf'], ev = r[k + '_evidence'];
    if (!conf && !u && !name) return `<section class="ans none"><h3>${who}の答え</h3><p class="mut">まだ調べていません</p></section>`;
    return `<section class="ans ${r.adopted === who ? 'picked' : ''}"><h3>${who}の答え${r.adopted === who ? ' <span class="b ok">採用</span>' : r.adopted === who + '（建物のみ）' ? ' <span class="b warn">建物だけ採用</span>' : ''}</h3>
      <p class="nm">${esc(name || '（物件名なし）')} ${confBadge(conf)}</p>
      ${(u && isBuildingPage(u)) || /建物のみ/.test(name || '') ? '<p class="bldg">建物までは特定。動画の部屋は募集終了の可能性あり（リンク先は建物のページ）</p>' : ''}
      ${u ? `<div class="pics" data-src="${esc(u)}"><span class="mut">写真を読み込み中…</span></div>
      <a class="btn" href="${esc(u)}" target="_blank" rel="noopener">${esc(portal(u))}を開く</a>` : /特定できず/.test(conf || '') ? `<p class="mut">${who}は調べた結果、候補の物件を見つけられませんでした（調べた範囲は「根拠」に書いてあります）</p>` : '<p class="warnbox">ポータルのリンクがまだありません（AIが建物のページを探して追加します）</p>'}
      ${ev ? `<details><summary>根拠</summary><p>${esc(ev)}</p></details>` : ''}
    </section>`;
  };
  const hasC = r => !!(r.c_conf || r.c_url), hasM = r => !!(r.m_conf || r.m_url);
  const app = CONFIG.CHECK_WEBAPP_URL;
  const pick = (r, s, label, cls, confirmMsg) => `<button type="button" class="btn ${cls} act" data-action="pick" data-row="${esc(r.row)}" data-side="${s}"${confirmMsg ? ` data-confirm="${esc(confirmMsg)}"` : ''}>${label}</button>`;

  const isSim = r => /^true$/i.test(r.similar || '');
  const simBtn = r => isSim(r)
    ? `<button type="button" class="btn sim act" data-keep="1" data-action="pick" data-row="${esc(r.row)}" data-side="unsimilar">「似た物件」の掲載をやめる</button>`
    : (r.c_url || r.m_url || r.similar1 || r.similar2) ? `<button type="button" class="btn sim act" data-keep="1" data-action="pick" data-row="${esc(r.row)}" data-side="similar">似た物件としてサイトに載せる</button>` : '';
  // 似た物件として載せる候補（Claude・Museの答え）。保存済みの「似た物件1・2」があればそれ、なければ今の答え
  const slotInfo = (r, who) => {
    if (String(r.adopted || '').startsWith(who)) return null;   // 正解として採用した方は「似た物件」ではない
    const parts = String((who === 'Claude' ? r.similar1 : r.similar2) || '').split('｜').map(x => x.trim());
    if (parts[0] === 'Claude' || parts[0] === 'Muse') parts.shift();
    if (/^https?:\/\//.test(parts[1] || '')) return { name: parts[0] || '似た物件', url: parts[1] };
    const url = who === 'Claude' ? r.c_url : r.m_url;
    return /^https?:\/\//.test(url || '') ? { name: (who === 'Claude' ? r.c_name : r.m_name) || '似た物件', url } : null;
  };
  const simSelect = r => {
    const list = ['Claude', 'Muse'].map(w => [w, slotInfo(r, w)]).filter(([, x]) => x);
    if (!list.length) return '';
    const show = String(r.similar_show || '').trim();
    const on = w => show === '' || (show !== 'なし' && show.split(',').includes(w));
    const label = show === '' ? '全部' : show === 'なし' ? '載せない' : show.split(',').join('と');
    return `<details class="simsel"><summary>似た物件として載せる候補（${list.length}件・いまは${esc(label)}）</summary>
      ${list.map(([w, x]) => `<label class="ss"><input type="checkbox" value="${w}"${on(w) ? ' checked' : ''}><span><b>${w}</b>：${esc(x.name)} <a href="${esc(x.url)}" target="_blank" rel="noopener">開く</a></span></label>`).join('')}
      <div class="judge"><button type="button" class="btn act" data-keep="1" data-action="pick" data-row="${esc(r.row)}" data-side="simsel">この選び方で保存</button></div>
      <p class="q2">チェックした物件だけが、サイトの「似た物件」に出ます。${!r.name ? '部屋が見つかっていない動画は、「似た物件としてサイトに載せる」も押すとサイトに出ます。' : ''}</p></details>`;
  };
  const laterBtn = (r, on, label) => `<button type="button" class="btn lt${on === '1' ? '' : ' back'}" data-id="${esc(lkey(r))}" data-on="${on}">${label}</button>`;
  const cards = list.map(r => `
  <article class="c">
    <div class="v">${r.video_id ? `<div class="vw"><button type="button" class="fc" data-id="${esc(r.video_id)}"><img class="cv" loading="lazy" alt="" src="/api/cover?id=${esc(r.video_id)}&amp;u=${encodeURIComponent(posterOf(r))}" onerror="this.remove()"><span class="ov"><span class="pl">▶</span><small>タップで再生</small></span></button>
      <a class="tt" href="${esc(r.tiktok_url || 'https://www.tiktok.com/@/video/' + r.video_id)}" target="_blank" rel="noopener">TikTokで開く</a>${frames[r.video_id] ? `<div class="fr"><p>動画の場面（${frames[r.video_id]}枚・タップで拡大）</p><div class="pics st">${Array.from({ length: frames[r.video_id] }, (_, i) => `<img loading="lazy" alt="" src="/frames/${esc(r.video_id)}/${i + 1}.jpg">`).join('')}</div></div>` : ''}</div>` : '<p class="ph">動画IDなし</p>'}</div>
    <div class="i">
      <div class="top">${isSim(r) ? '<span class="b warn">似た物件として掲載中</span>' : ''}<span class="row">${esc(r.row)}行目${postedAt(r) ? '・投稿 ' + ymd(postedAt(r)) : ''}</span>${cmpBadge(r.compare)}${stateBadge(r.listing_state)}${isBuildingPage(r.source_url) ? '<span class="b warn">建物のみ・部屋は募集終了の可能性</span>' : ''}${r.adopted ? `<span class="b ok">判定：${esc(r.adopted)}</span>` : (/^true$/i.test(r.ryu_checked) ? '<span class="b ok">確認済み</span>' : '')}${later(r) ? '<span class="b later">あとで</span>' : ''}${todo(r) ? laterBtn(r, '1', 'あとでやる') : ''}</div>
      ${simTab(r) ? '<p class="laterbox">似た物件としてサイトに載せています。正しい部屋が分かったら、下で判定すると正式な情報に載せ替わります。</p>' : ''}
      ${later(r) ? `<p class="laterbox">「あとで」に回しています。ここからそのまま判定もできます。</p><div class="judge">${laterBtn(r, '0', '「まだ判定していない」に戻す')}</div>` : ''}
      ${doubt(r) ? '<p class="warnbox">見直しで「違う可能性」が見つかりました。写真を見比べて、違っていれば下の「やっぱり違う」を押してください。</p>' : ''}
      ${commentsBlock(r, esc)}
      <div class="two">${side(r, 'Claude')}${side(r, 'Muse')}</div>
      ${simSelect(r)}
      ${held(r) ? `<p class="holdbox">保留中：どちらも違うと判定済み。投稿者に聞いて、情報をもらったら「<a href="/ask">投稿者に聞く</a>」に書き込むと、AIがその情報で調べ直します。</p><div class="judge">${pick(r, 'none', '保留をやめて、今すぐ調べ直してもらう', 'ng', '保留をやめて、ClaudeとMuseに調べ直してもらいますか？')}${simBtn(r)}</div>` : ''}
      ${app && !checked(r) && !held(r) && (hasC(r) || hasM(r)) ? `<p class="q">動画に合っているのはどちら？</p><div class="judge">
        ${hasC(r) && r.c_url ? pick(r, 'claude', 'Claudeが正しい', 'ok', '') : ''}
        ${hasM(r) && r.m_url ? pick(r, 'muse', 'Museが正しい', 'ok2', '') : ''}
      </div>${hasC(r) && r.c_url && hasM(r) && r.m_url ? `<div class="judge">${pick(r, 'both', 'どちらも正しい（同じ部屋）', 'both', '')}</div>` : ''}${[hasC(r) && r.c_url ? 'claude' : '', hasM(r) && r.m_url ? 'muse' : ''].filter(Boolean).length ? `<p class="q2">建物は合っているが、部屋（階・間取り）が違うとき</p><div class="judge bl"><input class="note" type="text" maxlength="200" placeholder="違う点（例：動画は最上階）※なくてもOK">
        ${hasC(r) && r.c_url ? pick(r, 'claude_bldg', 'Claudeの建物は合っている', 'bldg', '') : ''}
        ${hasM(r) && r.m_url ? pick(r, 'muse_bldg', 'Museの建物は合っている', 'bldg', '') : ''}
      </div>` : ''}<p class="q2">どちらも違うとき</p><div class="judge">
        ${pick(r, 'none', 'もう一度探させる', 'ng', 'どちらも違う、で両方に調べ直してもらいますか？')}
        ${pick(r, 'hold', '保留（投稿者に聞く）', 'hold', '')}
      </div>${simBtn(r) ? `<div class="judge">${simBtn(r)}</div><p class="q2">「似た物件として載せる」を押すと、動画とClaudeとMuseが見つけた似た物件をサイトに載せて、このカードは「似た物件で掲載中」に移ります。そこからでも判定や保留ができます。</p>` : ''}${!(hasC(r) && hasM(r)) ? `<p class="mut">${hasC(r) ? 'Muse' : 'Claude'}はまだ調べていません。待ってから比べることもできます。</p>` : ''}` : ''}
      ${app && !held(r) && (checked(r) || doubt(r)) && (r.adopted || /^true$/i.test(r.ryu_checked)) ? `<div class="judge">${pick(r, 'none', 'やっぱり違う（サイトから外して調べ直す）', 'ng', 'サイトから外して、ClaudeとMuseに調べ直してもらいますか？')}</div>` : ''}
      ${r.name ? `<details class="cur"><summary>サイトに出す情報（${esc(r.name)}）</summary>
        <p class="rent">${yen(r.rent)}<small>管理費 ${yen(r.fee)}</small></p>
        <dl>
          <div><dt>敷金/礼金</dt><dd>${months(r.deposit_months)} / ${months(r.key_money_months)}</dd></div>
          <div><dt>間取り</dt><dd>${esc(r.plan || '—')}</dd></div>
          <div><dt>広さ</dt><dd>${r.area_m2 ? esc(r.area_m2) + '㎡' : '—'}</dd></div>
          <div><dt>築年数</dt><dd>${r.age_years !== '' ? esc(r.age_years) + '年' : '—'}</dd></div>
          <div><dt>駅</dt><dd>${esc(r.station ? r.station + '駅' + (r.walk_min ? ' 徒歩' + r.walk_min + '分' : '') : '—')}</dd></div>
          <div><dt>所在地</dt><dd>${esc(r.address || '—')}</dd></div>
        </dl></details>` : ''}
      ${r.memo ? `<p class="memo">${esc(r.memo)}</p>` : ''}
      <div class="btns">${todo(r) ? laterBtn(r, '1', 'あとでやる（一覧から外す）') : ''}<a class="btn" href="${sheetLink(r.row)}" target="_blank" rel="noopener">シートのこの行を開く</a></div>
    </div>
  </article>`).join('');

  const tab = (key, label) => `<a href="${esc(qs({ show: key, page: '' }))}" class="${show === key ? 'on' : ''}">${label}（${counts[key]}）</a>`;
  const posterNav = Object.keys(posterCounts).length ? `<nav class="pn"><span>投稿者：</span><a href="${esc(qs({ p: '', page: '' }))}" class="${!poster ? 'on' : ''}">すべて</a>${Object.entries(posterCounts).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<a href="${esc(qs({ p: k, page: '' }))}" class="${poster === k ? 'on' : ''}">${esc(k)}（${n}）</a>`).join('')}</nav>` : '';
  const periodNav = `<nav class="pn"><span>投稿日：</span>${[['', 'すべて'], [1, '1ヶ月'], [2, '2ヶ月'], [3, '3ヶ月'], [4, '4ヶ月'], [6, '半年'], [12, '1年']].map(([v, l]) => `<a href="${esc(qs({ m: v, page: '' }))}" class="${String(mon || '') === String(v) ? 'on' : ''}">${v ? '直近' + l : l}</a>`).join('')}</nav>`;
  const anaNav = `<nav class="pn ana"><span>分析：</span>${[['both', '両方終わった'], ['one', '片方だけ'], ['none', 'まだ'], ['', 'すべて']].map(([v, l]) => `<a href="${esc(qs({ a: v, page: '' }))}" class="${ana === v ? 'on' : ''}">${l}${v ? '（' + anaCounts[v] + '）' : ''}</a>`).join('')}</nav>`;
  const confNav = `<nav class="pn"><span>確度：</span>${[['', 'すべて'], ['高', '高'], ['中', '中'], ['低', '低'], ['特定できず', '特定できず'], ['まだ', 'まだ調べていない']].map(([v, l]) => `<a href="${esc(qs({ c: v, page: '' }))}" class="${conf === v ? 'on' : ''}">${l}${v ? '（' + (confCounts[v] || 0) + '）' : ''}</a>`).join('')}<span style="margin-left:8px">並び：</span><a href="${esc(qs({ o: '', page: '' }))}" class="${order !== 'new' ? 'on' : ''}">両方終わった・確度の高い順</a><a href="${esc(qs({ o: 'new', page: '' }))}" class="${order === 'new' ? 'on' : ''}">行の順</a></nav>`;
  const pager = pages > 1 ? `<div class="pg">${page > 1 ? `<a class="btn" href="${esc(qs({ page: page - 1 }))}">← 前の${PER}件</a>` : ''}<span>${Math.min(page, pages)} / ${pages}ページ（${filtered.length}件）</span>${page < pages ? `<a class="btn" href="${esc(qs({ page: page + 1 }))}">次の${PER}件 →</a>` : ''}</div>` : '';
  const html = `<!doctype html><html lang="ja"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>確認ページ｜家賃いくら？</title>
<link rel="preconnect" href="https://www.tiktok.com">
<style>
:root{--a:#E8453C;--card:#141414;--line:#2a2a2a;--sub:#bbb;--mut:#8a8a8a}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:#000;color:#fff;font:15px/1.6 -apple-system,"Hiragino Sans",sans-serif}
header{position:relative;background:#000;border-bottom:1px solid var(--line);padding:10px 14px}
header h1{margin:0 0 6px;font-size:17px}header h1 span{color:var(--a)}
nav{display:flex;gap:6px;flex-wrap:wrap}nav a{color:#ddd;text-decoration:none;border:1px solid #444;border-radius:16px;padding:4px 12px;font-size:13px}nav a.on{background:#fff;color:#111;border-color:#fff}
main{padding:12px;display:grid;gap:14px;max-width:1100px;margin:0 auto}
.c{background:var(--card);border:1px solid var(--line);border-radius:14px;overflow:hidden;display:grid;grid-template-columns:1fr}
.v{background:#0a0a0a;display:flex;justify-content:center}
.v iframe{width:min(340px,100%);aspect-ratio:9/16;max-height:68vh;border:0;display:block}
.vw{width:min(340px,100%);display:flex;flex-direction:column}
.fc{width:100%;aspect-ratio:9/16;max-height:46vh;border:0;background:#161616;color:#ddd;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;font:inherit;font-size:14px;cursor:pointer}
.fc{position:relative;overflow:hidden;padding:0}.fc .cv{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.fc .ov{position:relative;display:flex;flex-direction:column;align-items:center;gap:6px;background:rgba(0,0,0,.45);padding:10px 14px;border-radius:12px}.fc .ov small{color:#eee}
.fc .pl{width:64px;height:64px;border-radius:50%;background:#E8453C;color:#fff;display:flex;align-items:center;justify-content:center;font-size:26px;padding-left:4px}.fc small{color:#888;font-size:12px}
.vw iframe{width:100%}
.tt{display:flex;align-items:center;justify-content:center;min-height:44px;background:#fff;color:#111;font-weight:700;text-decoration:none;font-size:14px}
.ph{color:var(--mut);padding:40px}
.i{padding:12px 14px 14px}
.top{display:flex;gap:6px;flex-wrap:wrap;align-items:center;font-size:12px}.row{color:var(--mut)}
.b{border-radius:6px;padding:1px 8px;font-weight:700;font-size:12px}.b.ok{background:#173d22;color:#7be08f}.b.warn{background:#3d3412;color:#f2cf5b}.b.ng{background:#45181a;color:#ff8a80}
h2{margin:6px 0 2px;font-size:19px;line-height:1.3}
.rent{margin:0 0 8px;font-size:26px;font-weight:900}.rent small{font-size:13px;color:var(--sub);font-weight:400;margin-left:8px}
dl{margin:0 0 10px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 12px}dl div{display:flex;flex-direction:column}dt{font-size:11px;color:var(--mut)}dd{margin:0;font-size:14px}
details{background:#0d0d0d;border:1px solid var(--line);border-radius:10px;padding:8px 10px;margin-bottom:8px}summary{font-size:13px;color:var(--sub);cursor:pointer}details p{margin:6px 0 0;font-size:13px;color:#ddd}
.memo{font-size:12px;color:var(--sub);margin:0 0 10px}
.btns{display:flex;flex-wrap:wrap;gap:8px}.btn{flex:1 1 140px;text-align:center;min-height:44px;display:flex;align-items:center;justify-content:center;border-radius:10px;border:1px solid #444;color:#fff;text-decoration:none;font-weight:700;font-size:14px;padding:0 10px}.btn.main{background:var(--a);border-color:var(--a)}
.judge{display:flex;gap:8px;margin-bottom:8px;flex-wrap:wrap}.judge .btn{min-height:52px;font-size:15px}.judge .ok{background:#D97757;border-color:#D97757}.judge .ok2{background:#6B5CE7;border-color:#6B5CE7}.judge .ng{flex:1 1 120px;border-color:#7a2a2a;color:#ff8a80}
.two{display:grid;grid-template-columns:1fr;gap:8px;margin:8px 0}.ans{border:1px solid var(--line);border-radius:10px;padding:8px 10px;background:#0d0d0d}.ans.picked{border-color:#7be08f}.ans h3{margin:0 0 4px;font-size:13px;color:var(--sub)}.ans .nm{margin:0 0 8px;font-weight:700;font-size:16px}.ans .btn{min-height:40px}.ans details{margin:8px 0 0}
.mut{color:var(--mut);font-size:13px;margin:4px 0}.q2{margin:2px 0 6px;font-size:12px;color:var(--mut)}.judge .sim{flex:1 1 200px;background:#2a2412;border-color:#6a5a1a;color:#f2cf5b}.bl input.note{flex:1 1 100%;min-height:44px;border-radius:10px;border:1px solid #444;background:#0d0d0d;color:#fff;padding:8px 10px;font:inherit;font-size:14px}.judge .bldg{flex:1 1 160px;border-color:#2f5f8a;color:#9cc9f2}.judge .hold{flex:1 1 120px;border-color:#6a5a1a;color:#f2cf5b}.holdbox{background:#2a2412;color:#f2cf5b;border-radius:10px;padding:8px 10px;font-size:13px;margin:6px 0}.holdbox a{color:#fff}.q{margin:6px 0;font-weight:700}.cur{margin-top:8px}
@media(min-width:900px){.two{grid-template-columns:1fr 1fr}}
.empty,.err{color:var(--sub);text-align:center;padding:40px 10px}.err{color:#ff8a80}
.v{position:static}.v iframe{max-height:60vh}
.pics{display:flex;gap:4px;overflow-x:auto;margin:0 0 8px;padding-bottom:4px;scroll-snap-type:x mandatory}.pics img{height:150px;width:auto;border-radius:6px;flex:none;scroll-snap-align:start;cursor:zoom-in;background:#222}
.pn{display:flex;flex-wrap:nowrap;gap:6px;overflow-x:auto;margin-top:6px;white-space:nowrap;align-items:center;-webkit-overflow-scrolling:touch;scrollbar-width:none}.pn::-webkit-scrollbar{display:none}.pn a,.pn span{flex:none}
.flt{margin-top:8px;background:#0d0d0d;border:1px solid var(--line);border-radius:10px;padding:6px 10px}.flt summary{font-size:13px;color:#ddd;cursor:pointer}.flt summary b{color:#ff8a80;font-weight:700}.pn span{font-size:12px;color:var(--mut)}.pn.ana{margin-top:8px}.pn.ana a{font-size:13px;padding:4px 12px}.pn a{color:#ccc;text-decoration:none;border:1px solid #333;border-radius:14px;padding:2px 10px;font-size:12px}.pn a.on{background:#E8453C;border-color:#E8453C;color:#fff}
.pg{display:flex;gap:8px;align-items:center;justify-content:center;flex-wrap:wrap;color:var(--sub);font-size:13px}.pg .btn{flex:0 1 160px}
.fr{padding:6px 6px 8px;background:#111}.fr p{margin:0 0 4px;font-size:12px;color:var(--sub)}.pics.st img{height:120px}
.bldg{margin:-4px 0 8px;padding:6px 8px;border-radius:8px;background:#2a2412;color:#f2cf5b;font-size:12px;font-weight:700}
.warnbox{background:#45181a;color:#ffb4ae;border-radius:10px;padding:8px 10px;font-size:13px;margin:6px 0}
#lb{position:fixed;inset:0;background:rgba(0,0,0,.92);z-index:50;display:none;align-items:center;justify-content:center;flex-direction:column}#lb.on{display:flex}#lb img{max-width:100vw;max-height:82vh;object-fit:contain}#lb p{color:#ccc;font-size:13px;margin:8px}
@media(min-width:760px){.fc{max-height:none}.c{grid-template-columns:340px 1fr}.v{position:relative;top:0}.v iframe{max-height:none;position:sticky;top:16px}.pics img{height:190px}}
.cmt{margin:6px 0 8px}.cmt summary small{margin-left:6px;color:#888;font-size:11px}.cmt ul{list-style:none;margin:6px 0 0;padding:0;display:grid;gap:4px;max-height:320px;overflow:auto}.cmt li{font-size:13px;color:#ddd;background:#111;border-radius:8px;padding:6px 8px;word-break:break-word}.cmt li.own{background:#2a2412;color:#f2cf5b;font-weight:700}.simsel{margin:4px 0 8px;border:1px solid var(--line);border-radius:10px;padding:8px 10px;background:#0d0d0d}.simsel summary{font-size:13px;font-weight:700;color:#f2cf5b}.simsel .ss{display:flex;gap:8px;align-items:flex-start;padding:8px 0;font-size:14px;border-bottom:1px solid #1f1f1f}.simsel .ss input{width:22px;height:22px;flex:none;margin:0}.simsel .ss a{color:#9cc2ff;font-size:12px}.facts{margin:0 0 8px;padding:8px 10px;border-radius:10px;background:#16202b;display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline}.facts b{font-size:15px;color:#fff}.facts span{font-size:14px;color:#9cc9f2;font-weight:700}.facts small{width:100%;font-size:12px;color:#aaa}.judge .both{flex:1 1 100%;background:#1f5f33;border-color:#2e8a4b;color:#fff}.top .lt{flex:none;width:auto;min-height:32px;margin-left:auto;padding:0 14px;font-size:13px;border-radius:16px;border-color:#5a6b80;color:#c8d6e8}.btns .lt{border-color:#5a6b80;color:#c8d6e8}.lt.back{border-color:#2f5f8a;color:#9cc9f2}.b.later{background:#1d2a38;color:#9cc9f2}</style><style>.pend{margin:8px 12px 0;padding:6px 10px;border-radius:10px;background:#16202b;color:#9cc9f2;font-size:13px}.pend.late{background:#45181a;color:#ffb4ae}.laterbox{background:#16202b;color:#9cc9f2;border-radius:10px;padding:8px 10px;font-size:13px;margin:6px 0}</style></head><body>
<header><h1>確認ページ <span>（Ryuさん専用）</span></h1>
<nav>${tab('todo', 'まだ判定していない')}${tab('later', 'あとで')}${tab('sim', '似た物件で掲載中')}${tab('hold', '保留中')}${tab('done', '判定済み')}${tab('all', 'すべて')}<a href="/add" style="border-color:#E8453C;color:#ff8a80">＋ 動画を追加</a><a href="/ask">投稿者に聞く</a></nav>${anaNav}<details class="flt"><summary>絞り込み：<b>${esc([poster || '全員', mon ? '直近' + mon + 'ヶ月' : '全期間', conf ? '確度 ' + conf : '全確度', order === 'new' ? '行の順' : '両方終わった・確度の高い順'].join('・'))}</b>（タップで変更）</summary>${posterNav}${periodNav}${confNav}</details></header>
${pending.length ? `<p class="pend${oldestMin >= 15 ? ' late' : ''}">シートへの反映待ち：${pending.length}件${oldestMin >= 15 ? `（いちばん古いものが${oldestMin}分前から止まっています）` : '（5分ごとに反映されます）'}</p>` : ''}<main data-show="${esc(show)}">${error ? `<p class="err">${esc(error)}</p>` : (cards ? cards + pager : '<p class="empty">ここに表示する物件はありません。</p>')}</main>
<div id="lb"><img alt=""><p>写真をタップで閉じる／左右にスワイプで次の写真</p></div>
<script>{
const lb=document.getElementById('lb'),lbi=lb.querySelector('img');let cur=[],idx=0;
const show=()=>{lbi.src=cur[idx];lb.classList.add('on');};
lb.addEventListener('click',()=>lb.classList.remove('on'));
let sx=0;lb.addEventListener('touchstart',e=>{sx=e.touches[0].clientX},{passive:true});
lb.addEventListener('touchend',e=>{const dx=e.changedTouches[0].clientX-sx;if(Math.abs(dx)>40){e.preventDefault();idx=(idx+(dx<0?1:-1)+cur.length)%cur.length;show();}});
const fill=async box=>{
  const src=box.dataset.src;
  try{
    const r=await fetch('/api/photos?url='+encodeURIComponent(src),{credentials:'same-origin'});
    const d=await r.json();
    const f=d.facts||{};const fl=[f.plan,f.area,f.floor,f.age,f.dir].filter(Boolean);
    if(fl.length||f.rent){const p=document.createElement('p');p.className='facts';p.innerHTML='<b>'+fl.join(' · ')+'</b>'+(f.rent?'<span>'+f.rent+(f.fee?'（管理費 '+f.fee+'）':'')+'</span>':'')+(f.addr?'<small>'+f.addr+'</small>':'');box.before(p);}
    if(!d.photos||!d.photos.length){box.innerHTML='<span class="mut">写真を取得できませんでした（下のボタンから開いてください）</span>';return;}
    box.innerHTML='';
    d.photos.forEach((u,i)=>{const im=document.createElement('img');im.loading='lazy';im.referrerPolicy='no-referrer';im.src=u;im.alt='';im.onerror=()=>im.remove();
      im.addEventListener('click',()=>{cur=[...box.querySelectorAll('img')].map(x=>x.src);idx=cur.indexOf(im.src);show();});box.appendChild(im);});
  }catch(e){box.innerHTML='<span class="mut">写真を取得できませんでした</span>';}
};
let on=null;
const close=()=>{if(!on)return;const f=on.querySelector('iframe');if(f){const b=on._fc;f.replaceWith(b);}on=null;};
document.querySelectorAll('.fc').forEach(b=>b.addEventListener('click',()=>{close();const w=b.parentNode;w._fc=b;
  const f=document.createElement('iframe');f.src='https://www.tiktok.com/player/v1/'+b.dataset.id+'?autoplay=1&rel=0&description=0&music_info=0';
  f.allow='autoplay; fullscreen';f.title='TikTokの動画';f.style.cssText='aspect-ratio:9/16;border:0;display:block;max-height:'+(innerWidth<760?'46vh':'none');
  b.replaceWith(f);on=w;}));
const io=new IntersectionObserver(es=>es.forEach(en=>{if(en.isIntersecting){io.unobserve(en.target);fill(en.target);}}),{rootMargin:'400px'});
document.querySelectorAll('.pics:not(.st)').forEach(b=>io.observe(b));
document.querySelectorAll('.pics.st').forEach(box=>box.querySelectorAll('img').forEach(im=>im.addEventListener('click',()=>{cur=[...box.querySelectorAll('img')].map(x=>x.src);idx=cur.indexOf(im.src);show();})));
}</script>
<script>
const DK='yi_done';const dget=()=>{try{return JSON.parse(localStorage.getItem(DK)||'{}')}catch(_){return{}}};const dset=(row)=>{try{const d=dget(),n=Date.now();for(const k in d)if(n-d[k]>20*60e3)delete d[k];d[row]=n;localStorage.setItem(DK,JSON.stringify(d))}catch(_){}};
const SK='yi_simmove';const sget=()=>{try{return JSON.parse(localStorage.getItem(SK)||'{}')}catch(_){return{}}};const sset=(row,tab)=>{try{const d=sget(),n=Date.now();for(const k in d)if(n-d[k].t>20*60e3)delete d[k];d[row]={t:n,hide:tab};localStorage.setItem(SK,JSON.stringify(d))}catch(_){}};
const SHOW=(document.querySelector('main')||{}).dataset?.show||'todo';
(()=>{const d=sget(),n=Date.now();document.querySelectorAll('article').forEach(a=>{const el=a.querySelector('[data-row]');if(!el)return;const x=d[el.dataset.row];if(x&&n-x.t<20*60e3&&x.hide.split(',').includes(SHOW))a.remove()})})();
(()=>{const d=dget(),n=Date.now();document.querySelectorAll('[data-row]').forEach(el=>{const t=d[el.dataset.row];if(t&&n-t<20*60e3){const a=el.closest('article');if(a)a.remove()}})})();
(()=>{const toast=(m,ok)=>{let t=document.getElementById('toast');if(!t){t=document.createElement('div');t.id='toast';document.body.appendChild(t)}t.textContent=m;t.className=ok?'ok':'ng';t.style.opacity=1;clearTimeout(t._h);t._h=setTimeout(()=>t.style.opacity=0,2600)};
const fade=card=>{if(!card)return;card.style.transition='opacity .4s, max-height .5s';card.style.overflow='hidden';card.style.maxHeight=card.offsetHeight+'px';requestAnimationFrame(()=>{card.style.opacity=0;card.style.maxHeight='0px'});setTimeout(()=>card.remove(),550)};
document.addEventListener('click',async e=>{const b=e.target.closest('button.lt');if(!b)return;e.preventDefault();const old=b.textContent;b.disabled=true;b.textContent='送信中…';
try{const r=await fetch('/api/later',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:b.dataset.id,on:b.dataset.on})});const j=await r.json();
if(j.ok){toast(j.message,true);fade(b.closest('article'))}else{toast(j.message||'うまくいきませんでした',false);b.disabled=false;b.textContent=old}}catch(_){toast('通信に失敗しました',false);b.disabled=false;b.textContent=old}});
document.addEventListener('click',async e=>{const b=e.target.closest('button.act');if(!b)return;e.preventDefault();if(b.dataset.confirm&&!confirm(b.dataset.confirm))return;
const card=b.closest('article');const body={action:b.dataset.action,row:b.dataset.row,side:b.dataset.side};const nt=b.closest('.bl')&&b.closest('.bl').querySelector('input.note');if(nt&&nt.value.trim())body.text=nt.value.trim();if(b.dataset.side==='simsel'){const v=[...b.closest('.simsel').querySelectorAll('input[type=checkbox]:checked')].map(i=>i.value);body.text=v.length?v.join(','):'none';}b.disabled=true;const old=b.textContent;b.textContent='送信中…';
try{const r=await fetch('/api/act',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const j=await r.json();
const mv=j.ok&&((b.dataset.side==='similar'&&(SHOW==='todo'||SHOW==='later'))||(b.dataset.side==='unsimilar'&&SHOW==='sim'));
if(mv){toast(b.dataset.side==='similar'?'似た物件として載せました（「似た物件で掲載中」に移ります）':'似た物件の掲載をやめました（「まだ判定していない」に戻ります）',true);sset(body.row,b.dataset.side==='similar'?'todo,later':'sim');fade(card);return}
if(j.ok&&b.dataset.keep){toast('「'+old+'」で記録しました',true);b.textContent='✓ '+old;return}
if(j.ok){toast(j.message||'「'+old+'」で記録しました',true);dset(body.row);if(card){card.style.transition='opacity .4s, max-height .5s';card.style.overflow='hidden';card.style.maxHeight=card.offsetHeight+'px';requestAnimationFrame(()=>{card.style.opacity=0;card.style.maxHeight='0px'});setTimeout(()=>card.remove(),550)}}
else if(j.needAuth){location.href='/api/act?'+new URLSearchParams(Object.entries(body).filter(([,v])=>v))}
else{toast(j.message||'うまくいきませんでした',false);b.disabled=false;b.textContent=old}}catch(_){toast('通信に失敗しました',false);b.disabled=false;b.textContent=old}});})();
</script>
<style>#toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);max-width:90vw;padding:10px 16px;border-radius:12px;font-size:14px;font-weight:700;z-index:50;opacity:0;transition:opacity .3s;pointer-events:none}#toast.ok{background:#1f5f33;color:#fff}#toast.ng{background:#7a1f1f;color:#fff}button.btn{font:inherit;cursor:pointer;background:transparent;color:#fff;width:100%}</style>
</body></html>`;
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' } });
}
