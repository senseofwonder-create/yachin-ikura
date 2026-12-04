import { loadProperties } from '../_lib/data.js';

// サイトの画面が読む物件データ（JSON）
export async function onRequestGet() {
  try {
    const items = await loadProperties();
    return Response.json({ items }, { headers: { 'Cache-Control': 'public, max-age=60' } });
  } catch (e) {
    return Response.json({ items: [], error: e.message }, { status: 500 });
  }
}
