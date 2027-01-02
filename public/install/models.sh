#!/bin/sh
# Downloads the AI models of Sound Ninja, the ones you pick. None is needed.
# The installers on the website ask this at the end. To run it by itself:
#   curl -fsSL https://soundninja.marcus-universe.com/install/models.sh | sh
#
# With arguments these are the command that starts Sound Ninja. The app
# downloads the models itself and checks every file against a checksum.
set -eu

# Everything runs from main, so a download cut off half way executes nothing.
main() {
  # Piped into sh, standard input is the script: questions go to the terminal.
  # shellcheck disable=SC2094 # a terminal, not a file
  if ! { : <"$TTY" >"$TTY"; } 2>/dev/null; then
    return 0
  fi

  if [ "$#" -eq 0 ]; then
    if command -v soundninja >/dev/null 2>&1; then
      set -- soundninja
    elif [ -x "$HOME/Applications/SoundNinja.AppImage" ]; then
      set -- "$HOME/Applications/SoundNinja.AppImage"
      if [ -e /etc/NIXOS ]; then
        set -- appimage-run "$@"
      fi
    else
      fail "Sound Ninja is not installed."
    fi
  fi
  command -v "$1" >/dev/null 2>&1 || return 0
  can_install_models "$@" || return 0

  locale=$(app_locale)
  models="${XDG_DATA_HOME:-$HOME/.local/share}/com.soundninja.dev/models"

  list=""
  count=0
  say ""
  say "Optional AI models"
  say "They run on this computer, nothing is sent anywhere. You can add or"
  say "remove them later in the settings of Sound Ninja."
  offer bs-roformer "Separate vocals and music, best quality: BS-RoFormer" 166 \
    "https://huggingface.co/xycld/BS-RoFormer-ONNX" \
    "bs_roformer/bs_roformer_ep317_sdr12.9755_quantized_uint8.onnx"
  offer demucs "Separate vocals and music, much faster: Demucs v4, non-commercial use only" 169 \
    "https://huggingface.co/HRSadeghi/demucs-onnx" "demucs/htdemucs_ft_3.onnx"
  if can_hear; then
    # Recommended is what the app recommends: what heard the names of sounds
    # best in this language, and fast.
    case "$locale" in
      en) small=142 tiny=45 best=small spoken=English ;;
      de) small=122 tiny=32 best=small spoken=German ;;
      es) small=122 tiny=32 best=tiny spoken=Spanish ;;
      ja) small=122 tiny=32 best=tiny spoken=Japanese ;;
      zh-Hans) small=0 tiny=32 best=tiny spoken=Chinese ;;
      *) small=0 tiny=0 best=whisper spoken=French ;;
    esac
    moonshine="https://huggingface.co/moonshine-ai/moonshine-voice-assets"
    [ "$small" = 0 ] || offer moonshine-small "Search by voice in $spoken$(recommended small): Moonshine Small" "$small" "$moonshine"
    [ "$tiny" = 0 ] || offer moonshine-tiny "Search by voice in $spoken$(recommended tiny): Moonshine Tiny, the fastest" "$tiny" "$moonshine"
    offer whisper-base "Search by voice in $spoken and most other languages$(recommended whisper): Whisper Base" 60 \
      "https://huggingface.co/ggerganov/whisper.cpp" "whisper/ggml-base-q5_1.bin"
  fi

  say ""
  ids=""
  while :; do
    printf 'Which ones? Numbers with spaces between, "all", or Enter for none: ' >"$TTY"
    read -r answer <"$TTY" || answer=""
    pick "$answer" && break
    say "Please type numbers from 1 to $count."
  done
  if [ -z "$ids" ]; then
    say "No models. You find them in the settings when you want one."
    return 0
  fi
  download "$@"
}

say() {
  printf '%s\n' "$1" >"$TTY"
}

# The language of the app, which a speech model has to know.
app_locale() {
  case "${LC_ALL:-${LC_MESSAGES:-${LANG:-en}}}" in
    de*) echo de ;;
    es*) echo es ;;
    fr*) echo fr ;;
    ja*) echo ja ;;
    zh*) echo zh-Hans ;;
    *) echo en ;;
  esac
}

# Versions before 0.9.0 would open their window instead of downloading.
can_install_models() {
  case "$(uname -m)" in
    x86_64 | aarch64 | arm64) ;;
    *) return 1 ;;
  esac
  for program in "$@"; do :; done
  program=$(command -v "$program") || return 1
  # The name of the option is in the program itself, but an AppImage is packed.
  if grep -q -e '--install-models' "$program" 2>/dev/null; then
    return 0
  fi
  case "$program" in
    *.AppImage) ;;
    *) return 1 ;;
  esac
  # Where "latest" leads to ends in the version, like …/tag/v0.9.0.
  version=$(curl -fsSI -o /dev/null -w '%{redirect_url}' "$RELEASES/latest") || return 1
  version=${version##*/v}
  major=${version%%.*}
  rest=${version#*.}
  minor=${rest%%.*}
  case "$major$minor" in
    '' | *[!0-9]*) return 1 ;;
  esac
  [ "$major" -gt 0 ] || [ "$minor" -ge 9 ]
}

# The speech engine needs a processor with AVX2, as most since 2013 have it.
can_hear() {
  [ "$(uname -m)" != x86_64 ] || grep -q -w avx2 /proc/cpuinfo 2>/dev/null
}

recommended() {
  [ "$1" != "$best" ] || printf ', recommended'
}

# offer <id> <what it is for> <size in MB> <page> [file, when it is easy to tell]
offer() {
  count=$((count + 1))
  list="$list $1"
  there=""
  if [ -n "${5:-}" ] && [ -e "$models/$5" ]; then
    there=", already there"
  fi
  say ""
  say "  $count) $2 ($3 MB$there)"
  say "     $4"
}

# Turns an answer into the ids of the models. Fails when it makes no sense.
pick() {
  ids=""
  case "$1" in
    all | ALL | All) set -- "$(seq -s ' ' "$count")" ;;
  esac
  for number in $(printf '%s' "$1" | tr ',' ' ' | tr -cd '0-9 a-zA-Z'); do
    case "$number" in
      *[!0-9]* | ????*) return 1 ;;
    esac
    [ "$number" -ge 1 ] && [ "$number" -le "$count" ] || return 1
    # shellcheck disable=SC2086 # one word for each id
    id=$(printf '%s\n' $list | sed -n "${number}p")
    case ",$ids," in
      *",$id,"*) ;;
      *) ids="${ids:+$ids,}$id" ;;
    esac
  done
}

download() {
  work=$(mktemp -d)
  status="$work/status"
  trap 'rm -rf "$work"' EXIT
  # Ctrl+C: the app puts away the half file and ends.
  trap 'touch "$status.cancel"' INT
  mkdir -p "$models"

  "$@" --install-models "$models" "$locale" "$status" "$ids" </dev/null >"$work/log" 2>&1 &
  app=$!
  while kill -0 "$app" 2>/dev/null; do
    progress
    sleep 1 || :
  done
  result=0
  wait "$app" || result=$?
  progress
  say ""

  if [ "$result" = 0 ]; then
    say "All models are ready."
  elif grep -q cancelled "$status" 2>/dev/null; then
    say "Stopped. You can download the models in the settings of Sound Ninja."
  else
    cat "$work/log" >&2
    say "Not every model could be downloaded. Try again in the settings of Sound Ninja."
  fi
  trap - INT
}

# One line that is written over and over: "moonshine-small 42%  whisper-base 0%"
progress() {
  [ -s "$status" ] || return 0
  line=""
  number=0
  for state in $(tr -d '\r' <"$status"); do
    number=$((number + 1))
    case "$state" in
      *[!0-9]*) ;;
      *) state="$state%" ;;
    esac
    line="$line  $(printf '%s' "$ids" | cut -d, -f"$number") $state"
  done
  printf '\r\033[K%s' "$line" >"$TTY"
}

fail() {
  echo "Error: $1" >&2
  exit 1
}

RELEASES="https://github.com/marcus-universe/SoundNinja/releases"
TTY=/dev/tty

main "$@"
