# v1.1の実装計画とFirebase設定

## 実装計画

1. v1の保存キーと履歴JSONを維持し、端末のみの履歴と、Googleアカウントごとの履歴を分離する。
2. 既存回答を明示的な操作でコピーする。Firestoreには回答とブックマーク操作を小さいイベント単位で保存し、集計と復習日は既存の採点ロジックで再計算する。
3. アカウント別に未送信イベントを端末に保存し、次回オンライン接続で再送する。同期と最終確認日時を画面に表示する。
4. 本人のパスにだけアクセスできるSecurity Rulesを適用する。重複防止、競合、再送、既存履歴との互換性をテストする。

## Firebase Consoleの操作

1. [Firebase Console](https://console.firebase.google.com/) の **プロジェクトを作成** で、任意の名前（例 `gh900-study-lab`）を指定します。Google Analyticsは無効で構いません。料金プランは **Spark** のままにします。
2. **構築 → Authentication → 始める → Sign-in method** で **Google** を有効にします。プロジェクトの公開名とサポートメールアドレスを選んで保存してください。
3. **Authentication → Settings → Authorized domains → Add domain** に `forestriveryade.github.io` を追加します。スキームと `/gh900-study-lab/` は入力しません。ローカルで実際のGoogleログインを試す場合だけ、利用するホスト名（例 `localhost`）も個別に許可します。
4. **構築 → Firestore Database → データベースを作成** で、Standardエディションの既定のデータベース `(default)` を作成します。ロケーションは利用者に近いリージョンを選び、**本番環境モード** で開始します。
5. **Firestore Database → ルール** で、このリポジトリの [firestore.rules](../firestore.rules) を貼り付け、**公開** します。GitHub Pagesへの配信だけではルールは適用されません。
6. **プロジェクトの設定 → 全般 → マイアプリ → ウェブ（</>）** でウェブアプリを登録します。Firebase Hostingの設定は不要です。SDKセットアップの **Config** に表示されるウェブアプリの設定オブジェクトを、[js/firebase-config.js](../js/firebase-config.js) の `null` と置き換えます。`apiKey`、`authDomain`、`projectId`、`appId` を含め、`authDomain` はFirebaseが生成した値を使います。ウェブ設定はクライアントへ配布される公開識別情報です。サービスアカウントのJSONや秘密鍵は登録しないでください。
7. 設定を反映したブランチを `main` に取り込み、GitHub Actionsの **pages build and deployment** が成功したことを確認します。Firebase設定の変更時は `sw.js` のキャッシュバージョンも更新します。

## 今ある10問を移行する

PCの回答に使用した同じブラウザ・プロファイルから公開URLを開き、**履歴・設定 → 端末間同期 → Googleでログイン** を選びます。**この端末の履歴をコピー** を押し、同期完了を確認します。iPhoneで同じGoogleアカウントを選ぶと、回答、集計、復習予定とブックマークを確認できます。ポップアップがブロックされた場合はサイトのポップアップを許可してください。

コピー後も元の端末履歴が残ります。ログアウトすると端末のみの履歴に戻ります。アカウント別に保存された未送信データは、同じアカウントの次回ログイン時に再送されます。共有端末では利用後にログアウトしてください。アカウントのキャッシュはそのブラウザに残ります。

## 競合と無料枠

- 同じ回答内容（問題ID、回答集合、日時、学習日、モード）は同じドキュメントIDになります。再送やv1のJSONからの再移行で二重計上しません。異なる時点の回答は両方保持されます。
- 同じブックマークへの変更は論理時刻とイベントIDで決定します。取り消しを保存するため、オフライン端末から過去の追加が到着しても取り消しを上書きしません。ログイン前の移行データは明示的なアカウント側の更新より優先度が低くなります。
- 回答とブックマークを同期対象とします。テーマ、受験予定日、模試時間は端末ごとに保持します。日付ベースの集計は端末が記録した学習日を使用します。
- Sparkの無料枠内で動作します。専用サーバー、Cloud Functions、定期ジョブを使用しません。Firestoreは原則1操作あたり1ドキュメントを作成し、接続開始時はアカウント内イベントを取得します。履歴や利用者数が増えると読み取り回数が増えるため、Consoleの **Firestore Database → 使用状況** で利用量を確認できます。

[Googleログイン](https://firebase.google.com/docs/auth/web/google-signin) · [Security Rules](https://firebase.google.com/docs/firestore/security/get-started) · [Firestoreの無料枠](https://firebase.google.com/docs/firestore/quotas)

## 開発時のテスト

- `npm test` は採点と履歴、および同期モデルを検証します。
- Firebase CLIとJavaを用意し、リポジトリ直下で `firebase emulators:exec --only auth,firestore --project demo-gh900 "node tests/firestore-emulator.mjs"` を実行すると、専用のローカルデータでルールを検証できます。
- Firebaseウェブ設定を配送した後は、PCから既存履歴をコピーし、iPhoneのSafariで同じGoogleアカウントの集計を確認してください。オフラインで回答し、接続を戻してもう一方の端末に表示されることも確認できます。
