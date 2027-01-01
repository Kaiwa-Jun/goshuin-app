// 復元の練習（scripts/db-backup/drill.sh）のための、この場だけの GitHub と Cloudflare。
//   使い方: drill-server.mjs <つなぎ先を書くファイル>
//
// - 受け取り口: 本番と同じ Worker
// - /token: GitHub の身分証の窓口の代わり。?claims= で、違う身分証も出せる。
//   最初の 1 回だけ GitHub の公開鍵を取れない状態にして、送り直しも通す
// - /stored: 置かれたファイル（名前の一覧か、中身）。Worker には無い、練習の突き合わせ用の窓
import { renameSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { startLocal } from './local.mjs';

const local = await startLocal();
let first = true;
const server = http.createServer(async (req, res) => {
  const { pathname, searchParams } = new URL(req.url, 'http://127.0.0.1');
  if (pathname === '/token') {
    if (req.headers.authorization !== 'bearer drill') return res.writeHead(401).end();
    local.github.up = !first;
    first = false;
    const claims = JSON.parse(searchParams.get('claims') ?? '{}');
    const value = await local.token({ aud: searchParams.get('audience'), ...claims });
    return res.end(JSON.stringify({ value }));
  }
  const name = pathname.replace(/^\/stored\/?/, '');
  if (name) return res.end(Buffer.from(await (await local.bucket.get(name)).arrayBuffer()));
  res.end((await local.bucket.list()).objects.map(o => `${o.key}\n`).join(''));
});
server.listen(0, '127.0.0.1', () => {
  const origin = `http://127.0.0.1:${server.address().port}`;
  const env = {
    BACKUP_URL: local.url,
    ACTIONS_ID_TOKEN_REQUEST_URL: `${origin}/token?api-version=2.0`,
    ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'drill',
    STORED: `${origin}/stored`,
  };
  const lines = Object.entries(env).map(([k, v]) => `export ${k}='${v}'\n`);
  writeFileSync(`${process.argv[2]}.tmp`, lines.join(''));
  renameSync(`${process.argv[2]}.tmp`, process.argv[2]);
});
process.on('SIGTERM', async () => {
  await local.stop();
  process.exit(0);
});
