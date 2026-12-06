import { loadProperties, esc } from './_lib/data.js';

export async function onRequestGet({ request }) {
  const origin = new URL(request.url).origin;
  let items = [];
  try { items = await loadProperties(); } catch (e) { /* 空のサイトマップを返す */ }
  const urls = [`${origin}/`, `${origin}/about.html`, ...items.filter(p => !p.similar).map(p => `${origin}/bukken/${p.id}`)];
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(u => `  <url><loc>${esc(u)}</loc></url>`).join('\n')}
</urlset>`;
  return new Response(body, { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=600' } });
}
