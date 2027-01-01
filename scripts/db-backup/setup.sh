#!/usr/bin/env bash
# DB のバックアップの、最初の 1 回の準備。オーナーが自分のターミナルで流す。
#   手順: docs/ops/db-backup-setup.md
#
# 人が貼る鍵は無い。パスワードは画面に出さず、GitHub の Environment「db-backup」へ直接入れる。
# 何度流してもよい（ロールのパスワードは作り直し、復号用の鍵は今あるものを使う）
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
source scripts/db-backup/node22.sh

PROJECT=tvnozkpxncmnehyomoff
REPO=Kaiwa-Jun/goshuin-app
BUCKET=goshuin-db-backup
RECEIVER=https://db-backup.goshuinsanpo.com
KEY="$HOME/.config/goshuin/db-backup-age-key.txt"

stop() {
  echo
  echo "✗ 止まりました: $*"
  echo '  ここまでの画面を Claude に見せてください（鍵やパスワードは画面に出していません）'
  exit 1
}
# 版を固定した wrangler（workers/db-backup の package-lock.json）。Cloudflare には、この Mac の今のログインでつなぐ
wrangler() { (cd workers/db-backup && npx --no-install wrangler "$@" </dev/null); }
secret() { gh secret set "$1" --repo "$REPO" --env db-backup >/dev/null || stop "GitHub に $1 を入れられない"; }

echo '1/5 道具と、つなぎ先がそろっているか（1 分ほど）'
command -v age >/dev/null || stop 'age が無い。「brew install age」を流してから、もう一度このコマンドを流してください'
for c in gh node npm npx supabase age-keygen curl pbcopy; do
  command -v "$c" >/dev/null || stop "$c が無い"
done
new_enough node || stop 'Node が古い（22.19 以上が要る。「nvm install 24」で入る）'
gh auth status >/dev/null 2>&1 || stop 'GitHub にログインしていない（gh auth login）'
gh workflow view db-backup.yml --repo "$REPO" >/dev/null 2>&1 || stop 'バックアップの PR がまだ develop に入っていない'
host=$(sed -E 's#^.*@([^:/]+).*$#\1#' "${POOLER_URL_FILE:-supabase/.temp/pooler-url}" 2>/dev/null || true)
[[ "$host" == *.pooler.supabase.com ]] || stop 'Supabase のつなぎ先が分からない（supabase link --project-ref '"$PROJECT"' を先に流す）'
npm ci --prefix workers/db-backup --no-audit --no-fund >/dev/null 2>&1 || stop 'Cloudflare の道具（wrangler）を入れられない'
wrangler r2 bucket info "$BUCKET" >/dev/null 2>&1 || stop "Cloudflare のバケット $BUCKET が見えない（この Mac の wrangler のログインが切れているかもしれない）"
[ "$(curl -sS --max-time 20 -o /dev/null -w '%{http_code}' "$RECEIVER/" 2>/dev/null)" = 405 ] || stop "バックアップの受け取り口（${RECEIVER}）が動いていない"
echo '  ✓ そろっている'

echo '2/5 復号用の鍵'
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

echo '3/5 GitHub の置き場所（develop からだけ使える）'
gh api -X PUT "repos/$REPO/environments/db-backup" --input - >/dev/null <<<'{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}' || stop 'Environment を作れない'
policies="repos/$REPO/environments/db-backup/deployment-branch-policies"
gh api "$policies" --jq '.branch_policies[].name' | grep -qx develop || gh api -X POST "$policies" -f name=develop >/dev/null || stop 'develop だけに絞れない'
[ "$(gh api "$policies" --jq '[.branch_policies[].name] | join(",")')" = develop ] || stop 'develop 以外のブランチも許可されている'
echo '  ✓ 作った'

echo '4/5 DB を読むだけのロールを作り、鍵を GitHub に入れる（キーチェーンの許可の窓が出たら「許可」）'
password=$(node -e 'console.log(require("crypto").randomBytes(32).toString("hex"))')
sql=$(mktemp)
trap 'rm -f "$sql"' EXIT
printf %s "$password" | node scripts/db-backup/role-sql.mjs >"$sql"
supabase db query --linked --project-ref "$PROJECT" --agent no -f "$sql" >/dev/null 2>&1 || stop 'ロールを作れない'
printf %s "$host" | secret PGHOST
printf %s "goshuin_backup.$PROJECT" | secret PGUSER
printf %s "$password" | secret PGPASSWORD
age-keygen -y "$KEY" | tr -d '\n' | secret AGE_RECIPIENT
gh variable set DB_BACKUP_ENABLED --repo "$REPO" --body true >/dev/null
echo '  ✓ 入れた。毎日 3 時 37 分ごろに動きます'

echo '5/5 いま 1 回流して、復元できるところまで確かめる（5〜10 分）'
before=$(gh run list --repo "$REPO" --workflow db-backup.yml --limit 1 --json databaseId --jq '.[0].databaseId // 0')
gh workflow run db-backup.yml --repo "$REPO" --ref develop -f verify_restore=true >/dev/null
run=$before
for _ in $(seq 30); do
  sleep 2
  run=$(gh run list --repo "$REPO" --workflow db-backup.yml --limit 1 --json databaseId --jq '.[0].databaseId // 0')
  [ "$run" != "$before" ] && break
done
[ "$run" != "$before" ] || stop 'バックアップが始まらない'
gh run watch "$run" --repo "$REPO" --exit-status >/dev/null || stop "バックアップが失敗した（https://github.com/$REPO/actions/runs/${run}）"
echo '  ✓ 書き出し → 暗号化 → 保存 → 復元の確かめまで通った'

# 本物の秘密鍵で開けるか。中身は画面にもディスクにも出さず、ファイルの名前だけを見る
name=$(gh run view "$run" --repo "$REPO" --log | grep -oE 'goshuin-db-[0-9]{8}T[0-9]{6}Z\.tar\.gz\.age' | tail -1) || stop '置いたファイルの名前が分からない'
tmp=$(mktemp)
trap 'rm -f "$sql" "$tmp"' EXIT
wrangler r2 object get "$BUCKET/$name" --remote --file "$tmp" >/dev/null 2>&1 || stop '置いたバックアップを取り出せない'
age -d -i "$KEY" "$tmp" | tar -tz | grep 'data.sql' >/dev/null || stop '手元の鍵でバックアップを開けない'
echo '  ✓ 手元の鍵で、置いたバックアップを開けた'
echo
echo '✓ 終わりです。Claude に「バックアップの準備ができた」と伝えてください'
