// バックアップ用の、読むだけのロールを作る SQL を出す。パスワードは標準入力から受け取る。
//   printf %s "$PASSWORD" | node scripts/db-backup/role-sql.mjs
//
// SQL にはパスワードそのものではなく、照合用の値（SCRAM-SHA-256）を書く。
// Supabase は CREATE ROLE の文をログに残すので、平文を書くとログに残るため。
import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';

const password = readFileSync(0, 'utf8');
if (!/^[A-Za-z0-9]{32,}$/.test(password)) {
  console.error('パスワードは英数字 32 文字以上にする');
  process.exit(1);
}
const iterations = 4096;
const salt = randomBytes(16);
const salted = pbkdf2Sync(password, salt, iterations, 32, 'sha256');
const hmac = label => createHmac('sha256', salted).update(label).digest();
const storedKey = createHash('sha256').update(hmac('Client Key')).digest('base64');
const verifier = `SCRAM-SHA-256$${iterations}:${salt.toString('base64')}$${storedKey}:${hmac('Server Key').toString('base64')}`;

console.log(`do $role$ begin
  if not exists (select 1 from pg_roles where rolname = 'goshuin_backup') then
    create role goshuin_backup;
  end if;
end $role$;
-- bypassrls: 全員分の行を読むため。渡すのは、書き出す表を読む権限だけ（書き込みは一つも渡さない）
alter role goshuin_backup with login bypassrls connection limit 5 password '${verifier}';
alter role goshuin_backup set default_transaction_read_only = on;
grant usage on schema public, storage, cron, supabase_migrations to goshuin_backup;
grant select on all tables in schema public, supabase_migrations to goshuin_backup;
grant select on all sequences in schema public to goshuin_backup;
grant select on storage.buckets, cron.job to goshuin_backup;
-- これから増える表の分
alter default privileges for role postgres in schema public, supabase_migrations grant select on tables to goshuin_backup;
alter default privileges for role postgres in schema public grant select on sequences to goshuin_backup;

-- auth はスキーマの権限を postgres から渡せない。pg_read_all_data を渡せば読めるが、
-- ログイン中のトークンまで読めてしまう。利用者と、ログインの対応の 2 表だけを返す関数を通す。
-- view にしないのは、Supabase が auth の列を変えるときの邪魔になるため
create schema if not exists goshuin_backup;
grant usage on schema goshuin_backup to goshuin_backup;
create or replace function goshuin_backup.auth_rows(t text) returns setof text
language plpgsql stable security definer set search_path = '' as $fn$
declare cols text;
begin
  if t is null or t not in ('users', 'identities') then
    raise exception 'この表は書き出さない';
  end if;
  select string_agg(quote_ident(attname), ', ' order by attnum) into cols from pg_catalog.pg_attribute
    where attrelid = format('auth.%I', t)::regclass and attnum > 0 and not attisdropped and attgenerated = '';
  return query execute format('select format(%L, to_jsonb(x)) from auth.%I x',
    format('insert into auth.%I (%s) select %s from jsonb_populate_record(null::auth.%I, %%L);', t, cols, cols, t), t);
end $fn$;
revoke all on function goshuin_backup.auth_rows(text) from public;
grant execute on function goshuin_backup.auth_rows(text) to goshuin_backup;`);
