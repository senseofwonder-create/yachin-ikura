# SUUMO：建物名や言葉で一覧を絞る（fw2）

SUUMOの一覧URLに `fw2=<言葉>`（URLエンコード）を付けると、建物名・説明文に
その言葉を含む部屋だけが出る。建物名が分かったときや、動画に写った目印
（例：1階のスーパー「サミット」）で絞るときに、何十ページも見なくて済む。

例（中野区・建物名で全部屋）：
https://suumo.jp/jj/chintai/ichiran/FR301FC001/?ar=030&bs=040&ta=13&sc=13114&cb=0.0&ct=9999999&et=9999999&cn=9999999&mb=0&mt=9999999&shkr1=03&shkr2=03&shkr3=03&shkr4=03&fw2=<建物名>&pc=50

- sc は複数並べてよい（&sc=13104&sc=13113 …）。
- 開いたあとは、いつもの P(最小㎡,最大㎡) で読む。
  P は一度定義したら localStorage.setItem('ccP', P.toString()) で保存し、
  次のページでは eval('window.P='+localStorage.getItem('ccP')) で読み直せる。
- 目印の言葉（「サミット」など）は周辺環境の説明にも当たるので、
  築年数（cn）や広さ（mb/mt）も一緒に絞ると数ページで済む。
- 建物のページ（SUUMOライブラリー）は、部屋ページを開いて
  [...document.querySelectorAll('a[href*="/library/"]')].map(a=>a.href)[0]
  で取れる（http:// で出ることがあるので https:// に直して使う）。

Yahoo!不動産で見つけた広さぴったりの建物を、この fw2 でSUUMO・HOME'Sに当て直すのが早い。
