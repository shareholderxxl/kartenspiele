// E2E-Test Mau Mau: Lobby erstellen, beitreten, vollständige Spiele gegen KIs
// über das WebSocket-Protokoll (inkl. Effektkarten, Wunschfarbe, Tischgröße).
import WebSocket from 'ws';

const PORT = process.env.PORT ?? 8123;
const AUTH = process.env.DOKO_AUTH;
const AUTH_HEADER = AUTH ? { Authorization: 'Basic ' + Buffer.from(AUTH).toString('base64') } : {};
const LEVEL = process.env.AI_LEVEL ?? 'fortgeschritten';
const GAMES = Number(process.env.GAMES ?? 3);
const SEATS = Number(process.env.SEATS ?? 3);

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
    body: JSON.stringify({ game: 'maumau' }),
  });
  const { gameId, gameType } = await res.json();
  if (gameType !== 'maumau') throw new Error(`Lobby ist kein Mau Mau: ${gameType}`);
  console.log('Mau-Mau-Lobby:', gameId);

  const ws = new WebSocket(`${WS_URL}/ws?game=${gameId}`, { rejectUnauthorized: false, headers: AUTH_HEADER });
  let seatIdx = null;
  let lastState = null;
  const seen = { plays: 0, draws: 0, wishes: 0, effects: 0, finished: 0, errors: 0 };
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
    if (msg.type === 'error') { seen.errors++; console.log('SERVER-ERROR:', msg.message); }
    if (msg.type === 'joined') {
      seatIdx = msg.seatIdx;
      ws.send(JSON.stringify({ type: 'setAiLevel', level: LEVEL }));
      if (SEATS !== 4) ws.send(JSON.stringify({ type: 'setSeats', seats: SEATS }));
      ws.send(JSON.stringify({ type: 'setGameConfig', config: { neunRichtung: true, assNochmal: true, bubeAufBube: true, mauPflicht: true, startKarten: 5 } }));
    }
    if (msg.type !== 'gameState') return;
    const st = msg.state;
    lastState = st;
    const amZug = st.activePlayer === seatIdx;

    if (st.phase === 'spielen' && amZug) {
      const hand = st.myHand;
      // Zuerst eine spielbare Karte (inkl. Mau-Flags), sonst ziehen/passen
      if (st.nachZiehen) {
        const drawn = st.nachZiehen;
        const id = `${drawn.suit}-${drawn.rank}-${drawn.copy}`;
        if (Math.random() < 0.7) {
          seen.plays++;
          ws.send(JSON.stringify({ type: 'gameAction', action: { type: 'play', cardId: id, ...(hand.length === 2 ? { mau: true } : {}), ...(hand.length === 1 ? { mauMau: true } : {}) } }));
        } else {
          ws.send(JSON.stringify({ type: 'gameAction', action: { type: 'pass' } }));
        }
        return;
      }
      if (st.playable.length > 0 && (st.pendingDraw === 0 || Math.random() < 0.8)) {
        const id = st.playable[Math.floor(Math.random() * st.playable.length)];
        const card = hand.find((c) => `${c.suit}-${c.rank}-${c.copy}` === id);
        const wish = card && card.rank === 'bube' ? ['karo', 'herz', 'pik', 'kreuz'][Math.floor(Math.random() * 4)] : undefined;
        if (wish) seen.wishes++;
        if (card && ['sieben', 'acht', 'neun', 'ass', 'bube'].includes(card.rank)) seen.effects++;
        seen.plays++;
        ws.send(JSON.stringify({
          type: 'gameAction',
          action: {
            type: 'play', cardId: id, ...(wish ? { wish } : {}),
            ...(hand.length === 2 ? { mau: true } : {}), ...(hand.length === 1 ? { mauMau: true } : {}),
          },
        }));
      } else {
        seen.draws++;
        ws.send(JSON.stringify({ type: 'gameAction', action: { type: 'draw' } }));
      }
    } else if (st.phase === 'beendet') {
      if (st.roundGameNo === lastDone) return;
      lastDone = st.roundGameNo;
      const rest = st.result.restPunkte.reduce((a, b) => a + b, 0);
      const sum = st.result.scores.reduce((a, b) => a + b, 0);
      const ok = sum === 0 && st.result.scores[st.result.gewinner] === rest - st.result.restPunkte[st.result.gewinner];
      spiele.push({ gameNo: st.roundGameNo, gewinner: st.players[st.result.gewinner]?.name, rest, scores: st.result.scores, ok });
      if (!ok) {
        console.error('INVARIANZ VERLETZT:', JSON.stringify(spiele[spiele.length - 1]));
        process.exit(1);
      }
      seen.finished++;
      if (seen.finished >= GAMES) doneResolve({ seen, spiele, state: st });
      else ws.send(JSON.stringify({ type: 'nextGame' }));
    }
  });

  ws.on('open', () => {
    ws.send(JSON.stringify({ type: 'join', name: 'MauMau-Tester', playerId: 'e2e-maumau' }));
    setTimeout(() => ws.send(JSON.stringify({ type: 'startGame' })), 300);
  });

  const result = await done;
  console.log('E2E MAUMAU OK:', JSON.stringify(result.seen));
  for (const s of result.spiele) console.log('  ', JSON.stringify(s));
  ws.close();
  process.exit(0);
}

function summarize(s) {
  if (!s) return null;
  return { phase: s.phase, active: s.activePlayer, hand: s.handSizes, top: s.discardTop?.rank };
}

main().catch((e) => { console.error('E2E MAUMAU FEHLGESCHLAGEN:', e.message); process.exit(1); });
