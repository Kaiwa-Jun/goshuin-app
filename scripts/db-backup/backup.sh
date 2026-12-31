#!/usr/bin/env bash
# 書き出し → 公開鍵で暗号化 → 非公開の R2 バケットへ。GitHub Actions（db-backup.yml）が毎日動かす。
#
# ログは誰でも読める（公開のリポ）。件数・大きさ・中身は出さない。
# 暗号化していないファイルは $RUNNER_TEMP の下だけに置き、最後に消す
source "$(dirname "$0")/lib.sh"
here=$(cd "$(dirname "$0")" && pwd)

for v in PGHOST PGUSER PGPASSWORD AGE_RECIPIENT R2_ACCOUNT_ID AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY; do
  [ -n "${!v:-}" ] || die "$v が無い（environment「db-backup」の secrets を確かめる）"
done
[[ "$AGE_RECIPIENT" == age1* ]] || die 'AGE_RECIPIENT が公開鍵の形ではない'

work=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/db-backup.XXXXXX")
trap 'rm -rf "$work"' EXIT

"$here/dump.sh" "$work/dump"

name="goshuin-db-$(date -u +%Y%m%dT%H%M%SZ).tar.gz.age"
tar -C "$work/dump" -cz . | age -r "$AGE_RECIPIENT" -o "$work/$name"
size=$(wc -c <"$work/$name" | tr -d ' ')
echo '✓ 暗号化'

# 新しい AWS CLI が既定で付けるチェックサムは、R2 では要らない
export AWS_DEFAULT_REGION=auto AWS_REQUEST_CHECKSUM_CALCULATION=when_required AWS_RESPONSE_CHECKSUM_VALIDATION=when_required
r2() { aws s3api "$@" --endpoint-url "${R2_ENDPOINT:-https://$R2_ACCOUNT_ID.r2.cloudflarestorage.com}" --bucket "${R2_BUCKET:-goshuin-db-backup}"; }
r2 put-object --key "$name" --body "$work/$name" >/dev/null
stored=$(r2 head-object --key "$name" --query ContentLength --output text)
[ "$stored" = "$size" ] || die '置いたファイルの大きさが合わない'
echo "✓ 保存: $name"

# 手で動かして「復元も確かめる」を選んだときだけ。使い捨ての鍵で暗号化し直し、
# 復号 → 復元 → 件数の比べまでを、このマシンの上の空の DB で通す（本番の秘密鍵はここに無い）
if [ "${VERIFY_RESTORE:-false}" = true ]; then
  age-keygen -o "$work/temp.key" 2>/dev/null
  tar -C "$work/dump" -cz . | age -r "$(age-keygen -y "$work/temp.key")" -o "$work/verify.age"
  "$here/throwaway-db.sh" start verify "$work/throwaway"
  trap '"$here/throwaway-db.sh" stop verify "$work/throwaway" >/dev/null 2>&1; rm -rf "$work"' EXIT
  # shellcheck disable=SC1091
  (source "$work/throwaway/env" && "$here/restore.sh" "$work/verify.age" "$work/temp.key")
fi
