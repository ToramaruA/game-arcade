# X自動投稿（Buffer）

Game Arcadeの新作がmainに追加されたときだけ、GitHub ActionsがBuffer経由でXに紹介を投稿する。

## 起動条件
- .github/workflows/x-autopost.yml がmainのsite/games/games.json変更時に実行される
- マージ前のゲーム一覧と比較し、新しく追加されたlisted: trueのslugだけを投稿する
- 既存ゲームの修正や、workflowを追加しただけのマージでは投稿しない
- ChatGPTの次作企画タスク、Claude Codeの制作PR、Cloudflare Pagesの公開手順は変更しない

## 投稿までの処理
1. SecretsのBUFFER_API_KEYでBuffer GraphQL APIに接続する
2. Bufferに連携したX（twitter）チャンネルが**ちょうど1つ**で有効であることを確かめる
3. 公開URL https://game-arcade-bdt.pages.dev/games/<slug>/ のHTMLとog.pngが閲覧できるまで確認する（最大およそ4分）
4. Bufferに登録済みの投稿を検索し、同じゲームURLを含む投稿があればスキップする
5. ゲーム名・説明文・URL・既存の共有画像og.pngを使い、createPostのmode: shareNowで送信
6. Bufferが受理したPost IDをActionsログに表示する

**Bufferが投稿を受け付けた時点と、Xで実際に表示された時点は異なる。**
Xへの配信失敗はBufferの投稿履歴で確認すること。Secretsの値そのものをログへ出してはいけない。

## 動作確認（投稿なし）
GitHub → Actions → **Publish new game to X via Buffer** → Run workflow。
入力slugに公開済みゲームのslug（例: wind-garden）を指定して実行する。
手動実行は**必ずプレビューだけ**で、Xへ投稿しない。ログに投稿文・画像URLが表示される。

## 注意・制約
- BufferのAPIキーはSettings → Secrets and variables → Actions → BUFFER_API_KEYに保存する
- 複数のXアカウントをBufferに連携した場合、誤投稿防止のため停止する（将来チャンネルID指定が必要）
- 再実行時はBufferの既存投稿を確認してから送信する。ただしBufferの履歴削除、API側の不整合、投稿後で記録が見えるまでの短時間などでは完全な重複防止を保証できない
- 既存投稿の履歴が多すぎて確認しきれない場合は送信せず失敗する
- Cloudflareが公開できなかったときは投稿しない。失敗した場合はActionsのログを確認する
- 以前から公開しているゲームを後から自動投稿する仕組みではない
- URLが変更されたらscripts/config.jsと公式サイト側のcanonical/OG画像設定を合わせて変更する

## 公式仕様
- https://developers.buffer.com/examples/create-text-post.html
- https://developers.buffer.com/examples/create-image-post.html
- https://developers.buffer.com/guides/pagination.html

## 投稿別の実績を見る（読み取りのみ・手動）
GitHub → Actions → **X post metrics via Buffer (read-only)** → Run workflow。
`scripts/x-metrics-report.mjs` が、Bufferに連携したXチャンネル（ちょうど1つ）の投稿を読み、ログとジョブの Summary に次を出す。

- 送信済み（status: sent）の件数、配信失敗（status に error/fail）の件数、全投稿の status 内訳
- 投稿ごと：投稿ID、作品slug（本文のURLから）、本文の冒頭、送信時刻（`sentAt` がAPIにあるときだけ）、予定時刻（`dueAt`。実際の送信時刻とは区別）、`metricsUpdatedAt`、metrics の type/name/value/unit
- 取得できた指標の種類：表示回数・反応・リンククリック（type/name に link/url と明示されたものだけ）・汎用クリック（リンククリックとは断定しない）

決まりごと：
- GraphQL の `query` だけを送る（送る前に `mutation` を拒否する）。新規投稿・削除・予約・設定変更はしない。定期実行はしない。
- BufferのAPIは実験的なので、Postの項目はスキーマを調べて、ある項目だけを取得する。調べられないときは公式例の項目（status・dueAt・metricsUpdatedAt・metrics）で取得する。
- 取得できない値・未更新の値は 0 にせず「取得不可」「未更新」と表示する。
- 鍵の値・アカウント名は出さない。
- ログと Summary は公開されるので、クリック・リーチ・率・汎用エンゲージメントなど X 上で公開されていない指標は、種類名だけ出して値は出さない（`publicMetricKey()`）。値は Buffer の分析画面で確認する。
- APIで取れないときは、無料の Buffer の Insights（分析）画面で投稿ごとの表示・反応を手で確認する。

参考：https://developers.buffer.com/examples/get-posts-with-metrics.html ／ https://support.buffer.com/en-us/articles/what-is-buffers-api-GtIYIQilz5

## 集客ダッシュボード（Issue #100 の本文・毎朝自動）
`.github/workflows/traffic-dashboard.yml`（毎日 6:47 JST、または main での手動実行）が `scripts/traffic-dashboard.mjs` を動かし、
Issue #100「[REPORT] アクセスの記録」の**本文**を最新の値で上書きする。#118（ゲーム開発管理）の管理リンクからも開ける。

- 載せるもの：集計期間・最終取得日時、サイト全体の PV／訪問と前の7日との比較、日別 PV（直近14日・UTC の日付）、公開中のゲーム別 PV（`games.json` から自動）、参照元（上位10）、X からの流入 PV、
  Buffer 経由の X 投稿の履歴（送信日時・作品・公開投稿 URL・状態ごとの件数・配信失敗数）。
- 載せないもの：X の分析指標（表示・いいね・クリック等。本文には「未取得」と出す）・アカウント情報・鍵・内部 ID・API の応答そのもの・投稿本文。分析指標は Buffer にログインして分析画面で見る。
- **X の分析指標は取得しない（#142 のオーナー方針）**：毎日の取得では `metrics` と `metricsUpdatedAt` を、スキーマ照会で見つかっても問い合わせに入れない（指標の型も調べない）。土台は自動投稿と同じ `id`・`text` で、ほかは `status`・`sentAt`・`dueAt`・`createdAt`・`externalLink` のうちスキーマにあるものだけ。指標の取得はこれ以上試さない。投稿履歴も取れない場合は、PV と流入元を中心に運用する。
  手動の読み取りレポート（上の「X post metrics via Buffer」）は従来どおり指標も問い合わせる（手動実行のときだけ）。
- PV は週次コメントと同じ定義（Cloudflare Web Analytics、本番ホストだけ、UTC の日付で直近7日）。X からの流入 PV はクリック数とは別物。
- 片方の取得に失敗しても、もう片方は更新する。失敗した側は「取得に失敗」と日時・種類を出し、最後に成功した値を残す（0 と区別）。両方失敗したときだけ Actions が失敗になる。
- 日別 PV があとから変わった日は「前回の取得から値が変わった日」として出す（週次コメントで同じ週の値が食い違った件の調査用）。
- 週次コメント（月曜の朝・メール通知あり）は今までどおり。日次の処理はコメントを増やさない。同じ concurrency グループなので同時には動かない。
- 本文の最後の隠しコメント（`traffic-dashboard-state`）は「最後に成功した値」の保存場所。消すと次回から作り直す（過去の日別の比較は消える）。
- 書き換えるのは、番号100・題名・作成者（github-actions[bot]）・印・open がすべて合う Issue だけ。

確認方法（マージ後）：GitHub → Actions → **Traffic dashboard (daily)** → Run workflow（main）。終わったら Issue #100 を開く。
ログには「PV: OK／X: OK」と失敗の種類だけが出る。

実 API で未確認の項目：Cloudflare の日別（`date` の次元）、Buffer の `externalLink`（公開投稿 URL）。取れないときは「取得できなかった」「URL 取得不可」と出る。

### X の取得に失敗したときの見方（段階別の診断・#140）
ログ（`X: FAILED (...)`／`X partial: ...`）と Issue #100 の「取得に失敗」には、次の形の**診断だけ**が出る。応答の原文・鍵・アカウント名・投稿やチャンネルの ID・非公開の指標は出さない。

`段階=<段階名>・HTTP <状態>・GraphQL <コード>・分類 <分類>・項目 <こちらが送った項目名>・位置 <応答の位置>`

- 段階名：`config`（鍵）→ `account`（接続・認証）→ `channels`（チャンネル一覧）→ `channel_select`（X チャンネルがちょうど1つか）→ `schema`（スキーマ照会。拒否されても止めず、公式例の項目で続ける）→ `posts`（投稿履歴）。任意の部分は `metrics`・`optional_fields`（sentAt・externalLink など）・`status`。
- GraphQL コードと分類は許可リストにあるものだけ（それ以外は `OTHER`／`unclassified`）。項目名・位置も、こちらの問い合わせに出てくる名前だけ（それ以外は `?`）。
- 分類はエラー文の言葉から付けた**目安**で、原因の断定ではない（例：`auth_or_permission_message` は「認証・権限らしい言葉があった」という意味）。

投稿履歴は必須の項目（id・text）を優先して読む。項目が API と合わない検証エラー（HTTP 200 でも 400 でも）になったら、エラーが名指しした項目（エラー文の項目名、または位置 `posts.edges.#.node.<項目>`）だけを外して読み直す。
ダッシュボードの毎日の取得では、分類できない GraphQL エラー（`OTHER`／`unclassified` など）でも、レート制限・内部エラー・認証らしいもの以外なら同じように任意項目を外して読み直し、id・text だけでも履歴を残す（#142）。
名指しがないときだけ、指標 → 任意項目 → status の順に外し、「原因の項目は特定できず、順に外した」と書く。
外した項目は、ダッシュボードで個別に「取得に失敗（診断）。0 ではない」と出し、投稿の件数などは更新する。レート制限・内部エラー・HTTP・通信の失敗は項目のせいにせず、読み直さない。
スキーマ照会では、オブジェクト型の項目や必須の引数がある項目は選ばない（それだけで問い合わせ全体が失敗するのを防ぐ）。

日別 PV の合計が期間 PV と一致しないときは、日別の表の下にその旨を出す（日別は別の問い合わせ。原因は未確定）。週次の比較には期間 PV を使う。
