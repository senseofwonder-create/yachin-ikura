import { loadProperties } from '../../_lib/data.js';

// 一覧のサムネイル：TikTok公式の埋め込みAPI（oEmbed）が返すサムネイルへ転送する。
// 画像はこのサイトに保存せず、TikTokのサーバーから直接表示する。
// サイトに載せている動画だけを対象にする（ほかの動画の中継には使わせない）。
export async function onRequestGet({ params, request, waitUntil }) {
  const id = String(params.id || '');
  if (!/^\d{5,25}$/.test(id)) return new Response('Not found', { status: 404 });

  const debug = new URL(request.url).searchParams.has('debug');   // 原因を調べるとき用
  const cache = caches.default;
  const key = new Request(new URL(request.url).origin + '/api/thumb/' + id);
  const hit = debug ? null : await cache.match(key);
  if (hit) return hit;

  const items = await loadProperties().catch(() => []);
  const p = items.find(x => x.videoId === id);
  if (!p) return debug ? Response.json({ step: 'list', ok: false, count: items.length }) : new Response('Not found', { status: 404 });

  const pageUrl = p.tiktokUrl || `https://www.tiktok.com/@_/video/${id}`;
  try {
    const res = await fetch('https://www.tiktok.com/oembed?url=' + encodeURIComponent(pageUrl), {
      headers: {
        'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
        Accept: 'application/json,text/html;q=0.9,*/*;q=0.8',
        'Accept-Language': 'ja-JP,ja;q=0.9',
      },
    });
    if (!res.ok) throw new Error('oembed ' + res.status);
    const data = await res.json();
    if (debug) return Response.json({ step: 'oembed', ok: true, thumbnail: data.thumbnail_url || null, keys: Object.keys(data) });
    if (!data.thumbnail_url || !/^https:\/\//.test(data.thumbnail_url)) throw new Error('no thumbnail');
    // TikTokの画像URLには期限があるので、短めにキャッシュする
    const out = new Response(null, {
      status: 302,
      headers: { Location: data.thumbnail_url, 'Cache-Control': 'public, max-age=3600' },
    });
    waitUntil(cache.put(key, out.clone()));
    return out;
  } catch (e) {
    if (debug) return Response.json({ step: 'oembed', ok: false, error: String(e.message || e) });
    return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'public, max-age=300' } });
  }
}
