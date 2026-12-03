// E2E: Spielrunde anlegen -> spielen -> Server-Neustart -> wiederfinden -> fortsetzen -> loeschen.
// Startet einen eigenen Serverprozess (HTTP, Port 8199, temporaeres DATA_DIR).
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import WebSocket from 'ws';

const PORT = 8200 + (process.pid % 200); // eigener Port je Lauf (keine Kollision mit verwaisten Prozessen)
const DATA_DIR = '/tmp/doko-e2e-data';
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
    cwd: ROOT,
    stdio: 'ignore',
    detached: true,
    env: {
      ...process.env,
      PORT: String(PORT),
      HOST: '127.0.0.1',
      DATA_DIR,
      TLS_CERT: '/nonexistent.crt',
      TLS_KEY: '/nonexistent.key',
      AI_MOVE_DELAY_MS: '0',
      TRICK_HOLD_MS: '0',
    },
  });
}

async function waitReady() {
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(`${BASE}/api/lobby/x`);
      if (r.status === 404) return;
    } catch { /* noch nicht da */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Server nicht erreichbar');
}

async function stopServer(proc) {
  killTree(proc);
  await new Promise((r) => setTimeout(r, 500));
}

/** Spielt eine Partie automatisch (gesund, erste spielbare Karte) und liefert den Endzustand. */
function playGame(gameId, playerId, name, startGame = false) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?game=${gameId}`);
    let seatIdx = null;
    const timeout = setTimeout(() => { ws.close(); reject(new Error('Spiel-Timeout')); }, 60_000);
    ws.on('error', reject);
    ws.on('message', (data) => {
      const msg = JSON.parse(String(data));
      if (msg.type === 'joined') seatIdx = msg.seatIdx;
      if (msg.type === 'error') { clearTimeout(timeout); ws.close(); reject(new Error('Serverfehler: ' + msg.message)); }
      if (msg.type === 'gameState') {
        const st = msg.state;
        if (process.env.DEBUG_RESUME) console.log('  [gs]', st.phase, 'asked=', st.vorbehaltAsked, 'tauf=', st.taufAsked, 'active=', st.activePlayer, 'seat=', seatIdx, 'trick', st.tricksTaken ? st.tricksTaken.reduce((a, b) => a + b, 0) : '-');
        if (st.phase === 'vorbehaltsabfrage' && st.vorbehaltAsked === seatIdx) ws.send(JSON.stringify({ type: 'gameAction', action: { type: 'vorbehalt', choice: 'gesund' } }));
        else if (st.phase === 'taufen' && st.taufAsked === seatIdx) ws.send(JSON.stringify({ type: 'gameAction', action: { type: 'taufen', choice: { type: 'solo', solo: 'farbsolo', suit: 'karo' } } }));
        else if (st.phase === 'spielen' && st.activePlayer === seatIdx && st.playable.length > 0) ws.send(JSON.stringify({ type: 'gameAction', action: { type: 'playCard', cardId: st.playable[0] } }));
        else if (st.phase === 'beendet') { clearTimeout(timeout); ws.close(); resolve({ seatIdx, state: st }); }
      }
    });
    ws.on('open', () => {
      ws.send(JSON.stringify({ type: 'join', name, playerId }));
      if (startGame) setTimeout(() => ws.send(JSON.stringify({ type: 'startGame' })), 200);
    });
  });
}

async function main() {
  rmSync(DATA_DIR, { recursive: true, force: true });
  let server = startServer();
  currentServer = server;
  await waitReady();

  // 1) Neue Runde anlegen und ein Spiel spielen
  const created = await (await fetch(`${BASE}/api/lobby`, { method: 'POST' })).json();
  const gameId = created.gameId;
  const first = await playGame(gameId, 'p1', 'Anna', true);
  if (first.seatIdx !== 0) throw new Error('Sitz 0 erwartet, war ' + first.seatIdx);
  console.log('Spiel 1 beendet, Punkte:', first.state.result.scores.join('/'));

  // Runde abschliessen (speichert den Runden-Zustand)
  await new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?game=${gameId}`);
    const timeout = setTimeout(() => { ws.close(); reject(new Error('nextGame-Timeout')); }, 20_000);
    ws.on('message', (data) => {
      const msg = JSON.parse(String(data));
      if (msg.type === 'error') console.log('  [nextGame] error:', msg.message);
      if (msg.type === 'gameState' && msg.state.roundGameNo === 2) { clearTimeout(timeout); ws.close(); resolve(); }
    });
    ws.on('open', () => { ws.send(JSON.stringify({ type: 'join', name: 'Anna', playerId: 'p1' })); setTimeout(() => ws.send(JSON.stringify({ type: 'nextGame' })), 300); });
  });
  console.log('Runde gespeichert (Spiel 2 angesetzt).');

  // 2) Server-Neustart (Absturz simulieren)
  await stopServer(server);
  server = startServer();
  currentServer = server;
  await waitReady();
  console.log('Server neu gestartet.');

  // 3) Runde wiederfinden
  const list = await (await fetch(`${BASE}/api/sessions`)).json();
  if (list.sessions.length !== 1) throw new Error('Erwartet 1 gespeicherte Runde, war ' + list.sessions.length);
  const session = list.sessions[0];
  if (session.humanSeats.length !== 1 || session.humanSeats[0].name !== 'Anna') throw new Error('Menschliche Sitze falsch: ' + JSON.stringify(session.humanSeats));
  console.log('Runde wiedergefunden:', session.gameNo, 'Spiele,', session.scores.join('/'));

  // 4) Fortsetzen per Auto-Anspruch (gleiche playerId) und weiterspielen
  const second = await playGame(gameId, 'p1', 'Anna');
  console.log('Fortsetzung gespielt, Punkte Spiel 2:', second.state.result.scores.join('/'));
  const standings = second.state.standings;
  if (!standings || standings[0].games !== 2) throw new Error('Punktestand nach Fortsetzung unerwartet: ' + JSON.stringify(standings));
  if (second.state.roundGameNo !== 2) throw new Error('Fortsetzung setzte nicht bei Spiel 2 an: ' + second.state.roundGameNo);

  // 5) Loeschen
  await fetch(`${BASE}/api/sessions/${gameId}`, { method: 'DELETE' });
  const after = await (await fetch(`${BASE}/api/sessions`)).json();
  if (after.sessions.length !== 0) throw new Error('Runde wurde nicht geloescht');

  await stopServer(server);
  rmSync(DATA_DIR, { recursive: true, force: true });
  console.log('RESUME-E2E OK');
  process.exit(0);
}

main().catch(async (err) => {
  console.error('RESUME-E2E FEHLGESCHLAGEN:', err.message);
  try { if (currentServer) killTree(currentServer); } catch { /* egal */ }
  try { rmSync(DATA_DIR, { recursive: true, force: true }); } catch { /* egal */ }
  process.exit(1);
});
