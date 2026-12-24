---
title: "iOS icon生成脚本"
domain: tools
domain_title: "工具与效率"
section: xcode
section_title: "Xcode 与抓包"
order: 4
reading_minutes: 1
---
创建`shell`脚本 `ios-icon-generator.sh`, 粘贴一下内容，即可生成icon

```
#!/bin/bash
#
# Copyright (C) 2014 Wenva <lvyexuwenfa100@126.com>
#
# Permission is hereby granted, free of charge, to any person obtaining a copy
# of this software and associated documentation files (the "Software"), to deal
# in the Software without restriction, including without limitation the rights
# to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
# copies of the Software, and to permit persons to whom the Software is furnished
# to do so, subject to the following conditions:
#
# The above copyright notice and this permission notice shall be included in all
# copies or substantial portions of the Software.
#
# THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
# IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
# FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
# AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
# LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
# OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
# THE SOFTWARE.

set -e

SRC_FILE="AppIcon.png"
DST_PATH=$(dirname $0)
DST_PATH=${DST_PATH/\./$(pwd)/AppIcon}

VERSION=1.0.0

info() {
     local green="\033[1;32m"
     local normal="\033[0m"
     echo -e "[${green}INFO${normal}] $1"
}

error() {
     local red="\033[1;31m"
     local normal="\033[0m"
     echo -e "[${red}ERROR${normal}] $1"
}

usage() {
cat << EOF
VERSION: $VERSION
USAGE:
    $0 srcfile dstpath

DESCRIPTION:
    This script aim to generate ios app icons easier and simply.

    srcfile - The source png image. Preferably above 1024x1024
    dstpath - The destination path where the icons generate to.

    This script is depend on ImageMagick. So you must install ImageMagick first
    You can use 'sudo brew install ImageMagick' to install it

AUTHOR:
    Pawpaw<lvyexuwenfa100@126.com>

LICENSE:
    This script follow MIT license.

EXAMPLE:
    $0 1024.png ~/123
EOF
}

# Check ImageMagick
command -v convert >/dev/null 2>&1 || { error >&2 "The ImageMagick is not installed. Please use brew to install it first."; exit -1; }

# Check param
# if [ $# != 1 ];then
#     usage
#     exit -1
# fi

# Check dst path whether exist.
if [ ! -d "$DST_PATH" ];then
    mkdir -p "$DST_PATH"
fi

# Generate, refer to:https://developer.apple.com/library/ios/qa/qa1686/_index.html

#info 'Generate iTunesArtwork.png ...'
#convert "$SRC_FILE" -resize 512x512 "$DST_PATH/iTunesArtwork.png"
#info 'Generate iTunesArtwork@2x.png ...'
#convert "$SRC_FILE" -resize 1024x1024 "$DST_PATH/iTunesArtwork@2x.png"

info 'Generate AppIcon-1024.png ...'
convert "$SRC_FILE" -resize 1024x1024 "$DST_PATH/AppIcon-1024.png"

info 'Generate AppIcon-20@2x.png ...'
convert "$SRC_FILE" -resize 40x40 "$DST_PATH/AppIcon-20@2x.png"
info 'Generate AppIcon-20@3x.png ...'
convert "$SRC_FILE" -resize 60x60 "$DST_PATH/AppIcon-20@3x.png"

info 'Generate AppIcon-60@2x.png ...'
convert "$SRC_FILE" -resize 120x120 "$DST_PATH/AppIcon-60@2x.png"
info 'Generate AppIcon-60@3x.png ...'
convert "$SRC_FILE" -resize 180x180 "$DST_PATH/AppIcon-60@3x.png"

info 'Generate AppIcon-76.png ...'
convert "$SRC_FILE" -resize 76x76 "$DST_PATH/AppIcon-76.png"
info 'Generate AppIcon-76@2x.png ...'
convert "$SRC_FILE" -resize 152x152 "$DST_PATH/AppIcon-76@2x.png"

info 'Generate AppIcon-ipad-20.png ...'
convert "$SRC_FILE" -resize 20x20 "$DST_PATH/AppIcon-ipad-20.png"
info 'Generate AppIcon-ipad-20@2x.png ...'
convert "$SRC_FILE" -resize 40x40 "$DST_PATH/AppIcon-ipad-20@2x.png"

info 'Generate AppIcon-iPadPro@2x.png ...'
convert "$SRC_FILE" -resize 167x167 "$DST_PATH/AppIcon-iPadPro@2x.png"

info 'Generate AppIcon-Small-IPad.png ...'
convert "$SRC_FILE" -resize 29x29 "$DST_PATH/AppIcon-Small-IPad.png"
info 'Generate AppIcon-Small-IPad@2x.png ...'
convert "$SRC_FILE" -resize 58x58 "$DST_PATH/AppIcon-Small-IPad@2x.png"

info 'Generate AppIcon-Small@2x.png ...'
convert "$SRC_FILE" -resize 58x58 "$DST_PATH/AppIcon-Small@2x.png"
info 'Generate AppIcon-Small@3x.png ...'
convert "$SRC_FILE" -resize 87x87 "$DST_PATH/AppIcon-Small@3x.png"

info 'Generate AppIcon-Spotlight-40-IPad.png ...'
convert "$SRC_FILE" -resize 40x40 "$DST_PATH/AppIcon-Spotlight-40-IPad.png"
info 'Generate AppIcon-Spotlight-40-IPad@2x.png ...'
convert "$SRC_FILE" -resize 80x80 "$DST_PATH/AppIcon-Spotlight-40-IPad@2x.png"

info 'Generate AppIcon-Spotlight-40@2x.png ...'
convert "$SRC_FILE" -resize 80x80 "$DST_PATH/AppIcon-Spotlight-40@2x.png"
info 'Generate AppIcon-Spotlight-40@3x.png ...'
convert "$SRC_FILE" -resize 120x120 "$DST_PATH/AppIcon-Spotlight-40@3x.png"

info 'Generate about_logo.png ...'
convert "$SRC_FILE" -resize 60x80 "$DST_PATH/about_logo.png"
info 'Generate about_logo@2x.png ...'
convert "$SRC_FILE" -resize 120x120 "$DST_PATH/about_logo@2x.png"
info 'Generate about_logo@3x.png ...'
convert "$SRC_FILE" -resize 180x180 "$DST_PATH/about_logo@3x.png"


info 'Generate Done.'

```
