#!/bin/sh
# Starts AgentDeck at login, and restarts it if it crashes. Usage: login-item.sh install|uninstall
set -eu
label=io.stackingturtles.agentdeck
plist="$HOME/Library/LaunchAgents/$label.plist"
log="$HOME/Library/Logs/agentdeck.log"
root=$(cd "$(dirname "$0")/.." && pwd -P)

remove() {
  launchctl bootout "gui/$(id -u)/$label" 2>/dev/null || true
  # Unloading finishes in the background, and loading again before that fails.
  while launchctl print "gui/$(id -u)/$label" >/dev/null 2>&1; do sleep 0.2; done
  rm -f "$plist"
}

case "${1:-}" in
  install)
    node=$(node -p process.execPath)
    [ -f "$root/dist/main.js" ] || { echo "run make build first" >&2; exit 1; }
    remove
    mkdir -p "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
    plutil -create xml1 "$plist"
    plutil -insert Label -string "$label" "$plist"
    plutil -insert ProgramArguments -array "$plist"
    plutil -insert ProgramArguments -string "$node" -append "$plist"
    plutil -insert ProgramArguments -string "$root/dist/main.js" -append "$plist"
    plutil -insert WorkingDirectory -string "$root" "$plist"
    plutil -insert RunAtLoad -bool true "$plist"
    plutil -insert KeepAlive -dictionary "$plist"
    plutil -insert KeepAlive.SuccessfulExit -bool false "$plist"
    plutil -insert ProcessType -string Interactive "$plist"
    plutil -insert StandardOutPath -string "$log" "$plist"
    plutil -insert StandardErrorPath -string "$log" "$plist"
    launchctl bootstrap "gui/$(id -u)" "$plist"
    echo "AgentDeck is running and starts at login. Log: $log"
    ;;
  uninstall)
    remove
    echo "AgentDeck is stopped and no longer starts at login."
    ;;
  *)
    echo "Usage: $0 install|uninstall" >&2
    exit 2
    ;;
esac
