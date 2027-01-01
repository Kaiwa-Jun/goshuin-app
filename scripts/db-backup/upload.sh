#!/usr/bin/env bash
# 暗号化済みのファイルを、受け取り口（workers/db-backup）へ送って R2 に置く。backup.sh が使う。
#   使い方: upload.sh <ファイル>
#
# 鍵は使わない。GitHub がこの実行のためだけに出す身分証（OIDC のトークン・数分で切れる）を付ける。
# トークンは、ログにもコマンドの引数にも出さない
set -euo pipefail
umask 077
url="${BACKUP_URL:-https://db-backup.goshuinsanpo.com}"
file=$1

die() {
  echo "✗ $*" >&2
  exit 1
}
for v in ACTIONS_ID_TOKEN_REQUEST_URL ACTIONS_ID_TOKEN_REQUEST_TOKEN; do
  [ -n "${!v:-}" ] || die "$v が無い（db-backup.yml の id-token: write を確かめる）"
done

reply=$(mktemp "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/reply.XXXXXX")
trap 'rm -f "$reply"' EXIT
size=$(wc -c <"$file" | tr -d ' ')
sha256=$(shasum -a 256 "$file" | cut -d' ' -f1)

# 届いたのに返事だけ落ちることもあるので、送り直すときは名前（時刻）も身分証も新しくする
for wait in 10 30 0; do
  name="goshuin-db-$(date -u +%Y%m%dT%H%M%SZ).tar.gz.age"
  token=$(curl -sS --fail --max-time 30 -H @- "$ACTIONS_ID_TOKEN_REQUEST_URL&audience=goshuin-db-backup" \
    <<<"Authorization: bearer $ACTIONS_ID_TOKEN_REQUEST_TOKEN" | jq -er .value) || token=''
  status=000
  [ -z "$token" ] || status=$(curl -sS --max-time 300 -T "$file" -o "$reply" -w '%{http_code}' -H @- "$url/$name" \
    <<<"Authorization: Bearer $token
X-Content-Sha256: $sha256
Expect:") || status=000
  case "$status" in
    201) break ;;
    000 | 429 | 5??) ;; # 一時的な不調かもしれないので、送り直す
    *) die "受け取り口に断られた（${status}）" ;;
  esac
  [ "$wait" != 0 ] || die "受け取り口に送れない（${status}）"
  sleep "$wait"
done

# 返事は、R2 が実際に置いたものの名前・大きさ・ハッシュ
jq -e --arg name "$name" --argjson size "$size" --arg sha256 "$sha256" \
  '. == {name: $name, size: $size, sha256: $sha256}' "$reply" >/dev/null 2>&1 || die '置いたファイルが、送ったものと合わない'
echo "✓ 保存: $name"
