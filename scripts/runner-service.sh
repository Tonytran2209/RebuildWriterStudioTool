#!/bin/sh
# Started by launchd (~/Library/LaunchAgents/com.writerstudio.runner.plist, see scripts/install-runner-service.sh).
# Reads the runner token from the login Keychain, keeps the Mac from idle-sleeping while the runner lives, and runs it.
# Exiting is safe: launchd starts it again (crash, or a restart from Settings › AI Models).
set -e
cd "$(dirname "$0")/.."
LOCAL_RUNNER_TOKEN="$(security find-generic-password -s writer-studio-runner -a "$USER" -w)"
export LOCAL_RUNNER_TOKEN RUNNER_SUPERVISED=1
caffeinate -i -w $$ &
exec node scripts/local-runner.mjs
