#!/bin/bash
# Measures how fast the terminal you run this in can take output.
#   bash bench.sh [megabytes]     (default 60)
MB=${1:-60}
if [ ! -t 1 ]; then echo "Run this directly in a terminal, not piped or redirected." >&2; exit 1; fi
F=$(mktemp)
trap 'rm -f "$F"' EXIT
python3 - "$MB" > "$F" <<'EOF'
import itertools, sys
limit, n = int(sys.argv[1]) * 1024 * 1024, 0
for i in itertools.count():
    line = (f"\x1b[2m2026-12-02 00:{i%60:02d}:{i%60:02d}\x1b[0m \x1b[{31+i%6}m{'INFO WARN DEBUG'.split()[i%3]:5}\x1b[0m "
            f"worker-{i%97:02d} processed item {i:08d} in {i%1000:3d}ms path=/var/data/segment/{i%5000:04d}.bin status=ok\n")
    sys.stdout.write(line)
    n += len(line)
    if n >= limit:
        break
EOF
S=$(date +%s.%N); cat "$F"; E=$(date +%s.%N)
awk -v s="$S" -v e="$E" -v mb="$MB" 'BEGIN { printf "\n%d MB of colored log lines in %.2f s = %.1f MB/s\n", mb, e - s, mb / (e - s) }'
