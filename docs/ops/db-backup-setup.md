# DB のバックアップの準備（オーナーが 1 回だけ）

15 分ほど。Cloudflare の画面で「入れ物」と「鍵」を作り、ターミナルで 1 つのコマンドを流すと終わる。

- **鍵やパスワードを、チャット・PR・メモに貼らない。** 貼るのは、3 のコマンドが聞いてきたときだけ
- 途中で書いてあるとおりにならなかったら、そこで止めて Claude に画面を見せる
- いつでもやめられる。写真・アプリ・Supabase のプランには触らない

## 始める前に

- [ ] プライバシーポリシーの直しを承認した（バックアップを Cloudflare に置くこと・退会の後も最長 35 日残ることを、先に書いておく必要がある）
- [ ] バックアップの PR が develop に入った（Claude が伝える）
- [ ] ターミナルで `brew install age` を流した

## 1. 入れ物を作る（ブラウザ: Cloudflare）

1. https://dash.cloudflare.com/?to=/:account/r2/overview を開く
2. **Create bucket** を押す
3. 名前に `goshuin-db-backup` と入れる。場所は **Automatic** のまま（下に候補が出たら **Asia-Pacific**）。**Create bucket** を押す
4. できた `goshuin-db-backup` の **Settings** を開く
5. **Public Access**（公開の設定）の **Custom Domains** と **Public Development URL** が、どちらも空か無効（Disabled）なのを見る。**何も有効にしない**
6. **Object Lifecycle Rules** → **Add rule**
   - 名前: `delete-after-35-days`
   - 対象: バケット全体（Prefix は空のまま）
   - すること: **Delete uploaded objects after** に `35` 日
   - **Save changes**
7. **Bucket lock rules** → **Add rule**（鍵が漏れても、30 日の間はだれも消したり書き換えたりできなくする）
   - 名前: `keep-30-days`、Prefix は空のまま、期間は `30` 日
   - **Save changes**

正しい結果: Settings に、消すルール（35 日）と守るルール（30 日）が 1 つずつ並ぶ。

**止める条件**: 開いているのが、写真の入った `goshuin-images` だったら何も押さない。

## 2. 鍵を作る（ブラウザ: Cloudflare）

1. 同じ R2 の最初の画面で、**Account Details** の **API Tokens** の横の **Manage** を押す
2. **Create Account API token** を押す
3. 次のとおりに選ぶ
   - 名前: `goshuin-db-backup`
   - Permissions: **Object Read & Write**
   - Specify bucket(s): **Apply to specific buckets only** → `goshuin-db-backup` **だけ**
   - TTL: **Forever**
4. **Create Account API Token** を押す
5. 鍵が 1 回だけ表示される。**この画面を開いたまま** 3 へ進む

**止める条件**: バケットの選択に `goshuin-images` が入っていたら、作らずに選び直す。

## 3. コマンドを流す（ターミナル）

```bash
cd ~/workspace/goshuin-app
git switch develop && git pull
scripts/db-backup/setup.sh
```

- 2/6 で、Cloudflare の画面の **Access Key ID**・**Secret Access Key**・**S3 のエンドポイントの URL**（`https://` で始まり `r2.cloudflarestorage.com` で終わる）を、順にコピーして貼る。貼っても画面には何も出ないのが正しい
- 3/6 で、バックアップを開くための鍵がクリップボードに入る。**パスワード管理アプリに保存する**。これを失くすと、バックアップは二度と開けない
- 5/6 で、キーチェーンの許可の窓が 1 回出たら **許可**

正しい結果: 1/6 から 6/6 まで `✓` が出て、最後に「✓ 終わりです」と出る。

`✗ 止まりました` と出たら、その画面を Claude に見せる（鍵は画面に出ていない）。直した後、同じコマンドを最初から流し直してよい。

## 4. 終わったら

- Cloudflare の鍵の画面を閉じる
- Claude に「バックアップの準備ができた」と伝える

## やめたくなったら

```bash
gh variable set DB_BACKUP_ENABLED --repo Kaiwa-Jun/goshuin-app --body false
```

毎日の実行が止まる。続けて完全に片づけるときは、Cloudflare の鍵 `goshuin-db-backup` を消し、Supabase の SQL Editor で `drop schema goshuin_backup cascade; drop owned by goshuin_backup; drop role goshuin_backup;` を流す。置いてあるバックアップは 35 日で消える。
