#!/usr/bin/env bash
# Draws the pictures of the Windows installer from the logo, in the sizes
# Windows needs for 100 %, 150 % and 200 %. Run it again after changing the
# logo or the colours in src-tauri/installer/ui.nsh. Needs rsvg-convert and
# ImageMagick; the results are checked in.
set -euo pipefail
cd "$(dirname "$0")/.."
out=src-tauri/installer
font=src/assets/FONTS/Nunito-Black.ttf
rail='#1b2028'
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
for percent in 100 150 200; do
  px() { echo $(($1 * percent / 100)); }
  rsvg-convert -h "$(px 78)" src/assets/IMG/Logo_Icon.svg -o "$tmp/icon.png"
  # 216 x 176: the head, and the name below it.
  convert -size "$(px 216)x$(px 176)" "xc:$rail" \
    "$tmp/icon.png" -gravity north -geometry "+0+$(px 28)" -composite \
    -font "$font" -pointsize "$(px 25)" -fill '#eeeeee' -annotate "+0+$(px 112)" 'SOUND' \
    -fill '#29e0ff' -annotate "+0+$(px 136)" 'NINJA' \
    -type TrueColor -define bmp:format=bmp3 "BMP3:$out/rail-top-$percent.bmp"
  # 216 x 40: the wave of the brand at the foot. Drawn larger for smooth edges.
  w=$(px 864) h=$(px 160)
  convert -size "${w}x${h}" "xc:$rail" -fill '#29e0ff' \
    -draw "ellipse $((w / 2)),$((h * 3)) $((w * 7 / 10)),$((h * 28 / 10)) 0,360" \
    -resize 25% -type TrueColor -define bmp:format=bmp3 "BMP3:$out/rail-foot-$percent.bmp"
done
