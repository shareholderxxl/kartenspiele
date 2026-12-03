#!/usr/bin/env bash
# Deployment von Hermes auf den VPS.
#   ./deploy/deploy.sh root@<IP> [oeffentlicher Hostname]
# Hostname-Vorgabe: <ip-mit-bindestrichen>.sslip.io  (spaeter einfach echte Domain uebergeben)
set -euo pipefail
TARGET="${1:?Verwendung: deploy/deploy.sh <user@host> [hostname]}"
HOSTNAME_ARG="${2:-}"
IP="${TARGET##*@}"
DOKO_HOST="${HOSTNAME_ARG:-$(echo "$IP" | tr '.' '-').sslip.io}"
SSH_KEY="${SSH_KEY:-$HOME/.ssh/doko_vps}"
SSH_OPTS=(-o BatchMode=yes -o StrictHostKeyChecking=accept-new -i "$SSH_KEY")
SSH=(ssh "${SSH_OPTS[@]}" "$TARGET")
SCP=(scp "${SSH_OPTS[@]}")
LOCAL_DIR="$(cd "$(dirname "$0")/.." && pwd)"
REMOTE_DIR=/opt/kartenspiele

echo "== Sync nach $TARGET:$REMOTE_DIR  (oeffentlicher Host: $DOKO_HOST) =="
if command -v rsync >/dev/null 2>&1; then
  rsync -az --delete \
    --exclude node_modules --exclude packages/client/dist --exclude certs --exclude data --exclude .git \
    "$LOCAL_DIR/" "$TARGET:$REMOTE_DIR/"
else
  echo '(rsync fehlt lokal - nutze tar-Stream)'
  tar -C "$LOCAL_DIR" -czf - \
    --exclude=node_modules --exclude=packages/client/dist --exclude=certs --exclude=data --exclude=.git . \
    | "${SSH[@]}" "mkdir -p $REMOTE_DIR && tar -C $REMOTE_DIR -xzf -"
fi

echo '== Abhaengigkeiten + Client-Build auf dem Server =='
"${SSH[@]}" "cd $REMOTE_DIR && npm ci --no-audit --no-fund && npm run build --workspaces --if-present"

echo '== Regeln-PDFs uebertragen =='
"${SSH[@]}" "mkdir -p $REMOTE_DIR/rules"
if command -v rsync >/dev/null 2>&1; then
  rsync -az "$LOCAL_DIR/../"*.pdf "$TARGET:$REMOTE_DIR/rules/"
else
  "${SCP[@]}" -q "$LOCAL_DIR/../"*.pdf "$TARGET:$REMOTE_DIR/rules/"
fi

echo '== Konfiguration rendern und Dienste aktualisieren =='
"${SSH[@]}" "DOKO_HOST='$DOKO_HOST' REMOTE_DIR='$REMOTE_DIR' bash -s" <<'REMOTE'
set -euo pipefail
cd "$REMOTE_DIR"

# Env-Datei: Altbestand der Vor-Plattform-Version einmalig uebernehmen, Pfade anpassen
if [ ! -f /etc/kartenspiele.env ]; then
  if [ -f /etc/doppelkopf.env ]; then
    cp -a /etc/doppelkopf.env /etc/kartenspiele.env
  else
    cp deploy/env.example /etc/kartenspiele.env
  fi
  sed -i 's|/opt/doppelkopf|/opt/kartenspiele|g' /etc/kartenspiele.env
fi
# Auth-Hash aus Altbestand nachziehen, falls die Env ohne Hash entstanden ist
if ! grep -q '^DOKO_AUTH_HASH=.\+' /etc/kartenspiele.env && [ -f /etc/doppelkopf.env ]; then
  OLD_HASH="$(grep '^DOKO_AUTH_HASH=' /etc/doppelkopf.env | cut -d= -f2)"
  if [ -n "$OLD_HASH" ]; then sed -i "s|^DOKO_AUTH_HASH=.*|DOKO_AUTH_HASH=$OLD_HASH|" /etc/kartenspiele.env; fi
fi
# TURN-Host setzen, falls noch leer
if ! grep -q '^TURN_HOST=.\+' /etc/kartenspiele.env; then sed -i "s|^TURN_HOST=.*|TURN_HOST=$DOKO_HOST|" /etc/kartenspiele.env; fi
# TURN-Secret erzeugen, falls noch leer
if ! grep -q '^TURN_SECRET=.\+' /etc/kartenspiele.env; then
  SECRET="$(openssl rand -hex 24)"
  sed -i "s|^TURN_SECRET=.*|TURN_SECRET=$SECRET|" /etc/kartenspiele.env
fi
chmod 600 /etc/kartenspiele.env

# Datenverzeichnis (gespeicherte Spielrunden): Altbestand /opt/doppelkopf/data migrieren
mkdir -p /opt/kartenspiele/data
if [ -d /opt/doppelkopf/data ] && [ -z "$(ls -A /opt/kartenspiele/data 2>/dev/null)" ]; then
  mv /opt/doppelkopf/data/* /opt/kartenspiele/data/ 2>/dev/null || true
fi
chown -R doko:doko /opt/kartenspiele/data

# systemd: kartenspiele.service ersetzt doppelkopf.service
cp deploy/kartenspiele.service /etc/systemd/system/kartenspiele.service
if systemctl list-unit-files doppelkopf.service >/dev/null 2>&1 && [ -f /etc/systemd/system/doppelkopf.service ]; then
  systemctl disable --now doppelkopf >/dev/null 2>&1 || true
  rm -f /etc/systemd/system/doppelkopf.service
fi
systemctl daemon-reload
systemctl enable kartenspiele >/dev/null 2>&1 || true

# Caddy (basic_auth nur, wenn ein Hash gesetzt ist)
# Sites liegen unter /etc/caddy/sites.d/*.caddy; das Haupt-Caddyfile importiert sie.
# Dadurch ueberschreibt dieses Skript keine anderen Sites (z. B. portabletranscribe).
AUTH_USER="$(grep '^DOKO_AUTH_USER=' /etc/kartenspiele.env | cut -d= -f2 || true)"
AUTH_HASH="$(grep '^DOKO_AUTH_HASH=' /etc/kartenspiele.env | cut -d= -f2 || true)"
mkdir -p /etc/caddy/sites.d
{
  echo '# automatisch erzeugt von deploy/deploy.sh'
  echo "$DOKO_HOST {"
  if [ -n "$AUTH_HASH" ]; then
    echo '	basic_auth {'
    printf '\t\t%s %s\n' "${AUTH_USER:-doko}" "$AUTH_HASH"
    echo '	}'
  fi
  echo '	encode zstd gzip'
  echo '	reverse_proxy 127.0.0.1:8123'
  echo '}'
} > /etc/caddy/sites.d/doppelkopf.caddy
if ! grep -q 'sites.d' /etc/caddy/Caddyfile 2>/dev/null; then
  if [ -s /etc/caddy/Caddyfile ]; then cp -a /etc/caddy/Caddyfile "/etc/caddy/Caddyfile.bak.$(date +%Y%m%d%H%M%S)"; fi
  printf '# Sammeldatei (Automatik). Sites liegen unter /etc/caddy/sites.d/*.caddy\nimport /etc/caddy/sites.d/*.caddy\n' > /etc/caddy/Caddyfile
fi
caddy validate --config /etc/caddy/Caddyfile >/dev/null
systemctl enable caddy >/dev/null 2>&1 || true
systemctl reload caddy 2>/dev/null || systemctl restart caddy

# coturn
TURN_SECRET="$(grep '^TURN_SECRET=' /etc/kartenspiele.env | cut -d= -f2)"
EXTERNAL_IP="$(hostname -I | awk '{print $1}')"
sed -e "s/{TURN_SECRET}/$TURN_SECRET/" -e "s/{EXTERNAL_IP}/$EXTERNAL_IP/" deploy/coturn.conf.template > /etc/turnserver.conf
systemctl enable coturn >/dev/null 2>&1 || true

systemctl restart coturn
systemctl restart kartenspiele
sleep 2
systemctl is-active kartenspiele caddy coturn
REMOTE

echo '== Smoke-Test =='
"${SSH[@]}" "
  CODE=\$(curl -s -o /dev/null -w '%{http_code}' https://$DOKO_HOST/)
  case \$CODE in
    200) echo 'HTTPS: 200 (offen)' ;;
    401) echo 'HTTPS: 401 (Zugangsschutz aktiv)' ;;
    *)   echo \"HTTPS: \$CODE\" ;;
  esac
  # Routen: Wahlseite, beide Clients, Legacy-Redirect
  CHOOSER=\$(curl -s https://$DOKO_HOST/ | grep -c 'Kartenspiele' || true)
  DOKO=\$(curl -s -o /dev/null -w '%{http_code}' https://$DOKO_HOST/doppelkopf/)
  SKAT=\$(curl -s -o /dev/null -w '%{http_code}' https://$DOKO_HOST/skat/)
  REDIR=\$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' https://$DOKO_HOST/game/legacy-test)
  echo \"Wahlseite: \$CHOOSER Treffer | /doppelkopf/: \$DOKO | /skat/: \$SKAT | /game/x: \$REDIR\"
  if [ \"\$CODE\" = 200 ]; then curl -s https://$DOKO_HOST/api/rtc-config | head -c 300; echo; else echo 'TURN-Test nur mit Zugangsdaten moeglich.'; fi
"
echo "Fertig. Wahlseite: https://$DOKO_HOST  |  Doppelkopf: https://$DOKO_HOST/doppelkopf/  |  Skat: https://$DOKO_HOST/skat/"
