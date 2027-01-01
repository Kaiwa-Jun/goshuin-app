# DB のバックアップの準備（オーナーが 1 回だけ）

10〜15 分ほど（ほとんどは待ち時間）。**人がするのは、コマンドを 1 つ流すことと、バックアップを開く鍵をパスワード管理アプリに保存することだけ。** 画面から鍵をコピーして貼る手順は無い。

- **鍵やパスワードを、チャット・PR・メモに貼らない。** 保存するのはパスワード管理アプリだけ
- 途中で書いてあるとおりにならなかったら、そこで止めて Claude に画面を見せる
- いつでもやめられる。写真・アプリ・Supabase のプランには触らない

## もう済んでいること（Claude がやる）

- [x] プライバシーポリシーの直し（2026-12-31）
- [x] 入れ物: R2 のバケット `goshuin-db-backup`（2027-01-01。非公開・公開 URL 無し・35 日で消える・置いてから 30 日はだれも消したり書き換えたりできない）
- [ ] 受け取り口: バックアップを置くだけの小さなプログラム（[db-backup.md](db-backup.md) の §6）。**動き出したら Claude が「準備のコマンドを流してください」と伝える。それまで始めない**

## 1. コマンドを流す（ターミナル）

```bash
cd ~/workspace/goshuin-app
git switch develop && git pull
scripts/db-backup/setup.sh
```

- 1/5 で「age が無い」と出て止まったら、`brew install age` を流してから、もう一度同じコマンドを流す
- 2/5 で、バックアップを開くための鍵がクリップボードに入る。**パスワード管理アプリに保存してから Enter を押す**。これを失くすと、バックアップは二度と開けない
- 4/5 で、キーチェーンの許可の窓が 1 回出たら **許可**

正しい結果: 1/5 から 5/5 まで `✓` が出て、最後に「✓ 終わりです」と出る。

`✗ 止まりました` と出たら、その画面を Claude に見せる（鍵は画面に出ていない）。直した後、同じコマンドを最初から流し直してよい。

## 2. 終わったら

Claude に「バックアップの準備ができた」と伝える。

## やめたくなったら

```bash
gh variable set DB_BACKUP_ENABLED --repo Kaiwa-Jun/goshuin-app --body false
```

毎日の実行が止まる。続けて完全に片づけるときは、Cloudflare の Workers & Pages で `goshuin-db-backup` を消し、Supabase の SQL Editor で `drop schema goshuin_backup cascade; drop owned by goshuin_backup; drop role goshuin_backup;` を流す。置いてあるバックアップは 35 日で消える。
