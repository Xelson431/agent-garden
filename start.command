#!/bin/sh
# Double-click wrapper for macOS: run start.sh from this file's folder (following symlinks).
script=$0
while [ -L "$script" ]; do
  dir=$(cd -P "$(dirname "$script")" && pwd)
  script=$(readlink "$script")
  case $script in /*) ;; *) script=$dir/$script ;; esac
done
cd -P "$(dirname "$script")" || exit 1
exec /bin/sh ./start.sh "$@"
