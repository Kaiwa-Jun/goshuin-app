#!/usr/bin/env bash
# 使い捨ての Supabase の DB。使い方: throwaway-db.sh start|stop <名前> <フォルダ>
# start すると、つなぎ先を <フォルダ>/env に書く（source して使う）
set -euo pipefail
cmd="$1" name="goshuin-drill-$2" dir="$3"
# 名前ごとに違うポートにする（中からはコンテナ同士でつなぐので、番号は重ならなければ何でもよい）。
# 32768 以上は、外向きの通信が使っていてふさがっていることがある
port=$((24400 + $(printf '%s' "$name" | cksum | cut -d' ' -f1) % 500))

# 範囲を明示する。手元の Docker でネットワークの枠を使い切っていても作れて、片づけ（prune）が要らない
net="$name" third=$((port % 250))

case "$cmd" in
  start)
    mkdir -p "$dir"
    docker network create --subnet "10.231.$third.0/24" "$net" >/dev/null
    supabase init --workdir "$dir" --yes >/dev/null 2>&1
    sed -i.bak -E -e "s/^project_id = .*/project_id = \"$name\"/" -e "s/^port = 54322/port = $port/" \
      -e "s/^shadow_port = .*/shadow_port = $((port + 500))/" "$dir/supabase/config.toml"
    supabase db start --network-id "$net" --workdir "$dir" >"$dir/start.log" 2>&1 || {
      tail -20 "$dir/start.log" >&2
      exit 1
    }
    cat >"$dir/env" <<ENV
export PGHOST=supabase_db_$name PGPORT=5432 PGUSER=postgres PGPASSWORD=postgres PGDATABASE=postgres PGSSLMODE=disable
export PG_NETWORK=$net
ENV
    ;;
  stop)
    # `supabase stop --no-backup` は中で volume の prune を呼ぶので使わない。自分が作った名前のものだけを消す
    docker rm -f -v "supabase_db_$name" >/dev/null 2>&1 || true
    docker volume rm "supabase_db_$name" >/dev/null 2>&1 || true
    docker network rm "$net" >/dev/null 2>&1 || true
    ;;
  *) exit 2 ;;
esac
