#!/usr/bin/env bash
# DB を書き出す。使い方: dump.sh <出力先のフォルダ>
#
# 公式の手順（https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore）の
# `supabase db dump` と同じ絞り込みを使う。CLI をそのまま使わないのは、CLI が `--role postgres` を
# 付けるため。読むだけのロール（role.sql）では動かず、書き込める鍵を GitHub に置くことになる。
source "$(dirname "$0")/lib.sh"
out="${1:?出力先のフォルダを渡す}"
mkdir -p "$out"

# Supabase が管理するスキーマ（CLI 2.118 の `supabase db dump --dry-run` から）
MANAGED='information_schema|pg_*|_analytics|_realtime|_supavisor|auth|etl|extensions|pgbouncer|realtime|storage|supabase_functions|supabase_migrations|cron|dbdev|graphql|graphql_public|net|pgmq|pgsodium|pgsodium_masks|pgtle|repack|tiger|tiger_data|timescaledb_*|_timescaledb_*|topology|vault|goshuin_backup'
RESERVED='anon|authenticated|authenticator|cli_login_.*|dashboard_user|pgbouncer|postgres|service_role|supabase_.*|pgsodium_keyholder|pgsodium_keyiduser|pgsodium_keymaker|pgtle_admin|goshuin_backup'

# 自前のスキーマが増えたのに書き出しに入らない、を黙って起こさない
unknown=$(query <<'SQL'
select string_agg(distinct schemaname, ',') from pg_tables where schemaname !~ '^(information_schema|pg_.*|public|auth|storage|cron|net|vault|realtime|supabase_migrations|supabase_functions|extensions|graphql|graphql_public|pgbouncer|_.*)$';
SQL
)
[ -z "$unknown" ] || die "書き出しに入らないスキーマがある: $unknown（dump.sh に足す）"

# DB で直接数えた、表ごとの件数
live_counts() {
  {
    query <<<"select format('select %L, count(*) from %I.%I;', schemaname || '.' || tablename, schemaname, tablename) from pg_tables where schemaname = 'public';"
    echo "select 'storage.buckets', count(*) from storage.buckets;"
    for t in users identities; do echo "select 'auth.$t', count(*) from goshuin_backup.auth_rows('$t');"; done
  } | query >"$1"
}

# 1. ロール（パスワードは入らない）。Supabase が作るロールは復元先にもあるので外す
pg pg_dumpall --roles-only --no-role-passwords --no-comments --quote-all-identifier |
  sed -E -e 's/^\\(un)?restrict .*$/-- &/' \
    -e "s/^(CREATE|ALTER) ROLE \"($RESERVED)\"/-- &/" \
    -e 's/ (NOSUPERUSER|NOREPLICATION)//g' \
    -e 's/^-- (.* SET "(pgaudit.*|pgrst.*|session_replication_role|statement_timeout|track_io_timing)" .*)/\1/' \
    -e "s/^GRANT \".*\" TO \"($RESERVED)\"/-- &/" \
    -e 's/^GRANT .* ON PARAMETER /-- &/' \
    -e '/^--/d' | uniq >"$out/roles.sql"

# 2. 表・関数・ポリシーなどの形（public と、拡張機能）。
#    拡張機能の部品の権限は外す。復元先で拡張機能を入れたときに付き、postgres では付け直せない
pg pg_dump --schema-only --quote-all-identifier --exclude-schema "$MANAGED" >"$out/schema.raw.sql"
grep -q 'PostgreSQL database dump complete' "$out/schema.raw.sql" || die 'schema の書き出しが途中で切れた'
sed -E -e 's/^\\(un)?restrict .*$/-- &/' \
  -e 's/^CREATE SCHEMA "/CREATE SCHEMA IF NOT EXISTS "/' \
  -e 's/^CREATE (PUBLICATION "supabase_realtime|EVENT TRIGGER )/-- &/' \
  -e 's/^(         WHEN TAG IN |   EXECUTE FUNCTION |ALTER EVENT TRIGGER |ALTER PUBLICATION "supabase_realtime)/-- &/' \
  -e 's/^ALTER DEFAULT PRIVILEGES FOR ROLE "supabase_admin"/-- &/' \
  -e 's/^COMMENT ON EXTENSION /-- &/' \
  -e 's/^SET transaction_timeout = 0;/-- &/' \
  -e 's/^(GRANT|ALTER DEFAULT PRIVILEGES) .* TO "goshuin_backup";/-- &/' \
  -e 's/^(GRANT|REVOKE) .* ON [A-Z]+ "(cron|extensions|net|graphql|graphql_public|vault|pgmq)"[ .;]/-- &/' \
  -e '/^--/d' "$out/schema.raw.sql" >"$out/schema.sql"
rm "$out/schema.raw.sql"

# 3. 中身。auth は「利用者」と「Apple / Google との対応」だけ。
#    セッションやトークンの表は入れない（別のプロジェクトでは使えず、漏れたときの害だけが残る）。
#    storage.objects も入れない（写真の本体は R2 にあり、行だけ戻しても開けない）
live_counts "$out/before"
#    auth を先に取る。間に登録した人が居ても、profile の無い利用者ができないようにするため
query <<<"select goshuin_backup.auth_rows('users'); select goshuin_backup.auth_rows('identities');" >"$out/auth.sql"
pg pg_dump --data-only --quote-all-identifier --table 'public.*' --table storage.buckets |
  sed -E 's/^\\(un)?restrict .*$/-- &/' >"$out/data.sql"
grep -q 'PostgreSQL database dump complete' "$out/data.sql" || die 'data の書き出しが途中で切れた'
live_counts "$out/after"

# 4. 公式の書き出しに入らないもの: auth.users のトリガーと、storage のポリシー
query >"$out/managed.sql" <<'SQL'
select format('drop trigger if exists %I on auth.users;', tgname) || E'\n' || pg_get_triggerdef(t.oid) || ';'
from pg_trigger t join pg_proc p on p.oid = t.tgfoid
  join pg_class c on c.oid = t.tgrelid
where c.relname = 'users' and c.relnamespace = 'auth'::regnamespace and not t.tgisinternal and p.pronamespace = 'public'::regnamespace
order by tgname;
select format('drop policy if exists %I on %I.%I;', policyname, schemaname, tablename) || E'\n'
  || format('create policy %I on %I.%I as %s for %s to %s', policyname, schemaname, tablename, permissive, cmd,
       (select string_agg(quote_ident(r), ', ') from unnest(roles) r))
  || coalesce(' using (' || qual || ')', '') || coalesce(' with check (' || with_check || ')', '') || ';'
from pg_policies where schemaname = 'storage' order by tablename, policyname;
SQL

# 5. migration の履歴
pg pg_dump --quote-all-identifier --schema supabase_migrations |
  sed -E -e 's/^\\(un)?restrict .*$/-- &/' -e 's/^SET transaction_timeout = 0;/-- &/' \
    -e 's/^(GRANT|ALTER DEFAULT PRIVILEGES) .* TO "goshuin_backup";/-- &/' \
    -e 's/^CREATE SCHEMA "/CREATE SCHEMA IF NOT EXISTS "/' >"$out/migrations.sql"

# 6. cron の job。Vault の秘密は名前で引いているので、値はここに入らない
query >"$out/cron.sql" <<'SQL'
select format('select cron.schedule(%L, %L, %L);', jobname, schedule, command)
from cron.job where active order by jobid;
SQL

# 復元のあとに見比べる件数。書き出したファイルそのものから数える
{
  awk '/^COPY / { t=$2; gsub(/"/,"",t); n=0; on=1; next } on && /^\\\.$/ { print t "|" n; on=0; next } on { n++ }' "$out/data.sql" | sort
  for t in users identities; do echo "auth.$t|$(grep -c "^insert into auth.$t " "$out/auth.sql" || true)"; done
  extra_counts
} >"$out/counts.txt"

# 取りこぼしを「成功」にしない。書き出しの直前と直後に DB で数えた件数の間に入っているかを見る
# （利用者が使っている最中に増減した分は、間に入る）。名前だけを出し、件数は出さない
missed=$(awk -F'|' 'FILENAME == ARGV[1] { b[$1] = $2; next } FILENAME == ARGV[2] { a[$1] = $2; next } { c[$1] = $2 }
  END { for (t in a) { lo = b[t] + 0; hi = a[t] + 0; if (lo > hi) { x = lo; lo = hi; hi = x }
    if (!(t in c) || c[t] + 0 < lo || c[t] + 0 > hi) print t } }' "$out/before" "$out/after" "$out/counts.txt" | sort | paste -sd, -)
[ -z "$missed" ] || die "DB の件数と書き出しが合わない: $missed"
rm "$out/before" "$out/after"
for t in auth.users auth.identities public.profiles public.spots public.stamps public.goshuincho; do
  grep -qE "^$t\|[1-9]" "$out/counts.txt" || die "$t の中身が書き出されていない"
done
grep -qE '^auth.users のトリガー\|[1-9]' "$out/counts.txt" || die 'auth.users のトリガーが書き出されていない'
echo "✓ 書き出し: $(grep -c '^[a-z_]*\.' "$out/counts.txt") 表"
