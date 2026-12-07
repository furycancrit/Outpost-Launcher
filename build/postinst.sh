#!/bin/sh
# Make the Chromium sandbox helper work (path contains a space, so quote it)
APPDIR="/opt/Outpost Launcher"
# Command-line launcher
ln -sf "$APPDIR/outpost-launcher" /usr/bin/outpost-launcher
if [ -f "$APPDIR/chrome-sandbox" ]; then
  chown root:root "$APPDIR/chrome-sandbox" || true
  chmod 4755 "$APPDIR/chrome-sandbox" || true
fi
# Ubuntu 24.04+: allow the app's user-namespace sandbox via AppArmor
if [ -d /etc/apparmor.d ] && command -v apparmor_parser >/dev/null 2>&1; then
  cat > /etc/apparmor.d/outpost-launcher <<'PROFILE'
abi <abi/4.0>,
include <tunables/global>

profile outpost-launcher "/opt/Outpost Launcher/outpost-launcher" flags=(unconfined) {
  userns,
  include if exists <local/outpost-launcher>
}
PROFILE
  apparmor_parser -r /etc/apparmor.d/outpost-launcher 2>/dev/null || true
fi
# Refresh the menu entry cache
command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database -q /usr/share/applications || true
exit 0
