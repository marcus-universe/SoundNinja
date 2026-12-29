#!/usr/bin/env bash
# Cross-compile sysroot for armv7-unknown-linux-gnueabihf.
# PipeWire/libspa 0.10 bindgen needs Ubuntu 24.04 (noble) headers; jammy is too old.
set -euo pipefail

sudo dpkg --add-architecture armhf
codename="$(lsb_release -cs)"

packages=(
  gcc-arm-linux-gnueabihf
  g++-arm-linux-gnueabihf
  pkg-config
  clang
  libclang-dev
  file
  libwebkit2gtk-4.1-dev:armhf
  libayatana-appindicator3-dev:armhf
  librsvg2-dev:armhf
  libasound2-dev:armhf
  libpipewire-0.3-dev:armhf
  libpulse-dev:armhf
  libgtk-3-dev:armhf
  libglib2.0-dev:armhf
  libsoup-3.0-dev:armhf
  libjavascriptcoregtk-4.1-dev:armhf
  libx11-dev:armhf
  libxext-dev:armhf
  libxrender-dev:armhf
  libgdk-pixbuf-2.0-dev:armhf
  x11proto-dev
  shared-mime-info
)

# A library installed for both architectures must have the same version on both.
# The amd64 and the ports archive do not get a new version at the same moment, so
# both sides always use the same suites. $1: suites with updates, $2: the security
# suite, or empty.
write_sources() {
  # GitHub's mirror+file list includes http://azure.archive.ubuntu.com, which answers
  # with Ign and makes apt retry until the 6h job limit. https://archive.ubuntu.com
  # answered in the same run. Pin host arch to amd64; armhf comes from ports.
  sudo tee /etc/apt/sources.list.d/ubuntu.sources >/dev/null <<EOF
Types: deb
URIs: https://archive.ubuntu.com/ubuntu/
Suites: $1
Components: main universe restricted multiverse
Architectures: amd64
Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg
EOF
  if [[ -n "$2" ]]; then
    sudo tee -a /etc/apt/sources.list.d/ubuntu.sources >/dev/null <<EOF

Types: deb
URIs: https://security.ubuntu.com/ubuntu/
Suites: $2
Components: main universe restricted multiverse
Architectures: amd64
Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg
EOF
  fi
  sudo tee /etc/apt/sources.list.d/armhf-ports.sources >/dev/null <<EOF
Types: deb
URIs: http://ports.ubuntu.com/ubuntu-ports
Suites: $1${2:+ $2}
Components: main universe restricted multiverse
Architectures: armhf
Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg
EOF
}

if [[ -f /etc/apt/sources.list ]]; then
  sudo sed -i -E 's/^deb ([^[])/deb [arch=amd64] \1/' /etc/apt/sources.list
  sudo sed -i -E 's/^deb-src /# deb-src /' /etc/apt/sources.list
fi
sudo rm -f /etc/apt/sources.list.d/armhf-ports.list

apt_opts=(
  -o Acquire::Retries=3 -o Acquire::http::Timeout=30 -o Acquire::https::Timeout=30
  # A phased update can be on offer for one architecture only.
  -o APT::Get::Always-Include-Phased-Updates=true
)

install_sysroot() {
  sudo timeout 12m apt-get "${apt_opts[@]}" update || return 1
  # The runner image is older than the archive. apt does not reliably raise what is
  # installed for amd64 to the version armhf needs, so do that first.
  local shared
  mapfile -t shared < <(dpkg-query -W -f '${Multi-Arch} ${db:Status-Status} ${binary:Package}\n' | awk '$1 == "same" && $2 == "installed" { print $3 }')
  sudo timeout 15m apt-get "${apt_opts[@]}" install -y --only-upgrade "${shared[@]}" ||
    echo "::warning::Could not update the installed libraries; trying the install anyway"
  sudo timeout 20m apt-get "${apt_opts[@]}" install -y "${packages[@]}"
}

write_sources "${codename} ${codename}-updates" ""
if ! install_sysroot; then
  echo "::warning::armhf packages do not fit without the security suite; trying with it"
  write_sources "${codename} ${codename}-updates" "${codename}-security"
  if ! install_sysroot; then
    apt-cache policy libsqlite3-0 libsqlite3-0:armhf libglib2.0-dev libglib2.0-dev:armhf || true
    echo "::error::Could not install the armhf packages"
    exit 1
  fi
fi

{
  echo "CARGO_TARGET_ARMV7_UNKNOWN_LINUX_GNUEABIHF_LINKER=arm-linux-gnueabihf-gcc"
  echo "CC_armv7_unknown_linux_gnueabihf=arm-linux-gnueabihf-gcc"
  echo "CXX_armv7_unknown_linux_gnueabihf=arm-linux-gnueabihf-g++"
  echo "PKG_CONFIG_ALLOW_CROSS=1"
  echo "PKG_CONFIG_PATH=/usr/lib/arm-linux-gnueabihf/pkgconfig:/usr/share/pkgconfig"
  echo "BINDGEN_EXTRA_CLANG_ARGS=--target=arm-linux-gnueabihf -I/usr/include -I/usr/include/arm-linux-gnueabihf"
} >> "$GITHUB_ENV"
# PKG_CONFIG_LIBDIR replaces the default search path and hides /usr/share/pkgconfig
# (xproto.pc etc.). Leave it unset.

if ! PKG_CONFIG_PATH=/usr/lib/arm-linux-gnueabihf/pkgconfig:/usr/share/pkgconfig pkg-config --exists gdk-3.0; then
  echo "::error::gdk-3.0.pc still missing after armhf sysroot setup"
  ls -la /usr/lib/arm-linux-gnueabihf/pkgconfig/gdk*.pc /usr/share/pkgconfig/xproto.pc || true
  exit 1
fi

echo "armhf cross toolchain ready ($(pkg-config --modversion libpipewire-0.3 2>/dev/null || echo unknown pipewire))"
