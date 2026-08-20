複合機スペック検索 PWA — GitHub Pages対応版

【アップロードするもの】
このフォルダの「中身」をすべてGitHubリポジトリの一番上（root）へアップロードしてください。
ZIPファイル自体をアップロードするのではありません。

必要ファイル:
- index.html
- app.js
- styles.css
- copiers.json
- manifest.webmanifest
- sw.js
- .nojekyll
- icons フォルダ

【GitHub Pages公開手順】
1. GitHubで新規Publicリポジトリを作成（例: mfp-spec-search）
2. 上記ファイルとiconsフォルダをアップロード
3. Settings → Pages
4. Source: Deploy from a branch
5. Branch: main / (root)
6. Save
7. 表示された https://ユーザー名.github.io/リポジトリ名/ をSafariで開く
8. iPhone Safariの共有 → ホーム画面に追加

【この版で調整済み】
- GitHub Pagesのサブディレクトリでも動く相対パス
- manifest / アイコン / JSON / Service Workerの参照
- オフラインキャッシュ
- .nojekyll追加

更新後に古い画面が残る場合:
Safariでページを再読み込みしてください。Service Workerのキャッシュ名はv2に更新済みです。
