import { CONFIG } from './_lib/config.js';

// 本公開まではすべて検索に載せない。本公開後はサイトマップの場所をGoogleに伝える
export function onRequestGet({ request }) {
  const origin = new URL(request.url).origin;
  const body = CONFIG.LAUNCHED
    ? `User-agent: *\nDisallow: /api/\nDisallow: /frames/\nDisallow: /check\nDisallow: /add\nDisallow: /ask\n\nSitemap: ${origin}/sitemap.xml\n`
    : 'User-agent: *\nDisallow: /\n';
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
}
