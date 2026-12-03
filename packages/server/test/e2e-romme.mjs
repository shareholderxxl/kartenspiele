// E2E-Test Rommé: Lobby erstellen, beitreten, vollständige Spiele gegen KIs
// über das WebSocket-Protokoll (ziehen, melden, anlegen, abwerfen, Rummé).
import WebSocket from 'ws';

const PORT = process.env.PORT ?? 8123;
const AUTH = process.env.DOKO_AUTH;
const AUTH_HEADER = AUTH ? { Authorization: 'Basic ' + Buffer.from(AUTH).toString('base64') } : {};
const LEVEL = process.env.AI_LEVEL ?? 'fortgeschritten';
const GAMES = Number(process.env.GAMES ?? 2);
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
    body: JSON.stringify({ game: 'romme' }),
  });
  const { gameId, gameType } = await res.json();
  if (gameType !== 'romme') throw new Error(`Lobby ist kein Rommé: ${gameType}`);
  console.log('Rommé-Lobby:', gameId);

  const ws = new WebSocket(`${WS_URL}/ws?game=${gameId}`, { rejectUnauthorized: false, headers: AUTH_HEADER });
  let seatIdx = null;
  let lastState = null;
  const seen = { draws: 0, melds: 0, discards: 0, finished: 0, errors: 0 };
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
      // Abgelehnte Meldung/Abwurf: als Rückfall abwerfen, wenn möglich
      if (lastState && lastState.phase === 'spielen' && lastState.activePlayer === seatIdx && lastState.hatGezogen && lastState.myHand.length > 0) {
        ws.send(JSON.stringify({ type: 'gameAction', action: { type: 'discard', cardId: `${lastState.myHand[0].suit}-${lastState.myHand[0].rank}-${lastState.myHand[0].copy}` } }));
      }
      return;
    }
    if (msg.type === 'joined') {
      seatIdx = msg.seatIdx;
      ws.send(JSON.stringify({ type: 'setAiLevel', level: LEVEL }));
      if (SEATS !== 4) ws.send(JSON.stringify({ type: 'setSeats', seats: SEATS }));
    }
    if (msg.type !== 'gameState') return;
    const st = msg.state;
    lastState = st;
    const amZug = st.activePlayer === seatIdx;

    if (st.phase === 'spielen' && amZug) {
      if (!st.hatGezogen) {
        seen.draws++;
        ws.send(JSON.stringify({ type: 'gameAction', action: { type: 'draw', from: 'stock' } }));
        return;
      }
      // Versuchen zu melden: erste gültige Kombination aus der Hand suchen
      const melds = findeMeldungen(st.myHand, st.profile);
      const meldWert = melds.flat().reduce((a, idStr) => {
        const cc = st.myHand.find((h) => id(h) === idStr);
        return a + (cc ? wert(cc, st.profile) : 0);
      }, 0);
      const hatGemeldet = (st.meldungen[seatIdx] ?? []).length > 0;
      if (melds.length > 0 && (hatGemeldet || meldWert >= st.profile.erstWert)) {
        seen.melds++;
        ws.send(JSON.stringify({ type: 'gameAction', action: { type: 'meld', melds } }));
        return;
      }
      seen.discards++;
      const worst = [...st.myHand].sort((a, b) => wert(b, st.profile) - wert(a, st.profile))[0];
      ws.send(JSON.stringify({ type: 'gameAction', action: { type: 'discard', cardId: `${worst.suit}-${worst.rank}-${worst.copy}` } }));
    } else if (st.phase === 'beendet') {
      if (st.roundGameNo === lastDone) return;
      lastDone = st.roundGameNo;
      const sum = st.result.scores.reduce((a, b) => a + b, 0);
      if (sum !== 0) {
        console.error('INVARIANZ VERLETZT: Quersumme', sum);
        process.exit(1);
      }
      spiele.push({ gameNo: st.roundGameNo, gewinner: st.players[st.result.gewinner]?.name, rumme: st.result.rumme, rest: st.result.restPunkte, scores: st.result.scores });
      seen.finished++;
      if (seen.finished >= GAMES) doneResolve({ seen, spiele, state: st });
      else ws.send(JSON.stringify({ type: 'nextGame' }));
    }
  });

  ws.on('open', () => {
    ws.send(JSON.stringify({ type: 'join', name: 'Romme-Tester', playerId: 'e2e-romme' }));
    setTimeout(() => ws.send(JSON.stringify({ type: 'startGame' })), 300);
  });

  const result = await done;
  console.log('E2E ROMME OK:', JSON.stringify(result.seen));
  for (const s of result.spiele) console.log('  ', JSON.stringify(s));
  ws.close();
  process.exit(0);
}

function wert(c, profile) {
  if (c.rank === 'joker') return profile.jokerWert;
  if (c.rank === 'ass') return 11;
  if (['zehn', 'bube', 'dame', 'koenig'].includes(c.rank)) return 10;
  return Number({ zwei: 2, drei: 3, vier: 4, fuenf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9 }[c.rank] ?? 0);
}

/** Einfache Meldungssuche für den Tester: Reihen und Folgen ohne Joker. */
function findeMeldungen(hand, profile) {
  void profile;
  const byRank = new Map();
  const bySuit = new Map();
  for (const c of hand) {
    if (c.rank === 'joker') continue;
    (byRank.get(c.rank) ?? byRank.set(c.rank, []).get(c.rank)).push(c);
    (bySuit.get(c.suit) ?? bySuit.set(c.suit, []).get(c.suit)).push(c);
  }
  for (const list of byRank.values()) {
    const unique = [...new Map(list.map((c) => [c.suit, c])).values()];
    if (unique.length >= 3) return [unique.slice(0, 3).map(id)];
  }
  const idx = (r) => ({ ass: 1, zwei: 2, drei: 3, vier: 4, fuenf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, bube: 11, dame: 12, koenig: 13, ass2: 14 }[r] ?? 0);
  for (const list of bySuit.values()) {
    const sorted = [...list].sort((a, b) => idx(a.rank) - idx(b.rank));
    for (let i = 0; i + 2 < sorted.length + 1; i++) {
      const run = [sorted[i]];
      for (let j = i + 1; j < sorted.length; j++) {
        if (idx(sorted[j].rank) === idx(run[run.length - 1].rank) + 1) run.push(sorted[j]);
      }
      if (run.length >= 3) return [run.map(id)];
    }
  }
  return [];
}

function id(c) {
  return `${c.suit}-${c.rank}-${c.copy}`;
}

function summarize(s) {
  if (!s) return null;
  return { phase: s.phase, active: s.activePlayer, hand: s.handSizes };
}

main().catch((e) => { console.error('E2E ROMME FEHLGESCHLAGEN:', e.message); process.exit(1); });
