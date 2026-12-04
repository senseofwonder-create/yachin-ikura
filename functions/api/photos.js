// Ryuさん専用（確認ページ用）：ポータルの部屋ページ・建物ページから写真のURLを集めて返す
const ALLOWED = /^https:\/\/(suumo\.jp|www\.homes\.co\.jp|homes\.co\.jp|www\.athome\.co\.jp|www\.chintai\.net)\//;

export async function onRequestGet({ request }) {
  const cookie = request.headers.get('Cookie') || '';
  if (!/(?:^|;\s*)yi_preview=1/.test(cookie)) return new Response('Not found', { status: 404 });
  const target = new URL(request.url).searchParams.get('url') || '';
  if (!ALLOWED.test(target)) return json({ photos: [], error: 'unsupported' });

  let html = '';
  try {
    const res = await fetch(target, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15', 'Accept-Language': 'ja' },
      cf: { cacheTtl: 3600, cacheEverything: true },
    });
    if (!res.ok) return json({ photos: [], error: 'status ' + res.status });
    html = await res.text();
  } catch (e) {
    return json({ photos: [], error: 'fetch' });
  }

  const found = new Set();
  const add = u => {
    if (!u) return;
    u = u.replace(/&amp;/g, '&');
    if (u.startsWith('//')) u = 'https:' + u;
    if (!/^https?:\/\//.test(u)) return;
    if (/logo|icon|banner|sprite|common|blank|noimage|qr/i.test(u)) return;
    found.add(u);
  };
  // SUUMO：物件写真（gazo/fr/bukken）
  for (const m of html.matchAll(/(?:https?:)?\/\/img\d*\.suumo\.com\/front\/gazo\/fr\/bukken\/[^"'\s)]+?\.jpg/g)) add(m[0]);
  // HOME'S：画像サーバーの写真
  for (const m of html.matchAll(/https?:\/\/image\d*\.homes\.(?:jp|co\.jp)\/[^"'\s)]+/g)) add(m[0]);
  for (const m of html.matchAll(/https?:\/\/[a-z0-9.-]*lifull[a-z0-9.-]*\/[^"'\s)]+\.(?:jpe?g|webp)/gi)) add(m[0]);
  // それ以外：og:image
  const og = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)/i);
  if (og) add(og[1]);

  // SUUMOは同じ写真の大小が混ざるので、ファイル名で重複を外す
  const seen = new Set();
  const photos = [...found].filter(u => {
    const key = u.replace(/[?#].*$/, '').replace(/_(\w+)\.jpg$/, (s, k) => '_' + k.replace(/s$/, '') + '.jpg');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 30);
  return json({ photos });
}

const json = obj => new Response(JSON.stringify(obj), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, max-age=600' } });
