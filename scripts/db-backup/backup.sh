#!/usr/bin/env bash
# 書き出し → 公開鍵で暗号化 → 非公開の R2 バケットへ。GitHub Actions（db-backup.yml）が毎日動かす。
#
# ログは誰でも読める（公開のリポ）。件数・大きさ・中身は出さない。
# 暗号化していないファイルは $RUNNER_TEMP の下だけに置き、最後に消す
source "$(dirname "$0")/lib.sh"
here=$(cd "$(dirname "$0")" && pwd)

for v in PGHOST PGUSER PGPASSWORD AGE_RECIPIENT; do
  [ -n "${!v:-}" ] || die "$v が無い（environment「db-backup」の secrets を確かめる）"
done
[[ "$AGE_RECIPIENT" == age1* ]] || die 'AGE_RECIPIENT が公開鍵の形ではない'
# DB から書き出す前に、この公開鍵で本当に暗号化できるかを空の入力で試す
age -r "$AGE_RECIPIENT" </dev/null >/dev/null || die '公開鍵で暗号化できない（age の版が古いか、AGE_RECIPIENT が壊れている）'

work=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/db-backup.XXXXXX")
trap 'rm -rf "$work"' EXIT

"$here/dump.sh" "$work/dump"

tar -C "$work/dump" -cz . | age -r "$AGE_RECIPIENT" -o "$work/backup.age"
echo '✓ 暗号化'
"$here/upload.sh" "$work/backup.age"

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
