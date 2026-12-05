import { CONFIG } from '../_lib/config.js';

// Apps Script が5分ごとに取りに来る「押されたボタンの記録」（合言葉はサーバーと Apps Script だけが知っている）
const ok = req => req.headers.get('X-YI-Act-Key') === CONFIG.ACT_KEY;

export async function onRequestGet({ request, env }) {
  if (!ok(request)) return new Response('Not found', { status: 404 });
  if (!env.ACT_QUEUE) return Response.json({ items: [], disabled: true });
  const list = await env.ACT_QUEUE.list({ prefix: 'a:', limit: 100 });
  const items = [];
  for (const k of list.keys) {
    const v = await env.ACT_QUEUE.get(k.name);
    if (!v) continue;
    try { items.push({ id: k.name, ...JSON.parse(v) }); } catch (_) {}
  }
  items.sort((a, b) => (a.id < b.id ? -1 : 1));
  return Response.json({ items });
}

export async function onRequestPost({ request, env }) {
  if (!ok(request)) return new Response('Not found', { status: 404 });
  if (!env.ACT_QUEUE) return Response.json({ ok: false });
  let body = {};
  try { body = await request.json(); } catch (_) {}
  const ids = (Array.isArray(body.done) ? body.done : []).filter(id => /^a:\d+:[a-z0-9]+$/.test(id)).slice(0, 100);
  await Promise.all(ids.map(id => env.ACT_QUEUE.delete(id)));
  return Response.json({ ok: true, deleted: ids.length });
}
