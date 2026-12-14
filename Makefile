# Builds the archived applications under versions/. The current app (repository
# root) needs no build.
# Suggestion:
#     ls versions/2024/main.ts versions/2024/ocr.htm | entr make ocr
.PHONY: all deps ocr bookchop splitchunk snapshot

all: ocr bookchop splitchunk

deps:
	yarn --cwd versions install --frozen-lockfile --non-interactive

# The 2024 OCR editor, served at /versions/2024/.
ocr: deps
	cd versions/2024 && npx esbuild main.ts --outfile=main.js --metafile=meta.json --bundle --format=esm --minify --sourcemap
	cd versions/2024 && python3 ../build-inline.py

bookchop:
	yarn --cwd versions/bookchop install --frozen-lockfile --non-interactive
	yarn --cwd versions/bookchop build
	yarn --cwd versions/bookchop-markonly install --frozen-lockfile --non-interactive
	yarn --cwd versions/bookchop-markonly build

splitchunk: deps
	cd versions/splitchunk && npx esbuild main.ts --outfile=main.js --metafile=meta.json --bundle --format=esm --minify --sourcemap
	cd versions/splitchunk && python3 ../build-inline.py

snapshot:
	@echo "The 2024 editor's snapshots are branches v2024.01..v2024.04, served by functions/versions/[version].js."
