# Kartenspiele-Online

Online-Kartenspiele mit KI-Spielern, Einladung per Link, Text-Chat und Sprachchat (WebRTC):

- **Doppelkopf** – 4 Spieler, zwei Regelwerke wählbar: Turnierspielregeln des DDoV
  (Stand 21.02.2026) und die **Sottrumer Regeln** (40 Karten ohne Neuner, Karo 10
  als Spitze, Grand, Hochzeit über Fehlstiche, Tuck/Kontra/Re)
- **Skat** nach der Kern-Skatordnung (ISkO): Reizen, Farb-/Grand-/Nullspiele, Ramsch, Kontra/Re – 3 Spieler
- **Mau Mau** mit wählbaren Hausregeln (7/8/Bube, optional 9/Ass/Bube-auf-Bube/Mau-Pflicht) – 2–4 Spieler
- **Schafkopf** (bayerisches Blatt): Rufspiel, Wenz, Farbsolo, Tout, Sie, Ramsch – 4 Spieler
- **Rommé** (Meldespiel): zwei Blätter + Joker, Sequenzen/Drillinge, Erstmeldung ab 40 – 2–6 Spieler

## Spiele

### Doppelkopf (DDoV)
Die offiziellen PDFs liegen im Ordner `~/Documents/Kartenspiel/`:
- `Turnierspielregeln-DDoV-Stand-2026-02-21.pdf` (28 Seiten)
- `Turnierspielordnung-DDoV-Stand-2026-02-21.pdf` (38 Seiten)

Die Engine implementiert: Normalspiel, Hochzeit (angemeldet/stille, Klärungsstich),
Pflichtsolo/Lustsolo mit Vorführen (TSR 4.2.3), Farbsolo/Damensolo/Bubensolo/Fleischloser,
Re/Kontra und Absagen (keine 90/60/30, schwarz) mit Erwiderungsfenstern,
PLUS-MINUS-Wertung inkl. Sonderpunkten (GdK, Doppelkopf, Fuchs gefangen, Karlchen) und Soli ×3.

### Skat (Kern-Skatordnung)
Drei Spieler, 32 Karten, 10 Stiche. Implementiert: Reizen (ISkO 3.3, inkl. Vorhand-Übernahme
3.3.6 und Ramsch bei „alle passen"), Skataufnahme/Drücken oder Hand, Farbspiele (Grundwerte
9–12), Grand 24, Null 23/35/46/59, Ramsch (Vereinsregel −20/je +10), Trumpfzwang, Spitzen
(„mit/ohne" inkl. Fehlstücken), Schneider/Schwarz (+ angesagt), Ouvert, Überreizen
(nächstes Grundwert-Vielfaches, ISkO 5.4.1), Verlust ×2 (ISkO 5.3), Kontra/Re.
Die Regeln liegen im Client als Regel-Modal bereit.

## Architektur
Monorepo (npm Workspaces, TypeScript, Node 22):
- `packages/shared` – Karten, generische Typen, `GamePlugin`-Schnittstelle, WS-Protokoll
- `packages/ui-kit` – Kartenansicht, Chat, Regeln-Modal, Theme, Voice-Hooks (React)
- `packages/server` – Express + WebSocket: Multi-Game-Registry, Lobbys, Spielsteuerung,
  KI-Treiber, Disconnect-Handling, WebRTC-Signalisierung, Static-Hosting je Spiel
- `games/doppelkopf` – Doppelkopf-Engine + KI (`ai.ts`, `expert.ts` mit Monte-Carlo)
- `games/skat` – Skat-Engine + KI (`ai.ts`, `estimate.ts` mit Monte-Carlo, 3 Stufen)
- `games/maumau` – Mau-Mau-Engine + KI (Hausregel-Profil, 2–4 Spieler)
- `games/schafkopf` – Schafkopf-Engine + KI (bayerisches Blatt, Turniertarif)
- `games/romme` – Rommé-Engine + KI (Meldungen, Joker, 2–6 Spieler)
- `apps/client-<spiel>` – React/Vite-Clients, je unter `/<pfad>/` (Dev-Ports 5173–5177)

## Starten (LAN)
```bash
cd ~/Documents/Kartenspiel/kartenspiele
./start.sh          # Server auf Port 8123 (PID-File /tmp/doko.pid, Log /tmp/doko-server.log)
./stop.sh           # beenden
```
- Startseite (Wahl): `https://<server-ip>:8123/`
- Doppelkopf: `https://<server-ip>:8123/doppelkopf/`
- Skat: `https://<server-ip>:8123/skat/`
- Mau Mau: `https://<server-ip>:8123/maumau/`
- Schafkopf: `https://<server-ip>:8123/schafkopf/`
- Rommé: `https://<server-ip>:8123/romme/`

Öffentlich (VPS): `https://202-61-225-208.sslip.io/` (Wahlseite) mit `/doppelkopf/` und `/skat/`.
Alte Einladungslinks der Form `https://<host>/game/<id>` werden auf `/doppelkopf/game/<id>` umgeleitet.

„Neue Lobby erstellen" → Link teilen. Offene Plätze werden beim Start mit KI-Spielern gefüllt.
Abweichender Port: `PORT=xxxx ./start.sh`. Zugtempo/Overhead: `AI_MOVE_DELAY_MS`, `TRICK_HOLD_MS`.

### Doppelkopf: Sottrumer Regeln (alternativ wählbar)
40 Karten ohne Neuner (weiterhin 240 Augen), Karo 10 an der Spitze (Herz Zehn = reines
Fehl), Farbspiel-Spitze = Zehn der Trumpffarbe, **Grand** (Damen + Buben), kein
Fleischloser, kein Pflichtsolo (Sitzfolgen-Vorrang), Hochzeits-Klärung nur über
**Fehlstiche**, Ansagen **Tuck** (+1 für die Siegerpartei)/**Kontra** (×2)/**Re** (×4)
bis zur fünften Karte – keine Absagen. Sonderpunkte zählen auch in Solos komplett.
Details im Regel-Modal des Clients.

## KI-Spielstärke (Lobby-Auswahl)
**Doppelkopf**
- **Einfach:** Baseline-Heuristik (legales Spiel, Trumpf-/Augenbewertung).
- **Fortgeschritten:** Kartengedächtnis, Parteierkennung, Partnerunterstützung, mehrstufige Bewertung.
- **Experte:** Monte-Carlo-Determinisierung mit Void-/Partei-Constraints, simulierte
  Ansagen/Absagen und Vorbehalt-/Taufen-Entscheide. Budget: `EXPERT_SIM_BUDGET_MS`/`EXPERT_SIM_SAMPLES`.

**Doppelkopf/Sottrum**: dieselben Stufen; die KI beherrscht beide Regelwerke
(Grand-Auswahl, Tuck nur bei sehr starkem Blatt, Kontra/Re selten und abgewogen).

**Skat** (gleiche Stufen, andere Technik)
- **Einfach:** schnellste Gewinnkarte, sonst billiger Abwurf.
- **Fortgeschritten:** Parteisinn (Alleinspieler zieht Trümpfe/holt Augen, Gegner stehlen/schmieren),
  Void-Tracking, Reiz-/Ansage-Schätzung.
- **Experte:** Rollouts je Kandidatenkarte (Determinisierung, Void-Constraints), Reizen nach
  30 %-Perzentil der simulierten Spielwerte (Überreiz-Schutz), Ansage nach Erwartungswert.

## Entwicklung
```bash
npm install
npm run dev                                  # Server + Doppelkopf-Dev-Client
npm run test                                 # Vitest in allen Workspaces
npm run typecheck                            # tsc in allen Workspaces
npm run build                                # alle Clients bauen

# End-to-End (Server muss laufen; Self-signed => NODE_TLS_REJECT_UNAUTHORIZED=0)
npm run e2e:doko                             # komplettes Doppelkopf-Spiel gegen 3 KIs
npm run e2e:skat                             # 4 Skat-Spiele (Alleinspieler- und Gegnerpfad)
MAX_GEBOT=20 GAMES=3 npm run e2e:skat        # Varianten: Tester bleibt Gegner
npm run e2e:maumau                           # Mau Mau inkl. Hausregeln/effekten
npm run e2e:schafkopf                        # Schafkopf inkl. Spielverhandlung/Ramsch
npm run e2e:romme                            # Rommé inkl. Rummé-Wertung

# Benchmarks (deterministische Seeds)
npm run bench -- --games 20 --levels experte,experte,fortgeschritten,fortgeschritten
npm run bench:skat -- --games 30 --level experte
npm run bench:skat -- --games 30 --levels experte,fortgeschritten,fortgeschritten
```

## Deployment auf einen vServer (Ubuntu 24.04)

```bash
# 1) Basisinstallation auf dem Server (einmalig, als root)
scp deploy/bootstrap.sh root@<IP>:/root/ && ssh root@<IP> 'bash /root/bootstrap.sh'

# 2) Deployment von diesem Rechner (rsync + Build beider Clients + Dienste)
./deploy/deploy.sh root@<IP>                 # oeffentlicher Host: <ip>.sslip.io
./deploy/deploy.sh root@<IP> spiel.example.de  # spaeter echte Domain
```
Die Startseite `https://<host>/` zeigt die Spielauswahl („Kartenspiele"), die Spiele liegen unter
`/doppelkopf/`, `/skat/`, `/maumau/`, `/schafkopf/` und `/romme/` – Caddy braucht keine zusätzliche Site.

- **TLS**: Caddy holt automatisch ein Let's-Encrypt-Zertifikat (Interim ohne Domain: `sslip.io`-Hostname).
- **Zugangsschutz**: In `/etc/kartenspiele.env` `DOKO_AUTH_HASH` (bcrypt) setzen -> Caddy verlangt Basic-Auth. Hash ohne TTY erzeugen:
  `ssh <host> 'python3 -c "import bcrypt,sys;print(bcrypt.hashpw(sys.stdin.buffer.read().strip(), bcrypt.gensalt(rounds=12)).decode())"' < passwortdatei`
- **Sprachchat**: coturn (STUN/TURN) wird mitgerendert; `TURN_HOST`/`TURN_SECRET` stehen in `/etc/kartenspiele.env`, die App liefert sie über `/api/rtc-config`.
- **Betrieb**: `systemctl status kartenspiele caddy coturn`, Logs mit `journalctl -u kartenspiele`; Updates durch erneutes `./deploy/deploy.sh`.
- **Spielrunden**: Gestartete Runden werden zwischen den Spielen automatisch gespeichert (`DATA_DIR`, eine JSON-Datei je Runde) und sind auf der Startseite unter „Spielrunden" fortsetzbar oder löschbar. Beim Fortsetzen wählt jeder Mensch seinen Sitz; die Runde läuft erst weiter, wenn alle menschlichen Sitze besetzt sind. Backup = `DATA_DIR`-Ordner.

## Spätere Erweiterungen (vorbereitet)
- Regelvarianten: `RulesProfile` in `games/doppelkopf/src/types.ts` – ein Objekt steuert Pflichtsolo, Soli, Rundengröße.
- Weitere Spiele: neues Verzeichnis unter `games/` mit `GamePlugin` + `apps/client-<spiel>` registrieren
  (im `LobbyManager` eintragen, optional unter `/<pfad>` im Server ausliefern).
- Accounts/Statistiken: Lobby ist pro Spiel (Link) ausgelegt; Spielerverwaltung liegt in `Lobby.seats`.
