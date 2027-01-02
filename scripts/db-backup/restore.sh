#!/usr/bin/env bash
# バックアップを、空の Supabase プロジェクトへ戻す。
#   使い方: PGHOST=… PGUSER=… PGPASSWORD=… restore.sh <ファイル.tar.gz.age> <age の秘密鍵のファイル>
#
# 中身のある DB には戻さない（止まる）。本番を上書きする道は、わざと作っていない。
# 手順の全体は docs/ops/db-backup.md
source "$(dirname "$0")/lib.sh"
file="${1:?バックアップのファイルを渡す}" key="${2:?age の秘密鍵のファイルを渡す}"

work=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/db-restore.XXXXXX")
trap 'rm -rf "$work"' EXIT

used=$(query <<<"select (select count(*) from pg_tables where schemaname = 'public') + (select count(*) from auth.users) + (select count(*) from storage.buckets);")
[ "$used" = 0 ] || die '復元先が空ではない。新しいプロジェクトを作って、そこへ戻す'

age -d -i "$key" "$file" | tar -xz -C "$work" || die '復号できない（鍵が違うか、age が 1.3 より古い。age --version で確かめる）'
echo '✓ 復号'

# 1 つのトランザクションで入れる。途中で失敗したら、何も残らない。
# replica にするのは、auth.users を入れたときに handle_new_user が動いて profiles が二重にならないため
{
  cat "$work/roles.sql"
  echo 'RESET ALL;'
  cat "$work/schema.sql"
  echo 'RESET ALL; SET session_replication_role = replica;'
  cat "$work/auth.sql" "$work/data.sql"
  echo 'RESET ALL;'
  cat "$work/managed.sql" "$work/migrations.sql"
} | pg psql -X -q --single-transaction -v ON_ERROR_STOP=1 -v VERBOSITY=terse >/dev/null
echo '✓ 復元'

# 件数を、書き出したときと比べる
{
  tables=$(grep -E '^[a-z_]+\.[a-z_]+\|' "$work/counts.txt" | cut -d'|' -f1)
  for t in $tables; do echo "select '$t', count(*) from $t;"; done | query
  extra_counts
} >"$work/restored.txt"
if ! diff "$work/counts.txt" "$work/restored.txt" >"$work/diff.txt"; then
  cut -d'|' -f1 "$work/diff.txt" | grep '^[<>]' | sort -u >&2
  die '件数が合わない（上の表）'
fi
echo "✓ 件数がすべて一致（$(wc -l <"$work/counts.txt" | tr -d ' ') 項目）"

# cron は自動では戻さない。中に前のプロジェクトの URL が入っていて、Vault の秘密も入れ直しが要る
if [ -n "${CRON_OUT:-}" ]; then
  cp "$work/cron.sql" "$CRON_OUT"
  echo "✓ cron の job は $CRON_OUT に出した（docs/ops/db-backup.md の手順で入れる）"
fi
