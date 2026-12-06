import { CONFIG } from './_lib/config.js';
import { parseCsv, esc } from './_lib/data.js';

// Ryuさん専用：AIが建物の名前すら出せなかった動画をまとめる「投稿者に聞く」ページ。
// ここから投稿者にコメントして、返ってきた物件情報を書き込むと、ClaudeとMuseが調べ直す。
// 保存しておいたTikTokのコメント（1行1件。「【投稿者】」で始まる行は投稿者本人の返信）
const commentsBlock = (r, esc) => {
  const lines = String(r.comments || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  if (!lines.length) return '';
  const head = /^（.*保存.*）$/.test(lines[0]) ? lines.shift() : '';
  const own = lines.filter(l => l.startsWith('【投稿者】')).length;
  return `<details class="cmt"><summary>コメント（${lines.length}件${own ? `・投稿者の返信${own}件` : ''}）${head ? `<small>${esc(head)}</small>` : ''}</summary><ul>${lines.map(l => `<li class="${l.startsWith('【投稿者】') ? 'own' : ''}">${esc(l)}</li>`).join('')}</ul></details>`;
};

export async function onRequestGet({ request }) {
  const cookie = request.headers.get('Cookie') || '';
  if (!/(?:^|;\s*)yi_preview=1/.test(cookie)) return new Response('Not found', { status: 404 });
  const url = new URL(request.url);
  const tab = url.searchParams.get('t') || 'todo'; // todo=まだ聞いていない / asked=コメント済み / got=情報をもらった

  let rows = [], error = '';
  try {
    const csvUrl = CONFIG.SHEET_CSV_URL.replace(/gid=\d+/, 'gid=' + CONFIG.CHECK_GID);
    const res = await fetch(csvUrl + '&t=' + Date.now(), { cf: { cacheTtl: 0 } });
    if (!res.ok) throw new Error('確認用タブを読み込めませんでした（' + res.status + '）');
    const [head, ...body] = parseCsv(await res.text());
    rows = body.map(r => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
  } catch (e) { error = e.message; }

  // 建物の名前が出ていない＝ClaudeもMuseも物件名を書いていない（または「特定できず」）。まだ誰も調べていない行は除く
  const noName = n => !n || /^特定できず/.test(n);
  const studied = r => !!(r.c_conf || r.m_conf);
  const busy = r => /調査中/.test(r.c_conf + r.m_conf);
  const held = r => r.adopted === '保留';
  // 似た物件として載せている（まだ正しい物件が分かっていない）動画も、投稿者に聞けるようにここに出す
  const simOnly = r => /^true$/i.test(r.similar || '') && !/^(Claude|Muse)/.test(r.adopted || '') && !r.name;
  const target = rows.filter(r => held(r) || simOnly(r) || (studied(r) && !busy(r) && noName(r.c_name) && noName(r.m_name) && !r.name && !r.adopted));
  const groups = {
    todo: target.filter(r => !r.asked && !r.owner_info),
    asked: target.filter(r => r.asked && !r.owner_info),
    got: rows.filter(r => r.owner_info),
  };
  const list = groups[tab] || groups.todo;
  const posterOf = r => (String(r.tiktok_url || '').match(/tiktok\.com\/(@[^/?#\s]+)/) || [])[1] || '';
  const postedAt = r => { try { const id = String(r.video_id || ''); if (!/^\d{16,}$/.test(id)) return ''; return new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Number(BigInt(id) >> 32n) * 1000)); } catch (_) { return ''; } };
  const app = CONFIG.CHECK_WEBAPP_URL;
  const clue = r => (r.c_evidence || r.m_evidence || '').replace(/^【[^】]*】/, '').replace(/^動画の手がかり[:：]?/, '').slice(0, 160);

  const cards = list.map(r => `
  <article class="c">
    <a class="cov" href="${esc(r.tiktok_url)}" target="_blank" rel="noopener"><img loading="lazy" alt="" src="/api/cover?id=${esc(r.video_id)}&amp;u=${encodeURIComponent(posterOf(r))}" onerror="this.remove()"><span>TikTokで開く</span></a>
    <div class="i">
      <p class="meta">${esc(r.row)}行目・${esc(posterOf(r))}${postedAt(r) ? '・投稿 ' + postedAt(r) : ''}${r.asked ? ` <span class="b">${esc(r.asked)}</span>` : ''}</p>
      ${simOnly(r) ? '<p class="held"><b>似た物件として掲載中：</b>投稿者から正しい物件が分かったら、下に書いて送ってください。調べ直して、同じページを正しい物件の情報に切り替えます</p>' : ''}
      ${held(r) ? `<p class="held"><b>保留中：</b>AIの答え（Claude＝${esc(r.c_name || '特定できず')}、Muse＝${esc(r.m_name || '特定できず')}）はどちらも違うと判定済み</p>` : ''}
      ${clue(r) ? `<p class="clue"><b>AIが分かったこと：</b>${esc(clue(r))}…</p>` : ''}
      ${commentsBlock(r, esc)}
      ${r.owner_info ? `<p class="got"><b>投稿者からの情報：</b>${esc(r.owner_info)}</p>` : ''}
      <div class="btns">
        <a class="btn main" href="${esc(r.tiktok_url)}" target="_blank" rel="noopener">TikTokでコメントする</a>
        <button type="button" class="btn" data-copy="詳細希望">「詳細希望」をコピー</button>
      </div>
      ${app ? `<div class="btns">
        <button type="button" class="btn ${r.asked ? '' : 'ok'} act" data-action="asked" data-row="${esc(r.row)}" data-on="${r.asked ? '0' : '1'}">${r.asked ? '「コメント済み」を外す' : 'コメントした'}</button>
      </div>
      <form class="info" data-row="${esc(r.row)}">
        <textarea name="text" rows="2" placeholder="投稿者から聞いた建物名・住所・家賃など">${''}</textarea>
        <button class="btn ok" type="submit">この情報で調べ直してもらう</button>
      </form>` : ''}
    </div>
  </article>`).join('');

  const tabLink = (k, label) => `<a href="?t=${k}" class="${tab === k ? 'on' : ''}">${label}（${groups[k].length}）</a>`;
  const html = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow">
<title>投稿者に聞く｜家賃いくら？</title>
<style>
:root{--line:#2a2a2a;--sub:#aaa;--mut:#888;--a:#E8453C}
body{margin:0;background:#000;color:#fff;font:15px/1.6 -apple-system,"Hiragino Sans",sans-serif}
header{padding:10px 14px;border-bottom:1px solid var(--line)}header h1{margin:0 0 4px;font-size:17px}header p{margin:0 0 8px;color:var(--sub);font-size:13px}
nav{display:flex;gap:6px;overflow-x:auto;white-space:nowrap}nav a{flex:none;color:#ddd;text-decoration:none;border:1px solid #444;border-radius:16px;padding:4px 12px;font-size:13px}nav a.on{background:#fff;color:#111;border-color:#fff}
main{padding:12px;display:grid;gap:12px;max-width:900px;margin:0 auto}
.c{background:#141414;border:1px solid var(--line);border-radius:14px;overflow:hidden;display:grid;grid-template-columns:120px 1fr}
.cov{position:relative;display:block;background:#222;min-height:200px;text-decoration:none}.cov img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.cov span{position:absolute;left:0;right:0;bottom:0;background:rgba(0,0,0,.6);color:#fff;font-size:11px;text-align:center;padding:4px}
.i{padding:10px 12px}.meta{margin:0 0 6px;font-size:12px;color:var(--sub)}.b{background:#173d22;color:#7be08f;border-radius:6px;padding:1px 6px;font-weight:700}
.clue{margin:0 0 8px;font-size:13px;color:#ddd}.got{margin:0 0 8px;font-size:13px;background:#1d2a3a;color:#bcd7ff;border-radius:8px;padding:6px 8px}
.btns{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px}.btn{flex:1 1 140px;min-height:42px;display:flex;align-items:center;justify-content:center;border-radius:10px;border:1px solid #444;background:none;color:#fff;font:inherit;font-weight:700;font-size:13px;text-decoration:none;cursor:pointer;padding:0 8px}.btn.main{background:var(--a);border-color:var(--a)}.btn.ok{background:#2f6b3d;border-color:#2f6b3d}
.info{display:grid;gap:6px}.info textarea{width:100%;box-sizing:border-box;background:#0d0d0d;color:#fff;border:1px solid #444;border-radius:8px;padding:8px;font:inherit;font-size:14px}
.empty,.err{color:var(--sub);text-align:center;padding:40px 10px}.err{color:#ff8a80}
.held{background:#2a2412;color:#f2cf5b;border-radius:8px;padding:6px 8px;font-size:13px;margin:6px 0}.cmt{margin:6px 0 8px}.cmt summary small{margin-left:6px;color:#888;font-size:11px}.cmt ul{list-style:none;margin:6px 0 0;padding:0;display:grid;gap:4px;max-height:320px;overflow:auto}.cmt li{font-size:13px;color:#ddd;background:#111;border-radius:8px;padding:6px 8px;word-break:break-word}.cmt li.own{background:#2a2412;color:#f2cf5b;font-weight:700}</style></head><body>
<header><h1>投稿者に聞く <span style="color:var(--a)">（Ryuさん専用）</span></h1>
<p>ClaudeもMuseも建物の名前を出せなかった動画です。TikTokで投稿者にコメントして、もらった情報を下の欄に書くと、AIが調べ直します。</p>
<nav>${tabLink('todo', 'まだ聞いていない')}${tabLink('asked', 'コメント済み')}${tabLink('got', '情報をもらった')}<a href="/check">確認ページへ</a></nav></header>
<main>${error ? `<p class="err">${esc(error)}</p>` : cards || '<p class="empty">ここに表示する動画はありません。</p>'}</main>
<script>
const DK='yi_done';const dget=()=>{try{return JSON.parse(localStorage.getItem(DK)||'{}')}catch(_){return{}}};const dset=(row)=>{try{const d=dget(),n=Date.now();for(const k in d)if(n-d[k]>20*60e3)delete d[k];d[row]=n;localStorage.setItem(DK,JSON.stringify(d))}catch(_){}};
(()=>{const d=dget(),n=Date.now();document.querySelectorAll('[data-row]').forEach(el=>{const t=d[el.dataset.row];if(t&&n-t<20*60e3){const a=el.closest('article');if(a)a.remove()}})})();
const toast=(m,ok)=>{let t=document.getElementById('toast');if(!t){t=document.createElement('div');t.id='toast';document.body.appendChild(t)}t.textContent=m;t.className=ok?'ok':'ng';t.style.opacity=1;clearTimeout(t._h);t._h=setTimeout(()=>t.style.opacity=0,2600)};
const send=async(body,el,card)=>{el.disabled=true;const old=el.textContent;el.textContent='送信中…';try{const r=await fetch('/api/act',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const j=await r.json();
if(j.ok){toast(j.message||(body.action==='info'?'情報を記録しました。調べ直しに回します':'「'+old+'」で記録しました'),true);dset(body.row);card.style.transition='opacity .4s';card.style.opacity=0;setTimeout(()=>card.remove(),450)}else if(j.needAuth){location.href='/api/act?'+new URLSearchParams(Object.entries(body).filter(([,v])=>v))}else{toast(j.message||'うまくいきませんでした',false);el.disabled=false;el.textContent=old}}catch(_){toast('通信に失敗しました',false);el.disabled=false;el.textContent=old}};
document.addEventListener('click',e=>{const b=e.target.closest('button.act');if(!b)return;e.preventDefault();send({action:b.dataset.action,row:b.dataset.row,on:b.dataset.on},b,b.closest('article'))});
document.querySelectorAll('form.info').forEach(f=>f.addEventListener('submit',e=>{e.preventDefault();const t=f.querySelector('textarea').value.trim();if(!t){toast('情報を書いてください',false);return}send({action:'info',row:f.dataset.row,text:t},f.querySelector('button'),f.closest('article'))}));
</script><style>#toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);max-width:90vw;padding:10px 16px;border-radius:12px;font-size:14px;font-weight:700;z-index:50;opacity:0;transition:opacity .3s;pointer-events:none}#toast.ok{background:#1f5f33}#toast.ng{background:#7a1f1f}</style>
<script>document.querySelectorAll('[data-copy]').forEach(b=>b.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(b.dataset.copy);const t=b.textContent;b.textContent='コピーしました';setTimeout(()=>b.textContent=t,1500)}catch(e){}}));</script>
</body></html>`;
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' } });
}
