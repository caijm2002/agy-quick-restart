#!/bin/sh
# Wait for the exact desktop PID. Signal 0 only checks for existence.
set -eu
dir=$1
target=$2
exe=$3
arg=$4
platform=$5
seconds=$6
ready="$dir/ready-$$"
armed="$dir/armed"

cleanup() {
    rm -f "$ready" "$armed"
    rmdir "$dir" 2>/dev/null || :
}
trap cleanup EXIT
if ! kill -0 "$target" 2>/dev/null || [ ! -x "$exe" ]; then
    printf 'Antigravity is no longer available' > "$dir/failed"
    exit 1
fi
: > "$ready"
while kill -0 "$target" 2>/dev/null; do
    [ -d "$dir" ] && [ "$seconds" -gt 0 ] || exit 1
    sleep 1
    seconds=$((seconds - 1))
done
[ -f "$armed" ] && [ -x "$exe" ] || exit 1
cleanup
trap - EXIT
# The sidecar may itself be Electron running in Node mode.
unset ELECTRON_RUN_AS_NODE
if [ "$platform" = darwin ]; then
    exec /usr/bin/open -a "${exe%/Contents/MacOS/Antigravity}" --args "$arg"
fi
exec "$exe" "$arg"
