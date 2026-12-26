#!/bin/sh
set -eu
mkdir -p public/icons
for size in 16 32 48 128; do
 convert artwork/Skiply.png -filter Lanczos -resize "${size}x${size}" -depth 8 PNG32:public/icons/icon${size}.png
done
