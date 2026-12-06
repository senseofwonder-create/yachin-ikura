"""保存済みの動画の場面画像（frames/<動画ID>/1.jpg〜）を1枚の一覧画像にまとめる。
TikTokを開き直さずに、HOME'S・at homeの候補の写真と見比べるときに使う。
使い方: python3 tools/montage.py <動画ID> <出力先.jpg>
"""
import sys, os, glob
from PIL import Image

vid, out = sys.argv[1], sys.argv[2]
paths = sorted(glob.glob(f'frames/{vid}/*.jpg'), key=lambda p: int(os.path.basename(p).split('.')[0]) if os.path.basename(p).split('.')[0].isdigit() else 999)
if not paths:
    sys.exit(f'frames/{vid}/ に場面画像がありません')
ims = [Image.open(p).convert('RGB') for p in paths]
w, h = ims[0].size
cols = 4
rows = (len(ims) + cols - 1) // cols
m = Image.new('RGB', (w * cols, h * rows), 'white')
for i, im in enumerate(ims):
    m.paste(im.resize((w, h)), ((i % cols) * w, (i // cols) * h))
m.save(out, quality=70)
print(len(ims), '枚', m.size)
