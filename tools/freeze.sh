#!/bin/sh
# Freeze the current v1 app as app/VERSION/, an immutable copy served at https://chaya.shreevatsa.net/app/VERSION/.
# Books it saves name that address in "written_by". Never edit a frozen folder: tools/frozen.mjs --check (run by CI)
# fails if any frozen file changes. Usage: tools/freeze.sh 2026.12.15
set -eu
cd "$(dirname "$0")/.."
version=${1:?usage: tools/freeze.sh VERSION}
case "$version" in *[!0-9.]*|"") echo "VERSION is digits and dots, like 2026.12.15" >&2; exit 1;; esac
dest=app/$version
[ -e "$dest" ] && { echo "$dest already exists; frozen versions are never replaced" >&2; exit 1; }
mkdir -p "$dest"
cp -R v1/index.html v1/app.css v1/book.css v1/examples.json v1/js "$dest/"
# One more folder down than v1/: the shared, version-named vendor folder is one more ../ away.
sed -i.bak 's#"\.\./\.\./\.\./vendor/#"../../../../vendor/#g' "$dest/js/pipeline/pdf.js" "$dest/js/pipeline/ocr.js"
sed -i.bak "s#^export const VERSION = \"dev\";#export const VERSION = \"$version\";#" "$dest/js/version.js"
find "$dest" -name '*.bak' -delete
sed -i.bak "s#<title>Chaya (experimental)#<title>Chaya $version#" "$dest/index.html" && rm "$dest/index.html.bak"
sed -i.bak -e "s#h(\"strong\", {}, \"Experimental.\")#h(\"strong\", {}, \"Version $version.\")#" \
  -e "s# This version is still changing. Use Export → Save .chaya.pdf to keep a copy of your work.# This copy of the app never changes, so a book saved here will always open here.#" "$dest/js/main.js"
rm "$dest/js/main.js.bak"
grep -q "Version $version." "$dest/js/main.js" || { echo "could not mark the library page" >&2; exit 1; }
grep -q "VERSION = \"$version\"" "$dest/js/version.js" || { echo "could not set the version" >&2; exit 1; }
node tools/frozen.mjs --record "$version"
echo "Frozen $dest. Commit it together with app/FROZEN.json."
