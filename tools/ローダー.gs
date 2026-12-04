/**
 * 家賃いくら？ ローダー（Apps Script に貼るのはこのファイルだけ）
 *
 * 実行のたびに、サイトから最新の「本体」コードを読み込んで動かします。
 * Claude が本体を直してGitHubに上げると、10分以内に自動で最新になります。
 * このファイル自体は、基本的にもう貼り替える必要はありません。
 * ウェブアプリ（OKボタン・動画追加）も、デプロイし直さなくても最新の本体で動きます。
 */
const LOADER_SOURCE_URL = 'https://yachin-ikura.pages.dev/api/gs';
const LOADER_KEY = 'yachin-preview';
const LOADER_EXPORTS = ['はじめに実行', 'whenEdited', 'checkVideos', 'doGet', 'menu1', 'menu2', 'menu3'];

/** 本体を読み込む（10分間はキャッシュを使う。サイトに届かないときは前回の本体を使う） */
function loadMain_(fresh) {
  const cache = CacheService.getScriptCache();
  let code = fresh ? null : cache.get('main_code');
  if (!code) {
    try {
      const res = UrlFetchApp.fetch(LOADER_SOURCE_URL, { headers: { 'X-YI-Key': LOADER_KEY }, muteHttpExceptions: true });
      if (res.getResponseCode() === 200) {
        code = res.getContentText('UTF-8');
        cache.put('main_code', code, 600);
        cache.put('main_code_backup', code, 21600);
      }
    } catch (e) {}
    if (!code) code = cache.get('main_code_backup');
    if (!code) throw new Error('本体のコードを読み込めませんでした。少し待ってからもう一度試してください。');
  }
  const ret = 'return {' + LOADER_EXPORTS.map(n => JSON.stringify(n) + ': (typeof ' + n + " === 'function' ? " + n + ' : undefined)').join(', ') + '};';
  return new Function(code + '\n;' + ret)();
}

function run_(name, args) {
  const fn = loadMain_()[name];
  if (!fn) throw new Error(name + ' が本体にありません');
  return fn.apply(null, args || []);
}

/** シートを開いたときのメニュー（ここだけはローダー側に置く） */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('家賃いくら？')
    .addItem('動画と掲載ページを今すぐ確認', 'checkVideos')
    .addItem('コードを今すぐ最新にする', 'updateNow')
    .addToUi();
}

/** メニュー「コードを今すぐ最新にする」 */
function updateNow() {
  loadMain_(true);
  SpreadsheetApp.getUi().alert('最新の本体コードを読み込みました。');
}

function はじめに実行() { return run_('はじめに実行', arguments); }
function whenEdited(e) { return run_('whenEdited', [e]); }
function checkVideos() { return run_('checkVideos', []); }
function doGet(e) { return run_('doGet', [e]); }
function menu1() { return run_('menu1', []); }
function menu2() { return run_('menu2', []); }
function menu3() { return run_('menu3', []); }
// 前の仕組みの名残の自動実行が残っていても、エラーにならないようにする
function autoUpdate() {}
