// DB のバックアップの受け取り口。GitHub Actions の db-backup.yml から届いた暗号化済みのファイルを、
// 非公開の R2 バケットに 1 つ置く。できるのは「新しい名前で置く」だけで、読む・一覧・消す・上書きは無い。
//
// 鍵は持たない。GitHub がその実行のためだけに出す身分証（OIDC のトークン・数分で切れる）を確かめる。
// ログには何も書かず、断るときも細かい理由は返さない
import { createRemoteJWKSet, jwtVerify } from 'jose';

const ISSUER = 'https://token.actions.githubusercontent.com';
const AUDIENCE = 'goshuin-db-backup';
const REPO = 'Kaiwa-Jun/goshuin-app';
const REF = 'refs/heads/develop';
// sub は GitHub の設定で形が変わるので使わず、1 つずつ見る。
// repository_id は、リポを消して同じ名前で作り直しても変わる
const CLAIMS = {
  repository: REPO,
  repository_id: '1150215059',
  ref: REF,
  environment: 'db-backup',
  workflow_ref: `${REPO}/.github/workflows/db-backup.yml@${REF}`,
};
const NAME = /^goshuin-db-\d{8}T\d{6}Z\.tar\.gz\.age$/;
// Cloudflare が受け取れる上限（100 MB）より少し小さくし、断る理由が分かるようにする
const MAX_BYTES = 90_000_000;

const jwks = createRemoteJWKSet(new URL(`${ISSUER}/.well-known/jwks`));
const reply = (status, error) => Response.json({ error }, { status });

async function refusal(request) {
  const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1];
  if (!token) return reply(401, 'token');
  let claims;
  try {
    ({ payload: claims } = await jwtVerify(token, jwks, {
      issuer: ISSUER,
      audience: AUDIENCE,
      algorithms: ['RS256'],
      requiredClaims: ['exp'],
    }));
  } catch (e) {
    // 公開鍵を取りに行けなかっただけなら、送り直せば通る
    const down = !e.code || e.code === 'ERR_JWKS_TIMEOUT' || e.code === 'ERR_JOSE_GENERIC';
    return down ? reply(503, 'jwks') : reply(401, 'token');
  }
  const ok = Object.entries(CLAIMS).every(([k, v]) => claims[k] === v);
  return ok ? null : reply(403, 'claims');
}

export default {
  async fetch(request, env) {
    if (request.method !== 'PUT') return reply(405, 'method');
    const refused = await refusal(request);
    if (refused) return refused;

    const { pathname, search } = new URL(request.url);
    const name = pathname.slice(1);
    if (!NAME.test(name) || search) return reply(400, 'name');
    const sha256 = request.headers.get('x-content-sha256') ?? '';
    if (!/^[0-9a-f]{64}$/.test(sha256)) return reply(400, 'sha256');
    const size = Number(request.headers.get('content-length'));
    if (!size || !request.body) return reply(411, 'size');
    if (size > MAX_BYTES) return reply(413, 'size');

    let object;
    try {
      // 中身がハッシュと違えば R2 が断る。同じ名前が既にあれば置かずに null が返る
      object = await env.BUCKET.put(name, request.body, {
        sha256,
        onlyIf: new Headers({ 'if-none-match': '*' }),
      });
    } catch (e) {
      return /\(10037\)/.test(e.message) ? reply(422, 'sha256') : reply(502, 'store');
    }
    if (!object) return reply(409, 'exists');
    // 送られてきた値ではなく、R2 が置いたものの大きさとハッシュを返す
    const stored = new Uint8Array(object.checksums.sha256);
    const hex = Array.from(stored, b => b.toString(16).padStart(2, '0')).join('');
    return Response.json({ name: object.key, size: object.size, sha256: hex }, { status: 201 });
  },
};
