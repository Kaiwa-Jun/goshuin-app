// 本番と同じ設定（wrangler.jsonc）の Worker を、この場だけで動かす。R2 と GitHub の公開鍵の配布元は偽物で、
// 外にはつながらない。テストと、復元の練習（scripts/db-backup/drill.sh）が使う
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createTestHarness } from 'wrangler';

const JWKS_URL = 'https://token.actions.githubusercontent.com/.well-known/jwks';

const goodClaims = {
  iss: 'https://token.actions.githubusercontent.com',
  aud: 'goshuin-db-backup',
  sub: 'repo:Kaiwa-Jun/goshuin-app:environment:db-backup',
  repository: 'Kaiwa-Jun/goshuin-app',
  repository_id: '1150215059',
  ref: 'refs/heads/develop',
  environment: 'db-backup',
  workflow_ref: 'Kaiwa-Jun/goshuin-app/.github/workflows/db-backup.yml@refs/heads/develop',
};

export async function startLocal() {
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'github', alg: 'RS256', use: 'sig' };
  const github = { up: true };

  // Worker が外へ出す通信は、このプロセスの fetch を通る
  const realFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const url = new URL(input.url ?? input);
    if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') return realFetch(input, init);
    if (url.href !== JWKS_URL) throw new Error(`つなぐ先が違う: ${url.origin}`);
    return Promise.resolve(
      github.up ? Response.json({ keys: [jwk] }) : new Response('down', { status: 500 })
    );
  };

  const server = createTestHarness({
    root: new URL('..', import.meta.url).pathname,
    workers: [{ configPath: 'wrangler.jsonc' }],
  });
  const { url } = await server.listen();
  const { BUCKET: bucket } = await server.getWorker().getEnv();
  const now = () => Math.floor(Date.now() / 1000);
  return {
    url: url.origin,
    github,
    bucket,
    logs: () => server.getLogs(),
    // claims で上書きした身分証を作る。key を渡すと、GitHub ではない鍵で署名する
    token: (claims = {}, { key = privateKey, kid = 'github', alg = 'RS256' } = {}) =>
      new SignJWT({ ...goodClaims, iat: now(), nbf: now() - 60, exp: now() + 300, ...claims })
        .setProtectedHeader({ alg, kid, typ: 'JWT' })
        .sign(key),
    async stop() {
      await server.close();
      globalThis.fetch = realFetch;
    },
  };
}
