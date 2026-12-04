import { CONFIG } from './_lib/config.js';

// 準備中のあいだは、合言葉で入った人以外に準備中ページを見せる
const SOON_ASSETS = ['/soon.html', '/favicon.svg'];

export async function onRequest(context) {
  const { request, next, env } = context;
  const url = new URL(request.url);

  // Apps Script の自動更新（合言葉はこの中で確認する）
  if (url.pathname === '/api/gs') return next();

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
