#!/bin/sh
# Todo lo que tiene que pasar antes de publicar, a la vez: tipos, avisos, formato y pruebas de la web y del motor.
cd "$(dirname "$0")/.."
[ -d /opt/homebrew/opt/rustup/bin ] && PATH="/opt/homebrew/opt/rustup/bin:$PATH"
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
run() {
  name=$1
  shift
  "$@" >"$out/$name.log" 2>&1
  echo $? >"$out/$name.code"
}
run tipos bun check &
run avisos bun lint --max-warnings 0 &
run formato bun fmt --check &
run web bun test &
run motor cargo test --release --manifest-path engine/Cargo.toml &
wait
bad=0
for name in tipos avisos formato web motor; do
  if [ "$(cat "$out/$name.code")" = 0 ]; then
    echo "bien   $name"
  else
    bad=1
    echo "FALLA  $name"
    cat "$out/$name.log"
  fi
done
exit $bad
