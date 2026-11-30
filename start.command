#!/usr/bin/env bash
# ApplyPilot launcher for macOS and Linux: double-click in Finder, or run ./start.command [--status|--stop|--foreground|--rebuild]
# Makes sure Node.js 24+ is available (installs it for this user if not), then hands over to scripts/launch.js.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MIN_MAJOR=24
LOCAL_NODE="$HOME/.local/node"

node_major() { "$1" -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0; }

find_node() {
  local c
  for c in "${APPLYPILOT_NODE:-}" "$(command -v node 2>/dev/null || true)" "$LOCAL_NODE/bin/node" \
           /opt/homebrew/bin/node /usr/local/bin/node "$HOME"/.nvm/versions/node/v*/bin/node; do
    if [ -n "$c" ] && [ -x "$c" ] && [ "$(node_major "$c")" -ge "$MIN_MAJOR" ]; then echo "$c"; return 0; fi
  done
  return 1
}

install_node() {
  local os arch base file tmp
  case "$(uname -s)" in
    Darwin) os=darwin ;;
    Linux) os=linux ;;
    *) echo "Unsupported system: $(uname -s)"; exit 1 ;;
  esac
  arch="$(uname -m)"
  # Apple silicon reports x86_64 inside Rosetta; install the native build anyway.
  if [ "$os" = darwin ] && [ "$(sysctl -n hw.optional.arm64 2>/dev/null || echo 0)" = 1 ]; then arch=arm64; fi
  case "$arch" in
    arm64|aarch64) arch=arm64 ;;
    x86_64|amd64) arch=x64 ;;
    *) echo "Unsupported processor: $arch"; exit 1 ;;
  esac

  echo "Node.js $MIN_MAJOR+ was not found. Installing it for this user in $LOCAL_NODE (one time, no admin password)..."
  base="https://nodejs.org/dist/latest-v${MIN_MAJOR}.x"
  tmp="$(mktemp -d)"
  curl -fsSL "$base/SHASUMS256.txt" -o "$tmp/SHASUMS256.txt"
  file="$(grep -oE "node-v[0-9.]+-$os-$arch\.tar\.gz" "$tmp/SHASUMS256.txt" | head -1)"
  if [ -z "$file" ]; then echo "No Node.js build for $os-$arch."; rm -rf "$tmp"; exit 1; fi
  curl -fSL --progress-bar "$base/$file" -o "$tmp/$file"
  if command -v shasum >/dev/null; then sum="shasum -a 256 -c -"; else sum="sha256sum -c -"; fi
  if ! (cd "$tmp" && grep " $file\$" SHASUMS256.txt | $sum >/dev/null); then
    echo "The Node.js download failed its checksum and was not installed."; rm -rf "$tmp"; exit 1
  fi
  mkdir -p "$tmp/node" && tar -xzf "$tmp/$file" -C "$tmp/node" --strip-components=1
  mkdir -p "$(dirname "$LOCAL_NODE")"
  rm -rf "$LOCAL_NODE.old"
  if [ -d "$LOCAL_NODE" ]; then mv "$LOCAL_NODE" "$LOCAL_NODE.old"; fi
  mv "$tmp/node" "$LOCAL_NODE"
  rm -rf "$LOCAL_NODE.old" "$tmp"
}

NODE="$(find_node || true)"
if [ -z "$NODE" ]; then
  install_node
  NODE="$LOCAL_NODE/bin/node"
fi
export PATH="$(dirname "$NODE"):$PATH"
exec "$NODE" "$ROOT/scripts/launch.js" "$@"
