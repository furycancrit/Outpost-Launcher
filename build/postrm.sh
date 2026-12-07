#!/bin/sh
if [ "$1" = "remove" ] || [ "$1" = "purge" ]; then
  rm -f /etc/apparmor.d/outpost-launcher /usr/bin/outpost-launcher
fi
exit 0
