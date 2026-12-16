#!/bin/bash
# Reconnects a Windows drive whose connection to WSL has died ("Input/output error" on every
# file), without restarting WSL.
#   repair-drive.sh /mnt/c
#
# The new connection is made and checked beside the old one first, and only then swapped in.
# So a failed repair leaves the dead drive in place, where Claude Code still refuses to start,
# rather than an empty folder in which a managed policy would seem not to exist.
set -u
drive=${1:?Usage: repair-drive.sh /mnt/<letter>}
root() { if [ "$(id -u)" = 0 ]; then "$@"; else sudo "$@"; fi; }
works() { timeout -s KILL 5 ls -A -- "$1" > /dev/null 2>&1; }
fail() { echo "$*" >&2; exit 1; }
restart='Save your work, run "wsl --shutdown" in PowerShell, and open WSL again.'

if works "$drive"; then echo "$drive is working. Nothing to repair."; exit 0; fi

# Reuse what the drive was mounted with: its letter, owner and permission options.
read -r flags < <(awk -v d="$drive" '$2 == d && $3 == "9p" && $4 ~ /aname=drvfs/ { o = $4 } END { print o }' /proc/self/mounts)
[ -n "$flags" ] || fail "$drive is not a Windows drive that this script can reconnect. $restart"
source='' options=''
IFS=',' read -ra parts <<< "$(printf '%b' "$flags" | tr ';' ',')"
for part in "${parts[@]}"; do
  case $part in
    path=*) source=${part#path=} ;;
    ro|noatime|nosuid|nodev|noexec|metadata|uid=*|gid=*|umask=*|fmask=*|dmask=*|case=*) options+=",$part" ;;
  esac
done
[[ $source =~ ^[A-Za-z]:\\?$ ]] || fail "$drive shows a folder, not a whole drive. $restart"

echo "Reconnecting $source on $drive"
[ "$(id -u)" = 0 ] || echo 'This needs your Linux password.'
new=$(root mktemp -d /tmp/repair-drive.XXXXXX) || fail 'Nothing was changed.'
discard() { root umount -l "$new" 2> /dev/null; root rmdir "$new" 2> /dev/null; }
if ! root mount -t drvfs "${source%\\}" "$new" -o "${options#,}" || ! works "$new"; then
  discard
  fail "Windows did not give a new connection, so nothing was changed. $restart"
fi
root umount -l "$drive" && root mount --bind "$new" "$drive"
discard
works "$drive" || fail "The new connection could not be put on $drive. Do not start Claude Code before restarting WSL. $restart"
echo "$drive is working again. Programs that were inside it need to cd there again."
