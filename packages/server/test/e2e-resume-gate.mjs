// E2E: Zwei-Menschen-Gate – gespeicherte Runde laeuft erst weiter, wenn ALLE Menschen ihren Sitz beansprucht haben.
import { spawn } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import WebSocket from 'ws';

const PORT = 8400 + (process.pid % 200);
const DATA_DIR = '/tmp/doko-gate-data';
const BASE = `http://127.0.0.1:${PORT}`;
const ROOT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const TSX = `${ROOT}/node_modules/.bin/tsx`;
let currentServer = null;

function killTree(proc) {
  if (!proc) return;
  try { process.kill(-proc.pid, 'SIGKILL'); } catch { try { proc.kill('SIGKILL'); } catch { /* egal */ } }
}

function startServer() {
  return spawn(TSX, ['packages/server/src/index.ts'], {
    cwd: ROOT, stdio: 'ignore', detached: true,
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR, TLS_CERT: '/nope.crt', TLS_KEY: '/nope.key', AI_MOVE_DELAY_MS: '0', TRICK_HOLD_MS: '0' },
  });
}
async function waitReady() {
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${BASE}/api/lobby/x`)).status === 404) return; } catch { /* warten */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Server nicht erreichbar');
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Verbindet einen Spieler und sammelt Nachrichten; gibt Steuerfunktionen zurueck. */
function connect(gameId, playerId, name) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?game=${gameId}`);
  const state = { seatIdx: null, lobbies: [], phases: [], lastGame: null };
  ws.on('message', (data) => {
    const msg = JSON.parse(String(data));
    if (msg.type === 'joined') state.seatIdx = msg.seatIdx;
    if (msg.type === 'lobby') { state.lobbies.push(msg.lobby); console.log('  [lobby]', playerId, 'status=', msg.lobby.status, 'claimed=', msg.lobby.players.map((p) => p.isAi ? 'KI' : (p.claimed ? 'ok' : 'offen')).join(',')); }
    if (msg.type === 'gameState') { state.phases.push(msg.state.phase); state.lastGame = msg.state; }
  });
  const send = (m) => ws.send(JSON.stringify(m));
  const ready = new Promise((resolve) => ws.on('open', () => { send({ type: 'join', name, playerId }); setTimeout(resolve, 250); }));
  return { ws, state, send, ready };
}

async function main() {
  rmSync(DATA_DIR, { recursive: true, force: true });
  currentServer = startServer();
  await waitReady();

  // Runde mit ZWEI Menschen anlegen (Sitze 0 und 1), Spiel starten (wird gespeichert)
  const { gameId } = await (await fetch(`${BASE}/api/lobby`, { method: 'POST' })).json();
  const p1 = connect(gameId, 'p1', 'Anna');
  await p1.ready;
  const p2 = connect(gameId, 'p2', 'Bert');
  await p2.ready;
  p1.send({ type: 'startGame' });
  await sleep(600);
  const sessions = (await (await fetch(`${BASE}/api/sessions`)).json()).sessions;
  if (sessions.length !== 1 || sessions[0].humanSeats.length !== 2) throw new Error('Runde mit 2 Menschen nicht gespeichert: ' + JSON.stringify(sessions));
  const raw = JSON.parse(readFileSync(`${DATA_DIR}/${gameId}.json`, 'utf8'));
  console.log('  [datei] seats=', JSON.stringify(raw.seats));
  console.log('Runde mit 2 Menschen gespeichert.');
  p1.ws.close(); p2.ws.close();
  await sleep(300);

  // Neustart simulieren
  killTree(currentServer);
  await sleep(500);
  currentServer = startServer();
  await waitReady();
  console.log('Server neu gestartet.');

  // Nur EIN Mensch kommt zurueck -> Runde darf NICHT starten
  const only1 = connect(gameId, 'p1', 'Anna');
  await only1.ready;
  await sleep(1200);
  const status1 = only1.state.lobbies.at(-1)?.status;
  if (status1 !== 'resume') throw new Error('Status sollte resume sein, war ' + status1);
  if (only1.state.phases.includes('vorbehaltsabfrage') || only1.state.phases.includes('spielen')) {
    throw new Error('Runde lief los, obwohl ein Mensch fehlte!');
  }
  const openSeats = only1.state.lobbies.at(-1)?.players.filter((p) => !p.isAi && !p.claimed).length;
  if (openSeats !== 1) throw new Error('Erwartet 1 offener Menschensitz, war ' + openSeats);
  console.log('Gate haelt: Runde wartet auf den zweiten Menschen.');

  // Zweiter Mensch kommt -> Runde startet automatisch
  const p2back = connect(gameId, 'p2', 'Bert');
  await p2back.ready;
  await sleep(1500);
  if (!only1.state.phases.includes('vorbehaltsabfrage') && !only1.state.phases.includes('spielen')) {
    throw new Error('Runde startete nicht, nachdem alle Menschen da waren.');
  }
  console.log('Gate oeffnet: Runde startete mit allen Menschen.');

  await fetch(`${BASE}/api/sessions/${gameId}`, { method: 'DELETE' });
  only1.ws.close(); p2back.ws.close();
  killTree(currentServer);
  await sleep(400);
  rmSync(DATA_DIR, { recursive: true, force: true });
  console.log('GATE-E2E OK');
  process.exit(0);
}

main().catch(async (err) => {
  console.error('GATE-E2E FEHLGESCHLAGEN:', err.message);
  try { if (currentServer) killTree(currentServer); } catch { /* egal */ }
  try { rmSync(DATA_DIR, { recursive: true, force: true }); } catch { /* egal */ }
  process.exit(1);
});
