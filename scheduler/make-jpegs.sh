#!/bin/bash
# Converts every post's slide PNGs to the JPEGs Instagram needs (run on the Mac after generating posts).
cd "$(dirname "$0")/.." || exit 1
n=0
for p in post-*/slide-*.png; do
  j="${p%.png}.jpg"
  if [ ! -f "$j" ] || [ "$p" -nt "$j" ]; then sips -s format jpeg -s formatOptions 90 "$p" --out "$j" >/dev/null && n=$((n+1)); fi
done
echo "converted $n slides"
