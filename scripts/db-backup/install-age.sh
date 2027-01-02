#!/usr/bin/env bash
# GitHub のマシンに age（暗号化の道具）を入れる。db-backup.yml と db-backup-drill.yml が使う。
#
# apt の age（Ubuntu 24.04 は 1.1.1）は、オーナーの公開鍵の形（age1pq1…・1.3 から）を扱えない。
# 公式のリリースを、版と中身のハッシュで固定して入れる
set -euo pipefail
version=v1.4.0
sha256=63d2f666efd5456eff86c956449ecb322f2b6eb6c5a5af4714ebb318650867cd

cd "$RUNNER_TEMP"
curl -sSfL --retry 3 --max-time 120 -o age.tar.gz "https://github.com/FiloSottile/age/releases/download/$version/age-$version-linux-amd64.tar.gz"
echo "$sha256  age.tar.gz" | sha256sum --check --quiet
tar -xzf age.tar.gz
echo "$RUNNER_TEMP/age" >>"$GITHUB_PATH"
echo "✓ age $(age/age --version)"
