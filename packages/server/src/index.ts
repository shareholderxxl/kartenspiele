import express from 'express';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { existsSync, readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { WebSocketServer, type WebSocket } from 'ws';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { nanoid } from 'nanoid';
import { fileURLToPath } from 'node:url';
import type { ClientMessage, ServerMessage } from '@spiel/shared';
import { LobbyManager } from './lobby.js';
import { createDoppelkopfPlugin } from '@spiel/doppelkopf';
import { createSkatPlugin } from '@spiel/skat';
import { createMauMauPlugin } from '@spiel/maumau';
import { createSchafkopfPlugin } from '@spiel/schafkopf';
import { createRommePlugin } from '@spiel/romme';

const PORT = Number(process.env.PORT ?? 8123);
/** Hinter einem Reverse-Proxy auf 127.0.0.1 binden (HOST=127.0.0.1). */
const HOST = process.env.HOST ?? '0.0.0.0';
/** Beim Serverstart standardmäßig zu erstellender Spieltyp für neue Lobbys. */
const DEFAULT_GAME = process.env.DEFAULT_GAME ?? 'doppelkopf';

const app = express();
app.use(express.json());

/**
 * Static-Hosting je Site: STATIC_SITES="hostname=/pfad/zum/dist;hostname2=/pfad2".
 * Ein Eintrag ohne Hostname dient als Fallback (LAN-Betrieb).
 * Fallback: apps/client-doppelkopf/dist des Repos.
 */
const here = path.dirname(fileURLToPath(import.meta.url));
function resolveStaticSites(): Array<{ host: string | null; root: string }> {
  const raw = process.env.STATIC_SITES;
  const out: Array<{ host: string | null; root: string }> = [];
  if (raw) {
    for (const part of raw.split(';').map((p) => p.trim()).filter(Boolean)) {
      const eq = part.indexOf('=');
      if (eq < 0) continue;
      out.push({ host: part.slice(0, eq).trim() || null, root: part.slice(eq + 1).trim() });
    }
  }
  if (out.length === 0) {
    out.push({ host: null, root: path.join(here, '../../../apps/client-doppelkopf/dist') });
  }
  return out;
}
/** Spiele unter Pfad-Präfix (ein Host, kein zweiter Hostname/DNS-Eintrag noetig). */
const pathSites: Array<{ prefix: string; root: string }> = [
  { prefix: '/doppelkopf', root: path.join(here, '../../../apps/client-doppelkopf/dist') },
  { prefix: '/skat', root: path.join(here, '../../../apps/client-skat/dist') },
  { prefix: '/maumau', root: path.join(here, '../../../apps/client-maumau/dist') },
  { prefix: '/schafkopf', root: path.join(here, '../../../apps/client-schafkopf/dist') },
  { prefix: '/romme', root: path.join(here, '../../../apps/client-romme/dist') },
];
const chooserHtml = path.join(here, '../public/chooser.html');

const staticSites = resolveStaticSites();
const defaultSite = staticSites.find((s) => s.host === null) ?? staticSites[0]!;

function siteRootFor(req: express.Request): string {
  const host = (req.headers.host ?? '').split(':')[0] ?? '';
  const match = staticSites.find((s) => s.host === host);
  return (match ?? defaultSite).root;
}

// Startseite: Wahl zwischen den Spielen
app.get('/', (_req, res) => {
  res.sendFile(chooserHtml, (err) => {
    if (err && !res.headersSent) res.status(404).type('text').send('Wahlseite fehlt.');
  });
});

// Alt-Links /game/<id> gehoeren zum Doppelkopf (praefixierter Client)
app.get('/game/:id', (req, res) => {
  res.redirect(302, `/doppelkopf/game/${encodeURIComponent(req.params.id)}`);
});

// Pfad-Präfixe (z. B. /skat): Mount schneidet das Präfix von req.url ab –
// niemals req selbst mutieren (req.path ist getter-only).
for (const pathSite of pathSites) {
  app.use(pathSite.prefix, (req, res, next) => {
    express.static(pathSite.root)(req, res, () => {
      if (req.method === 'GET') {
        res.sendFile(path.join(pathSite.root, 'index.html'), (err) => {
          if (err && !res.headersSent) res.status(404).type('text').send('Client-Build fehlt (npm run build).');
        });
        return;
      }
      next();
    });
  });
}

app.use((req, res, next) => {
  const root = siteRootFor(req);
  express.static(root)(req, res, () => {
    if (req.method === 'GET' && (/^\/game\/.*/.test(req.path) || req.path === '/')) {
      // Fehler-Callback ist Pflicht: ohne ihn wirft Express 5 bei fehlender
      // index.html einen unbehandelten Fehler und beendet den Prozess.
      res.sendFile(path.join(root, 'index.html'), (err) => {
        if (err && !res.headersSent) res.status(404).type('text').send('Client-Build fehlt (npm run build).');
      });
      return;
    }
    next();
  });
});

const manager = new LobbyManager(undefined, [
  createDoppelkopfPlugin({
    budgetMs: Number(process.env.EXPERT_SIM_BUDGET_MS ?? 400),
    samples: Number(process.env.EXPERT_SIM_SAMPLES ?? 200),
    behaviorWeight: Number(process.env.EXPERT_SAMPLING_BEHAVIOR_WEIGHT ?? 0),
    policyNoise: Number(process.env.EXPERT_POLICY_NOISE ?? 0),
    marginWeight: Number(process.env.EXPERT_MARGIN_WEIGHT ?? 0.05),
  }),
  createSkatPlugin(),
  createMauMauPlugin(),
  createSchafkopfPlugin(),
  createRommePlugin(),
]);
const loadedSessions = manager.loadSessions();

app.post('/api/lobby', (req, res) => {
  const gameType = String(req.body?.game ?? DEFAULT_GAME);
  try {
    const lobby = manager.createLobby(gameType);
    res.json({ gameId: lobby.id, gameType });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.use('/regeln-pdf', express.static(process.env.RULES_DIR ?? '/home/hermes/Documents/Kartenspiel'));

/**
 * WebRTC-ICE-Konfiguration fuer den Sprachchat. Ohne TURN liefert die App nur
 * Host-Kandidaten (LAN-Betrieb). Fuer Internet-Spiel coturn konfigurieren.
 */
app.get('/api/rtc-config', (req, res) => {
  res.json({ iceServers: buildIceServers() });
});

app.get('/api/sessions', (req, res) => {
  const gameType = typeof req.query.game === 'string' && req.query.game ? req.query.game : undefined;
  res.json({ sessions: manager.listSessions(gameType) });
});

app.delete('/api/sessions/:id', (req, res) => {
  const id = req.params.id!;
  const existed = manager.get(id) !== undefined;
  manager.deleteSession(id);
  res.json({ ok: true, existed });
});

app.get('/api/lobby/:id', (req, res) => {
  const lobby = manager.get(req.params.id!);
  if (!lobby) {
    res.status(404).json({ error: 'Lobby nicht gefunden' });
    return;
  }
  res.json(lobby.serialize());
});

// HTTPS aktivieren, wenn ein Zertifikat vorhanden ist (noetig fuer den Sprachchat/WebRTC im LAN)
const certDir = path.join(here, '../../../certs');
const certFile = process.env.TLS_CERT ?? path.join(certDir, 'server.crt');
const keyFile = process.env.TLS_KEY ?? path.join(certDir, 'server.key');
const useTls = existsSync(certFile) && existsSync(keyFile);
const server = useTls
  ? createHttpsServer({ cert: readFileSync(certFile), key: readFileSync(keyFile) }, app)
  : createHttpServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

interface WsContext {
  ws: WebSocket;
  lobbyId: string | null;
  seatIdx: number | null;
  playerId: string | null;
  name: string;
}

wss.on('connection', (ws: WebSocket, req) => {
  const url = new URL(req.url ?? '', 'http://localhost');
  const lobbyId = url.searchParams.get('game');
  const ctx: WsContext = { ws, lobbyId, seatIdx: null, playerId: null, name: '' };

  ws.on('message', (data) => {
    let msg: ClientMessage;
    try {
      msg = JSON.parse(String(data)) as ClientMessage;
    } catch {
      return;
    }
    try {
      handleClientMessage(ctx, msg);
    } catch (err) {
      send(ws, { type: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  });

  ws.on('close', () => {
    if (ctx.lobbyId && ctx.playerId) {
      const lobby = manager.get(ctx.lobbyId);
      lobby?.disconnectSeat(ctx.playerId);
    }
  });

});

function send(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

function seatSender(ctx: WsContext): (msg: ServerMessage) => void {
  return (msg) => send(ctx.ws, msg);
}

function handleClientMessage(ctx: WsContext, msg: ClientMessage): void {
  const lobby = ctx.lobbyId ? manager.get(ctx.lobbyId) : undefined;

  if (msg.type === 'join') {
    if (!lobby) {
      send(ctx.ws, { type: 'error', message: 'Lobby nicht gefunden.' });
      return;
    }
    const playerId = (msg as unknown as { playerId?: string }).playerId ?? nanoid(10);
    ctx.playerId = playerId;
    ctx.name = msg.name ?? '';
    const seat = lobby.join(playerId, msg.name, seatSender(ctx));
    ctx.seatIdx = seat;
    send(ctx.ws, { type: 'joined', playerId, seatIdx: seat });
    // Erst nach "joined" Auto-Anspruch/Fortsetzen, damit der Client seine Sitznummer kennt.
    lobby.afterJoin(playerId);
    lobby.maybeStartAfterClaims();
    if (seat !== null && lobby.game) {
      send(ctx.ws, { type: 'gameState', state: lobby.serializeFor(seat) });
    }
    lobby.broadcastLobby();
    lobby.pump();
    return;
  }

  if (msg.type === 'claimSeat') {
    if (!lobby || !ctx.playerId) return;
    const seat = lobby.claimSeat(ctx.playerId, ctx.name, msg.seat, seatSender(ctx));
    if (seat === null) {
      send(ctx.ws, { type: 'error', message: 'Dieser Platz kann nicht beansprucht werden.' });
      return;
    }
    ctx.seatIdx = seat;
    send(ctx.ws, { type: 'joined', playerId: ctx.playerId, seatIdx: seat });
    lobby.maybeStartAfterClaims();
    lobby.broadcastLobby();
    if (lobby.game) send(ctx.ws, { type: 'gameState', state: lobby.serializeFor(seat) });
    return;
  }

  if (msg.type === 'setName') {
    if (!lobby || !ctx.playerId) return;
    lobby.setName(ctx.playerId, msg.name);
    return;
  }

  if (msg.type === 'rtc') {
    if (!lobby || ctx.seatIdx === null) return;
    lobby.manager.relayRtc(lobby, ctx.seatIdx, msg.to, msg.payload);
    return;
  }

  if (ctx.seatIdx === null || !lobby) {
    send(ctx.ws, { type: 'error', message: 'Erst der Lobby beitreten (join).' });
    return;
  }

  lobby.handle(ctx.seatIdx, msg);
}

function buildIceServers(): unknown[] {
  const turnHost = process.env.TURN_HOST;
  if (!turnHost) return [];
  const turnPort = process.env.TURN_PORT ?? '3478';
  const secret = process.env.TURN_SECRET;
  const user = process.env.TURN_USER;
  const pass = process.env.TURN_PASS;
  let username = user;
  let credential = pass;
  if (secret) {
    // Zeitlich begrenzte Zugangsdaten (coturn use-auth-secret)
    const expiry = Math.floor(Date.now() / 1000) + 12 * 3600;
    username = `${expiry}:doko`;
    credential = createHmac('sha1', secret).update(username).digest('base64');
  }
  if (!username || !credential) return [];
  const urls = [`stun:${turnHost}:${turnPort}`, `turn:${turnHost}:${turnPort}?transport=udp`, `turn:${turnHost}:${turnPort}?transport=tcp`];
  return [{ urls, username, credential }];
}

server.listen(PORT, HOST, () => {
  const scheme = useTls ? 'https' : 'http';
  console.log(`Kartenspiel-Server läuft auf Port ${PORT} (${useTls ? 'HTTPS' : 'HTTP'})`);
  console.log(`  Spiele: ${[...manager.plugins.keys()].join(', ')} | Static-Sites: ${staticSites.map((s) => `${s.host ?? '(default)'}=${s.root}`).join(', ')}`);
  console.log(`  Gespeicherte Spielrunden geladen: ${loadedSessions} (DATA_DIR=${process.env.DATA_DIR ?? './data'})`);
  if (!useTls) console.log('  Hinweis: Sprachchat (Mikrofon) erfordert HTTPS – ./make-cert.sh erzeugen und neu starten.');
  const nets = networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] ?? []) {
      if (net.family === 'IPv4' && !net.internal) {
        console.log(`  LAN: ${scheme}://${net.address}:${PORT}`);
      }
    }
  }
});
