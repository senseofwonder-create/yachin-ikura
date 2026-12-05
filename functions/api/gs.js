import { CONFIG } from '../_lib/config.js';

// Apps Script の自動更新用：合言葉ヘッダーがあるときだけ最新のコードを返す
export async function onRequestGet({ request, env }) {
  if (request.headers.get('X-YI-Key') !== CONFIG.PREVIEW_KEY) return new Response('Not found', { status: 404 });
  const res = await env.ASSETS.fetch(new URL('/tools/' + encodeURIComponent('動画チェック.gs'), request.url));
  if (!res.ok) return new Response('missing', { status: 502 });
  return new Response(`var YI_ACT_KEY = ${JSON.stringify(CONFIG.ACT_KEY)};\n` + await res.text(), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
  });
}
