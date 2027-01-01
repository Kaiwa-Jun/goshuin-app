# shellcheck shell=bash
# wrangler（Cloudflare の道具）は Node 22.19 以上でしか動かない（source して使う）。
# いまの node が古ければ、nvm で入れてある新しいものを PATH の先頭に置く
new_enough() { "$1" -e 'const [a, b] = process.versions.node.split("."); process.exit(a > 22 || (a == 22 && b >= 19) ? 0 : 1)' 2>/dev/null; }
for n in node "$HOME"/.nvm/versions/node/*/bin/node; do
  new_enough "$n" || continue
  [ "$n" = node ] || PATH="$(dirname "$n"):$PATH"
  break
done
