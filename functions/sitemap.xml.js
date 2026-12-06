import { loadProperties, esc } from './_lib/data.js';
import { ekiPath, groupByStation, ekiItems, EKI_MIN_ITEMS } from './_lib/page.js';

export async function onRequestGet({ request }) {
  const origin = new URL(request.url).origin;
  let items = [];
  try { items = await loadProperties(); } catch (e) { /* 空のサイトマップを返す */ }
  const day = s => (/^\d{4}-\d{1,2}-\d{1,2}$/.test(s) ? s.replace(/-(\d)(?=-|$)/g, '-0$1') : '');
  const urls = [
    { loc: `${origin}/` },
    { loc: `${origin}/eki/` },
    { loc: `${origin}/about.html` },
    // 駅ページは物件が2件以上ある駅だけ（1件だけの駅は検索に載せない設定にしている）
    ...[...groupByStation(ekiItems(items)).entries()].filter(([, l]) => l.length >= EKI_MIN_ITEMS).map(([s]) => ({ loc: origin + ekiPath(s) })),
    ...items.map(p => ({ loc: `${origin}/bukken/${p.id}`, lastmod: day(p.checkedAt) })),
  ];
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(u => `  <url><loc>${esc(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}</url>`).join('\n')}
</urlset>`;
  return new Response(body, { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=600' } });
}
