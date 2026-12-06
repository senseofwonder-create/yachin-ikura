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
  return json({ photos, facts: readFacts(html) });
}

// 部屋ページから、間取り・広さ・階・築年数・家賃などを読む（SUUMO・HOME'Sなどの表の見出しを手がかりにする）
function readFacts(html) {
  const text = html
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/m\s*<sup>\s*2\s*<\/sup>/gi, '㎡')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#x?[0-9a-f]+;/gi, ' ')
    .replace(/m²|㎡|m2/g, '㎡')
    .replace(/\s+/g, ' ');
  const pick = re => { const m = text.match(re); return m ? m[1].trim() : ''; };
  const f = {
    rent: pick(/(?:賃料|家賃)?\s*(\d+(?:\.\d+)?万円)\s*(?:管理費|（管理費|\/)/) || pick(/賃料\s*[:：]?\s*(\d+(?:\.\d+)?万円)/),
    fee: pick(/管理費(?:・共益費)?\s*[:：]?\s*([\d,]+円|[\d.]+万円)/),
    plan: pick(/間取り\s*[:：]?\s*(ワンルーム|\d[SLDKR]{1,4}(?:\+S)?)/),
    area: pick(/(?:専有面積|面積)\s*[:：]?\s*([\d.]+\s*(?:㎡|m\s*2))/).replace(/\s*(?:m\s*2)$/, '㎡').replace(/\s+/g, ''),
    floor: pick(/(?:所在階(?:\s*\/\s*階数)?|(?:^|\s)階)\s*[:：]?\s*((?:地下)?\d+(?:-\d+)?階(?:\s*\/\s*(?:地下\d+地上)?\d+階建)?)/),
    age: pick(/築年(?:数|月)\s*[:：]?\s*(新築|築\d+年|\d{4}年\d{1,2}月(?:\s*（築\d+年）)?)/),
    dir: pick(/(?:向き|主要採光面)\s*[:：]?\s*([東西南北]{1,2})/),
    addr: pick(/所在地\s*[:：]?\s*((?:東京都|神奈川県|千葉県|埼玉県)[^\s]{2,20})/),
  };
  return Object.fromEntries(Object.entries(f).filter(([, v]) => v));
}

const json = obj => new Response(JSON.stringify(obj), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, max-age=600' } });
