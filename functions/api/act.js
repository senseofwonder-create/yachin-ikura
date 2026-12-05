import { CONFIG } from '../_lib/config.js';

// 確認ページ・投稿者に聞くページのボタンを、ページを移動せずに記録する（Ryuさんのみ）
// ブラウザ → ここ（KV「ACT_QUEUE」に積む）→ Apps Script が5分ごとに取りに来てシートに書く
// Apps Script は「自分のみ」公開のままでよい（Apps Script の方から取りに来るため）
const ALLOWED = new Set(['pick', 'asked', 'info']);

export async function onRequestPost({ request, env }) {
  const cookie = request.headers.get('Cookie') || '';
  if (!/(?:^|;\s*)yi_preview=1/.test(cookie)) return new Response('Not found', { status: 404 });
  let body = {};
  try { body = await request.json(); } catch (_) {}
  if (!ALLOWED.has(body.action)) return Response.json({ ok: false, message: 'その操作はできません' }, { status: 400 });
  const item = { action: body.action, row: String(body.row || '') };
  if (body.side) item.side = String(body.side);
  if (body.on === '0' || body.on === '1') item.on = body.on;
  if (body.text) item.text = String(body.text).slice(0, 500);
  if (!/^\d+$/.test(item.row)) return Response.json({ ok: false, message: '行番号が読み取れませんでした' }, { status: 400 });
  if (env && env.ACT_QUEUE) {
    const id = `a:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
    await env.ACT_QUEUE.put(id, JSON.stringify({ ...item, at: new Date().toISOString() }), { expirationTtl: 60 * 60 * 24 * 14 });
    return Response.json({ ok: true, queued: true });
  }
  const q = new URLSearchParams({ action: body.action, row: String(body.row || ''), format: 'json', key: CONFIG.ACT_KEY });
  if (item.on) q.set('on', item.on);
  if (body.side) q.set('side', String(body.side));
  if (body.text) q.set('text', String(body.text).slice(0, 500));
  try {
    const r = await fetch(`${CONFIG.CHECK_WEBAPP_URL}?${q}`, { redirect: 'follow' });
    const t = await r.text();
    try { return Response.json(JSON.parse(t)); }
    catch (_) { return Response.json({ ok: false, needAuth: true, message: 'Apps Script の公開設定がまだ「自分のみ」です' }); }
  } catch (e) {
    return Response.json({ ok: false, message: '通信に失敗しました' }, { status: 502 });
  }
}

// 裏で実行できなかったとき（Apps Script がまだ「自分のみ」公開のとき）の予備：合言葉を付けて Apps Script の画面へ移動する
export async function onRequestGet({ request }) {
  const cookie = request.headers.get('Cookie') || '';
  if (!/(?:^|;\s*)yi_preview=1/.test(cookie)) return new Response('Not found', { status: 404 });
  const u = new URL(request.url);
  const action = u.searchParams.get('action') || '';
  if (!ALLOWED.has(action)) return new Response('その操作はできません', { status: 400 });
  const q = new URLSearchParams({ action, row: u.searchParams.get('row') || '', key: CONFIG.ACT_KEY });
  for (const k of ['side', 'text', 'on']) if (u.searchParams.get(k)) q.set(k, u.searchParams.get(k));
  return Response.redirect(`${CONFIG.CHECK_WEBAPP_URL}?${q}`, 302);
}
