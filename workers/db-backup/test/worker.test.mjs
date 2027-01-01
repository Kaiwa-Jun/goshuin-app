import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { generateKeyPair } from 'jose';
import { startLocal } from './local.mjs';

const NAME = 'goshuin-db-20270101T000000Z.tar.gz.age';
const BODY = Buffer.from('age-encryption.org/v1 作り物の中身');
const sha = b => createHash('sha256').update(b).digest('hex');

let local;
before(async () => (local = await startLocal()));
after(async () => {
  assert.deepEqual(local.logs(), [], 'Worker がログに何かを書いている');
  await local.stop();
});
beforeEach(async () => {
  for (const { key } of (await local.bucket.list()).objects) await local.bucket.delete(key);
});

const send = async ({ token, name = NAME, body = BODY, method = 'PUT', headers = {} } = {}) => {
  const res = await fetch(`${local.url}/${name}`, {
    method,
    headers: {
      authorization: `Bearer ${token ?? (await local.token())}`,
      ...(Buffer.isBuffer(body) && { 'x-content-sha256': sha(body) }),
      ...headers,
    },
    body: ['GET', 'HEAD'].includes(method) ? undefined : body,
    duplex: 'half',
  });
  return { status: res.status, text: await res.text() };
};
const stored = async () => (await local.bucket.list()).objects.map(o => o.key);
const refused = async (options, status) => {
  const res = await send(options);
  assert.equal(res.status, status, res.text);
  assert.deepEqual(await stored(), []);
  return res;
};

test('GitHub の公開鍵を取れないときは保存せず、やり直せる答えを返す', async () => {
  local.github.up = false;
  await refused({}, 503);
  local.github.up = true;
  assert.equal((await send()).status, 201);
});

test('正しいトークンなら保存し、大きさとハッシュを返す', async () => {
  const res = await send();
  assert.equal(res.status, 201, res.text);
  assert.deepEqual(JSON.parse(res.text), { name: NAME, size: BODY.length, sha256: sha(BODY) });
  const object = await local.bucket.get(NAME);
  assert.deepEqual(Buffer.from(await object.arrayBuffer()), BODY);
});

test('トークンが無い・形になっていない', async () => {
  await refused({ headers: { authorization: '' } }, 401);
  await refused({ token: 'abc' }, 401);
});

test('GitHub ではない鍵の署名', async () => {
  const other = await generateKeyPair('RS256');
  await refused({ token: await local.token({}, { key: other.privateKey }) }, 401);
  await refused({ token: await local.token({}, { key: other.privateKey, kid: 'other' }) }, 401);
});

test('署名の無いトークンと、公開鍵を合言葉に使った署名', async () => {
  const [, payload] = (await local.token()).split('.');
  const none = Buffer.from(JSON.stringify({ alg: 'none', kid: 'github' })).toString('base64url');
  await refused({ token: `${none}.${payload}.` }, 401);
  const key = new TextEncoder().encode('x'.repeat(64));
  await refused({ token: await local.token({}, { key, alg: 'HS256' }) }, 401);
});

test('期限切れ・期限が無い・まだ始まっていない', async () => {
  const now = Math.floor(Date.now() / 1000);
  await refused({ token: await local.token({ exp: now - 1 }) }, 401);
  await refused({ token: await local.token({ exp: undefined }) }, 401);
  await refused({ token: await local.token({ nbf: now + 60 }) }, 401);
});

test('発行元と宛先の違い', async () => {
  await refused({ token: await local.token({ iss: 'https://example.com' }) }, 401);
  await refused({ token: await local.token({ aud: 'https://github.com/Kaiwa-Jun' }) }, 401);
});

for (const [what, claims] of Object.entries({
  別のリポ: { repository: 'someone/goshuin-app' },
  '同じ名前で作り直した別のリポ（ID が違う）': { repository_id: '1' },
  別のブランチ: { ref: 'refs/heads/feature/x' },
  '同じ名前の tag': { ref: 'refs/tags/develop' },
  '別の environment': { environment: 'production' },
  'environment 無し': { environment: undefined },
  '別の workflow': {
    workflow_ref: 'Kaiwa-Jun/goshuin-app/.github/workflows/site.yml@refs/heads/develop',
  },
  '別のブランチの workflow': {
    workflow_ref: 'Kaiwa-Jun/goshuin-app/.github/workflows/db-backup.yml@refs/heads/x',
  },
})) {
  test(what, async () => refused({ token: await local.token(claims) }, 403));
}

test('既にある名前は断り、中身も変わらない', async () => {
  assert.equal((await send()).status, 201);
  const other = Buffer.from('すり替え');
  assert.equal((await send({ body: other })).status, 409);
  const object = await local.bucket.get(NAME);
  assert.deepEqual(Buffer.from(await object.arrayBuffer()), BODY);
});

test('読む・一覧・消すはできない', async () => {
  assert.equal((await send()).status, 201);
  for (const method of ['GET', 'HEAD', 'DELETE', 'POST', 'PATCH', 'OPTIONS']) {
    const res = await send({ method });
    assert.equal(res.status, 405, method);
    assert.ok(!res.text.includes(BODY.toString()));
  }
  assert.equal((await send({ method: 'GET', name: '' })).status, 405);
  assert.deepEqual(await stored(), [NAME]);
});

test('名前の形が違う', async () => {
  for (const name of [
    '',
    'x.age',
    `dir/${NAME}`,
    `${NAME}.bak`,
    'goshuin-db-20270101T000000Z.tar.gz',
    `${NAME}%0A`,
    `%2e%2e%2f${NAME}`,
    `${NAME}?uploads`,
  ]) {
    await refused({ name }, 400);
  }
});

test('ハッシュが無い・中身と合わない', async () => {
  await refused({ headers: { 'x-content-sha256': '' } }, 400);
  await refused({ headers: { 'x-content-sha256': sha('別の中身') } }, 422);
});

test('大きさの上限と、大きさを言わない要求', async () => {
  await refused({ body: Buffer.alloc(90_000_001) }, 413);
  await refused({ body: Buffer.alloc(0) }, 411);
  await refused(
    { body: new Blob([BODY]).stream(), headers: { 'x-content-sha256': sha(BODY) } },
    411
  );
  assert.equal((await send({ body: Buffer.alloc(90_000_000) })).status, 201);
});

test('応答にトークンも、断った理由の細かい中身も出さない', async () => {
  const token = await local.token({ repository: 'someone/secret-repo' });
  const { text } = await refused({ token }, 403);
  assert.ok(!text.includes(token) && !text.includes('someone'));
});
