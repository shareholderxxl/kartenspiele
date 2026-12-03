#!/usr/bin/env bash
# Erstinstallation des Doppelkopf-Servers (auf dem VPS als root ausfuehren).
# Voraussetzungen: Ubuntu 24.04 LTS, oeffentliche IPv4, Port 22/SSH offen.
set -euo pipefail

echo '== Pakete aktualisieren =='
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get upgrade -y
apt-get install -y curl ca-certificates gnupg openssl rsync ufw unattended-upgrades debian-keyring debian-archive-keyring apt-transport-https

echo '== Node.js pruefen (>= 22 noetig) =='
node_ok() {
  command -v node >/dev/null || return 1
  [ "$(node -v | sed 's/^v\([0-9]*\).*/\1/')" -ge 22 ] 2>/dev/null
}
if node_ok; then
  echo "Node $(node -v) vorhanden"
else
  echo '== Node.js 22 ueber NodeSource =='
  if curl -fsSL https://deb.nodesource.com/setup_22.x -o /tmp/nodesource_setup.sh && bash /tmp/nodesource_setup.sh; then
    apt-get install -y nodejs || true
  fi
fi

if ! node_ok; then
  echo '== Fallback: Node.js 22 ueber nvm =='
  export NVM_DIR=/usr/local/nvm
  mkdir -p "$NVM_DIR"
  curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | NVM_DIR="$NVM_DIR" bash
  # shellcheck disable=SC1091
  . "$NVM_DIR/nvm.sh"
  nvm install 22
  NODE_BIN="$(nvm which 22)"
  ln -sf "$NODE_BIN" /usr/local/bin/node
  ln -sf "$(dirname "$NODE_BIN")/npm" /usr/local/bin/npm
fi

if ! node_ok; then
  echo 'FEHLER: Node.js 22 konnte nicht installiert werden.' >&2
  exit 1
fi
node -v && npm -v

echo '== Caddy (offizielles Repository) =='
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
  apt-get update -y
  apt-get install -y caddy
fi

echo '== coturn =='
apt-get install -y coturn
sed -i 's/^#TURNSERVER_ENABLED=1/TURNSERVER_ENABLED=1/' /etc/default/coturn || true

echo '== Dienstnutzer doko =='
id -u doko >/dev/null 2>&1 || useradd --system --create-home --shell /usr/sbin/nologin doko
mkdir -p /opt/kartenspiele /opt/kartenspiele/rules /opt/kartenspiele/data
chown -R doko:doko /opt/kartenspiele

echo '== Firewall =='
ufw allow 22/tcp comment 'SSH'
ufw allow 80/tcp comment "HTTP Lets Encrypt"
ufw allow 443/tcp comment 'HTTPS'
ufw allow 3478/tcp comment 'TURN'
ufw allow 3478/udp comment 'TURN'
ufw allow 49160:49200/udp comment 'TURN Relay'
ufw --force enable

echo '== Automatische Sicherheitsupdates =='
dpkg-reconfigure -f noninteractive unattended-upgrades || true

echo '== Fertig. Naechster Schritt: deploy/deploy.sh von Hermes aus. =='
