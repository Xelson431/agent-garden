#!/bin/sh
set -e
# cd to this script's real folder, following symlinks (e.g. start.sh linked into ~/bin).
script=$0
while [ -L "$script" ]; do
  dir=$(cd -P "$(dirname "$script")" && pwd)
  script=$(readlink "$script")
  case $script in /*) ;; *) script=$dir/$script ;; esac
done
cd -P "$(dirname "$script")"

if ! command -v node >/dev/null 2>&1; then
  echo "Agent Garden needs Node.js 20+." >&2
  echo "Install Node.js 20+ from https://nodejs.org and run this again." >&2
  exit 1
fi
major=$(node -p 'process.versions.node.split(".")[0]')
if [ "$major" -lt 20 ]; then
  echo "Agent Garden needs Node.js 20+ (found $(node -v))." >&2
  echo "Install Node.js 20+ from https://nodejs.org and run this again." >&2
  exit 1
fi

if [ ! -d node_modules ]; then
  if ! command -v npm >/dev/null 2>&1; then
    echo "Agent Garden needs npm to install dependencies (it ships with Node.js 20+)." >&2
    exit 1
  fi
  npm install --no-audit --no-fund
fi
exec node scripts/start.mjs "$@"
