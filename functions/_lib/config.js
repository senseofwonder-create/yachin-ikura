// サイト全体の設定。変えるのはここだけでOK。
export const CONFIG = {
  // スプレッドシートの「公開用」タブを「ウェブに公開（CSV）」したときのURL
  SHEET_CSV_URL: 'https://docs.google.com/spreadsheets/d/e/2PACX-1vRRGSVC33Nc5O1ZfTXcmsPYZ1f9EhFS0-FTUCt0lw-sCHJdcelSma6Fgurnmb1B39de7MiGXYJr3i5d/pub?gid=555000&single=true&output=csv',

  // スプレッドシート本体のID（確認ページの「シートのこの行を開く」で使う）
  SHEET_ID: '1G94Mw0RNNZ9VV5q-PRPlaCBVl1vE0Mtw04NSIc6rsSc',
  SHEET_LIST_GID: 1303637760,      // 「物件リスト」タブ
  CHECK_GID: 557000,               // 「確認用」タブ（ウェブに公開しておく）
  // 確認ページの「OK」「違う」ボタンの送り先（Apps Scriptをウェブアプリとしてデプロイしたときのアドレス）
  // アクセスできるのはRyuさん本人だけの設定なので、ここに書いても他の人は使えない
  // 確認ページのボタン→Apps Script を裏で呼ぶときの合言葉（サーバー同士だけで使う）
  ACT_KEY: '01Bs0qab-v6IDE7bclKx3BDF',
  CHECK_WEBAPP_URL: 'https://script.google.com/macros/s/AKfycbw-JYDcfBtoVts3iJGrToJZ3kpRGupJxtL-KWgy-XJZ9-trmTye6mwZjoHNbLt83lR_7w/exec',

  // false のあいだは、一般の人には準備中ページを見せ、検索にも載せない
  // 20件そろって本公開するときに true にする
  LAUNCHED: false,

  // 準備中のあいだ、Ryuさんだけが本番の画面を見るための合言葉
  // https://（サイトのURL）/?preview=この文字 を一度開くと、30日間本番の画面が見られる
  PREVIEW_KEY: 'yachin-preview',

  // 初期費用の目安の前提（スプレッドシートの「初期費用の前提」タブと同じ値にしておく）
  COST: {
    brokerMonths: 1,     // 仲介手数料（家賃の何ヶ月分）
    taxRate: 0.1,        // 仲介手数料にかかる消費税
    guaranteeRate: 0.5,  // 保証会社（月額合計に対する割合）
    fireInsurance: 20000,
    keyChange: 20000,
  },
};
