import { CONFIG } from './_lib/config.js';

// 準備中のあいだは、合言葉で入った人以外に準備中ページを見せる
const SOON_ASSETS = ['/soon.html', '/favicon.svg'];

export async function onRequest(context) {
  const { request, next, env } = context;
  const url = new URL(request.url);

  // Apps Script の自動更新（合言葉はこの中で確認する）
  if (url.pathname === '/api/gs' || url.pathname === '/api/act-queue') return next(); // それぞれ合言葉で守っている

  // robots.txt は準備中でもそのまま返す（準備中は「すべて載せない」と書いてある）
  if (url.pathname === '/robots.txt') return next();

  // 動画の場面画像は他人の動画の一部なので、Ryuさん（合言葉クッキー）以外には絶対に見せない（公開後も）
  if (url.pathname.startsWith('/frames/')) {
    const ck = request.headers.get('Cookie') || '';
    if (!/(?:^|;\s*)yi_preview=1/.test(ck)) return new Response('Not found', { status: 404 });
    const res = await next();
    const r = new Response(res.body, res);
    r.headers.set('X-Robots-Tag', 'noindex, nofollow');
    r.headers.set('Cache-Control', 'private, max-age=86400');
    return r;
  }

  // 作業用のファイルはサイトには出さない
  if (url.pathname.startsWith('/tools/') || url.pathname === '/README.md') {
    return new Response('Not found', { status: 404 });
  }

  if (!CONFIG.LAUNCHED) {
    if (url.searchParams.get('preview') === CONFIG.PREVIEW_KEY) {
      return new Response(null, {
        status: 302,
        headers: {
          Location: url.origin + '/',
          'Set-Cookie': 'yi_preview=1; Path=/; Max-Age=2592000; Secure; HttpOnly; SameSite=Lax',
        },
      });
    }
    const cookie = request.headers.get('Cookie') || '';
    const isPreview = /(?:^|;\s*)yi_preview=1/.test(cookie);
    if (!isPreview && !SOON_ASSETS.includes(url.pathname)) {
      const soon = await env.ASSETS.fetch(new URL('/soon.html', url.origin));
      return withNoindex(new Response(soon.body, { status: 200, headers: soon.headers }));
    }
    return withNoindex(await next());
  }
  return next();
}

function withNoindex(res) {
  const r = new Response(res.body, res);
  r.headers.set('X-Robots-Tag', 'noindex, nofollow');
  return r;
}
