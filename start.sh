#!/usr/bin/env bash
# Doppelkopf-Server starten (persistente Instanz mit PID-File)
cd "$(dirname "$0")"
if [ -f /tmp/doko.pid ] && kill -0 "$(cat /tmp/doko.pid)" 2>/dev/null; then
  echo "Läuft bereits (PID $(cat /tmp/doko.pid))"
  exit 0
fi
nohup npx tsx packages/server/src/index.ts > /tmp/doko-server.log 2>&1 < /dev/null &
echo $! > /tmp/doko.pid
sleep 4
cat /tmp/doko-server.log
