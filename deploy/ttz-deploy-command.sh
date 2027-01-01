#!/bin/sh
set -eu
exec /usr/bin/sudo -n /usr/local/sbin/ttz-release "${SSH_ORIGINAL_COMMAND:-}"
