#!/usr/bin/env bash
# Offerglide web app for macOS and Linux: double-click in Finder, or run ./start-web.command [--restart|--status|--stop|--rebuild|--no-browser]
# Starts the web app on this computer only and opens it in your browser (just opens the browser if it is already running).
exec "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/start.command" --web "$@"
