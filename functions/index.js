import { loadProperties } from './_lib/data.js';

// トップページ：物件データをHTMLに最初から入れておき、動画の読み込みを早く始められるようにする
export async function onRequestGet({ request, env }) {
  const page = await env.ASSETS.fetch(new URL('/', request.url));
  let html = await page.text();
  try {
    const items = await loadProperties();
    const json = JSON.stringify(items).replace(/</g, '\\u003c');
    html = html.replace('<!--INITIAL_DATA-->', `<script>window.__ITEMS=${json};</script>`);
  } catch (e) {
    // 読み込めなかったときは、画面側で /api/properties を読みに行く
  }
  const headers = new Headers(page.headers);
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.set('Cache-Control', 'public, max-age=60');
  headers.delete('Content-Length');
  headers.delete('ETag');
  return new Response(html, { status: 200, headers });
}
