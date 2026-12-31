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
-- bypassrls: 全員分の行を読むため。書き込みの権限は一つも渡さない
alter role goshuin_backup with login bypassrls connection limit 5 password '${verifier}';
grant pg_read_all_data to goshuin_backup;
alter role goshuin_backup set default_transaction_read_only = on;`);
