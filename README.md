# GH-900 Study Lab

GitHub Foundations (GH-900) Study App。日本語のオリジナル問題100問で、受験対策と顧客への製品説明に役立つ知識を学びます。

## 学習する

「今日の10問」から始め、解説で各選択肢と公式資料を確認します。「復習」から期限到来、過去の誤答、ブックマークを選べます。「履歴・設定」で受験日と模試時間を設定できます。模試の学習目標は80%で、認定試験のスコアや合格判定とは異なります。

学習履歴は端末・ブラウザ内に保存します。端末を移行する場合は「履歴・設定」でJSONをエクスポートし、移行先でインポートします。インポートは既存データを置換します。iPhoneではSafariで開き、共有メニューから「ホーム画面に追加」を選択できます。初回オンライン起動でキャッシュが準備されると、問題と解説をオフラインでも利用できます。

## 端末間で同期する（v1.1）

公開者がFirebaseを設定すると、「履歴・設定」からGoogleアカウントでログインできます。以前の回答を移行する場合は、回答に使用したブラウザで「この端末の履歴をコピー」を選んでください。元の履歴は端末に残ります。同じGoogleアカウントの別端末に回答とブックマークが同期されます。

Firebase Consoleの設定、同期の仕様、競合と無料枠については [Firebase同期の設定ガイド](docs/FIREBASE_SYNC.md) を参照してください。

## 開発とテスト

- リポジトリ直下で `python3 -m http.server 3000` を実行し、`http://localhost:3000/` を開きます。
- GitHub Pagesと同じ構成を検証するには親ディレクトリから起動し、`http://localhost:3000/gh900-study-lab/` を開きます。
- Node.js 22以上で `npm test` を実行します。ログアウト時は外部のサービスを使用せず、同期を有効にしたときだけFirebaseの公開Web SDKを使用します。
- 問題の追加と履歴の仕様は [開発仕様書](docs/SPECIFICATION.md) と [AGENTS.md](AGENTS.md) を参照してください。

## GitHub Pagesで公開する

1. PRを確認して `main` にマージします。
2. リポジトリの **Settings → Pages → Build and deployment** で **Deploy from a branch** を選びます。
3. **main** と **/(root)** を選んで **Save** を押します。
4. デプロイ完了後に [公開予定URL](https://forestriveryade.github.io/gh900-study-lab/) を開き、問題の読み込みを確認します。

公開リポジトリで利用できるGitHub FreeのPagesを想定しています。サーバー契約やAPIキーは不要です。

[Microsoft Learnの公式試験ガイド](https://learn.microsoft.com/ja-jp/credentials/certifications/resources/study-guides/gh-900)（2026年1月時点の試験範囲）に基づく非公式の学習アプリです。

### ブラウザの回帰テスト

専用の一時プロファイルでChrome/Chromiumを起動し、配信サーバーを親ディレクトリで待ち受けさせます。実行すると専用プロファイル内のテスト用サイトデータが置き換わります。

```sh
chromium --headless --remote-debugging-port=9333 --user-data-dir=/tmp/gh900-test-browser about:blank
npm run test:browser
```

既定の検証先は `http://127.0.0.1:3000/gh900-study-lab/` です。必要に応じて、`STUDY_LAB_URL` と `STUDY_LAB_CDP` で変更できます。
