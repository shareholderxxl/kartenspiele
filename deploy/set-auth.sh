#!/usr/bin/env bash
# Setzt/aktualisiert den Basic-Auth-Hash in /etc/kartenspiele.env.
# Der bcrypt-Hash wird per stdin uebergeben (kein Klartext in Argumenten).
set -euo pipefail
HASH="$(cat)"
[ -n "$HASH" ] || { echo 'Kein Hash uebergeben' >&2; exit 1; }
ENV_FILE=/etc/kartenspiele.env
# Altbestand migrieren
if [ ! -f "$ENV_FILE" ] && [ -f /etc/doppelkopf.env ]; then cp -a /etc/doppelkopf.env "$ENV_FILE"; fi
[ -f "$ENV_FILE" ] || cp /opt/kartenspiele/deploy/env.example "$ENV_FILE"
python3 - "$HASH" "$ENV_FILE" <<'PY'
import sys, pathlib
h, path = sys.argv[1], pathlib.Path(sys.argv[2])
lines = [l for l in path.read_text().splitlines() if not l.startswith('DOKO_AUTH_HASH=') and not l.startswith('DOKO_AUTH_USER=')]
lines += ['DOKO_AUTH_USER=doko', f'DOKO_AUTH_HASH={h}']
path.write_text('\n'.join(lines) + '\n')
PY
chmod 600 "$ENV_FILE"
echo 'Auth-Hash gesetzt.'
