#!/bin/sh
# Fetches the brand logos of dashboard-icons (Apache-2.0) at a fixed commit.
# Only the SVG folder is transferred. Usage: fetch-icons.sh <target folder>
set -eu
commit=d48edaaa9ee9ba390294d558e30497944d43532a
target=$1
work=$(mktemp -d)
git init -q "$work"
git -C "$work" remote add origin https://github.com/homarr-labs/dashboard-icons.git
git -C "$work" sparse-checkout set --no-cone '/svg/' '/LICENSE'
git -C "$work" fetch -q --depth 1 --filter=blob:none origin "$commit"
git -C "$work" checkout -q FETCH_HEAD
mkdir -p "$target"
cp "$work"/svg/*.svg "$work"/LICENSE "$target"/
rm -rf "$work"
