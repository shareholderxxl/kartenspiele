// E2E-Test Schafkopf: Lobby erstellen, beitreten, vollständige Spiele gegen KIs
// über das WebSocket-Protokoll (Spielverhandlung, Stiche, Wertung).
import WebSocket from 'ws';

const PORT = process.env.PORT ?? 8123;
const AUTH = process.env.DOKO_AUTH;
const AUTH_HEADER = AUTH ? { Authorization: 'Basic ' + Buffer.from(AUTH).toString('base64') } : {};
const LEVEL = process.env.AI_LEVEL ?? 'fortgeschritten';
const GAMES = Number(process.env.GAMES ?? 3);

async function detectBase() {
  if (process.env.DOKO_URL) return process.env.DOKO_URL.replace(/\/$/, '');
  for (const base of [`https://localhost:${PORT}`, `http://localhost:${PORT}`]) {
    try {
      const r = await fetch(`${base}/api/lobby/x`, { headers: AUTH_HEADER });
      if (r.status === 404) return base;
    } catch { /* naechstes Schema */ }
  }
  throw new Error('Server auf Port ' + PORT + ' nicht erreichbar');
}

async function main() {
  const BASE = await detectBase();
  const WS_URL = BASE.replace('http', 'ws');
  const res = await fetch(`${BASE}/api/lobby`, {
    method: 'POST',
    headers: { ...AUTH_HEADER, 'Content-Type': 'application/json' },
    body: JSON.stringify({ game: 'schafkopf' }),
  });
  const { gameId, gameType } = await res.json();
  if (gameType !== 'schafkopf') throw new Error(`Lobby ist kein Schafkopf: ${gameType}`);
  console.log('Schafkopf-Lobby:', gameId);

  const ws = new WebSocket(`${WS_URL}/ws?game=${gameId}`, { rejectUnauthorized: false, headers: AUTH_HEADER });
  let seatIdx = null;
  let lastState = null;
  const seen = { ansagen: 0, cards: 0, kontra: 0, finished: 0, errors: 0 };
  const spiele = [];
  let lastDone = -1;

  let doneResolve = null;
  const done = new Promise((resolve, reject) => {
    doneResolve = resolve;
    setTimeout(() => reject(new Error('Timeout: ' + JSON.stringify({ seen, last: summarize(lastState) }))), 300_000);
  });

  ws.on('error', (e) => { console.error('WS-FEHLER:', e.message); process.exit(1); });

  ws.on('message', (data) => {
    const msg = JSON.parse(String(data));
    if (msg.type === 'error') {
      seen.errors++;
      console.log('SERVER-ERROR:', msg.message);
      // Abgelehnte Ansage: mit „weiter" antworten, damit das Spiel weiterläuft
      if (lastState && lastState.phase === 'ansagen' && lastState.activePlayer === seatIdx) {
        ws.send(JSON.stringify({ type: 'gameAction', action: { type: 'ansage', angebot: null } }));
      }
    }
    if (msg.type === 'joined') {
      seatIdx = msg.seatIdx;
      ws.send(JSON.stringify({ type: 'setAiLevel', level: LEVEL }));
    }
    if (msg.type !== 'gameState') return;
    const st = msg.state;
    lastState = st;
    const amZug = st.activePlayer === seatIdx;

    if (st.phase === 'ansagen' && amZug) {
      seen.ansagen++;
      // Gelegentlich ein Wenz (braucht keine Farbe/Sau), meist weiter
      const angebot = Math.random() < 0.3 ? { kind: 'wenz', tout: false } : null;
      ws.send(JSON.stringify({ type: 'gameAction', action: { type: 'ansage', angebot } }));
    } else if (st.phase === 'spielen') {
      if (st.tricks.length === 0 && st.currentTrick.length === 0 && !st.kontra && st.declarer !== seatIdx && st.partner !== seatIdx && Math.random() < 0.3) {
        seen.kontra++;
        ws.send(JSON.stringify({ type: 'gameAction', action: { type: 'kontra' } }));
      }
      if (amZug && st.playable.length > 0) {
        seen.cards++;
        const id = st.playable[Math.floor(Math.random() * st.playable.length)];
        ws.send(JSON.stringify({ type: 'gameAction', action: { type: 'playCard', cardId: id } }));
      }
    } else if (st.phase === 'beendet') {
      if (st.roundGameNo === lastDone) return;
      lastDone = st.roundGameNo;
      const eyes = st.eyes.reduce((a, b) => a + b, 0);
      const sum = st.result.scores.reduce((a, b) => a + b, 0);
      const ok = (st.result.sie || st.result.ramsch) ? true : (st.tricks.length === 8 && eyes === 120);
      if (sum !== 0 || !ok) {
        console.error('INVARIANZ VERLETZT:', JSON.stringify({ eyes, sum, tricks: st.tricks.length, result: st.result.details }));
        process.exit(1);
      }
      spiele.push({
        gameNo: st.roundGameNo,
        kind: st.result.angebot.kind + (st.result.angebot.suit ? `-${st.result.angebot.suit}` : '') + (st.result.angebot.tout ? ' tout' : ''),
        declarer: st.players[st.result.declarer]?.name,
        gewonnen: st.result.gewonnen,
        schneider: st.result.schneider,
        schwarz: st.result.schwarz,
        laufende: st.result.laufende,
        kontra: st.result.kontra,
        scores: st.result.scores,
      });
      seen.finished++;
      if (seen.finished >= GAMES) doneResolve({ seen, spiele, state: st });
      else ws.send(JSON.stringify({ type: 'nextGame' }));
    }
  });

  ws.on('open', () => {
    ws.send(JSON.stringify({ type: 'join', name: 'Schafkopf-Tester', playerId: 'e2e-schafkopf' }));
    setTimeout(() => ws.send(JSON.stringify({ type: 'startGame' })), 300);
  });

  const result = await done;
  console.log('E2E SCHAFKOPF OK:', JSON.stringify(result.seen));
  for (const s of result.spiele) console.log('  ', JSON.stringify(s));
  ws.close();
  process.exit(0);
}

function summarize(s) {
  if (!s) return null;
  return { phase: s.phase, active: s.activePlayer, ansagen: s.ansagen?.length, declarer: s.declarer };
}

main().catch((e) => { console.error('E2E SCHAFKOPF FEHLGESCHLAGEN:', e.message); process.exit(1); });
