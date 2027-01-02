# DB のバックアップと復元

2026-12-31 作成。Supabase の無料プランには自動バックアップが無いので、自前で毎日とる。**Pro のうちは、Supabase の自動バックアップ（毎日・7 日分）と両方が動く。**

最初の準備（オーナーが 1 回だけ）は [db-backup-setup.md](db-backup-setup.md)。準備が終わるまで、毎日の実行は動かない。

## 1. 何がどう動くか

毎日 3:37 ごろ（日本時間）、GitHub Actions の [`db-backup`](../../.github/workflows/db-backup.yml) が次を行う。

1. 読むだけのロール `goshuin_backup` で DB を書き出す。読めるのは書き出す表だけで、ログイン中のトークン・Vault の秘密は読めない（`scripts/db-backup/role-sql.mjs`）
2. 公開鍵で暗号化する。**開けるのは、オーナーが持っている秘密鍵だけ**（GitHub にも Cloudflare にも無い）
3. 受け取り口（§6）へ送り、非公開の R2 バケット `goshuin-db-backup` に `goshuin-db-<日時>.tar.gz.age` の名前で置く。35 日たつと消える。**R2 の鍵はどこにも置いていない**。GitHub がその実行のためだけに出す身分証で、受け取り口が本物かを確かめる

暗号化していないデータは、GitHub の使い捨てのマシンの中だけにあり、終わると消える。リポは公開なので、ログには件数も出さない。

鍵（GitHub の Environment `db-backup`）を使えるのは、`develop` に push できる人だけ。2026-12-31 の時点ではオーナー 1 人。**ほかの人に書き込みの権限を渡すときは、先に `develop` を保護する**（Settings → Branches で、PR とレビューを必須にする）。

### 入っているもの・いないもの

| もの                                                     | 入るか       | 理由・戻し方                                                                                                                        |
| -------------------------------------------------------- | ------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| `public` の表・関数・RLS のポリシー・拡張機能            | 入る         | 自動で戻る                                                                                                                          |
| 利用者（`auth.users`）と Apple / Google との対応         | 入る         | 自動で戻る。ID がそのままなので、同じ Apple / Google でログインすれば自分の記録が見える                                             |
| `auth.users` のトリガー・`storage` のポリシーとバケット  | 入る         | 公式の書き出しに入らないので、別に取り出している。自動で戻る                                                                        |
| migration の履歴                                         | 入る         | 自動で戻る                                                                                                                          |
| cron の job（2 本）                                      | 入る         | **自動では戻さない**。中の URL が前のプロジェクトのまま動くため。§4 の 6                                                            |
| Vault の秘密（`service_role_key`）                       | **入らない** | プロジェクトごとに違う値なので、新しい値を入れ直す。§4 の 6                                                                         |
| ログイン中のセッション・トークン・ログイン履歴           | **入らない** | 別のプロジェクトでは使えず、漏れたときの害だけが残る。復元の後は、全員がログインし直す                                              |
| 写真の本体                                               | **入らない** | R2 の `goshuin-images` にある。`stamps.image_path` が場所を持つ                                                                     |
| Edge Functions の中身と secrets・Auth の設定・API のキー | **入らない** | 中身はリポから deploy する。secrets と Auth の設定（Apple / Google の ID）は入れ直す。名前は `supabase/functions/` のコードで分かる |

## 2. 動いているかを確かめる（週に 1 回）

「失敗」は §3 の Issue で気づける。**「動いていない」は Issue にならない**ので、週に 1 回、下を見る。鍵は要らない。

```bash
gh run list --repo Kaiwa-Jun/goshuin-app --workflow db-backup.yml --limit 3
gh workflow list --repo Kaiwa-Jun/goshuin-app --all | grep db-backup
```

- 1 行目が 2 日以内で `success`、2 つ目が `active` ならよい
- `disabled_inactivity` なら、**リポに 60 日動きが無くて GitHub が止めた**（公開リポの決まり。[公式](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)）。`gh workflow enable db-backup.yml --repo Kaiwa-Jun/goshuin-app` で動かし直し、`gh workflow run db-backup.yml --repo Kaiwa-Jun/goshuin-app` で 1 回流す
- 60 日の備え: 今は毎週 develop に変更が入るので止まらない。**開発を休むときは、月に 1 回、運用の記録（`docs/ops/history.md`）を develop に入れる**

3 か月に 1 回は、復元まで通ることも確かめる（GitHub の使い捨てのマシンの上で行う。手元にデータは落ちない）。

```bash
gh workflow run db-backup.yml --repo Kaiwa-Jun/goshuin-app -f verify_restore=true
```

### 無料プランの停止との関係

Supabase は、使われない無料プロジェクトを停止する。公式の目安は「毎日数件の問い合わせが 1 週間続けば、ふつうは止まらない」（[公式](https://supabase.com/docs/guides/platform/free-project-pausing)）。この書き出しも毎日 DB に問い合わせるので**足しになる可能性はあるが、公式は数え方を書いておらず、保証も無い**。止まる約 1 週間前に、オーナーへ警告のメールが届く。届いたら [Dashboard](https://supabase.com/dashboard) でプロジェクトを開く。止まっても、1 年以内なら Resume で中身ごと戻る。

## 3. 失敗したとき

失敗すると、リポに Issue「DB のバックアップが失敗しています」が立ち、オーナーに割り当てられる（GitHub からメール）。続いている間は、同じ Issue に書き足される。

| ログの言葉                                                   | 意味と直し方                                                                                                                                                                                       |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `… が無い（environment「db-backup」の secrets を確かめる）`  | 鍵が消えている。[db-backup-setup.md](db-backup-setup.md) のコマンドをもう一度流す                                                                                                                  |
| `password authentication failed`・`Tenant or user not found` | ロールのパスワードかつなぎ先が違う。同じコマンドをもう一度流す                                                                                                                                     |
| `公開鍵で暗号化できない`                                     | GitHub に入れる age の版（`scripts/db-backup/install-age.sh`）が鍵の形より古いか、`AGE_RECIPIENT` が壊れている。データは書き出していない。鍵は作り直さない                                         |
| `connection … timed out`・`project is paused`                | Supabase が止まっているか障害。Dashboard を開く                                                                                                                                                    |
| `permission denied for …`                                    | 読む権限の無い表が増えた。同じコマンドをもう一度流す                                                                                                                                               |
| `イメージ）を取れない`                                       | 道具の置き場所（ghcr.io）の一時的な不調。少し待って流し直す                                                                                                                                        |
| `server version mismatch`                                    | Supabase の PostgreSQL が 18 以降に上がった。`scripts/db-backup/lib.sh` の `PG_IMAGE` を新しい版にする                                                                                             |
| `書き出しに入らないスキーマがある`                           | `public` 以外の自前のスキーマが増えた。`scripts/db-backup/dump.sh` に足す                                                                                                                          |
| `受け取り口に断られた（401）`・`（403）`                     | 身分証が合わない。リポ・ブランチ・environment・`db-backup.yml` の名前を変えたなら、受け取り口の条件（§6）も直して deploy する。何も変えていなければ、Cloudflare の側の機械よけが止めていないか見る |
| `受け取り口に断られた（413）`                                | 1 つのファイルが上限（90 MB）を超えた。受け取り口は一度に 100 MB までしか受け取れないので、分けて送る形に作り直す                                                                                  |
| `受け取り口に送れない（…）`                                  | 3 回送り直してもだめだった。受け取り口が消えているか、Cloudflare か GitHub の障害。§6 の確かめ方を見る                                                                                             |
| `置いたファイルが、送ったものと合わない`                     | 途中で壊れた。もう一度流しても出るなら `workers/db-backup` を調べる                                                                                                                                |
| `DB の件数と書き出しが合わない`                              | 書き出しが一部の行か表を取りこぼしている。そのファイルは保存されていない。もう一度流しても出るなら `scripts/db-backup/dump.sh` を直す                                                              |
| `件数が合わない`（復元も確かめたときだけ）                   | 書き出しと復元が食い違った。**一番重い**。`scripts/db-backup/drill.sh` を手元で流して再現する                                                                                                      |

直したら `gh workflow run db-backup.yml --repo Kaiwa-Jun/goshuin-app` で 1 回流し、成功したら Issue を閉じる。

## 4. 復元する（本番が壊れた・消えたとき）

**今のプロジェクトへ上書きはしない。** 新しいプロジェクトを作って戻し、確かめてから切り替える。道具（`restore.sh`）は、中身のある DB に向けると止まる。

> ⚠ 新しいプロジェクトは URL が変わる。アプリは URL をビルドのときに埋め込んでいるので、**新しい版を審査に出して更新してもらうまで、利用者は使えない**。プロジェクトが残っているなら、まず「Resume」や、Pro なら Dashboard の自動バックアップからの復元を先に試す。

始める前に: オーナーの了承・バックアップの秘密鍵（オーナーの Mac の `~/.config/goshuin/db-backup-age-key.txt` か、パスワード管理アプリ）・`docker`・**`age` の 1.3 以上**（`brew install age`。入っていれば `age --version` で確かめ、古ければ `brew upgrade age`）。鍵が新しい形（`age1pq1…`）なので、1.2 以前では開けない。暗号化しているのは 1.4.0（`scripts/db-backup/install-age.sh`）。

1. **ファイルを取る**: Cloudflare → R2 → `goshuin-db-backup` → 戻したい日のファイル → Download
2. **新しいプロジェクトを作る**: Supabase の Dashboard → New project。リージョンは東京（ap-northeast-1）。DB のパスワードは作った人だけが控える
3. **拡張機能を入れる**: 新しいプロジェクトの Database → Extensions で `pg_cron` と `pg_net` を有効にする
4. **戻す**: 上の Connect → Session pooler に出る値を使う。パスワードは画面に出さずに入れる

   ```bash
   cd ~/workspace/goshuin-app
   export PGHOST=<Session pooler の host> PGUSER=postgres.<新しいプロジェクトの ID> PGPORT=5432 PGDATABASE=postgres PGSSLMODE=require
   read -rs "PGPASSWORD?DB のパスワード: " && export PGPASSWORD
   CRON_OUT=~/Desktop/cron.sql scripts/db-backup/restore.sh ~/Downloads/<ファイル>.tar.gz.age ~/.config/goshuin/db-backup-age-key.txt
   unset PGPASSWORD
   ```

   正しい結果は `✓ 復号`・`✓ 復元`・`✓ 件数がすべて一致`。1 つのトランザクションで入れるので、`✗` で止まったら何も入っていない

5. **退会した人を消し直す**: バックアップの日時より後に退会した人が、復元で戻ってしまう。元のプロジェクトを読めるなら、元に居ない `auth.users` を新しい側から消す。読めないなら、そのことをオーナーに伝える
6. **自動で戻らないものを入れる**
   - Vault: SQL Editor で `select vault.create_secret('<新しい secret キー>', 'service_role_key');`（値はオーナーが入れ、実行後に履歴から消す）
   - cron: `~/Desktop/cron.sql` の URL を新しいプロジェクトの ID に直して流す
   - Edge Functions: `supabase functions deploy --project-ref <新しい ID>` と、secrets の入れ直し
   - Auth: Apple と Google の設定（Client ID）を、前と同じ値にする
   - 毎日のバックアップ: [db-backup-setup.md](db-backup-setup.md) のコマンドを、新しいプロジェクトの ID で流し直す（`setup.sh` の `PROJECT`）
7. **アプリを向け直す**: EAS の環境変数（production）の `EXPO_PUBLIC_SUPABASE_URL` と `EXPO_PUBLIC_SUPABASE_ANON_KEY` を変えてビルドし、審査に出す
8. ダウンロードしたファイルと `cron.sql` を消す

**一部の行だけ取り戻したいとき**（1 人の記録を誤って消した、など）も、同じ手順で別のプロジェクトに戻し、要る行だけを写す。

## 5. 復元の練習

```bash
brew install age   # 初回だけ。1.3 以上が要る
scripts/db-backup/drill.sh
```

作り物のデータだけで、使い捨ての DB と受け取り口（本番と同じコード）をこの場に立てて「書き出し → 暗号化 → 保存 → 復号 → 復元」を通し、全部の行・ポリシー・関数・トリガー・権限が元と同じかを突き合わせる。本番にはつながらない。`scripts/db-backup/`・`workers/db-backup/`・migration を変えた PR では、GitHub の上で同じものが動く（`db-backup-drill`）。

## 6. 受け取り口（Cloudflare Worker）

`https://db-backup.goshuinsanpo.com`。コードは `workers/db-backup/`。**できるのは「新しい名前で 1 つ置く」だけ**で、読む・一覧・消す・上書きは無い。さわれるバケットは `goshuin-db-backup` だけ（写真のバケットにはつながっていない）。

置けるのは、次が全部合うときだけ。

- GitHub が出した身分証（OIDC のトークン）で、署名が本物・期限内・宛先が `goshuin-db-backup`
- リポが `Kaiwa-Jun/goshuin-app`（名前と、作り直しても同じにならない番号の両方）・ブランチが `develop`・environment が `db-backup`・workflow が `db-backup.yml`
- 名前が `goshuin-db-<日時>.tar.gz.age` の形で、まだ無い・90 MB まで・中身が送った側のハッシュと合う

記録（ログ）は残さない。断るときも、合わなかった所の細かい中身は返さない。

**動いているか**: `curl -s -o /dev/null -w '%{http_code}\n' https://db-backup.goshuinsanpo.com/` が `405`（読むのは断る）ならよい。

**出す・直す**: develop に入っても自動では出ない。コードを変えたら、オーナーの了承のうえで手で出す（Node 22.19 以上・この Mac の wrangler のログインを使う）。

```bash
cd workers/db-backup
npm ci && npm test
npx wrangler deploy
```

2027-01-01 に初めて出した（DNS と証明書も一緒に作られた）。前の版に戻すのは `npx wrangler rollback`。
