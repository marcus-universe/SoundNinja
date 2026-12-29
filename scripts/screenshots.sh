#!/usr/bin/env bash
# Takes pictures of Sound Ninja for the website and the docs, on Linux and
# without touching a real screen or the settings of an installed app.
#
#   node scripts/demo-project.mjs /tmp/demo/Demo\ Board
#   npx tauri build --debug --no-bundle -- --features speech
#   scripts/screenshots.sh start /tmp/demo/Demo\ Board [locale] [app settings as JSON]
#   scripts/screenshots.sh click 118 94       # x y in CSS pixels
#   scripts/screenshots.sh type "cat"
#   scripts/screenshots.sh key Escape
#   scripts/screenshots.sh shot out.webp      # or .png
#   scripts/screenshots.sh film out.webm      # 6 s that loop, and out.webp, their first frame
#   scripts/screenshots.sh stop
#
# Needs Xvfb, xdotool, ImageMagick, ffmpeg and Node. The window is 1280x720 at twice
# the pixels. The app changes the project it opens: give it a copy.
set -euo pipefail

work=${SN_SHOTS_DIR:-/tmp/soundninja-screenshots}
app=$(cd "$(dirname "$0")/.." && pwd)/src-tauri/target/debug/soundninja
export DISPLAY=${SN_SHOTS_DISPLAY:-:78}
width=1280 height=720 scale=2

# Pointer to a place given in CSS pixels, with a stop beside it, so that the
# page sees it move.
point() {
  xdotool mousemove $(($1 * scale + 6)) $(($2 * scale + 6))
  sleep 0.1
  xdotool mousemove $(($1 * scale)) $(($2 * scale))
  sleep 0.2
}

case ${1:-} in
  start)
    project=$(realpath "$2")
    mkdir -p "$work"/{config,cache} "$work/data/com.soundninja.dev"
    Xvfb "$DISPLAY" -screen 0 $((width * scale))x$((height * scale))x24 >"$work/xvfb.log" 2>&1 &
    echo $! >"$work/xvfb.pid"
    node - "$work/data/com.soundninja.dev/app-config.db" "$project/project.sninja" "${3:-en}" "${4:-{\}}" <<'JS'
const { DatabaseSync } = require('node:sqlite')
const [file, lastProjectPath, locale, more] = process.argv.slice(2)
const db = new DatabaseSync(file)
db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)')
for (const [key, value] of Object.entries({ locale, lastProjectPath, checkUpdatesOnStart: '0', ...JSON.parse(more) })) {
  db.prepare('INSERT OR REPLACE INTO settings VALUES (?, ?)').run(key, value)
}
JS
    # A profile of its own, and software rendering: Xvfb has no graphics card.
    XDG_CONFIG_HOME=$work/config XDG_DATA_HOME=$work/data XDG_CACHE_HOME=$work/cache \
      GDK_BACKEND=x11 GDK_SCALE=$scale LIBGL_ALWAYS_SOFTWARE=1 WEBKIT_DISABLE_DMABUF_RENDERER=1 \
      setsid dbus-run-session -- "$app" >"$work/app.log" 2>&1 </dev/null &
    echo $! >"$work/app.pid"
    for _ in $(seq 50); do
      window=$(xdotool search --onlyvisible --name '^(Sound Ninja|.* – Sound Ninja)$' 2>/dev/null | tail -1 || true)
      [ -n "$window" ] && break
      sleep 0.4
    done
    xdotool windowmove "$window" 0 0 windowsize "$window" $((width * scale)) $((height * scale))
    sleep 6
    ;;
  move) point "$2" "$3" ;;
  click) point "$2" "$3"; xdotool click "${4:-1}"; sleep 0.8 ;;
  type) xdotool type --delay 60 "$2"; sleep 0.8 ;;
  key) shift; xdotool key "$@"; sleep 0.6 ;;
  shot)
    case $2 in
      *.webp) import -window root -quality 82 -define webp:method=6 "$2" ;;
      *) import -window root "$2" ;;
    esac
    ;;
  film)
    # The last 0.6 s fade into what came before the first frame, so the end
    # meets the start. FILM_CROP cuts a part out: width:height:x:y in pixels.
    raw=$work/film.mkv
    ffmpeg -v error -y -f x11grab -draw_mouse 0 -framerate 20 -video_size $((width * scale))x$((height * scale)) \
      -i "$DISPLAY" -t 6.6 -c:v libx264 -preset ultrafast -crf 8 -pix_fmt yuv444p "$raw" </dev/null
    ffmpeg -v error -y -i "$raw" -filter_complex "[0:v]${FILM_CROP:+crop=$FILM_CROP,}scale=${FILM_SIZE:-1600:900}:flags=lanczos,split[a][b];
      [a]trim=0.6:6.6,setpts=PTS-STARTPTS[main];[b]trim=0:0.6,setpts=PTS-STARTPTS[lead];
      [main][lead]xfade=transition=fade:duration=0.6:offset=5.4[v]" -map '[v]' -an -pix_fmt yuv420p \
      -c:v libvpx-vp9 -crf "${FILM_CRF:-36}" -b:v 0 -row-mt 1 -deadline good -cpu-used 1 -g 240 "$2" </dev/null
    ffmpeg -v error -y -i "$2" -frames:v 1 "$work/film.png" </dev/null
    convert "$work/film.png" -strip -quality 84 -define webp:method=6 "${2%.webm}.webp"
    rm -f "$raw" "$work/film.png"
    ;;
  stop)
    # The session `start` made: the app, its web view and its message bus.
    [ -f "$work/app.pid" ] && kill -- "-$(cat "$work/app.pid")" 2>/dev/null || true
    [ -f "$work/xvfb.pid" ] && kill "$(cat "$work/xvfb.pid")" 2>/dev/null || true
    rm -f "$work"/{app,xvfb}.pid
    ;;
  *) sed -n '2,17p' "$0"; exit 1 ;;
esac
