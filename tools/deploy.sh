#!/bin/sh
# Compila y publica en la rama gh-pages, que solo contiene la última versión compilada.
set -e
cd "$(dirname "$0")/.."
url=$(git remote get-url origin)
name=$(git config user.name)
mail=$(git config user.email)
rev=$(git rev-parse --short HEAD)
sh tools/verify.sh
bunx --bun vite build
if grep -rqa "$HOME" dist; then
  echo "La compilación contiene la ruta de tu carpeta personal; no se publica." >&2
  exit 1
fi
# el minificador de CSS ya perdió una vez el vidrio esmerilado de los paneles: debe salir una regla por cada una escrita
blur() { grep -ohE '(^|[;{ ])backdrop-filter:' "$@" | wc -l | tr -d ' '; }
if [ "$(blur src/styles.css)" != "$(blur dist/assets/*.css)" ]; then
  echo "La compilación perdió reglas backdrop-filter; no se publica." >&2
  exit 1
fi
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cp -R dist/. "$tmp"
touch "$tmp/.nojekyll"
cd "$tmp"
git init -q -b gh-pages
git add -A
git -c user.name="$name" -c user.email="$mail" commit -q -m "Publicar $rev"
git push -q --force "$url" gh-pages
echo "Publicado $rev"
