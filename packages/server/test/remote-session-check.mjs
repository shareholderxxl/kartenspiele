// Prueft die Runden-Persistenz gegen eine entfernte Instanz (z. B. Netcup).
//   DOKO_URL=https://host DOKO_AUTH=user:pass node remote-session-check.mjs create
//   ... (Dienst neu starten) ...
//   DOKO_URL=https://host DOKO_AUTH=user:pass node remote-session-check.mjs verify <sessionId>
import WebSocket from 'ws';

const BASE = (process.env.DOKO_URL ?? '').replace(/\/$/, '');
if (!BASE) throw new Error('DOKO_URL fehlt');
const AUTH = process.env.DOKO_AUTH;
const HEADERS = AUTH ? { Authorization: 'Basic ' + Buffer.from(AUTH).toString('base64') } : {};
const WS_HEADERS = AUTH ? { Authorization: HEADERS.Authorization } : {};
const MODE = process.argv[2];

function connect(gameId, playerId, name, onState, startFirst = false) {
  const ws = new WebSocket(`${BASE.replace('https', 'wss').replace('http', 'ws')}/ws?game=${gameId}`, { headers: WS_HEADERS });
  let seatIdx = null;
  ws.on('message', (data) => {
    const msg = JSON.parse(String(data));
    if (msg.type === 'joined') seatIdx = msg.seatIdx;
    if (msg.type === 'error') console.log('  Serverfehler:', msg.message);
    if (msg.type === 'gameState') onState(msg.state, ws, () => seatIdx);
  });
  ws.on('open', () => {
    ws.send(JSON.stringify({ type: 'join', name, playerId }));
    if (startFirst) setTimeout(() => ws.send(JSON.stringify({ type: 'startGame' })), 300);
  });
  return ws;
}

function playOneGame(gameId, playerId, name, startFirst = false) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Timeout im Spiel')), 240_000);
    const ws = connect(gameId, playerId, name,  (st, socket, seatOf) => {
      const seat = seatOf();
      if (process.env.REMOTE_DEBUG) console.log('  [gs]', st.phase, 'asked=', st.vorbehaltAsked, 'active=', st.activePlayer, 'seat=', seat, 'tricks=', st.tricksTaken ? st.tricksTaken.reduce((a, b) => a + b, 0) : '-');
      if (st.phase === 'vorbehaltsabfrage' && st.vorbehaltAsked === seat) socket.send(JSON.stringify({ type: 'vorbehalt', choice: 'gesund' }));
      else if (st.phase === 'taufen' && st.taufAsked === seat) socket.send(JSON.stringify({ type: 'taufen', choice: { type: 'solo', solo: 'farbsolo', suit: 'karo' } }));
      else if (st.phase === 'spielen' && st.activePlayer === seat && st.playable.length > 0) socket.send(JSON.stringify({ type: 'playCard', cardId: st.playable[0] }));
      else if (st.phase === 'beendet') {
        // Runde abschliessen -> speichert den Runden-Zustand
        socket.send(JSON.stringify({ type: 'nextGame' }));
        clearTimeout(timeout);
        setTimeout(() => { socket.close(); resolve(st); }, 800);
      }
    }, startFirst);
    ws.on('error', reject);
  });
}

async function listSessions() {
  const res = await fetch(`${BASE}/api/sessions`, { headers: HEADERS });
  if (!res.ok) throw new Error('GET /api/sessions -> ' + res.status);
  return (await res.json()).sessions;
}

async function main() {
  if (MODE === 'create') {
    const { gameId } = await (await fetch(`${BASE}/api/lobby`, { method: 'POST', headers: HEADERS })).json();
    console.log('Lobby angelegt:', gameId);
    const st = await playOneGame(gameId, 'remote-check-1', 'Prüfer', true);
    console.log('Spiel beendet, Punkte:', st.result.scores.join('/'));
    const sessions = await listSessions();
    if (!sessions.some((s) => s.id === gameId)) throw new Error('Runde nicht in der Liste');
    console.log('SESSION_ID=' + gameId);
    console.log('CREATE OK – jetzt Dienst neu starten und "verify" aufrufen.');
    process.exit(0);
  }

  if (MODE === 'verify') {
    const id = process.argv[3];
    if (!id) throw new Error('Session-ID fehlt');
    const sessions = await listSessions();
    const found = sessions.find((s) => s.id === id);
    if (!found) throw new Error('Runde nach Neustart nicht gefunden');
    console.log('Nach Neustart gefunden:', id, '· Spiel', found.gameNo, '· Menschen:', found.humanSeats.map((h) => h.name).join(', '));

    // Fortsetzen (Auto-Anspruch) und pruefen, dass eine neue Partie startet
    const started = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Fortsetzung startete nicht')), 30_000);
      connect(id, 'remote-check-1', 'Prüfer', (st, socket) => {
        if (st.phase === 'vorbehaltsabfrage' || st.phase === 'spielen' || st.phase === 'taufen') {
          clearTimeout(timeout);
          socket.close();
          resolve(st);
        }
      });
    });
    console.log('Fortsetzung gestartet (Phase ' + started.phase + ', Spiel ' + started.roundGameNo + ').');

    await fetch(`${BASE}/api/sessions/${id}`, { method: 'DELETE', headers: HEADERS });
    const after = await listSessions();
    if (after.some((s) => s.id === id)) throw new Error('Loeschen fehlgeschlagen');
    console.log('VERIFY OK (geprueft: Liste, Fortsetzen, Loeschen)');
    process.exit(0);
  }

  throw new Error('Modus fehlt: create | verify <id>');
}

main().catch((err) => {
  console.error('FEHLGESCHLAGEN:', err.message);
  process.exit(1);
});
