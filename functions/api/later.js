// 確認ページの「あとで」：判定をあとに回す動画を覚えておく（Ryuさんのみ）
// シートには書かず、KV「ACT_QUEUE」の later というキーに {動画ID: 押した時刻} でまとめて持つ。
// 押した瞬間に一覧から外れて、ほかの端末で開いても同じになる。
const KEY = 'later';

export const readLater = async env => {
  if (!env || !env.ACT_QUEUE) return {};
  try { return (await env.ACT_QUEUE.get(KEY, 'json')) || {}; } catch (_) { return {}; }
};

export async function onRequestPost({ request, env }) {
  const cookie = request.headers.get('Cookie') || '';
  if (!/(?:^|;\s*)yi_preview=1/.test(cookie)) return new Response('Not found', { status: 404 });
  if (!env.ACT_QUEUE) return Response.json({ ok: false, message: '保存先（KV）が設定されていません' }, { status: 500 });
  let body = {};
  try { body = await request.json(); } catch (_) {}
  const id = String(body.id || '');
  if (!/^(\d{10,25}|row\d+)$/.test(id)) return Response.json({ ok: false, message: '動画が読み取れませんでした' }, { status: 400 });
  const map = await readLater(env);
  if (body.on === '1') map[id] = Date.now(); else delete map[id];
  await env.ACT_QUEUE.put(KEY, JSON.stringify(map));
  return Response.json({ ok: true, message: body.on === '1' ? '「あとで」に移しました' : '一覧に戻しました' });
}
