#!/usr/bin/env bash
# Run with ImageMagick 6 (including WebP support).
set -euo pipefail
cd "$(dirname "$0")/../.."
res=app/src/main/res
web=web/public
source_png=docs/brand/jaau-kya.png
cream='#FFF5DE'
mkdir -p "$web/icons"
convert "$source_png" -resize 442x442 -gravity center -background none -extent 512x512 -quality 94 -strip "$res/drawable-nodpi/ic_jaaukya_logo.webp"
cp "$res/drawable-nodpi/ic_jaaukya_logo.webp" "$web/trips/ic_jaaukya_logo.webp"

# Shift slightly up and right to keep the speech tail inside circular masks.
masked() {
  local side=$1 mark=$2 background=$3 path=$4
  local x=$(( (side - mark)/2 + mark*4/100 ))
  local y=$(( (side - mark)/2 - mark*3/100 ))
  convert -size "${side}x${side}" "xc:$background" \
    \( "$source_png" -resize "${mark}x${mark}" \) \
    -geometry "+$x+$y" -composite -strip -depth 8 "$path"
}

for spec in mdpi:48 hdpi:72 xhdpi:96 xxhdpi:144 xxxhdpi:192; do
  density=${spec%:*}
  size=${spec#*:}
  mkdir -p "$res/mipmap-$density"
  convert "$source_png" -resize "${size}x${size}" -strip "$res/mipmap-$density/ic_launcher.png"
  masked "$((size*9/4))" "$((size*9/8))" none "$res/mipmap-$density/ic_launcher_foreground.png"
done

convert "$source_png" -define icon:auto-resize=48,32,16 -strip web/src/app/favicon.ico
for size in 192 512; do
  convert "$source_png" -resize "${size}x${size}" -strip "$web/icons/icon-$size.png"
done
masked 180 148 "$cream" web/src/app/apple-icon.png
masked 512 350 "$cream" "$web/icons/maskable-512.png"
masked 512 420 "$cream" docs/brand/play-store.png
masked 1024 840 "$cream" docs/brand/app-store.png
