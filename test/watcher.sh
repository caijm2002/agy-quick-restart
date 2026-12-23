#!/bin/sh
set -eu
helper=$(dirname "$0")/../sidecars/restart_btn/relaunch.sh
dir=$(mktemp -d)
exe="$dir/Test Antigravity"
result="$dir/launched"
trap 'rm -f "$result" "$exe"; rmdir "$dir"' EXIT
cat > "$exe" <<'EOF'
#!/bin/sh
printf '%s' "$1" >> "$(dirname "$0")/launched"
EOF
chmod +x "$exe"
arg='--remote-debugging-port=9234'

# Never exit the parent process. The timeout must leave it alone.
mkdir "$dir/wait"
touch "$dir/wait/armed"
if /bin/sh "$helper" "$dir/wait" "$$" "$exe" "$arg" linux 1; then exit 1; fi
[ ! -e "$result" ] && [ ! -d "$dir/wait" ] || exit 1

# Only an armed, normal exit should reopen the app.
for mode in cancel normal; do
    mkdir "$dir/$mode"
    sleep 1 &
    app=$!
    /bin/sh "$helper" "$dir/$mode" "$app" "$exe" "$arg" linux 6 &
    helperpid=$!
    sleep 0.2
    [ -e "$dir/$mode/ready-$helperpid" ] && [ ! -e "$result" ] || exit 1
    if [ "$mode" = normal ]; then touch "$dir/$mode/armed"; fi
    wait "$app"
    if [ "$mode" = normal ]; then
        wait "$helperpid"
        [ "$(cat "$result")" = "$arg" ]
    else
        if wait "$helperpid"; then exit 1; fi
        [ ! -e "$result" ]
    fi
done
