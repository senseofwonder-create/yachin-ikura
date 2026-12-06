import { esc } from './data.js';

// 駅ページのURL（/eki/駅名）
export const ekiPath = station => `/eki/${encodeURIComponent(station)}`;

// パンくずリスト：画面に出す部分と、Google向けの構造化データ（BreadcrumbList）を同じ中身から作る
// items は [{ name, path }]。最後の項目は今いるページなので path は無くてよい
export function crumbs(items, origin) {
  const html = `<nav class="crumbs" aria-label="パンくずリスト">${items.map((c, i) => {
    const last = i === items.length - 1;
    const text = esc(c.name);
    return `${i ? '<span>›</span>' : ''}${!last && c.path ? `<a href="${esc(c.path)}">${text}</a>` : `<span>${text}</span>`}`;
  }).join('')}</nav>`;
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((c, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: c.name,
      ...(c.path ? { item: origin + c.path } : {}),
    })),
  };
  return { html, ld };
}

// 物件ページ・駅ページで共通の外枠
export function page(title, body, request, { status = 200, description = '', jsonLd = [], noindex = false } = {}) {
  const url = new URL(request.url);
  const canonical = url.origin + url.pathname;
  const ld = jsonLd.filter(Boolean).map(o => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`).join('\n');
  const html = `<!doctype html>
<html lang="ja"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
${description ? `<meta name="description" content="${esc(description)}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}">
<meta property="og:type" content="article"><meta property="og:url" content="${esc(canonical)}"><meta property="og:site_name" content="家賃いくら？">` : ''}
${noindex ? '<meta name="robots" content="noindex, follow">\n' : ''}<link rel="canonical" href="${esc(canonical)}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://www.tiktok.com">
<link rel="preconnect" href="https://sf16-website-login.neutral.ttwstatic.com" crossorigin>
<link rel="preconnect" href="https://p16-common-sign.tiktokcdn.com">
<link rel="dns-prefetch" href="https://v16-webapp-prime.tiktok.com">
<link rel="stylesheet" href="/assets/style.css">
${ld}
</head><body class="page">
<header class="top"><a class="logo" href="/">家賃いくら<span>？</span></a><span class="tag">家賃がわかる部屋ツアー</span></header>
<main class="b-main">${body}</main>
<footer class="foot"><a href="/">ホーム</a><a href="/eki/">駅から探す</a><a href="/about.html">このサイトについて</a><a href="/about.html#contact">お問い合わせ</a><small>© 家賃いくら？</small></footer>
<script src="/assets/intro.js" defer></script>
</body></html>`;
  return new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=120' } });
}

// 駅ごとにまとめる（駅名が空の物件は入れない）
export function groupByStation(items) {
  const map = new Map();
  items.forEach(p => {
    if (!p.station) return;
    if (!map.has(p.station)) map.set(p.station, []);
    map.get(p.station).push(p);
  });
  return map;
}

// 駅ページを検索に載せる最低件数（1件だけだと物件ページとほぼ同じ中身になるため）
export const EKI_MIN_ITEMS = 2;
// 駅ページに載せる物件（部屋が未特定の「似た物件」は除く）
export const ekiItems = items => items.filter(p => !p.similar && p.station);
