// E2E-Test: Lobby erstellen, beitreten, Spiel gegen 3 KIs komplett spielen.
// Nutzt automatisch HTTPS, wenn der Server ein TLS-Zertifikat hat (Self-signed => NODE_TLS_REJECT_UNAUTHORIZED=0).
import WebSocket from 'ws';

const PORT = process.env.PORT ?? 8123;
const AUTH = process.env.DOKO_AUTH; // "user:pass" fuer geschuetzte Instanzen
const AUTH_HEADER = AUTH ? { Authorization: 'Basic ' + Buffer.from(AUTH).toString('base64') } : {};

async function detectBase() {
  if (process.env.DOKO_URL) return process.env.DOKO_URL.replace(/\/$/, '');
  for (const base of [`https://localhost:${PORT}`, `http://localhost:${PORT}`]) {
    try {
      const r = await fetch(`${base}/api/lobby/x`, { headers: AUTH_HEADER });
      if (r.status === 404) return base;
    } catch { /* naechstes Schema versuchen */ }
  }
  throw new Error('Server auf Port ' + PORT + ' nicht erreichbar');
}

async function main() {
  const BASE = await detectBase();
  const WS_URL = BASE.replace('http', 'ws');
  const res = await fetch(`${BASE}/api/lobby`, { method: 'POST', headers: AUTH_HEADER });
  const { gameId } = await res.json();
  const ws = new WebSocket(`${WS_URL}/ws?game=${gameId}`, { rejectUnauthorized: false, headers: AUTH_HEADER });
  let seatIdx = null;
  let lastState = null;
  const seen = { vorbehalt: 0, taufen: 0, cards: 0, finished: 0, ansagen: 0, errors: 0 };

  let doneResolve = null;
  const done = new Promise((resolve, reject) => {
    doneResolve = resolve;
    setTimeout(() => reject(new Error('Timeout: ' + JSON.stringify({ seen, last: summarize(lastState) }))), 90_000);
  });

  ws.on('error', (e) => reject(e));
  ws.on('message', (data) => {
    const msg = JSON.parse(String(data));
    if (msg.type === 'error') { seen.errors++; console.log('SERVER-ERROR:', msg.message); }
    if (msg.type === 'joined') {
      seatIdx = msg.seatIdx;
      // E2E deckt die gemeinsame Experten-Stufe fuer alle KI-Sitze ab.
      ws.send(JSON.stringify({ type: 'setAiLevel', level: 'experte' }));
      // Regelwerk waehlbar (RULESET=sottrum -> Sottrumer Regeln)
      if (process.env.RULESET) {
        ws.send(JSON.stringify({ type: 'setGameConfig', config: { variant: process.env.RULESET } }));
      }
    }
    if (msg.type === 'gameState') {
      lastState = msg.state;
      if (msg.state.phase === 'vorbehaltsabfrage' && msg.state.vorbehaltAsked === seatIdx) {
        seen.vorbehalt++;
        ws.send(JSON.stringify({ type: 'gameAction', action: { type: 'vorbehalt', choice: 'gesund' } }));
      } else if (msg.state.phase === 'taufen' && msg.state.taufAsked === seatIdx) {
        seen.taufen++;
        ws.send(JSON.stringify({ type: 'gameAction', action: { type: 'taufen', choice: { type: 'solo', solo: 'farbsolo', suit: 'karo' } } }));
      } else if (msg.state.phase === 'spielen' && msg.state.activePlayer === seatIdx && msg.state.playable.length > 0) {
        seen.cards++;
        const id = msg.state.playable[Math.floor(Math.random() * msg.state.playable.length)];
        ws.send(JSON.stringify({ type: 'gameAction', action: { type: 'playCard', cardId: id } }));
      } else if (msg.state.phase === 'beendet') {
        if (seen.finished === 0) {
          seen.finished++;
          console.log('ERGEBNIS:', JSON.stringify({ result: msg.state.result, roundGameNo: msg.state.roundGameNo }));
          const st = msg.state;
          console.log('ABRECHNUNG:', JSON.stringify({
            lastTrickWinner: st.lastTrickWinner,
            soloist: st.soloist,
            tricksFullCount: st.tricksFull?.length,
            tricksFullEyesSum: st.tricksFull?.reduce((a, t) => a + t.eyes, 0),
            totalScores: st.totalScores,
            announcementsByPlayer: st.announcementsByPlayer,
            standings: st.standings,
            breakdownItems: st.result.breakdown?.length,
            specials: st.result.specials?.length,
          }));
          ws.send(JSON.stringify({ type: 'nextGame' }));
          doneResolve({ seen, state: msg.state });
        } else {
          seen.finished++;
          if (seen.finished >= 5) doneResolve({ seen, state: msg.state });
        }
      }
      if (msg.state.ansagen && msg.state.ansagen.length > seen.ansagen) seen.ansagen = msg.state.ansagen.length;
    }
  });

  ws.on('open', () => {
    ws.send(JSON.stringify({ type: 'join', name: 'Tester', playerId: 'e2e-tester' }));
    setTimeout(() => ws.send(JSON.stringify({ type: 'startGame' })), 300);
  });

  const result = await done;
  console.log('E2E OK:', JSON.stringify(result.seen));
  const s = result.state;
  console.log('Quersumme:', s.result.scores.reduce((a, b) => a + b, 0));
  ws.close();
  process.exit(0);
}

function summarize(s) {
  if (!s) return null;
  return { phase: s.phase, active: s.activePlayer, tricks: s.tricksTaken?.reduce((a, b) => a + b, 0), asked: s.vorbehaltAsked, tauf: s.taufAsked };
}

main().catch((e) => { console.error('E2E FEHLGESCHLAGEN:', e.message); process.exit(1); });
