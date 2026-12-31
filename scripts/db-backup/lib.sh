# shellcheck shell=bash
# scripts/db-backup の共通部分（source して使う）
#
# 接続先は libpq の環境変数（PGHOST / PGPORT / PGUSER / PGPASSWORD / PGDATABASE / PGSSLMODE）で渡す。
# 引数や URL に入れると、プロセスの一覧やエラー文に出るため。
set -euo pipefail
umask 077

# 本番は PostgreSQL 17。pg_dump は相手と同じか新しい版でないと動かないので、版をここで固定する
# （`supabase db dump` が使うのと同じイメージ。ECR と Docker Hub は、GitHub のマシンだと回数制限に当たることがある）
PG_IMAGE='ghcr.io/supabase/postgres:17.6.1.171@sha256:658d1c9b09ae4f61b8e95087b6859181b4b7d6940d769cf7b605609c8aad43e9'
for wait in 15 45 0; do
  docker image inspect "$PG_IMAGE" >/dev/null 2>&1 || docker pull -q "$PG_IMAGE" >/dev/null && break
  [ "$wait" != 0 ] || { echo '✗ PostgreSQL の道具（イメージ）を取れない' >&2; exit 1; }
  sleep "$wait"
done

# PG_NETWORK は、練習のときに使い捨ての DB のコンテナへ直接つなぐために使う
pg() {
  docker run --rm -i --network "${PG_NETWORK:-host}" \
    -e PGHOST -e PGPORT -e PGUSER -e PGPASSWORD -e PGDATABASE -e PGSSLMODE -e PGCONNECT_TIMEOUT=30 \
    "$PG_IMAGE" "$@"
}

# VERBOSITY=terse: エラーに行の中身（DETAIL / CONTEXT）を出さない。公開のログに利用者の値を残さないため
query() { pg psql -X -qAt -v ON_ERROR_STOP=1 -v VERBOSITY=terse; }

die() {
  echo "✗ $*" >&2
  exit 1
}

# 復元したあとに見比べるもの。migration の外で作られ、公式の書き出しに入らない部分も数える
extra_counts() {
  query <<'SQL'
select 'auth.users のトリガー', count(*) from pg_trigger t
  join pg_proc p on p.oid = t.tgfoid join pg_class c on c.oid = t.tgrelid
  where c.relname = 'users' and c.relnamespace = 'auth'::regnamespace and not t.tgisinternal and p.pronamespace = 'public'::regnamespace
union all
select 'storage のポリシー', count(*) from pg_policies where schemaname = 'storage'
union all
select 'public のポリシー', count(*) from pg_policies where schemaname = 'public'
union all
select 'public の関数', count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace
  and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
order by 1;
SQL
}
