// 初めて来た人に一度だけ、猫が「はじめに読んでほしいこと」を見せる
// 一度閉じたら二度と出さない（もう一度読みたい人は「このサイトについて」へ）
(() => {
  'use strict';
  const KEY = 'yi_intro_seen';
  try { if (localStorage.getItem(KEY)) return; } catch (_) { /* 保存できない環境でも一度は見せる */ }

  const markSeen = () => { try { localStorage.setItem(KEY, '1'); } catch (_) {} };

  const CAT = `<svg width="72" height="42" viewBox="0 0 64 36" overflow="visible" aria-hidden="true">
    <g class="c-body">
      <path class="c-tail" d="M10 30 C3 28 1 20 6 15" fill="none" stroke="#e9b27a" stroke-width="3.2" stroke-linecap="round"/>
      <ellipse cx="26" cy="27.5" rx="17" ry="7.5" fill="#f2c493"/>
      <path d="M18 21 q1.5 3 0 6 M23 20.3 q1.5 3.5 0 7 M28 20.5 q1.5 3 0 6" fill="none" stroke="#dc9a5c" stroke-width="1.4" stroke-linecap="round"/>
      <g class="c-head">
        <path d="M39.5 15 L40 6.5 L45 11.5 Z M48 11.5 L53 6.5 L53.5 15 Z" fill="#f2c493"/>
        <path d="M41 13 L41.3 9 L43.6 11.6 Z M49.4 11.6 L51.7 9 L52 13 Z" fill="#ffb3c1"/>
        <circle cx="46.5" cy="19" r="8.5" fill="#f2c493"/>
        <circle cx="43" cy="18.6" r="1.3" fill="#3a2a1e"/><circle cx="50" cy="18.6" r="1.3" fill="#3a2a1e"/>
        <path d="M45.6 21.4 h1.8 l-.9 1.1 Z" fill="#ff8fa3"/>
        <path d="M46.5 22.5 q-1 1.2 -2 .6 M46.5 22.5 q1 1.2 2 .6" fill="none" stroke="#3a2a1e" stroke-width=".8" stroke-linecap="round"/>
      </g>
    </g>
  </svg>`;

  function show() {
    const d = document.createElement('dialog');
    d.className = 'sheet intro';
    d.setAttribute('aria-labelledby', 'introTitle');
    d.innerHTML = `
      <div class="intro-cat">${CAT}</div>
      <h2 id="introTitle">はじめに読んでほしいこと</h2>
      <ul class="intro-list">
        <li><b>動画の部屋は、もう募集が終わっていることがあります。</b>問い合わせても「その部屋はもうありません」と言われることがよくあります。</li>
        <li><b>似た部屋も一緒に探せます。</b>同じ建物の別の部屋や、似た間取り・雰囲気の部屋も載せています。</li>
        <li><b>初期費用は、だいたいの目安です。</b>正確な金額は、問い合わせのときに確認してください。</li>
        <li><b>「いいね」はこのスマホの中に保存されます。</b>消えにくくしたいときは、ホーム画面に追加しておくのがおすすめです。</li>
      </ul>
      <p class="intro-note">この案内は一度だけ表示されます。もう一度読みたいときは、「その他」の「このサイトについて」から見られます。</p>
      <form method="dialog"><button class="primary wide">わかった</button></form>`;
    d.addEventListener('close', () => { markSeen(); d.remove(); });
    document.body.appendChild(d);
    markSeen();   // 閉じずにページを離れても、次からは出さない
    if (typeof d.showModal === 'function') d.showModal(); else d.setAttribute('open', '');
  }

  // ページの中身が見えてから、少し遅れてそっと出す
  const start = () => setTimeout(show, 1200);
  if (document.readyState === 'complete') start(); else window.addEventListener('load', start, { once: true });
})();
