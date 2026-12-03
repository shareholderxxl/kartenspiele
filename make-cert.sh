#!/usr/bin/env bash
# Erzeugt ein self-signed TLS-Zertifikat fuer den LAN-Betrieb (Sprachchat/WebRTC braucht HTTPS).
# Hinweis: Bei Aenderung der Server-IP das Skript erneut ausfuehren (SAN muss die IP enthalten).
set -e
cd "$(dirname "$0")"
IP=$(hostname -I | awk '{print $1}')
mkdir -p certs
openssl req -x509 -newkey rsa:2048 -nodes -days 825 \
  -keyout certs/server.key -out certs/server.crt \
  -subj "/CN=Doppelkopf LAN" \
  -addext "subjectAltName=DNS:localhost,IP:127.0.0.1,IP:${IP}" 2>/dev/null
chmod 600 certs/server.key
echo "Zertifikat erzeugt: certs/server.crt (fuer LAN-IP ${IP})"
echo "Geräte rufen die App künftig über https://${IP}:8123 auf und muessen die Browser-Warnung einmal bestaetigen."
