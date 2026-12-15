#!/usr/bin/env bash
# notes.md plus six one-second screen recordings (h264, 1080 square), made fresh so the repo holds no video.
set -eu
cp -R "$(dirname "$0")/files/." .
for i in 1 2 3 4 5 6; do
  ffmpeg -loglevel error -f lavfi -i "color=c=0x1d9bf0:s=1080x1080:d=1" -vf "drawbox=x=$((i*120)):y=$((i*120)):w=200:h=200:color=white:t=fill" -c:v libx264 -pix_fmt yuv420p -r 30 -movflags +faststart -y "$i.mp4"
done
