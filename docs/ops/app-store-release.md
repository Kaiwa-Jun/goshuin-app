# App Store の運用（版・ビルド・審査）

2026-12-27 時点。iOS だけを配信している（Google Play は出していない）。配信地域は日本に加え、2026-11-28 から米国・英国・オーストラリア・カナダ・台湾・香港（[growth.md](growth.md) の 6。EU は入れていない）。

## 1. いまの状態

| 版    | 状態                                       | メモ                                                                                                                                                                                                                                                                                |
| ----- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.0   | 2026-09-19 承認・09-22 公開                | 審査で 5 回却下されてから通った                                                                                                                                                                                                                                                     |
| 1.1.0 | 2026-09-23 公開                            | 日本地図・月参り・印・オンボーディング・新しいアイコン                                                                                                                                                                                                                              |
| 1.2.0 | 2026-10-05 公開                            | 名前・サブタイトル・キーワードを変えた。検索の表示が増えた                                                                                                                                                                                                                          |
| 1.3.0 | 2026-10-29 04:39 公開                      | 01:12 に審査に出し、約 3 時間半で通った。下の 2 を参照                                                                                                                                                                                                                              |
| 1.4.0 | 2026-12-07 公開                            | 月参りのお知らせ（#347）など。ビルド 30。下の 2.1 を参照                                                                                                                                                                                                                            |
| 1.4.1 | **2026-12-25 6:58 公開（いま出ている版）** | 12/24 20:29 に審査に出し、約 10 時間半で通った。記録画面の寺社の欄の直し。ビルド 31（develop `5fe5e3d`）。下の 2.2 を参照                                                                                                                                                           |
| 1.4.2 | **審査待ち（2026-12-27 1:55 に提出）**     | 写真の撮影日を訪問日の初期値にする（#383）・「撮影する」と「写真から選ぶ」を同じ大きさで並べる（#385）。ビルド 32（develop `824f1ea`）を 12/26 に TestFlight に上げ、オーナーが iPhone で確かめた（カメラ・日付・保存の 3 つとも問題なし）。公開は承認されたら自動。下の 2.3 を参照 |

1.3.0 の中身: 記録が 0 枚の人の最初の 1 枚を手伝う（地図の下のカード・近くの寺社の一覧・1 枚目の保存で県に色が差す。Issue #327）。

1.3.0 で App Store Connect に入れ済みのもの（2026-10-15）:

- 英語（en-US）の掲載文（名前「Goshuin Sanpo: Temple & Shrine」・サブタイトル・キーワード・説明文・プロモーション・What's New）
- 日本語のキーワードの入れ替え・スクショ 4 枚（オーナー承認済み）・What's New（日本語・英語）
- マーケティング URL とプライバシーポリシーの URL を goshuinsanpo.com に（サポート URL は GitHub の Issues のまま）
- 公開のしかた: 審査が通ったら自動で公開（`AFTER_APPROVAL`）
- 文面の元: `docs/project/store-metadata.md`

## 2. 1.3.0 を出すまでの手順（2026-10-29 に済んだ。次の版も同じ順で）

1.3.0 では、1〜4 を 10/17 に、5〜8 を 10/29 に済ませた。審査のメモは `~/goshuin-work/asc/notes/notes-1.3.0-new.txt`（前のメモは同じフォルダの `backup/`）、出すのは `asc-submit-1.3.0.mjs`。英語（en-US）の掲載にはスクショを入れていない（日本語の 4 枚が使われる）。次の版では、道具の版の番号を書き換えて使う。

1. **オーナーに、本番ビルドを始めてよいか聞く**（EAS のビルドの回数を使う。無料の枠は月ごと。2026-09 に使い切ったことがある）
2. ビルドする作業場所を develop の最新にして、`git status` が空なのを見る。`app.json` の `version` が `1.3.0` なのを見る
3. **`npm ci` を流す**（流さないと、手元とビルドの側で runtimeVersion の指紋が食い違って落ちる。1.2.0 のビルド 22 がこれで落ちた）

   ```sh
   npm ci
   npx expo-updates runtimeversion:resolve --platform ios   # 値を控えておく
   eas build --profile production --platform ios
   ```

   - ビルド番号は EAS の側で自動で 1 つ上がる（`appVersionSource: remote`・`autoIncrement`）
   - 失敗したら `eas build:view <id> --json` の `logFiles`（gzip）を開いて、落ちた段を読む

4. ビルドが App Store Connect に届いて「処理済み（VALID）」になるのを待つ（`~/goshuin-work/asc/asc-wait-build.mjs`）。届いたビルドを 1.3.0 に付ける（`asc-prepare-1.2.0-b24.mjs` と同じ形。版とビルドの番号を 1.3.0 に書き換えて使う）
5. **審査用のメモ（App Review の Notes）が 1.2.0 のときの文のまま**なので、1.3.0 の中身に書き直す。今の値は `asc-read-1.3.0-review.mjs` で読める（パスワードは画面に出さない）
6. `asc-set-auto-release.mjs`・`asc-submit-1.2.0-b24.mjs` は版の番号が `1.2.0` のまま書いてある。1.3.0 に直してから使う
7. `asc-presubmit-check.mjs`（1.3.0 に直してある）で、出す前の状態を確かめる
8. **全体をオーナーに見せる**（ビルド・What's New・スクショ・審査のメモ）。了承をもらってから審査に出す
9. 出したあと: 審査の状態を API で見る。通ったら自動で公開される。公開されたら、2 週間後に検索の順位を測り直す（[growth.md](growth.md)）

### 2.1 1.4.0 で変わったこと（2026-12-06）

- 道具は `~/goshuin-work/asc/asc-1.4.0.mjs` 1 本にまとめた（`status`・`create`・`attach N`・`whatsnew`・`shots`・`release`・`notes read|write`・`submit`。書き込むものはどれも `--dry` が使える）。**次の版は、この中の `VS = '1.4.0'` と画像・文の場所を書き換えて使う**
- 版（appStoreVersion）は API で作った（`create`）。掲載文・キーワード・日本語のスクショは前の版から引き継がれる。公開のしかたは作るときに `AFTER_APPROVAL` を入れた
- スクショ: 日本語・英語（en-US）とも 6.9 インチに初詣向けの A 案（夜の紺）4 枚。素材は `~/goshuin-work/store-next/hatsumode-1.4.0/{ja,en}/A-kon/`（オーナーの記録が写るので Git に入れない）。英語に画像を入れたのは 1.4.0 から
- 審査のメモ: `~/goshuin-work/asc/notes/notes-1.4.0.txt`（3989 文字。上限 4000 に近いので、足すときは削る）
- **Push の能力**: `expo-notifications` を入れると、ローカルの通知だけでもアプリに `aps-environment` が付く。App ID（com.goshuin.app）に Push Notifications が無いと、EAS のビルドが「プロファイルが Push を含まない」で落ちる（ビルド 26）。直し方:
  1. `~/goshuin-work/asc/asc-bundle-caps.mjs --add-push` で App ID に Push を足す（足すと今のプロファイルが INVALID になる）
  2. App Store Connect の API キーを環境変数（`EXPO_ASC_API_KEY_PATH`・`EXPO_ASC_KEY_ID`・`EXPO_ASC_ISSUER_ID`・`EXPO_APPLE_TEAM_ID`・`EXPO_APPLE_TEAM_TYPE=INDIVIDUAL`）で渡し、`eas build` を対話のモードで動かすと、「元のプロファイルを使い直すか」に yes でプロファイルが作り直される（`--non-interactive` だとプロファイルを確かめずに古いまま使う）。続けて出る「Push Notifications を設定するか」（サーバーから送るための APNs の鍵）は、ローカルの通知だけなので要らない
  3. そのあと `--non-interactive` でビルドする（ビルド 30）。`.ipa` の `codesign -d --entitlements` で `aps-environment=production` を確かめた
- App Store Connect に上げるのは `eas submit --platform ios --profile production --id <EAS のビルド ID>`。`eas.json` の鍵の場所 `./credentials/AuthKey_<ID>.p8` は作業場所に無いので、そのときだけ `~/.appstoreconnect/` の鍵へのシンボリックリンクを置き、終わったら消す（`*.p8` は Git に入らない）
- プライバシーの答えは変えていない（お知らせは端末の中で予約するだけで、サーバーへ何も送らない）
- オーナーの iPhone では試さずに出した（12/6 にオーナーが了承）。シミュレーター（`ios/` を `expo prebuild` して `xcodebuild` で Debug。`expo run:ios` はシミュレーターを実機と取り違えて動かなかった）で、ログインしていない状態の画面だけ確かめた

### 2.2 1.4.1 で変わったこと（2026-12-24）

- 道具は `~/goshuin-work/asc/` の 3 本。次の版は、版とビルドの番号・文の場所を書き換えて使う
  - `asc-dump-1.4.1.mjs <保存先>`: 版・ビルド・提出・全言語の文・画像・審査の情報・価格・配信する国を読んで控える（書き込まない）
  - `asc-1.4.1.mjs create | text | attach 31 | submit`（どれも `--dry` が使える）。`text` は `~/goshuin-work/aso/1.4.1/store.json` と違う欄だけを書き、読み直して確かめる
  - `asc-compare-1.4.1.py <控え> <今> <store.json>`: 前の版と比べ、予定した欄のほかが変わっていたら NG を出す。OK を見てから `submit` する
- 店の控えは `~/goshuin-work/asc/backup/store-{before,presubmit,submitted}-1.4.1-20261224.json`
- サブタイトルは版ではなく `appInfo` の側にある。提出準備中の `appInfo` は、版を作るとできる
- 版を作ると、プロモーションテキスト・画像・説明文・審査の情報は 1.4.0 から引き継がれた
- 審査のメモは 1.4.0 の文のまま出した（1.4.1 は新しい機能が無い直しだけの版）
- `eas submit` から、ビルドが VALID になって付けられるまで 4 分ほどだった

### 2.3 1.4.2 で変わったこと（2026-12-27）

- 道具は 2.2 の 3 本を 1.4.2 に替えたもの（`asc-dump-1.4.2.mjs`・`asc-1.4.2.mjs`・`asc-compare-1.4.2.py`。文は `~/goshuin-work/aso/1.4.2/store.json`）。`text` は What's New だけを書く。`asc-dump` は年齢制限とカテゴリも控える
- 変えたのは What's New（日本語・英語）だけ。ほかの文・画像・審査の情報とメモ・年齢制限・カテゴリ・価格・配信する国が 1.4.1 と同じなのを、出す前に確かめた
- 店の控えは `~/goshuin-work/asc/backup/store-{before,presubmit,submitted}-1.4.2-20261227.json`
- 版と審査の状態だけを読むのは `node ~/goshuin-work/asc/asc-status.mjs`（どの版でも使える。書き込まない・鍵は出さない）

## 3. App Store Connect の API

ブラウザを使わずに、たいていの操作ができる。鍵は `~/.appstoreconnect/` にある `.p8` のファイル（ID と場所は PRIVATE.md）。鍵の中身は読まない・出さない。

| できること                                                   | 道具                                                                                                                     |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| 版・ビルド・審査の状態を読む                                 | `~/goshuin-work/asc/asc-status.mjs`・`~/goshuin-work/dashboard/collect-asc.mjs`・`scripts/asc-review.mjs status`（リポ） |
| What's New・プロモーション・説明文・キーワード・URL を変える | `~/goshuin-work/asc/asc-finish-1.3.0.mjs` など                                                                           |
| スクショを差し替える                                         | `asc-shots-1.3.0.mjs`                                                                                                    |
| ビルドを版に付ける                                           | `asc-prepare-1.2.0-b24.mjs`（形の見本）                                                                                  |
| 公開のしかたを変える（`releaseType`）                        | `asc-set-auto-release.mjs`                                                                                               |
| 審査に出す・取り下げる                                       | `asc-1.4.0.mjs submit`・`asc-cancel-review.mjs`                                                                          |
| 版を作る・文・画像・メモ・ビルド                             | `asc-1.4.1.mjs`（上の 2.2）・`asc-1.4.0.mjs`（画像とメモ。上の 2.1）                                                     |
| App ID の能力（Push など）を読む・足す                       | `asc-bundle-caps.mjs`                                                                                                    |
| 審査用のメモ・添付                                           | `scripts/asc-review.mjs notes`・`attach`（リポ）                                                                         |
| 手動公開の版を公開する                                       | `POST appStoreVersionReleaseRequests`                                                                                    |
| ダウンロード数などのレポート                                 | `~/goshuin-work/marketing/effect/asc-dl.mjs`（Analytics Reports）                                                        |

- 書き込みは外のサービスの変更なので、**前にオーナーの了承を取る**
- `--dry` が付く道具は、先に `--dry` で中身を見てから本番で動かす
- 版の情報（`appInfo`）は 2 つある。公開中の版のもの（`READY_FOR_SALE`）は触らない。直してよいのは提出準備中のほう
- API でできないこと: 審査の担当者への返信（Resolution Center）、App のプライバシーの一部。これはオーナーにブラウザでログインしてもらい、操作だけ手伝う

## 4. 審査で気をつけること

- 審査の担当者は、審査のたびに Apple でログインしてアカウントを作ることがある。DB の数を数えるときは除く
- デモ用のアカウント（ログイン情報）は App Store Connect の審査の欄に入っている。値は出さない
- これまでの却下と答え方の記録: `docs/project/app-review-2.1-response.md`・`.claude/harness/handoff.md`（2026-08 の分）

## 5. ほかに知っておくこと

- **OTA（EAS Update）**: ネイティブの依存を足した版のあとは、新しい JS は新しいストアのビルドにしか届かない（runtimeVersion は指紋の方式）。詳しくは `docs/project/release-guide.md` の 6
- **課金（プラス）**: RevenueCat でつないであるが、`BILLING_ENABLED=false` で閉じている。「記録した人 50 人」を始める目安にしている
- **本番の DB に当てる**: `supabase db query --linked -f <migration>` → `supabase migration repair --status applied <版>`（`db push` は過去の版番号のずれで使えない）。`supabase` は `~/.local/bin/supabase`（npx は使わない）。打つたびに、オーナーの画面に macOS のキーチェーンの許可の窓が出ることがある。オーナーが自分のターミナルで環境変数 `SUPABASE_ACCESS_TOKEN` を入れていれば出ない
- **写真の配り先**: 御朱印の写真は Supabase Storage と Cloudflare R2 の両方に書き、表示は R2 の変換（`img.goshuinsanpo.com/cdn-cgi/image/...`）から。Supabase の転送量（Cached Egress）は、2026-10-03 に無料の枠を超えて本番が止まり、Pro に上げた
