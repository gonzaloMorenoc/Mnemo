#!/usr/bin/env bash
# Ejecutar con uv 0.14.0 desde una máquina con acceso al índice público de PyPI.
set -euo pipefail
cd "$(dirname "$0")/.."
stage=$(mktemp -d)
flags=(--no-header --no-annotate --python-version 3.13 --python-platform x86_64-unknown-linux-gnu
       --only-binary :all: --generate-hashes --index-url https://pypi.org/simple)
uv pip compile "${flags[@]}" requirements.txt -o "$stage/requirements-linux.lock" >/dev/null
uv pip compile "${flags[@]}" -c "$stage/requirements-linux.lock" requirements-test.txt \
    -o "$stage/requirements-test.lock" >/dev/null
cp "$stage/requirements-linux.lock" "$stage/requirements-test.lock" .
