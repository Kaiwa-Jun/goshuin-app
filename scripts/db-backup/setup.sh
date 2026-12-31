#!/usr/bin/env bash
# DB のバックアップの、最初の 1 回の準備。オーナーが自分のターミナルで流す。
#   手順: docs/ops/db-backup-setup.md（先に Cloudflare の画面で、バケットと鍵を作っておく）
#
# 鍵とパスワードは画面に出さず、GitHub の Environment「db-backup」へ直接入れる。
# 何度流してもよい（ロールのパスワードと R2 の鍵は入れ直し、復号用の鍵は今あるものを使う）
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."

PROJECT=tvnozkpxncmnehyomoff
REPO=Kaiwa-Jun/goshuin-app
BUCKET=goshuin-db-backup
KEY="$HOME/.config/goshuin/db-backup-age-key.txt"

stop() {
  echo
  echo "✗ 止まりました: $*"
  echo '  ここまでの画面を Claude に見せてください（鍵やパスワードは画面に出していません）'
  exit 1
}
secret() { gh secret set "$1" --repo "$REPO" --env db-backup >/dev/null || stop "GitHub に $1 を入れられない"; }

echo '1/6 道具がそろっているか'
for c in gh node supabase age age-keygen aws curl pbcopy; do
  command -v "$c" >/dev/null || stop "$c が無い（age なら brew install age）"
done
gh auth status >/dev/null 2>&1 || stop 'GitHub にログインしていない（gh auth login）'
gh workflow view db-backup.yml --repo "$REPO" >/dev/null 2>&1 || stop 'バックアップの PR がまだ develop に入っていない'
host=$(sed -E 's#^.*@([^:/]+).*$#\1#' "${POOLER_URL_FILE:-supabase/.temp/pooler-url}" 2>/dev/null || true)
[[ "$host" == *.pooler.supabase.com ]] || stop 'Supabase のつなぎ先が分からない（supabase link --project-ref '"$PROJECT"' を先に流す）'
echo '  ✓ そろっている'

echo '2/6 Cloudflare の鍵（貼っても画面には何も出ません。貼ったら Enter）'
read -rsp '  Access Key ID: ' r2_id && echo
[[ "$r2_id" =~ ^[0-9a-f]{32}$ ]] || stop 'Access Key ID の形ではない（英数字 32 文字）'
read -rsp '  Secret Access Key: ' r2_secret && echo
[[ "$r2_secret" =~ ^[0-9a-f]{64}$ ]] || stop 'Secret Access Key の形ではない（英数字 64 文字）'
read -rsp '  エンドポイントの URL（https:// で始まる）: ' endpoint && echo
[[ "$endpoint" =~ ^https://([0-9a-f]{32})\.r2\.cloudflarestorage\.com/?$ ]] || stop 'エンドポイントの形ではない'
account="${BASH_REMATCH[1]}"
r2() {
  AWS_ACCESS_KEY_ID="$r2_id" AWS_SECRET_ACCESS_KEY="$r2_secret" AWS_DEFAULT_REGION=auto \
    AWS_RESPONSE_CHECKSUM_VALIDATION=when_required aws s3api "$@" --endpoint-url "https://$account.r2.cloudflarestorage.com" --bucket "$BUCKET"
}
r2 list-objects-v2 --max-items 1 >/dev/null 2>&1 || stop "鍵でバケット $BUCKET を開けない（バケットの名前と、鍵の対象のバケットを確かめる）"
echo '  ✓ バケットを開けた'

echo '3/6 復号用の鍵'
if [ ! -s "$KEY" ]; then
  mkdir -p "$(dirname "$KEY")"
  age-keygen -o "$KEY" 2>/dev/null
fi
pbcopy <"$KEY"
echo '  この鍵が無いと、バックアップは二度と開けません。いまクリップボードに入っています。'
echo '  パスワード管理アプリ（iPhone・Mac の「パスワード」のメモ欄など）に「御朱印さんぽ バックアップの鍵」の名前で貼って保存してください。'
read -rp '  保存したら Enter: ' _
printf '' | pbcopy
echo '  ✓ クリップボードを空にした（この Mac にも 1 つ置いてあります）'

echo '4/6 GitHub の置き場所（develop からだけ使える）'
gh api -X PUT "repos/$REPO/environments/db-backup" --input - >/dev/null <<<'{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}' || stop 'Environment を作れない'
policies="repos/$REPO/environments/db-backup/deployment-branch-policies"
gh api "$policies" --jq '.branch_policies[].name' | grep -qx develop || gh api -X POST "$policies" -f name=develop >/dev/null || stop 'develop だけに絞れない'
[ "$(gh api "$policies" --jq '[.branch_policies[].name] | join(",")')" = develop ] || stop 'develop 以外のブランチも許可されている'
echo '  ✓ 作った'

echo '5/6 DB を読むだけのロールを作り、鍵を GitHub に入れる（キーチェーンの許可の窓が出たら「許可」）'
password=$(node -e 'console.log(require("crypto").randomBytes(32).toString("hex"))')
sql=$(mktemp)
trap 'rm -f "$sql"' EXIT
printf %s "$password" | node scripts/db-backup/role-sql.mjs >"$sql"
supabase db query --linked --project-ref "$PROJECT" --agent no -f "$sql" >/dev/null 2>&1 || stop 'ロールを作れない'
printf %s "$host" | secret PGHOST
printf %s "goshuin_backup.$PROJECT" | secret PGUSER
printf %s "$password" | secret PGPASSWORD
age-keygen -y "$KEY" | tr -d '\n' | secret AGE_RECIPIENT
printf %s "$account" | secret R2_ACCOUNT_ID
printf %s "$r2_id" | secret R2_ACCESS_KEY_ID
printf %s "$r2_secret" | secret R2_SECRET_ACCESS_KEY
gh variable set DB_BACKUP_ENABLED --repo "$REPO" --body true >/dev/null
echo '  ✓ 入れた。毎日 3 時 37 分ごろに動きます'

echo '6/6 いま 1 回流して、復元できるところまで確かめる（5〜10 分）'
before=$(gh run list --repo "$REPO" --workflow db-backup.yml --limit 1 --json databaseId --jq '.[0].databaseId // 0')
gh workflow run db-backup.yml --repo "$REPO" --ref develop -f verify_restore=true >/dev/null
run=$before
for _ in $(seq 30); do
  sleep 2
  run=$(gh run list --repo "$REPO" --workflow db-backup.yml --limit 1 --json databaseId --jq '.[0].databaseId // 0')
  [ "$run" != "$before" ] && break
done
[ "$run" != "$before" ] || stop 'バックアップが始まらない'
gh run watch "$run" --repo "$REPO" --exit-status >/dev/null || stop "バックアップが失敗した（https://github.com/$REPO/actions/runs/$run）"
echo '  ✓ 書き出し → 暗号化 → 保存 → 復元の確かめまで通った'

# 本物の秘密鍵で開けるか。中身は画面にもディスクにも出さず、ファイルの名前だけを見る
latest=$(r2 list-objects-v2 --query 'sort_by(Contents,&LastModified)[-1].Key' --output text)
tmp=$(mktemp)
trap 'rm -f "$sql" "$tmp"' EXIT
r2 get-object --key "$latest" "$tmp" >/dev/null
age -d -i "$KEY" "$tmp" | tar -tz | grep -q 'data.sql' || stop '手元の鍵でバックアップを開けない'
echo '  ✓ 手元の鍵で、置いたバックアップを開けた'
echo
echo '✓ 終わりです。Claude に「バックアップの準備ができた」と伝えてください'
