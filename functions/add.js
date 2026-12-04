import { CONFIG } from './_lib/config.js';

// Ryuさん専用：TikTokのURLを貼るだけでスプレッドシートに追加するページ
export async function onRequestGet({ request }) {
  const cookie = request.headers.get('Cookie') || '';
  if (!/(?:^|;\s*)yi_preview=1/.test(cookie)) return new Response('Not found', { status: 404 });
  const app = JSON.stringify(CONFIG.CHECK_WEBAPP_URL);
  const html = `<!doctype html><html lang="ja"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow">
<title>動画を追加｜家賃いくら？</title>
<style>
body{margin:0;background:#000;color:#fff;font:16px/1.6 -apple-system,"Hiragino Sans",sans-serif;padding:24px 18px;max-width:520px;margin-inline:auto}
h1{font-size:20px;margin:0 0 6px}h1 span{color:#E8453C}p{color:#bbb;font-size:14px;margin:0 0 18px}
button,.go{width:100%;min-height:60px;border:0;border-radius:14px;background:#E8453C;color:#fff;font:700 18px/1 inherit;font-family:inherit}
textarea{width:100%;box-sizing:border-box;margin:18px 0 10px;min-height:80px;border-radius:10px;border:1px solid #444;background:#111;color:#fff;font-size:16px;padding:10px}
.go{background:#333}.msg{color:#ff8a80;font-size:14px;min-height:1.6em}a{color:#9ab}
</style></head><body>
<h1>動画を追加 <span>（Ryuさん専用）</span></h1>
<p>TikTokで「シェア」→「リンクをコピー」してから、下のボタンを押してください。シートの空いている行に入ります。</p>
<button id="paste" type="button">コピーしたURLを追加</button>
<div class="msg" id="msg"></div>
<p>ボタンでうまくいかないときは、ここに貼り付けて「追加」を押してください。</p>
<textarea id="t" placeholder="https://vt.tiktok.com/..."></textarea>
<button class="go" id="go" type="button">追加</button>
<p style="margin-top:24px"><a href="/check">確認ページへ</a></p>
<script>{
const APP=${app};
const send=u=>{ const m=String(u||'').match(/https?:\\/\\/\\S*tiktok\\.com\\/\\S*/); if(!m){ document.getElementById('msg').textContent='TikTokのURLが見つかりません。'; return; } location.href=APP+'?action=add&url='+encodeURIComponent(m[0]); };
document.getElementById('paste').addEventListener('click', async()=>{ try{ send(await navigator.clipboard.readText()); }catch(e){ document.getElementById('msg').textContent='貼り付けが許可されませんでした。下の枠に貼り付けてください。'; } });
document.getElementById('go').addEventListener('click', ()=>send(document.getElementById('t').value));
}</script></body></html>`;
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' } });
}
