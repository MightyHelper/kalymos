#!/usr/bin/env bash
set -euo pipefail

usage() {
    echo "Usage: $0 QUEST_IP:PORT {install [apk] | logcat | dump [previous]}" >&2
    exit 2
}

[[ $# -ge 2 && $# -le 3 && $1 == *:* ]] || usage
target=$1
case $2 in
    install)
        repo=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
        apk=${3:-"$repo/android/app/build/outputs/apk/debug/app-debug.apk"}
        [[ -f $apk ]] || { echo "APK not found: $apk" >&2; exit 1; }
        args=(install -r "$apk")
        ;;
    logcat)
        [[ $# -eq 2 ]] || usage
        args=(logcat -b main -b crash -s KalymosRelay:V AndroidRuntime:E)
        ;;
    dump)
        case ${3:-current} in
            current) file=relay.log ;;
            previous) file=relay.log.1 ;;
            *) usage ;;
        esac
        package=io.github.mightyhelper.kalymos.relay
        args=(exec-out run-as "$package" cat "files/$file")
        ;;
    *) usage ;;
esac

adb connect "$target" >&2
if [[ $(adb -s "$target" get-state) != device ]]; then
    echo "Quest is not authorized or reachable at $target." >&2
    exit 1
fi
if [[ $2 == dump ]] && ! adb -s "$target" shell run-as "$package" test -f "files/$file"; then
    echo "Log file is not available: files/$file" >&2
    exit 1
fi
exec adb -s "$target" "${args[@]}"
