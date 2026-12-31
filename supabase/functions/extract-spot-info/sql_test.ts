// Deno テスト（PGlite に本物の migration を流して、claim_spot_info_extraction を確かめる）
// 実行: deno test -A --node-modules-dir=none supabase/functions/extract-spot-info/sql_test.ts
//   ⚠ --node-modules-dir=none が要る（growth-metrics/sql_test.ts と同じ）
// 同時の呼び出し（advisory lock）は、PGlite が1接続なのでここでは確かめられない
import { assertEquals } from 'jsr:@std/assert@1';
import { PGlite } from 'npm:@electric-sql/pglite@0.3.16';

const MIGRATION_URL = new URL(
  '../../migrations/20261231000000_spot_info_extraction_limit.sql',
  import.meta.url
);
const A = '00000000-0000-4000-8000-000000000001';
const B = '00000000-0000-4000-8000-000000000002';
const SINCE = '2026-12-30T15:00:00Z';

async function claim(db: PGlite, user: string, limit: number): Promise<boolean> {
  // 引数名は index.ts の rpc と同じ
  const res = await db.query<{ ok: boolean }>(
    'SELECT public.claim_spot_info_extraction(p_user => $1, p_since => $2, p_limit => $3) AS ok',
    [user, SINCE, limit]
  );
  return res.rows[0].ok;
}

Deno.test('claim_spot_info_extraction: 人ごとに数え、service role だけが使える', async () => {
  const db = await PGlite.create();
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE SCHEMA auth;
      CREATE TABLE auth.users (id UUID PRIMARY KEY);
      INSERT INTO auth.users VALUES ('${A}'), ('${B}');
    `);
    await db.exec(await Deno.readTextFile(MIGRATION_URL));

    // since より前の行は数えない
    await db.query('INSERT INTO spot_info_extractions (user_id, created_at) VALUES ($1, $2)', [
      A,
      '2026-12-30T14:59:59Z',
    ]);
    // ほかの行は「いま」の時刻で入る。実行日が SINCE より前でも通るように時刻をそろえる
    await db.exec(
      `ALTER TABLE spot_info_extractions ALTER COLUMN created_at SET DEFAULT '2026-12-31T00:00:00Z'`
    );
    assertEquals(await claim(db, A, 2), true);
    assertEquals(await claim(db, A, 2), true);
    assertEquals(await claim(db, A, 2), false);
    assertEquals(await claim(db, B, 2), true);

    const rows = await db.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM spot_info_extractions WHERE user_id = $1',
      [A]
    );
    assertEquals(rows.rows[0].n, 3); // 断られた回は行を入れない

    const grants = await db.query<{ role: string; ok: boolean }>(`
      SELECT r AS role, has_function_privilege(
        r, 'public.claim_spot_info_extraction(uuid, timestamptz, int)', 'EXECUTE') AS ok
      FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) AS r`);
    assertEquals(
      grants.rows.map(g => [g.role, g.ok]),
      [
        ['anon', false],
        ['authenticated', false],
        ['service_role', true],
      ]
    );
    const rls = await db.query<{ on: boolean }>(
      `SELECT relrowsecurity AS on FROM pg_class WHERE relname = 'spot_info_extractions'`
    );
    assertEquals(rls.rows[0].on, true);
  } finally {
    await db.close();
  }
});
