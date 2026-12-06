import { loadProperties } from '../_lib/data.js';

// TikTok動画の表紙画像を返す
// ・Ryuさん（合言葉のCookieあり）：確認ページ用。どの動画でも取れる
// ・一般の人：サイトに載っている動画だけ。TikTok公式の埋め込み用の窓口（oEmbed）だけを使う
// RyuさんのiPhone・Macからは TikTok に何も取りに行かない（サーバー側で1回だけ取り、7日間キャッシュする）
// ?id=動画ID&u=@投稿者  /  ?id=…&debug=1 で取得の様子をJSONで返す
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const WEEK = 604800;

export async function onRequestGet({ request, waitUntil }) {
  const cookie = request.headers.get('Cookie') || '';
  const ryu = /(?:^|;\s*)yi_preview=1/.test(cookie);
  const url = new URL(request.url);
  const id = (url.searchParams.get('id') || '').replace(/\D/g, '');
  let user = (url.searchParams.get('u') || '').replace(/[^@\w.]/g, '');
  const debug = url.searchParams.get('debug') === '1';
  if (!id) return new Response('id がありません', { status: 400 });

  const cache = caches.default;
  const key = new Request(`https://cover.cache/${id}`);
  if (!debug) {
    const hit = await cache.match(key);
    if (hit) return hit;
  }

  if (!ryu) {
    // サイトに載っている動画か確かめる（それ以外の画像の取り寄せには使わせない）
    let item;
    try { item = (await loadProperties()).find(p => p.videoId === id); } catch (_) {}
    if (!item) return new Response('Not found', { status: 404 });
    user = (String(item.tiktokUrl).match(/@[\w.]+/) || [''])[0];
  }

  const log = [];
  let cover = '';
  // 1) oEmbed（公式の埋め込み用の窓口）
  try {
    const r = await fetch(`https://www.tiktok.com/oembed?url=${encodeURIComponent(`https://www.tiktok.com/${user || '@_'}/video/${id}`)}`, { headers: { 'User-Agent': UA } });
    log.push('oembed ' + r.status);
    if (r.ok) { const j = await r.json(); cover = j.thumbnail_url || ''; }
  } catch (e) { log.push('oembed err'); }
  // 2) 動画ページの中の表紙URL（Ryuさんの確認ページ用だけ）
  if (!cover && ryu) {
    try {
      const r = await fetch(`https://www.tiktok.com/${user || '@_'}/video/${id}`, { headers: { 'User-Agent': UA, 'Accept-Language': 'ja,en;q=0.8' } });
      log.push('page ' + r.status);
      const html = await r.text();
      const m = html.match(/<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/);
      if (m) {
        const v = JSON.parse(m[1]).__DEFAULT_SCOPE__?.['webapp.video-detail']?.itemInfo?.itemStruct?.video || {};
        cover = v.originCover || v.cover || v.dynamicCover || '';
      }
      if (!cover) { const og = html.match(/<meta property="og:image" content="([^"]+)"/); if (og) cover = og[1].replace(/&amp;/g, '&'); }
    } catch (e) { log.push('page err'); }
  }
  if (debug) return Response.json({ id, cover: cover ? cover.slice(0, 80) + '…' : '', log });
  if (!cover) return new Response('表紙が取れませんでした', { status: 404, headers: { 'Cache-Control': 'no-store' } });

  const img = await fetch(cover, { headers: { 'User-Agent': UA, Referer: 'https://www.tiktok.com/' } });
  if (!img.ok) return new Response('画像が取れませんでした', { status: 404 });
  const res = new Response(img.body, { headers: { 'Content-Type': img.headers.get('Content-Type') || 'image/jpeg', 'Cache-Control': `${ryu ? 'private' : 'public'}, max-age=${WEEK}` } });
  const toCache = new Response(res.clone().body, { headers: { 'Content-Type': res.headers.get('Content-Type'), 'Cache-Control': `public, max-age=${WEEK}` } });
  waitUntil(cache.put(key, toCache));
  return res;
}
