/**
 * 家賃いくら？ 動画チェック（スプレッドシートの Apps Script に貼り付けて使う）
 *
 * 1. 短いURL（vt.tiktok.com/…）を貼ると、長いURL（@アカウント名/video/数字）に自動で書き換える
 * 2. 6時間おきに、TikTok公式の埋め込み用API（oEmbed）で動画が見られるかを確認する
 *    ・見られる動画           → 動画の状態「OK」
 *    ・2回続けて見られない動画 → 動画の状態「見られない」（サイトから自動で消える）
 *    1回だけの失敗は一時的なエラーのこともあるので「見られない？」にして、次の確認で確定する
 *
 * 3. 同じタイミングで、出典1（SUUMO・HOME'Sなど賃貸ポータルの部屋のページ）を開いて、募集中かを確認する
 *    ・掲載中 / 掲載終了 / ページが見つからない / 確認できず を「掲載ページの状態」列に書く
 *
 * ※このファイルは「本体」。Apps Script には貼らない。
 *   Apps Script に貼った「ローダー」が、実行のたびにサイトからこの本体を読み込んで動かす。
 *   なので、ここを直してGitHubに上げれば、Apps Script側は何もしなくても最新になる。
 */

const SHEET_NAME = '物件リスト';
const HEADER_URL = 'TikTok URL';      // この文字で始まる見出しの列
const HEADER_STATE = '動画の状態';
const HEADER_CHECKED = '動画の確認日時';
const STATE_OK = 'OK';
const STATE_MAYBE = '見られない？';
const STATE_GONE = '見られない';
const HEADER_SOURCE = '出典1';             // この文字で始まる見出しの列（賃貸ポータルの部屋のページ）
const HEADER_LISTING = '掲載ページの状態';
const HEADER_LISTING_CHECKED = '掲載ページの確認日時';
const HEADER_LAST_CONFIRMED = '募集状況の最終確認日';
const LISTING_LIVE = '掲載中';
const LISTING_ENDED = '掲載終了';
const LISTING_NOT_FOUND = 'ページが見つからない';
const LISTING_UNKNOWN = '確認できず';
const LISTING_BUILDING = '建物ページ（募集終了）';
// 部屋の募集が終わったときに出典にする「建物のページ」（HOME'Sの建物アーカイブ、SUUMOライブラリー、SUUMOの建物ページ）
const BUILDING_PAGE = /homes\.co\.jp\/archive\/|suumo\.jp\/library\/|suumo\.jp\/chintai\/jnc_\d+\/?$/;
// 出典1として認める賃貸ポータル（部屋の詳細ページのみ）
const PORTALS = /^https?:\/\/([a-z0-9-]+\.)*(suumo\.jp|homes\.co\.jp|athome\.co\.jp|chintai\.net|realestate\.yahoo\.co\.jp|house\.goo\.ne\.jp|eheya\.net|apamanshop\.com|able\.co\.jp|minimini\.jp)\//i;

/** 最初に1回だけ実行：自動の仕組みを設定して、すぐに1回確認する */
function はじめに実行() {
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('checkVideos').timeBased().everyMinutes(5).create();
  ScriptApp.newTrigger('whenEdited').forSpreadsheet(SpreadsheetApp.getActive()).onEdit().create();
  PropertiesService.getScriptProperties().setProperty('trigger_v', '2');
  PropertiesService.getScriptProperties().setProperty('last_heavy_check', String(Date.now()));
  checkVideosNow_();
}

/** URL列に貼った短いURLを、その場で長いURLに書き換える */
function whenEdited(e) {
  const range = e && e.range;
  if (!range || range.getSheet().getName() !== SHEET_NAME || range.getRow() < 2) return;
  const cols = findColumns(range.getSheet());
  if (range.getColumn() > cols.url || range.getLastColumn() < cols.url) return;
  const cell = range.getSheet().getRange(range.getRow(), cols.url, range.getNumRows(), 1);
  const values = cell.getValues();
  let changed = false;
  values.forEach(row => {
    const longUrl = toLongUrl(String(row[0]).trim());
    if (longUrl && longUrl !== row[0]) { row[0] = longUrl; changed = true; }
  });
  if (changed) cell.setValues(values);
  fillPosters_(range.getSheet());
}

/** URLから投稿者（@名前）を取り出して、投稿者の列が空の行に書く */
function fillPosters_(sheet) {
  const header = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(String);
  const pCol = header.indexOf('投稿者') + 1;
  const uCol = findColumns(sheet).url;
  const last = sheet.getLastRow();
  if (!pCol || last < 2) return;
  const urls = sheet.getRange(2, uCol, last - 1, 1).getValues();
  const range = sheet.getRange(2, pCol, last - 1, 1);
  const vals = range.getValues();
  let changed = false;
  vals.forEach((r, i) => {
    if (String(r[0]).trim()) return;
    const m = String(urls[i][0]).match(/tiktok\.com\/(@[^/?#\s]+)/);
    if (m) { r[0] = m[1]; changed = true; }
  });
  if (changed) range.setValues(vals);
}

/** すべての行のURLを整えて、動画が見られるかを確認する */
function checkVideos() {
  // 5分ごとに動く：確認ページで押されたボタンをシートに書く。動画と掲載ページの確認は6時間ごと（メニューから押したときは毎回）
  ensureFastTrigger_();
  try { pullActions_(); } catch (err) { console.log('pullActions_: ' + err); }
  try { saveLateAnswers_(); } catch (err) { console.log('saveLateAnswers_: ' + err); }
  let manual = false;
  try { SpreadsheetApp.getUi(); manual = true; } catch (_) {}
  const props = PropertiesService.getScriptProperties();
  const last = Number(props.getProperty('last_heavy_check') || 0);
  if (!manual && Date.now() - last < 6 * 3600 * 1000 - 60 * 1000) return;
  props.setProperty('last_heavy_check', String(Date.now()));
  checkVideosNow_();
}

/** 自動実行を「5分ごと」にそろえる（1回だけ実行される） */
function ensureFastTrigger_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('trigger_v') === '2') return;
  const triggers = ScriptApp.getProjectTriggers();
  triggers.filter(t => t.getHandlerFunction() === 'checkVideos').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('checkVideos').timeBased().everyMinutes(5).create();
  if (!triggers.some(t => t.getHandlerFunction() === 'whenEdited')) ScriptApp.newTrigger('whenEdited').forSpreadsheet(SpreadsheetApp.openById(SPREADSHEET_ID)).onEdit().create();
  props.setProperty('trigger_v', '2');
}

/**
 * 正解を選んだあとに、もう一方のAIが答えを出したとき：違う物件なら「似た物件」に保存する（同じ物件なら保存しない）
 * 例：Claudeを正解にした行で、あとからMuseが答えを書いた → Museの答えを「似た物件2」へ
 */
function saveLateAnswers_() {
  const sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(SHEET_NAME);
  const values = sheet.getDataRange().getValues();
  const head = values[0].map(String);
  const c = name => head.findIndex(h => h.indexOf(name) === 0);
  const COL = {
    ay: c('どちらが正しい'), s1: c('似た物件1'), s2: c('似た物件2'), name: c('建物名'), src: c('出典1'),
    Claude: { n: c('Claude：物件名'), u: c('Claude：一番近い'), k: c('Claude：確度'), e: c('Claude：根拠') },
    Muse: { n: c('Muse：物件名'), u: c('Muse：一番近い'), k: c('Muse：確度'), e: c('Muse：根拠') },
  };
  if (COL.ay < 0 || COL.s1 < 0 || COL.s2 < 0) return;
  const key = u => (String(u).match(/bc[=_](\d+)/) || [])[1] || String(u).replace(/[?#].*$/, '').replace(/\/$/, '');
  const norm = n => String(n || '').replace(/（[^）]*）/g, '').normalize('NFKC').replace(/\s+/g, '').toLowerCase();
  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    const ay = String(row[COL.ay] || '');
    const picked = ay.indexOf('Claude') === 0 ? 'Claude' : ay.indexOf('Muse') === 0 ? 'Muse' : '';
    if (!picked) continue;
    const other = picked === 'Claude' ? 'Muse' : 'Claude';
    const slotCol = other === 'Claude' ? COL.s1 : COL.s2;
    if (String(row[slotCol] || '')) continue;                     // もう保存してある
    const o = COL[other];
    const url = String(row[o.u] || '').trim();
    const conf = String(row[o.k] || '');
    if (!/^https?:\/\//.test(url) || !conf || /調査中/.test(conf)) continue;   // まだ答えが出ていない
    // 正解として採用した物件（出典1・建物名、なければ採用した方のAIの答え）と同じなら保存しない
    const pu = String(row[COL.src] || row[COL[picked].u] || '');
    const pn = String(row[COL.name] || row[COL[picked].n] || '');
    const buildingOnly = ay.indexOf('（建物のみ）') >= 0;
    if ((pu && key(pu) === key(url)) || (norm(pn) && norm(pn) === norm(row[o.n]))) continue;
    if (buildingOnly && norm(pn) && norm(row[o.n]).indexOf(norm(pn)) >= 0) continue;
    const text = [other, String(row[o.n] || '似た物件').trim(), url, conf, String(row[o.e] || '').replace(/｜/g, '／').trim().slice(0, 1500)].join('｜');
    sheet.getRange(i + 1, slotCol + 1).setValue(text);
  }
}

/** 確認ページ・投稿者に聞くページで押されたボタンを取りに行って、シートに書く */
function pullActions_() {
  if (typeof YI_ACT_KEY === 'undefined') return;
  const base = 'https://yachin-ikura.pages.dev/api/act-queue';
  const res = UrlFetchApp.fetch(base, { headers: { 'X-YI-Act-Key': YI_ACT_KEY }, muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) return;
  const items = (JSON.parse(res.getContentText()).items) || [];
  if (!items.length) return;
  const done = [];
  JSON_MODE = true;
  items.forEach(it => {
    try {
      const row = parseInt(it.row, 10);
      if (it.action === 'pick') pick_(row, String(it.side || ''), String(it.text || ''));
      else if (it.action === 'asked' || it.action === 'info') ownerAsk_(row, it.action, String(it.text || ''), it.on);
      done.push(it.id);
    } catch (err) { console.log('action ' + it.id + ': ' + err); }
  });
  JSON_MODE = false;
  if (done.length) UrlFetchApp.fetch(base, { method: 'post', contentType: 'application/json', headers: { 'X-YI-Act-Key': YI_ACT_KEY }, payload: JSON.stringify({ done }), muteHttpExceptions: true });
}

function checkVideosNow_() {
  const sheet = SpreadsheetApp.getActive().getSheetByName(SHEET_NAME);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return;
  fillPosters_(sheet);
  const cols = findColumns(sheet);
  const rows = lastRow - 1;
  const urlRange = sheet.getRange(2, cols.url, rows, 1);
  const urls = urlRange.getValues();
  const results = sheet.getRange(2, cols.state, rows, 2).getValues();
  const now = new Date();
  let urlChanged = false;

  for (let i = 0; i < rows; i++) {
    let url = String(urls[i][0]).trim();
    if (!url || !/tiktok\.com\//.test(url)) continue;

    const longUrl = toLongUrl(url);
    if (longUrl && longUrl !== url) { urls[i][0] = longUrl; url = longUrl; urlChanged = true; }

    const found = isVideoAvailable(url);   // true / false / null（判定できず）
    if (found !== null) {
      const before = results[i][0];
      results[i][0] = found ? STATE_OK
        : (before === STATE_MAYBE || before === STATE_GONE) ? STATE_GONE : STATE_MAYBE;
      results[i][1] = now;
    }
    Utilities.sleep(800);                  // TikTokに負担をかけないよう間を空ける
  }

  if (urlChanged) urlRange.setValues(urls);
  sheet.getRange(2, cols.state, rows, 2).setValues(results);

  checkListings(sheet, rows, now);
}

/**
 * 出典1（SUUMO・HOME'Sなど賃貸ポータルの部屋のページ）がまだ募集中かを確かめる
 *   掲載中              → ページがあり、賃料が載っている（募集状況の最終確認日も今日にする）
 *   掲載終了            → ページはあるが「掲載が終了しました」などと出ている
 *   ページが見つからない → 404など、ページ自体がない
 *   確認できず          → サイト側に弾かれた等で判定できない（自分で開いて確かめる）
 */
function checkListings(sheet, rows, now) {
  const header = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(String);
  const src = header.findIndex(h => h.startsWith(HEADER_SOURCE)) + 1;
  const st = header.indexOf(HEADER_LISTING) + 1;
  const lastConfirmed = header.indexOf(HEADER_LAST_CONFIRMED) + 1;
  if (!src || !st || header[st] !== HEADER_LISTING_CHECKED) return;   // 列がまだ無いシートでは何もしない

  const sources = sheet.getRange(2, src, rows, 1).getValues();
  const out = sheet.getRange(2, st, rows, 2).getValues();
  const confirmed = lastConfirmed ? sheet.getRange(2, lastConfirmed, rows, 1).getValues() : null;

  for (let i = 0; i < rows; i++) {
    const url = String(sources[i][0]).trim();
    if (!url) { out[i][0] = ''; out[i][1] = ''; continue; }
    if (!PORTALS.test(url)) {
      out[i][0] = '対象外のサイト'; out[i][1] = now; continue;
    }
    if (BUILDING_PAGE.test(url)) {           // 募集が終わって建物のページにした行
      out[i][0] = LISTING_BUILDING; out[i][1] = now; continue;
    }
    const result = checkListingPage(url);
    if (result) {
      out[i][0] = result;
      if (result === LISTING_LIVE && confirmed) confirmed[i][0] = now;
    } else if (!out[i][0]) {
      out[i][0] = LISTING_UNKNOWN;
    }
    out[i][1] = now;
    Utilities.sleep(1500);                 // 掲載サイトに負担をかけないよう間を空ける
  }

  sheet.getRange(2, st, rows, 2).setValues(out);
  if (confirmed) sheet.getRange(2, lastConfirmed, rows, 1).setValues(confirmed);
}

/** 1ページを開いて判定する。判定できないときは null */
function checkListingPage(url) {
  const ended = /掲載(が|を)?終了|掲載期間が終了|公開(が|を)終了|お探しの(物件|お部屋|ページ)は見つかりません|ページが見つかりません|ご指定の物件は存在しません|この物件は現在掲載されていません/;
  try {
    let next = url;
    for (let hop = 0; hop < 4; hop++) {
      const res = UrlFetchApp.fetch(next, {
        followRedirects: false,
        muteHttpExceptions: true,
        headers: { 'Accept-Language': 'ja' },
      });
      const code = res.getResponseCode();
      if (code === 404 || code === 410) return LISTING_NOT_FOUND;
      if (code >= 300 && code < 400) {
        const h = res.getAllHeaders();
        let loc = h.Location || h.location;
        if (Array.isArray(loc)) loc = loc[0];
        if (!loc) return null;
        next = /^https?:/.test(loc) ? loc : next.match(/^https?:\/\/[^/]+/)[0] + (loc.startsWith('/') ? loc : '/' + loc);
        continue;                          // 転送先でもう一度判定
      }
      if (code !== 200) return null;       // 403・429・5xxは判定しない
      const html = res.getContentText('UTF-8');
      if (ended.test(html)) return LISTING_ENDED;
      if (/賃料|家賃/.test(html) && /万円/.test(html)) {
        // 転送されて別のページに着いたときは、部屋のページか判断できないので「確認できず」
        return next === url ? LISTING_LIVE : null;
      }
      return null;
    }
  } catch (e) { /* 判定できず */ }
  return null;
}

/** 見出しから列の位置を探す */
function findColumns(sheet) {
  const header = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(String);
  const url = header.findIndex(h => h.startsWith(HEADER_URL)) + 1;
  const state = header.indexOf(HEADER_STATE) + 1;
  const checked = header.indexOf(HEADER_CHECKED) + 1;
  if (!url || !state || checked !== state + 1) {
    throw new Error('見出し「TikTok URL」「動画の状態」「動画の確認日時」が見つかりません。');
  }
  return { url, state };
}

/** 短いURLをたどって、https://www.tiktok.com/@アカウント名/video/数字 の形にする */
function toLongUrl(url) {
  if (!url) return null;
  const clean = u => {
    const m = u.match(/^https?:\/\/(?:www\.|m\.)?tiktok\.com\/(@[^/?#]+)\/video\/(\d+)/);
    return m ? `https://www.tiktok.com/${m[1]}/video/${m[2]}` : null;
  };
  if (clean(url)) return clean(url);
  if (!/^https?:\/\/(vt|vm)\.tiktok\.com\//.test(url) && !/tiktok\.com\/t\//.test(url)) return null;
  try {
    let next = url;
    for (let hop = 0; hop < 5; hop++) {
      const res = UrlFetchApp.fetch(next, { followRedirects: false, muteHttpExceptions: true });
      const headers = res.getAllHeaders();
      const loc = headers.Location || headers.location;
      if (!loc) return null;
      next = Array.isArray(loc) ? loc[0] : loc;
      if (clean(next)) return clean(next);
    }
  } catch (e) { /* たどれなかったときはそのまま */ }
  return null;
}

/** oEmbedで動画が見られるか確かめる */
function isVideoAvailable(url) {
  try {
    const res = UrlFetchApp.fetch(
      'https://www.tiktok.com/oembed?url=' + encodeURIComponent(url),
      { muteHttpExceptions: true, followRedirects: true }
    );
    const code = res.getResponseCode();
    if (code === 200) {
      const data = JSON.parse(res.getContentText());
      return Boolean(data && data.html);
    }
    if (code === 400 || code === 403 || code === 404) return false;
    return null;                           // 429（混雑）や5xxは次回に持ち越し
  } catch (e) {
    return null;
  }
}

/* ───────────────────────────────────────────────────────────
 * 確認ページの「OK」「違う」ボタン用（ウェブアプリとしてデプロイして使う）
 *   デプロイの設定：次のユーザーとして実行＝自分／アクセスできるユーザー＝自分のみ
 *   → Ryuさん本人がGoogleにログインしているときだけ動く
 * ─────────────────────────────────────────────────────────── */
const SPREADSHEET_ID = '1G94Mw0RNNZ9VV5q-PRPlaCBVl1vE0Mtw04NSIc6rsSc';
const CHECK_PAGE_URL = 'https://yachin-ikura.pages.dev/check';

var JSON_MODE = false;
function doGet(e) {
  const p = (e && e.parameter) || {};
  JSON_MODE = p.format === 'json';
  try { ensureFastTrigger_(); } catch (_) {}
  // 合言葉がないアクセスは受け付けない（確認ページのサーバーだけが知っている）
  if (typeof YI_ACT_KEY !== 'undefined' && p.action && p.action !== 'add' && p.key !== YI_ACT_KEY) return resultPage_('合言葉がありません。確認ページから操作してください。', false);
  if (p.action === 'add') return addUrl_(String(p.url || ''));
  if (p.action === 'pick') return pick_(parseInt(p.row, 10), String(p.side || ''), String(p.text || ''));
  if (p.action === 'asked' || p.action === 'info') return ownerAsk_(parseInt(p.row, 10), p.action, String(p.text || ''), p.on);
  const row = parseInt(p.row, 10);
  const action = p.action;
  if (!row || row < 2 || (action !== 'ok' && action !== 'ng')) {
    return resultPage_('うまく受け取れませんでした。確認ページからもう一度押してください。', false);
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(SHEET_NAME);
    const header = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(String);
    const col = name => header.findIndex(h => h.startsWith(name)) + 1;
    const set = (name, value) => { const c = col(name); if (c) sheet.getRange(row, c).setValue(value); };
    const get = name => { const c = col(name); return c ? sheet.getRange(row, c).getValue() : ''; };
    const name = get('建物名') || '（建物名なし）';
    const today = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd');

    if (action === 'ok') {
      set('Ryu確認', true);
      set('サイトに表示', true);
      set('ステータス', '公開中');
      if (!get('確認日')) set('確認日', today);
      if (!get('公開日')) set('公開日', today);
      return resultPage_(`${row}行目「${name}」をOKにしました。サイトに表示されます（反映まで数分）。`, true);
    }
    // 違う：AIに調べ直してもらう
    set('Ryu確認', false);
    set('サイトに表示', false);
    set('ステータス', '未調査');
    set('担当', '');
    set('着手日時', '');
    set('備考', `【再調査】Ryuさんが「動画と違う」と判断（${today}）。${get('備考') || ''}`);
    return resultPage_(`${row}行目「${name}」を「違う」にしました。調べ直しに回します。`, true);
  } finally {
    lock.releaseLock();
  }
}

/** 確認ページの「Claudeが正しい／Museが正しい／どちらも違う」 */
function pick_(row, side, note) {
  if (!row || row < 2 || ['claude', 'muse', 'none', 'hold', 'similar', 'unsimilar', 'claude_bldg', 'muse_bldg', 'simsel', 'both'].indexOf(side) < 0) {
    return resultPage_('うまく受け取れませんでした。確認ページからもう一度押してください。', false);
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(SHEET_NAME);
    const header = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(String);
    const col = name => header.findIndex(h => h.startsWith(name)) + 1;
    const set = (name, value) => { const c = col(name); if (c) sheet.getRange(row, c).setValue(value); };
    const get = name => { const c = col(name); return c ? sheet.getRange(row, c).getValue() : ''; };
    const today = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd');
    const bc = u => (String(u).match(/bc[=_](\d+)/) || [])[1] || String(u);
    // どちらも正しい（同じ部屋）：確度の高い方の答え（同じならClaude）を採用し、もう一方は似た物件にしない
    let both = false;
    if (side === 'both') {
      both = true;
      const rank = { '高': 3, '中': 2, '低': 1 };
      side = (rank[String(get('Muse：確度'))] || 0) > (rank[String(get('Claude：確度'))] || 0) ? 'muse' : 'claude';
    }

    const c = `${get('Claude：物件名') || '特定できず'}${get('Claude：一番近い') ? '（' + get('Claude：一番近い') + '）' : ''}`;
    const m = `${get('Muse：物件名') || '特定できず'}${get('Muse：一番近い') ? '（' + get('Muse：一番近い') + '）' : ''}`;
    // ClaudeとMuseの答え（違っていても似ている物件）を「似た物件1（Claude）・2（Muse）」に保存しておく。答えがない方は前の保存をそのまま残す
    // 形：AI名｜物件名｜URL｜確度｜根拠
    const slot = { Claude: '似た物件1', Muse: '似た物件2' };
    const answerOf = w => {
      const u = String(get(w + '：一番近い') || '').trim();
      if (!/^https?:\/\//.test(u)) return null;
      return { url: u, text: [w, String(get(w + '：物件名') || '似た物件').trim(), u, String(get(w + '：確度') || '').trim(), String(get(w + '：根拠') || '').replace(/｜/g, '／').trim().slice(0, 1500)].join('｜') };
    };
    const saveSimilar = (except, onlyEmpty) => ['Claude', 'Muse'].forEach(w => {
      if (w === except) return;
      if (onlyEmpty && get(slot[w])) return;
      const a = answerOf(w);
      if (a) set(slot[w], a.text);
    });
    if (side === 'claude_bldg' || side === 'muse_bldg') {
      // 建物は合っているが、部屋（階・間取り）が違う：建物として採用し、合う部屋はAIに探し直してもらう
      const bw = side === 'claude_bldg' ? 'Claude' : 'Muse';
      const bo = bw === 'Claude' ? 'Muse' : 'Claude';
      const bname = String(get(bw + '：物件名') || '').replace(/（[^）]*）/g, '').trim();
      const burl = String(get(bw + '：一番近い') || '').trim();
      if (!bname || !burl) return resultPage_(`${bw}の答えに物件名かURLがありません。`, false);
      const oa = answerOf(bo);
      if (oa && bc(oa.url) !== bc(burl)) set(slot[bo], oa.text);
      set(slot[bw], '');
      // SUUMOの部屋ページ（jnc_…?bc=…）なら、同じ番号の建物ページ（jnc_…/）にすぐ切り替えられる
      const bpage = (burl.match(/^https?:\/\/suumo\.jp\/chintai\/jnc_\d+\//) || [])[0] || (BUILDING_PAGE.test(burl) ? burl : '');
      const prev = String(get('備考') || '');
      ['建物名', '特定の確度', '特定の根拠', '家賃', '管理費', '敷金', '礼金', '間取り', '専有面積', '築年数', '最寄駅', '徒歩', '所在地', '出典1', '出典2', '出典の一致'].forEach(h => set(h, ''));
      set('建物名', bname);
      set('出典1', bpage);
      set('どちらが正しい', bw + '（建物のみ）');
      set('Ryu確認', true);
      set('サイトに表示', true);
      if (!get('確認日')) set('確認日', today);
      set('ステータス', '採用済み');
      set('備考', `【部屋を探す】Ryuさんが${bw}の答えを「建物は合っているが、部屋が違う」と判断（${today}）${note ? `。違う点：${String(note).slice(0, 200)}` : ''}。同じ建物で動画の部屋に合う募集中の部屋を探し、見つかれば出典1をその部屋のURLにして家賃などを埋め、出典の一致を「一致」にする。見つからなければ出典1は建物のページのままにする。前の答え：${bw}＝${bname}（${burl}）。${prev}`);
      return resultPage_(bpage ? `${row}行目を「${bname}」の建物として採用しました。まず「建物のみ」でサイトに載り、合う部屋が見つかったら差し替わります。` : `${row}行目を「${bname}」の建物として採用しました。AIが建物のページか合う部屋を見つけたらサイトに載ります。`, true);
    }
    if (side === 'simsel') {
      // 似た物件として載せる候補を選ぶ（note＝「Claude,Muse」「Claude」「Muse」「none」）
      saveSimilar(null, true);
      const chosen = String(note || '').split(',').map(s => s.trim()).filter(s => s === 'Claude' || s === 'Muse');
      set('似た物件の表示', chosen.length ? chosen.join(',') : 'なし');
      if (!chosen.length) set('似た物件として掲載', false);
      return resultPage_(chosen.length ? `${row}行目の似た物件：${chosen.join('と')}の答えを載せます。` : `${row}行目の似た物件は載せません。`, true);
    }
    if (side === 'similar') {
      // 似た物件として載せる：いまのClaude・Museの答えを「似た物件1・2」に写しておく（このあと調べ直しで答えが消えても残る）
      saveSimilar();
      const has = !!(get('似た物件1') || get('似た物件2'));
      set('似た物件として掲載', true);
      return resultPage_(has ? `${row}行目を「似た物件」としてサイトに載せます（反映まで数分）。` : `${row}行目を「似た物件」にしました。候補のURLがないので、AIが同じ条件の検索ページを用意したらサイトに載ります。`, true);
    }
    if (side === 'unsimilar') {
      set('似た物件として掲載', false);
      return resultPage_(`${row}行目の「似た物件」の掲載をやめました。`, true);
    }
    if (side === 'hold') {
      saveSimilar();
      // 保留：答えはそのまま残し、AIは調べ直さない。Ryuさんが投稿者に聞いて、情報が入ったら調べ直す
      set('どちらが正しい', '保留');
      set('Ryu確認', false);
      set('サイトに表示', false);
      set('ステータス', '保留');
      set('備考', `【保留】Ryuさんが両方とも「動画と違う」と判断し、投稿者に聞く予定（${today}）。違った答え：Claude＝${c}、Muse＝${m}。${String(get('備考') || '').replace(/^【保留】[^。]*。違った答え：[^。]*。/, '')}`);
      return resultPage_(`${row}行目を保留にしました。「投稿者に聞く」ページに出ます。`, true);
    }
    if (side === 'none') {
      saveSimilar();
      ['Claude：物件名', 'Claude：一番近い', 'Claude：確度', 'Claude：根拠', 'Muse：物件名', 'Muse：一番近い', 'Muse：確度', 'Muse：根拠', 'どちらが正しい'].forEach(h => set(h, ''));
      set('Ryu確認', false);
      set('サイトに表示', false);
      set('ステータス', '未調査');
      set('担当', '');
      set('着手日時', '');
      set('備考', `【再調査】Ryuさんが両方とも「動画と違う」と判断（${today}）。違った答え：Claude＝${c}、Muse＝${m}。${String(get('備考') || '').replace(/^【保留】[^。]*。違った答え：[^。]*。/, '')}`);
      return resultPage_(`${row}行目を「どちらも違う」にしました。ClaudeとMuseが調べ直します。`, true);
    }

    const who = side === 'claude' ? 'Claude' : 'Muse';
    // 採用されなかった方の答えは「似た物件」として残す（同じ物件なら残さない）。採用した方の枠は、正解なので空ける
    const other = who === 'Claude' ? 'Muse' : 'Claude';
    const oa = answerOf(other), wa = answerOf(who);
    // ・すでに「似た物件」として保存してある前の答え（投稿者に聞く前の、違っていた答えなど）は残す
    // ・採用した方の枠は、中身が今回の正解と同じときだけ空ける
    const slotUrl = w => (String(get(slot[w]) || '').split('｜')[2] || '').trim();
    if (!both && oa && !get(slot[other]) && (!wa || bc(oa.url) !== bc(wa.url))) set(slot[other], oa.text);
    if (wa && slotUrl(who) && bc(slotUrl(who)) === bc(wa.url)) set(slot[who], '');
    if (oa && wa && slotUrl(other) && bc(slotUrl(other)) === bc(wa.url)) set(slot[other], '');
    const name = get(who + '：物件名');
    const url = get(who + '：一番近い');
    if (!url) return resultPage_(`${who}の答えにURLがありません。`, false);
    set('どちらが正しい', who);
    set('Ryu確認', true);
    set('サイトに表示', true);
    if (!get('確認日')) set('確認日', today);

    const mainUrl = get('出典1');
    if (mainUrl && bc(mainUrl) === bc(url) && get('家賃')) {
      set('ステータス', '公開中');
      if (!get('公開日')) set('公開日', today);
      return resultPage_(`${row}行目は「${who}が正しい」にしました。「${name}」をサイトに表示します（反映まで数分）。`, true);
    }
    // 採用された答えと、いま入っている詳細が違う → 詳細を消して、採用されたURLから埋め直してもらう
    ['建物名', '特定の確度', '特定の根拠', '家賃', '管理費', '敷金', '礼金', '間取り', '専有面積', '築年数', '最寄駅', '徒歩', '所在地', '出典1', '出典2', '出典の一致'].forEach(h => set(h, ''));
    set('建物名', name);
    set('出典1', url);
    set('ステータス', '採用済み');
    set('備考', `【詳細待ち】Ryuさんが${both ? 'ClaudeとMuseの両方を正解（同じ部屋）とし、' + who + 'のURL' : who + 'の答え'}を採用（${today}）。採用されたURLから家賃などを埋める。${get('備考') || ''}`);
    return resultPage_(`${row}行目は「${who}が正しい」にしました。家賃などを埋めたら、自動でサイトに表示されます。`, true);
  } finally {
    lock.releaseLock();
  }
}

/** 「家賃いくら？に追加」：TikTokのURLをA列の空いている行に追加する（重複は追加しない） */
function addUrl_(raw) {
  const m = raw.match(/https?:\/\/[^\s]*tiktok\.com\/[^\s]*/);
  if (!m) return resultPage_('TikTokのURLが見つかりませんでした。TikTokの「リンクをコピー」で取ったURLを使ってください。', false, true);
  const url = toLongUrl(m[0]) || m[0];
  const id = (url.match(/\/video\/(\d+)/) || [])[1] || '';
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(SHEET_NAME);
    const cols = findColumns(sheet);
    const header = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(String);
    const addedCol = header.indexOf('追加日') + 1;
    const values = sheet.getRange(2, cols.url, Math.max(sheet.getMaxRows() - 1, 1), 1).getValues().map(r => String(r[0]).trim());
    const dup = values.findIndex(v => v && (v === url || (id && v.indexOf('/video/' + id) >= 0)));
    if (dup >= 0) return resultPage_(`この動画はもう入っています（${dup + 2}行目）。`, true, true);
    let empty = values.findIndex(v => !v);
    if (empty < 0) { sheet.appendRow(['']); empty = values.length; }
    const row = empty + 2;
    sheet.getRange(row, cols.url).setValue(url);
    if (addedCol) sheet.getRange(row, addedCol).setValue(Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd'));
    fillPosters_(sheet);
    return resultPage_(`${row}行目に追加しました。`, true, true);
  } finally {
    lock.releaseLock();
  }
}

/** 投稿者への問い合わせ：asked＝コメントした印（もう一度押すと外す）、info＝投稿者から聞いた物件情報を書く */
function ownerAsk_(row, kind, text, on) {
  const back = CHECK_PAGE_URL.replace(/\/check.*$/, '/ask');
  if (!row || row < 2) return resultPage_('うまく受け取れませんでした。', false, false, back);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(SHEET_NAME);
    const header = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(String);
    const col = name => header.findIndex(h => h.startsWith(name)) + 1;
    const today = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd');
    if (kind === 'asked') {
      const c = col('投稿者に問い合わせ');
      const cell = sheet.getRange(row, c);
      // on が '1' なら付ける、'0' なら外す（指定がなければ切り替え）
      const was = on === '1' ? '' : on === '0' ? 'x' : String(cell.getValue());
      if (on === '1' && String(cell.getValue())) return resultPage_(`${row}行目はもう「コメント済み」です。`, true, false, back);
      cell.setValue(was ? '' : 'コメント済み（' + today + '）');
      return resultPage_(was ? `${row}行目の「コメント済み」を外しました。` : `${row}行目を「コメント済み」にしました。`, true, false, back);
    }
    const t = text.trim().slice(0, 500);
    if (!t) return resultPage_('情報が空でした。', false, false, back);
    sheet.getRange(row, col('投稿者からの情報')).setValue(`${t}（${today}に投稿者から）`);
    // まだ正解を選んでいない行（保留・どちらも違う・未判定・似た物件として掲載中）：
    // 今の答えは「似た物件」に残してから消し、投稿者の情報で一から調べ直してもらう。正解が見つかれば、同じページが正しい物件の情報に切り替わる
    const ay = col('どちらが正しい');
    if (ay && !/^(Claude|Muse)/.test(String(sheet.getRange(row, ay).getValue()))) {
      const g = h => { const c = col(h); return c ? String(sheet.getRange(row, c).getValue()) : ''; };
      [['Claude', '似た物件1'], ['Muse', '似た物件2']].forEach(([w, sl]) => {
        const sc = col(sl), u = g(w + '：一番近い').trim();
        if (sc && !g(sl) && /^https?:\/\//.test(u)) sheet.getRange(row, sc).setValue([w, g(w + '：物件名') || '似た物件', u, g(w + '：確度'), g(w + '：根拠').replace(/｜/g, '／').slice(0, 1500)].join('｜'));
      });
      const wrong = `Claude＝${g('Claude：物件名') || '特定できず'}、Muse＝${g('Muse：物件名') || '特定できず'}`;
      ['Claude：物件名', 'Claude：一番近い', 'Claude：根拠', 'Muse：物件名', 'Muse：一番近い', 'Muse：根拠'].forEach(h => { const c = col(h); if (c) sheet.getRange(row, c).setValue(''); });
      ['Claude：確度', 'Muse：確度'].forEach(h => { const c = col(h); if (c) sheet.getRange(row, c).setValue(''); });
      sheet.getRange(row, ay).setValue('');
      const bk = col('備考');
      if (bk) sheet.getRange(row, bk).setValue(`【再調査】投稿者から情報あり（${today}）。Ryuさんが違うと判断した答え：${wrong}。${g('備考').replace(/^【保留】[^。]*。違った答え：[^。]*。/, '')}`);
    }
    // ClaudeとMuseに、この情報を手がかりにもう一度調べてもらう
    ['Claude：確度', 'Muse：確度'].forEach(h => { const c = col(h); if (c && /特定できず|^$/.test(String(sheet.getRange(row, c).getValue()))) sheet.getRange(row, c).setValue(''); });
    const st = col('ステータス');
    if (st) sheet.getRange(row, st).setValue('未調査');
    return resultPage_(`${row}行目に投稿者からの情報を書きました。ClaudeとMuseがこの情報で調べ直します。`, true, false, back);
  } finally {
    lock.releaseLock();
  }
}

function resultPage_(message, ok, fromAdd, backUrl) {
  if (JSON_MODE) return ContentService.createTextOutput(JSON.stringify({ ok: !!ok, message: String(message).replace(/<[^>]+>/g, '') })).setMimeType(ContentService.MimeType.JSON);
  const BACK = backUrl || CHECK_PAGE_URL;
  const safe = String(message).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const html = `<!doctype html><html><head><base target="_top"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{margin:0;background:#000;color:#fff;font:17px/1.6 -apple-system,"Hiragino Sans",sans-serif;padding:32px 20px;text-align:center}
p{margin:0 0 24px}.mark{font-size:44px;margin-bottom:8px;color:${ok ? '#7be08f' : '#ff8a80'}}
a{display:block;background:#E8453C;color:#fff;text-decoration:none;font-weight:700;border-radius:12px;padding:16px}</style></head>
<body><div class="mark">${ok ? '✓' : '!'}</div><p>${safe}</p>${fromAdd
    ? '<p style="font-size:14px;color:#aaa">左上の「◀TikTok」でTikTokに戻れます。</p>'
    : `<a href="${BACK}">元のページに戻る</a><script>setTimeout(function(){ try { window.top.location.href = ${JSON.stringify(BACK)}; } catch (e) {} }, 1200);</script>`}</body></html>`;
  return HtmlService.createHtmlOutput(html).setTitle('家賃いくら？ 確認').addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

