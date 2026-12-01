#!/bin/sh
# Installs the Writer Studio runner as a launchd service: it starts at login, comes back after a crash or a
# restart from Settings › AI Models, and logs to ~/Library/Logs/writer-studio-runner.log.
#
#   Install (the token comes from Railway and goes straight into the login Keychain, never on screen):
#     railway run -e production -s <writer service> sh -c 'exec env -i PATH="$PATH" HOME="$HOME" USER="$USER" LOCAL_RUNNER_TOKEN="$LOCAL_RUNNER_TOKEN" RUNNER_URL=https://rebuildwriterstudiotool-production.up.railway.app sh scripts/install-runner-service.sh install'
#   Remove:   sh scripts/install-runner-service.sh uninstall
set -e
LABEL=com.writerstudio.runner
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
DOMAIN="gui/$(id -u)"
REPO="$(cd "$(dirname "$0")/.." && pwd)"
LOG="$HOME/Library/Logs/writer-studio-runner.log"

case "$1" in
  uninstall)
    launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
    rm -f "$PLIST"
    security delete-generic-password -s writer-studio-runner -a "$USER" >/dev/null 2>&1 || true
    echo "Runner service removed."
    ;;
  install)
    [ "${#LOCAL_RUNNER_TOKEN}" -ge 32 ] || { echo "LOCAL_RUNNER_TOKEN (32+ characters) is missing: run this through railway run (see the top of this file)."; exit 1; }
    [ -n "$RUNNER_URL" ] || { echo "RUNNER_URL is missing."; exit 1; }
    command -v node >/dev/null || { echo "node is not on PATH."; exit 1; }
    # shortcut: the token passes through this command's arguments for a moment (visible to `ps` on this Mac); fine on a single-user Mac.
    security add-generic-password -U -s writer-studio-runner -a "$USER" -w "$LOCAL_RUNNER_TOKEN"
    mkdir -p "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
    # PATH is frozen at install time so launchd finds node, claude and codex; re-run install after moving them.
    cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>/bin/sh</string><string>$REPO/scripts/runner-service.sh</string></array>
  <key>EnvironmentVariables</key><dict>
    <key>PATH</key><string>$PATH</string>
    <key>RUNNER_URL</key><string>$RUNNER_URL</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>ProcessType</key><string>Interactive</string>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict></plist>
PLIST
    launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
    launchctl bootstrap "$DOMAIN" "$PLIST"
    echo "Runner service installed and started. Log: $LOG"
    ;;
  *) echo "Usage: sh scripts/install-runner-service.sh install|uninstall"; exit 1 ;;
esac
