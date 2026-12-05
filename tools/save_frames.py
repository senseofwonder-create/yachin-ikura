#!/usr/bin/env python3
"""動画の場面画像（AIが動画を見たときのスクショ）を確認ページ用に保存する。

使い方:
  python3 tools/save_frames.py <動画ID> <画像1> <画像2> ...
  → frames/<動画ID>/1.jpg, 2.jpg ... と frames/index.json を更新する。
  そのあと git add frames && git commit && git push すれば確認ページに出る。

frames/ は合言葉クッキーがある人（Ryuさん）にしか見えない（functions/_middleware.js）。
他人の動画の一部なので、一般公開はしない。
"""
import json
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
WIDTH = 300
MAX_FRAMES = 10


def main():
    if len(sys.argv) < 3:
        print(__doc__)
        sys.exit(1)
    vid = ''.join(c for c in sys.argv[1] if c.isdigit())
    paths = [Path(p) for p in sys.argv[2:]][:MAX_FRAMES]
    out = ROOT / 'frames' / vid
    out.mkdir(parents=True, exist_ok=True)
    for old in out.glob('*.jpg'):
        old.unlink()
    n = 0
    for p in paths:
        try:
            im = Image.open(p).convert('RGB')
        except Exception as e:  # noqa: BLE001
            print('skip', p, e)
            continue
        h = round(im.height * WIDTH / im.width)
        im = im.resize((WIDTH, h), Image.LANCZOS)
        n += 1
        im.save(out / f'{n}.jpg', 'JPEG', quality=72, optimize=True)
    idx_path = ROOT / 'frames' / 'index.json'
    idx = json.loads(idx_path.read_text()) if idx_path.exists() else {}
    if n:
        idx[vid] = n
    else:
        idx.pop(vid, None)
    idx_path.write_text(json.dumps(idx, ensure_ascii=False, sort_keys=True))
    print(f'{vid}: {n}枚保存')


if __name__ == '__main__':
    main()
