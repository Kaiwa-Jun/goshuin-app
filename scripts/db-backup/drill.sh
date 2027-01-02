#!/usr/bin/env bash
# 復元の練習。作り物のデータだけで、書き出し → 暗号化 → 保存 → 復号 → 復元 → 突き合わせを通す。
#   使い方: scripts/db-backup/drill.sh   （要: docker・supabase・age 1.3 以上・jq・Node 22.19 以上）
#
# 本番には一切つながらない。使い捨ての DB を立て、最後に消す。
# PR でこのフォルダを変えたときは db-backup-drill.yml が同じものを流す
source "$(dirname "$0")/lib.sh"
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
source "$here/node22.sh"
worker="$repo/workers/db-backup"
[ -d "$worker/node_modules" ] || (cd "$worker" && npm ci --no-audit --no-fund >/dev/null)
work=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/db-drill.XXXXXX")
server_pid=''
cleanup() {
  [ -z "$server_pid" ] || kill "$server_pid" 2>/dev/null || true
  for n in src dst verify; do "$here/throwaway-db.sh" stop "$n" "$work/$n" >/dev/null 2>&1 & done
  wait
  rm -rf "$work"
}
trap cleanup EXIT

echo '== 使い捨ての DB を 2 つ立てる'
"$here/throwaway-db.sh" start src "$work/src" &
a=$!
"$here/throwaway-db.sh" start dst "$work/dst" &
b=$!
wait $a
wait $b
# shellcheck disable=SC1090
as() { (source "$work/$1/env" && shift && "$@"); }

echo '== 元の DB に、リポの migration と作り物の利用者を入れる'
{
  echo 'create schema if not exists supabase_migrations;
        create table supabase_migrations.schema_migrations (version text primary key, statements text[], name text);'
  for f in "$repo"/supabase/migrations/*.sql; do
    cat "$f"
    v=$(basename "$f" .sql)
    echo ";insert into supabase_migrations.schema_migrations (version, name) values ('${v%%_*}', '${v#*_}');"
  done
  cat "$repo/supabase/seeds/01_hokkaido_tohoku.sql" "$here/drill-data.sql"
  cat "$repo/supabase/cron/schedule_crawl_spot_sources.sql"
} | as src pg psql -X -q -v ON_ERROR_STOP=1 >/dev/null

echo '== 読むだけのロールを作る'
password=$(node -e 'console.log(require("crypto").randomBytes(24).toString("hex"))')
printf %s "$password" | node "$here/role-sql.mjs" | as src query
reader() { (source "$work/src/env" && export PGUSER=goshuin_backup PGPASSWORD="$password" && "$@"); }
reader query <<<"begin read write; delete from public.stamps;" 2>/dev/null && die 'バックアップ用のロールで消せてしまう'
reader query <<<"begin read write; update auth.users set email = 'x';" 2>/dev/null && die 'バックアップ用のロールで書けてしまう'
for t in vault.decrypted_secrets vault.secrets auth.sessions auth.refresh_tokens auth.users storage.objects; do
  reader query <<<"select * from $t limit 1;" >/dev/null 2>&1 && die "バックアップ用のロールで $t が読めてしまう"
done
reader query <<<"select goshuin_backup.auth_rows('sessions');" >/dev/null 2>&1 && die 'バックアップ用の関数でセッションが読めてしまう'
as src query <<<"set role authenticated; select goshuin_backup.auth_rows('users');" >/dev/null 2>&1 && die 'アプリの利用者がバックアップ用の関数を呼べてしまう'
echo '✓ 書けない・消せない・Vault の秘密とログイン中のトークンを読めない'

echo '== バックアップを流す（GitHub と Cloudflare は、この場だけの偽物。受け取り口は本番と同じコード。「復元も確かめる」も一緒に通す）'
node "$worker/test/drill-server.mjs" "$work/server" >"$work/server.log" 2>&1 &
server_pid=$!
for _ in $(seq 150); do [ -s "$work/server" ] && break; sleep 0.2; done
[ -s "$work/server" ] || { cat "$work/server.log"; die '受け取り口を立てられない'; }
# shellcheck disable=SC1091
source "$work/server"
# オーナーの鍵と同じ、新しい形（age1pq1…）で練習する。古い age では作ることも開くこともできない
age-keygen -pq -o "$work/key" 2>/dev/null || die 'age が古い（1.3 以上が要る）'
recipient=$(age-keygen -y "$work/key")
[[ "$recipient" == age1pq1* ]] || die '練習の鍵が新しい形ではない'
AGE_RECIPIENT=age1pq1broken reader "$here/backup.sh" >"$work/bad" 2>&1 && die '使えない公開鍵で動いてしまう'
grep -q '公開鍵で暗号化できない' "$work/bad" || die '使えない公開鍵での止まり方が違う'
grep -q '書き出し' "$work/bad" && die '使えない公開鍵なのに、データを書き出している'
echo '✓ 公開鍵が使えないときは、書き出す前に止まる'
AGE_RECIPIENT="$recipient" VERIFY_RESTORE=true reader "$here/backup.sh" | tee "$work/log"
name=$(curl -sS "$STORED")
grep -qx "✓ 保存: $name" "$work/log" || die 'ログの名前と、置かれたファイルが合わない'
file="$work/$name"
curl -sS "$STORED/$name" -o "$file"
[ "$(head -c 21 "$file")" = 'age-encryption.org/v1' ] || die '保存したファイルが暗号化されていない'
grep -q 'drill-user' "$file" "$work/log" && die '保存したファイルかログに、利用者の値が残っている'

echo '== 別のブランチの身分証では置けない'
ACTIONS_ID_TOKEN_REQUEST_URL="$ACTIONS_ID_TOKEN_REQUEST_URL&claims=%7B%22ref%22%3A%22refs%2Fheads%2Fx%22%7D" \
  "$here/upload.sh" "$file" 2>"$work/refused" && die '別のブランチから置けてしまう'
grep -q '断られた（403）' "$work/refused" || die '断られ方が違う'
[ "$(curl -sS "$STORED")" = "$name" ] || die '断ったのにファイルが増えている'

echo '== 違う鍵では戻せない'
age-keygen -pq -o "$work/wrong" 2>/dev/null
as dst "$here/restore.sh" "$file" "$work/wrong" >/dev/null 2>&1 && die '違う鍵で復号できてしまう'

echo '== 復元する'
CRON_OUT="$work/cron.sql" as dst "$here/restore.sh" "$file" "$work/key"

echo '== 中身を 1 行ずつ突き合わせる'
fingerprint() {
  tables=$(query <<<"select schemaname || '.' || tablename from pg_tables where schemaname = 'public' order by 1;")
  for t in $tables auth.users auth.identities storage.buckets supabase_migrations.schema_migrations; do
    echo "select '$t', count(*), md5(coalesce(string_agg(r, E'\n' order by r), '')) from (select x::text r from $t x) s;"
  done | query
  query <<'SQL'
select 'policy', md5(string_agg(p::text, E'\n' order by p::text)) from pg_policies p where schemaname in ('public', 'storage');
select 'function', md5(string_agg(pg_get_functiondef(p.oid), E'\n' order by p.oid::regprocedure::text)) from pg_proc p
  where pronamespace = 'public'::regnamespace and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e');
select 'trigger', md5(string_agg(pg_get_triggerdef(t.oid), E'\n' order by pg_get_triggerdef(t.oid))) from pg_trigger t
  join pg_class c on c.oid = tgrelid where not tgisinternal and (c.relnamespace = 'public'::regnamespace or c.oid = 'auth.users'::regclass);
select 'index', md5(string_agg(indexdef, E'\n' order by indexdef)) from pg_indexes where schemaname = 'public';
select 'grant', md5(string_agg(g, E'\n' order by g)) from (select table_name || grantee || privilege_type g from information_schema.role_table_grants
  where table_schema = 'public' and grantee in ('anon', 'authenticated', 'service_role')) s;
SQL
}
as src fingerprint >"$work/src.txt"
as dst fingerprint >"$work/dst.txt"
diff "$work/src.txt" "$work/dst.txt" || die '元と復元先が違う'
echo "✓ 元と復元先が一致（$(grep -c '\.' "$work/src.txt") 表の全部の行と、ポリシー・関数・トリガー・索引・権限）"

echo '== 復元先で動くかを見る'
grep -q '^2|' <<<"$(as src query <<<"select count(*), 'x' from auth.sessions;")" || die '練習の前提が崩れている（元にセッションが 2 件あるはず）'
as dst query >"$work/after.txt" <<SQL
select 'sessions', count(*) from auth.sessions;
$(cat "$work/cron.sql")
select 'cron', count(*) from cron.job;
insert into auth.users (instance_id, id, aud, role, email) values ('00000000-0000-0000-0000-000000000000', 'ffffffff-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'new@example.com');
select 'new user', (select count(*) from public.profiles where id = 'ffffffff-0000-4000-8000-000000000001'), (select count(*) from public.goshuincho where user_id = 'ffffffff-0000-4000-8000-000000000001');
SQL
grep -qx 'sessions|0' "$work/after.txt" || die 'ログイン中のセッションがバックアップに入っている'
grep -qx 'cron|2' "$work/after.txt" || die 'cron の job が戻らない'
grep -qx 'new user|1|1' "$work/after.txt" || die '新しい登録で profile と御朱印帳ができない'
echo '✓ セッションは入っていない・cron の job が 2 本戻る・新しい登録で profile と御朱印帳ができる'

echo '== 中身のある DB には戻さない'
as dst "$here/restore.sh" "$file" "$work/key" >/dev/null 2>&1 && die '中身のある DB に復元してしまう'
echo '✓ 復元の練習は成功'
