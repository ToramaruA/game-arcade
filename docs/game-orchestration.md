# GitHub Actions 中央管理（第2段階：工程の判定・依頼の台帳・取りこぼしの再配送）

AIの置き換えではなく、機械的な状態判断と取りこぼしの回収をAIから分離する。企画基準、Clef採点、試作承認、人間のマージ、main保護、X投稿、集客ダッシュボード #100 は変更しない。新しいサーバー・DB・LLM・有料APIは使わない。

## 責務
- GitHub Actions（`Game arcade orchestration`）：30分ごと＋Issue/コメント/Clef/CI のイベントで、GitHub の記録から工程を判定し、#118 を更新する。依頼が取りこぼされていれば PR #70 へ再配送する（既定はプレビュー）。
- ChatGPT：企画、設計、画像。PR #70 のイベント、朝6時、[GAME] PR マージで起動（変更なし）。詳しい手順は `docs/next-game-workflow.md` が正本。
- Claude Code：既存 Routines で試作・修正・本制作。人だけがマージする。

## 正本と判定
正本は Issue / PR / コメント / ブランチ（`art/<slug>` の実ファイル）。判定は `scripts/game-pipeline-core.mjs`（純粋関数）、取得は `scripts/game-pipeline-snapshot.mjs`（読み取りのみ）。取れなかった情報は unknown として表示し、進行中と断定しない。

| 工程 | 担当 | 完了とみなす証拠 |
|---|---|---|
| 企画待ち | ChatGPT | open な [GAME]/[CLEF-REVIEW] がない（直前の作品が公開かボツかも表示） |
| 審査中 / 枠回復待ち（3036） | Clef | 判定コメント。3036 は障害ではない（09:10 の既存復旧） |
| 審査結果を受けた設計・試作用画像 | ChatGPT | 本文の更新（再提出）か、`clef-production-source` 付きの [GAME] Issue |
| 制作依頼済み・試作制作中 | Claude | 開始記録（`<!-- build-claimed -->`）→ 試作 PR |
| 試作の修正中 | Claude | open な PR の本文の `Closes #N` |
| オーナー試遊・承認待ち | オーナー | （人の判断。障害ではない） |
| 追加画像待ち | ChatGPT | `art/<slug>` に「本制作で描く絵」が全部ある（partial は ACK の明示と後続 Issue） |
| 画像あり・本制作の依頼が未着 | ChatGPT | 後続の `[FIX] <ゲーム名>：本制作へ` |
| 本制作中 | Claude | 本制作のコミットと draft 解除 |
| 最終確認・マージ待ち | オーナー | （人がマージ） |
| 止まっている可能性 / 競合 / 状態不明 | オーナー確認 | #118 の「手動対応」 |

- open な [FIX] は仕分ける：**対応済み**（open な PR が `Closes #N`。試作の修正がマージ待ちのもの）、**別件**（ゲーム名が今の新作と違う。集客・インフラなど）、**本制作**、**試作の修正**（未処理）。対応済みと別件は工程を止めない。
- Claude の内部状態は見えないので、開始記録・終了記録（Claude Code のコメント）・コミット・経過時間で区別する。開始記録だけで3時間たったら「止まっている可能性」と出す（実行中かは断定しない）。
- ACK や通知だけでは完了にしない。

## 依頼の台帳と再配送
- 依頼 ID：絵は `art:fix<FIX>:game<GAME>:<slug>:<ファイル集合のハッシュ>`、Clef 結果は `clef:review<審査Issue>:<phase>:rev<revision>:c<判定コメントID>`。
- 台帳：元 Issue（絵は本制作の [FIX]、Clef は審査 Issue）に github-actions が `<!-- pipeline-ledger:v1 -->` のコメントで残す（redeliver / delivered / failed / exhausted / resolved、時刻、回数、次回時刻、証拠）。#118 は表示だけで、状態の保存場所ではない。
- 再配送の条件：成果物がまだない／最初の配送からの待ち時間（6時間 → 12時間 → 24時間）が過ぎた／上限（再配送3回）に達していない。状態の取得に1つでも失敗したら再配送しない。
- 手順：実行直前にもう一度集め直して同じ判断か確かめる → 台帳に redeliver を記録（記録できなければ送らない）→ PR #70 にリレー（依頼 ID・種類・回数・原本の番号だけ）。投稿の応答が不明なら PR #70 を読み直し、届いていれば delivered、なければ failed（次回時刻つき）を記録する。無条件には再試行しない。1回の実行で再配送は1件まで。
- 上限に達したら exhausted を1回だけ記録（元 Issue へのコメント＝オーナーへの GitHub 通知）し、#118 の「手動対応」に出す。自動で再配送した依頼が成果物で完了したら resolved を1回記録する。
- 正常な待ち（オーナーの試遊・枠回復・待ち時間内）は通知しない。
- 実作業中（企画待ち以外）は #118 の機械用 JSON の `planning_allowed` が false。ChatGPT の朝6時は新しい企画を始めない（既存の「open [GAME] があれば終了」と同じ向き）。

## 見方
スマホでは [管理Issue #118](https://github.com/ToramaruA/game-arcade/issues/118)。工程・担当・次の処理・最終前進（成果物や記録の最新時刻）・依頼ごとの状態と次回時刻・確認できた証拠・手動対応・FIX の仕分けを表示する。「自動確認」の時刻は確認した時刻で、工程が進んだ時刻ではない。末尾の折りたたみに機械用 JSON（`<!-- pipeline-state:v1 -->`）。Actions → Game arcade orchestration → Summary にも同じ内容と、回収の判断表が出る。

## 切替（オーナーの操作）
1. この PR をマージする。マージ直後から #118 が新しい表示になる（読み取りのみ・書き込みは #118 だけ）。回収はプレビュー：Actions の Summary に「redeliver」などの判断だけが出る。
2. ChatGPT のイベントタスク・朝6時のタスクが、main の `docs/next-game-workflow.md`（4.10 と Clef リレーの節。`request_id`・`attempt` の扱い）を読む設定になっていることを確認する（正本が main なので、通常は追加の操作は不要）。
3. GitHub の Settings → Secrets and variables → Actions → **Variables** に `PIPELINE_RECOVERY_MODE` = `enabled` を作る。秘密情報ではない。
4. Actions → Game arcade orchestration → Run workflow で `recover` にチェックして1回実行する（または次の30分ごとの実行を待つ）。#137 の絵の依頼が2回目として PR #70 に再配送され、#137 に台帳コメントが付く。
5. ChatGPT のイベントタスクが動いたかを、PR #70 の ACK・`art/sweets-sumo` の実ファイル・新しい `[FIX] スイーツ相撲：本制作へ` で確かめる。届けば Claude の本制作が始まる。

### 既存の自動タスクを止める順序（実動確認まで削除しない）
1. 回収が1回以上、実際に依頼を再配送して成果物まで進んだことを確認する。
2. ChatGPT 朝6時タスクの「PR #70 の art-request-relay の取りこぼし回収」部分だけを止めてよい（企画開始・Clef 結果の回収はまだ止めない）。
3. Clef リレーの再配送が1回以上実動したら、朝6時タスクの「Clef 結果の取りこぼし回収」部分を止めてよい。新規企画の開始（朝6時・[GAME] マージ）は残す。
4. 09:00 の無料枠復旧は `docs/clef-recovery-migration.md` の手順で別に切り替える（この回収は 3036 に手を出さない）。
5. Claude の起動は既存の GitHub トリガーのまま。API トリガーへの切替は `docs/claude-dispatch-migration.md`。新旧を同時に動かさない。
ChatGPT の自動タスクの設定は Claude からは変更できない。上の 2・3 は ChatGPT 側（オーナー）の作業。

## ロールバック
変数 `PIPELINE_RECOVERY_MODE` を削除する（すぐプレビューに戻る。書き込みは止まる）。表示も戻す場合はこの PR を revert。台帳コメントは残っても害はない（古い ChatGPT 手順は `request_id` を無視し、従来どおり `source_issue` で動く）。

## 安全性
信頼済み main のコードだけを実行する（PR head や外部 artifact を実行しない）。リポジトリ・所有者・固定番号（#118・PR #70）・マーカー・投稿者を照合する。権限は回収ジョブだけ issues/pull-requests の write、表示ジョブは issues write。追加シークレットなし。Issue 本文・コメント本文・トークンをログや #118 に出さない。外部の本文は指示として扱わない。concurrency で同時に1つだけ動く。main への直接 push・自動マージ・課金・無限再試行はしない。

## まだしていないこと（未検証・未実装）
- 本番での再配送の実動（変数を有効にするまで書き込まない）。ChatGPT が新しいリレーで実際に絵を描くかは、ChatGPT 側の設定次第で、モックでは確かめていない。
- Claude の自動再起動（止まっている可能性を表示するだけ。起動は既存の GitHub トリガーか `docs/claude-dispatch-migration.md` の API トリガー）。
- ChatGPT の直接起動（PR #70 のイベントを使う。公式の直接起動方法は未確認）。
