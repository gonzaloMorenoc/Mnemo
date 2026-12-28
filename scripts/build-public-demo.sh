#!/usr/bin/env bash
# Genera únicamente la demo. El directorio final no contiene fuentes ni .env.
set -euo pipefail
cd "$(dirname "$0")/../frontend"
npm run typecheck:ci
export MNEMO_DEMO_COMMIT="$(git rev-parse HEAD)"
stage=$(mktemp -d "${TMPDIR:-/tmp}/mnemo-static.XXXXXXXX")
mkdir -p "$stage/src/app"
cp -R src/{components,lib,content} "$stage/src/"
cp -R src/app/{demo,layout.tsx,globals.css,favicon.ico} "$stage/src/app/"
cp tsconfig.json package.json postcss.config.mjs "$stage/"
ln -s "$PWD/node_modules" "$stage/node_modules"
cd "$stage"
node <<'JS'
const fs = require("node:fs");
function change(file, pairs) {
  let text = fs.readFileSync(file, "utf8");
  for (const [from, to] of pairs) {
    if (!text.includes(from)) throw new Error("Revisar la exportación de " + file);
    text = text.replace(from, to);
  }
  fs.writeFileSync(file, text);
}
change("src/app/layout.tsx", [
  ['import { AppProviders } from "@/components/providers/app-providers";', ''],
  ['<AppProviders>{children}</AppProviders>', '{children}'],
]);
change("src/app/demo/Demo.tsx", [
  ['href="/signup"', 'href="https://mnemo-beta-one.vercel.app/signup"'],
  ['href="/"', 'href="https://mnemo-beta-one.vercel.app/"'],
]);
JS
# El proyecto completo ya ha pasado tsc. La copia parcial solo contiene la ruta pública.
echo 'module.exports = {output:"export",typescript:{ignoreBuildErrors:true}}' > next.config.js
NEXT_TELEMETRY_DISABLED=1 ./node_modules/.bin/next build --webpack
cp out/demo.html out/index.html
cat > out/vercel.json <<'JSON'
{"cleanUrls":true,"headers":[{"source":"/(.*)","headers":[{"key":"X-Content-Type-Options","value":"nosniff"},{"key":"Content-Security-Policy","value":"frame-ancestors 'none'"}]}]}
JSON
if [[ -n "${GITHUB_OUTPUT:-}" ]]; then
  echo "directory=$stage/out" >> "$GITHUB_OUTPUT"
fi
echo "Directorio público: $stage/out"
