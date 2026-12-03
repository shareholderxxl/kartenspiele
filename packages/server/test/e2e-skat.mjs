// E2E-Test Skat: Lobby erstellen, beitreten, vollständige Spiele gegen KIs
// über das WebSocket-Protokoll (Reizen, Skataufnahme/Drücken, Ansage, 10 Stiche,
// Abrechnung). Startet wie e2e.mjs automatisch HTTPS, wenn ein Zertifikat da ist.
import WebSocket from 'ws';

const PORT = process.env.PORT ?? 8123;
const AUTH = process.env.DOKO_AUTH;
const AUTH_HEADER = AUTH ? { Authorization: 'Basic ' + Buffer.from(AUTH).toString('base64') } : {};
const LEVEL = process.env.AI_LEVEL ?? 'fortgeschritten';
const GAMES = Number(process.env.GAMES ?? 4);

// Gültige Reizwerte (ISkO) für die Gebote des Testers
const REIZWERTE = (() => {
  const set = new Set();
  for (const g of [9, 10, 11, 12]) for (let f = 2; f <= 18; f++) set.add(g * f);
  for (let f = 2; f <= 11; f++) set.add(24 * f);
  for (const v of [23, 35, 46, 59]) set.add(v);
  return [...set].filter((v) => v >= 18 && v <= 264).sort((a, b) => a - b);
})();
const nextReiz = (wert) => REIZWERTE.find((v) => v > wert) ?? -1;
// Hoch bieten, damit der Tester selbst Alleinspieler wird (deckt Skat/Drücken/Ansage ab)
const MAX_GEBOT = Number(process.env.MAX_GEBOT ?? 264);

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

function ansageAus(hand) {
  const zaehler = {};
  for (const c of hand) zaehler[c.suit] = (zaehler[c.suit] ?? 0) + 1;
  const beste = Object.entries(zaehler).sort((a, b) => b[1] - a[1])[0];
  if (beste && beste[1] >= 4) return { kind: 'farbe', suit: beste[0], hand: false, ouvert: false, schneiderAngek: false, schwarzAngek: false };
  return { kind: 'grand', hand: false, ouvert: false, schneiderAngek: false, schwarzAngek: false };
}

async function main() {
  const BASE = await detectBase();
  const WS_URL = BASE.replace('http', 'ws');
  const res = await fetch(`${BASE}/api/lobby`, {
    method: 'POST',
    headers: { ...AUTH_HEADER, 'Content-Type': 'application/json' },
    body: JSON.stringify({ game: 'skat' }),
  });
  const { gameId, gameType } = await res.json();
  if (gameType !== 'skat') throw new Error(`Lobby ist kein Skat: ${gameType}`);
  console.log('Skat-Lobby:', gameId);

  const ws = new WebSocket(`${WS_URL}/ws?game=${gameId}`, { rejectUnauthorized: false, headers: AUTH_HEADER });
  let seatIdx = null;
  let lastState = null;
  const seen = { reizen: 0, skat: 0, druecken: 0, ansage: 0, cards: 0, kontra: 0, finished: 0, errors: 0, ramsch: 0 };
  const spiele = [];
  let lastDoneGame = -1;

  let doneResolve = null;
  const done = new Promise((resolve, reject) => {
    doneResolve = resolve;
    setTimeout(() => reject(new Error("Timeout: " + JSON.stringify({ seen, last: summarize(lastState) }))), 300_000);
  });

  ws.on('error', (e) => doneReject(e));
  function doneReject(e) { console.error('WS-FEHLER:', e.message); process.exit(1); }

  ws.on('message', (data) => {
    const msg = JSON.parse(String(data));
    if (msg.type === 'error') { seen.errors++; console.log('SERVER-ERROR:', msg.message); }
    if (msg.type === 'joined') {
      seatIdx = msg.seatIdx;
      ws.send(JSON.stringify({ type: 'setAiLevel', level: LEVEL }));
    }
    if (msg.type !== 'gameState') return;
    const st = msg.state;
    lastState = st;
    const amZug = st.activePlayer === seatIdx;

    if (st.phase === 'reizen' && st.reiz && amZug) {
      const r = st.reiz;
      if (r.vorhandUebernehmen) {
        seen.reizen++;
        ws.send(JSON.stringify({ type: 'gameAction', action: { type: 'uebernehmen' } }));
      } else if (r.offen) {
        seen.reizen++;
        // Halten, solange das Angebot unter der Grenze bleibt
        ws.send(JSON.stringify({ type: 'gameAction', action: r.wert <= MAX_GEBOT ? { type: 'halten' } : { type: 'passe' } }));
      } else {
        const next = nextReiz(r.wert);
        seen.reizen++;
        ws.send(JSON.stringify({
          type: 'gameAction',
          action: next > 0 && next <= MAX_GEBOT ? { type: 'bieten', wert: next } : { type: 'passe' },
        }));
      }
    } else if (st.phase === 'skataufnahme' && st.declarer === seatIdx) {
      if (st.skat === null) {
        seen.skat++;
        ws.send(JSON.stringify({ type: 'gameAction', action: { type: 'skatAufnehmen' } }));
      } else {
        seen.druecken++;
        const zwei = st.myHand.slice(0, 2).map((c) => `${c.suit}-${c.rank}-${c.copy}`);
        ws.send(JSON.stringify({ type: 'gameAction', action: { type: 'druecken', karten: zwei } }));
      }
    } else if (st.phase === 'ansagen' && st.declarer === seatIdx) {
      seen.ansage++;
      ws.send(JSON.stringify({ type: 'gameAction', action: { type: 'ansage', announcement: ansageAus(st.myHand) } }));
    } else if (st.phase === 'spielen') {
      if (st.tricks.length === 0 && st.currentTrick.length === 0 && !st.kontra && st.declarer !== seatIdx && Math.random() < 0.3) {
        seen.kontra++;
        ws.send(JSON.stringify({ type: 'gameAction', action: { type: 'kontra' } }));
      }
      if (amZug && st.playable.length > 0) {
        seen.cards++;
        const id = st.playable[Math.floor(Math.random() * st.playable.length)];
        ws.send(JSON.stringify({ type: 'gameAction', action: { type: 'playCard', cardId: id } }));
      }
    } else if (st.phase === 'beendet') {
      if (st.roundGameNo === lastDoneGame) return; // gameState wird mehrfach gesendet
      lastDoneGame = st.roundGameNo;
      // Invarianten je Spiel prüfen
      const trickEyes = st.tricks.flat().reduce((a, pc) => a + eyesOf(pc.card), 0);
      const skatEyes = (st.skat ?? []).reduce((a, c) => a + eyesOf(c), 0);
      const ok = st.tricks.length === 10 && trickEyes + skatEyes === 120;
      spiele.push({
        gameNo: st.roundGameNo,
        declarer: st.declarer,
        kind: st.announcement?.kind + (st.announcement?.suit ? `-${st.announcement.suit}` : ''),
        gameValue: st.result?.gameValue,
        gewonnen: st.result?.gewonnen,
        ueberreizt: st.result?.ueberreizt,
        kontra: st.result?.kontra,
        ramsch: st.declarer === null,
        ok,
        quersumme: st.result?.scores?.reduce((a, b) => a + b, 0),
      });
      if (!ok) {
        console.error('INVARIANZ VERLETZT:', JSON.stringify(spiele[spiele.length - 1]), 'trickEyes', trickEyes, 'skatEyes', skatEyes);
        process.exit(1);
      }
      if (st.declarer === null) seen.ramsch++;
      seen.finished++;
      if (seen.finished >= GAMES) {
        doneResolve({ seen, spiele, state: st });
      } else {
        ws.send(JSON.stringify({ type: 'nextGame' }));
      }
    }
  });

  ws.on('open', () => {
    ws.send(JSON.stringify({ type: 'join', name: 'Skat-Tester', playerId: 'e2e-skat' }));
    setTimeout(() => ws.send(JSON.stringify({ type: 'startGame' })), 300);
  });

  const result = await done;
  console.log('E2E SKAT OK:', JSON.stringify(result.seen));
  for (const s of result.spiele) console.log('  ', JSON.stringify(s));
  const sum = result.state.result.scores.reduce((a, b) => a + b, 0);
  console.log('Letztes Spiel Quersumme:', sum);
  ws.close();
  process.exit(0);
}

function eyesOf(card) {
  return { ass: 11, zehn: 10, koenig: 4, dame: 3, bube: 2 }[card.rank] ?? 0;
}

function summarize(s) {
  if (!s) return null;
  return { phase: s.phase, active: s.activePlayer, tricks: s.tricks?.length, declarer: s.declarer };
}

main().catch((e) => { console.error('E2E SKAT FEHLGESCHLAGEN:', e.message); process.exit(1); });
