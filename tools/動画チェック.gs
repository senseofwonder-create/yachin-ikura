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
 * 最初に1回だけ「はじめに実行」を実行する。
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
// 出典1として認める賃貸ポータル（部屋の詳細ページのみ）
const PORTALS = /^https?:\/\/([a-z0-9-]+\.)*(suumo\.jp|homes\.co\.jp|athome\.co\.jp|chintai\.net|realestate\.yahoo\.co\.jp|house\.goo\.ne\.jp|eheya\.net|apamanshop\.com|able\.co\.jp|minimini\.jp)\//i;

/** 最初に1回だけ実行：自動の仕組みを設定して、すぐに1回確認する */
function はじめに実行() {
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('checkVideos').timeBased().everyHours(6).create();
  ScriptApp.newTrigger('whenEdited').forSpreadsheet(SpreadsheetApp.getActive()).onEdit().create();
  ScriptApp.newTrigger('autoUpdate').timeBased().everyHours(1).create();
  checkVideos();
}

/** シートを開いたときに「家賃いくら？」メニューを出す */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('家賃いくら？')
    .addItem('動画と掲載ページを今すぐ確認', 'checkVideos')
    .addItem('コードを今すぐ最新にする', 'updateNow')
    .addToUi();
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
}

/** すべての行のURLを整えて、動画が見られるかを確認する */
function checkVideos() {
  const sheet = SpreadsheetApp.getActive().getSheetByName(SHEET_NAME);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return;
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

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.action === 'add') return addUrl_(String(p.url || ''));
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
    return resultPage_(`${row}行目に追加しました。`, true, true);
  } finally {
    lock.releaseLock();
  }
}

function resultPage_(message, ok, fromAdd) {
  const safe = String(message).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const html = `<!doctype html><html><head><base target="_top"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{margin:0;background:#000;color:#fff;font:17px/1.6 -apple-system,"Hiragino Sans",sans-serif;padding:32px 20px;text-align:center}
p{margin:0 0 24px}.mark{font-size:44px;margin-bottom:8px;color:${ok ? '#7be08f' : '#ff8a80'}}
a{display:block;background:#E8453C;color:#fff;text-decoration:none;font-weight:700;border-radius:12px;padding:16px}</style></head>
<body><div class="mark">${ok ? '✓' : '!'}</div><p>${safe}</p>${fromAdd
    ? '<p style="font-size:14px;color:#aaa">左上の「◀TikTok」でTikTokに戻れます。</p>'
    : `<a href="${CHECK_PAGE_URL}">確認ページに戻る</a><script>setTimeout(function(){ try { window.top.location.href = ${JSON.stringify(CHECK_PAGE_URL)}; } catch (e) {} }, 1200);</script>`}</body></html>`;
  return HtmlService.createHtmlOutput(html).setTitle('家賃いくら？ 確認').addMetaTag('viewport', 'width=device-width, initial-scale=1');
}


// ───────────────────────────────────────────────
// 自動更新：Claudeが直した最新のコードを1時間ごとに取り込み、
// ウェブアプリ（OKボタン・動画追加）のデプロイも自動で新しくする
// ───────────────────────────────────────────────
const UPDATE_SOURCE_URL = 'https://yachin-ikura.pages.dev/api/gs';
const UPDATE_KEY = 'yachin-preview';
const WEBAPP_DEPLOYMENT_ID = 'AKfycbw-JYDcfBtoVts3iJGrToJZ3kpRGupJxtL-KWgy-XJZ9-trmTye6mwZjoHNbLt83lR_7w';

/** メニュー「コードを今すぐ最新にする」 */
function updateNow() {
  const msg = autoUpdate(true);
  SpreadsheetApp.getUi().alert(msg);
}

/** 1時間ごとに自動で動く。新しいコードがあれば入れ替えて、デプロイも更新する */
function autoUpdate(force) {
  const res = UrlFetchApp.fetch(UPDATE_SOURCE_URL, { headers: { 'X-YI-Key': UPDATE_KEY }, muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) return 'コードを取りに行けませんでした（' + res.getResponseCode() + '）';
  const source = res.getContentText('UTF-8');
  if (source.indexOf('function autoUpdate') < 0) return '取ってきたコードが正しくありませんでした';
  const hash = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, source, Utilities.Charset.UTF_8));
  const props = PropertiesService.getScriptProperties();
  if (force !== true && props.getProperty('codeHash') === hash) return 'すでに最新です';

  const api = 'https://script.googleapis.com/v1/projects/' + ScriptApp.getScriptId();
  const call = (method, path, body) => {
    const r = UrlFetchApp.fetch(api + path, {
      method: method, contentType: 'application/json', muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
      payload: body ? JSON.stringify(body) : undefined,
    });
    if (r.getResponseCode() >= 300) throw new Error(path + ' ' + r.getResponseCode() + ' ' + r.getContentText().slice(0, 300));
    return JSON.parse(r.getContentText() || '{}');
  };

  const content = call('get', '/content');
  const files = content.files || [];
  let target = files.find(f => f.type === 'SERVER_JS' && f.source && f.source.indexOf('function checkVideos') >= 0);
  if (!target) return '入れ替えるファイルが見つかりませんでした';
  if (force !== true && target.source === source) { props.setProperty('codeHash', hash); return 'すでに最新です'; }
  target.source = source;
  call('put', '/content', { files: files });
  const version = call('post', '/versions', { description: '自動更新 ' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm') });
  call('put', '/deployments/' + WEBAPP_DEPLOYMENT_ID, {
    deploymentConfig: { scriptId: ScriptApp.getScriptId(), versionNumber: version.versionNumber, manifestFileName: 'appsscript', description: 'OKボタン・動画追加（自動更新）' },
  });
  props.setProperty('codeHash', hash);
  return '最新のコードに入れ替えて、デプロイも更新しました（バージョン ' + version.versionNumber + '）';
}
