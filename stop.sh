#!/usr/bin/env bash
if [ -f /tmp/doko.pid ]; then
  kill "$(cat /tmp/doko.pid)" 2>/dev/null && echo "Gestoppt (PID $(cat /tmp/doko.pid))"
  rm -f /tmp/doko.pid
fi
pkill -f 'packages/server/src/index' 2>/dev/null && echo "Serverprozesse beendet" || true
sleep 1
