# Clef 日次無料枠の自動復旧（移行準備）

GitHub Actionsの既存の Clef game planning review に毎日09:10 JSTと手動実行を追加する。同じconcurrencyグループを使う。手動実行は常にプレビュー、定期実行も repository variable CLEF_RECOVERY_MODE=enabled にするまでプレビュー（API消費・コメント投稿なし）。現在のChatGPT 09:00タスクは維持。

新しい審査コメントには本文（前後空白を除く）のSHA-256を記録する。唯一のopen審査Issue、現行本文のハッシュ、最新のbot結果、3036、UTCリセット到来を検証。同じ保留コメントIDへの再試行は事前claimコメントで1回に制限する。途中で不明な失敗が起きたらclaimを残し手動確認。過去のハッシュなし判定は対象外。既存の審査・採点・最大修正回数・PR #70 relay は維持。

## 切替
1. PRをマージし、手動プレビューと通常の審査でハッシュの記録を確認。
2. ChatGPTの09:00専用処理を停止（06:00やイベント処理は維持）。進行中の再試行がないことを確認。
3. GitHub Settings → Secrets and variables → Actions → Variables に CLEF_RECOVERY_MODE=enabled を設定。追加APIキー不要。
4. 次回の実際の3036保留時にActionsログ・claim・結果を確認。無理に無料枠を使い切らない。
5. 問題時は変数を削除し、旧09:00処理へ戻す。既存claimがある場合は手動確認してから再試行。実行済みの結果を再利用し、重複課金を避ける。

この段階ではGitHub ActionsからChatGPTを直接起動しない。永続的な全工程の状態機械も未実装。
