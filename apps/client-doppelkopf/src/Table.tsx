import type { CardInstance, ClientMessage } from '@spiel/shared';
import type { PublicGameState } from '@spiel/doppelkopf';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCardDrag } from './useCardDrag';
import { SettlementOverlay } from './Settlement';
import { CardView } from '@spiel/ui-kit';
import { cardKeyOf, chipsFor, kindLabel, levelLabel, sortHandForDisplay } from './tableHelpers';

export function Table({ state, seatIdx, send, lobby }: {
  state: PublicGameState;
  seatIdx: number | null;
  send: (m: ClientMessage) => void;
  lobby: { players: { name: string; isAi: boolean; connected: boolean }[] } | null;
}) {
  const [sortMode, setSortMode] = useState<'none' | 'sorted' | 'manual'>('none');
  const [manualOrder, setManualOrder] = useState<string[]>([]);
  const [showSettlement, setShowSettlement] = useState(false);
  const settlementShownFor = useRef('');

  // Sortierung bei neuem Spiel zurücksetzen
  useEffect(() => {
    setSortMode('none');
    setManualOrder([]);
  }, [state.gameId, state.roundGameNo]);

  // Abrechnung automatisch öffnen (einmal pro Spiel, 2 s Verzögerung:
  // der letzte Stich bleibt kurz sichtbar). Abhängig nur vom Spiel-Tag, nicht
  // von state.result: jeder erneute gameState-Broadcast liefert ein frisches
  // result-Objekt – als Dependency würde der Cleanup den Timer löschen, bevor
  // er feuern kann (Abrechnung bliebe aus).
  const settlementTag = state.phase === 'beendet' && state.result
    ? `${state.gameId}-${state.roundGameNo}`
    : '';
  useEffect(() => {
    if (!settlementTag) return;
    if (settlementShownFor.current === settlementTag) return;
    settlementShownFor.current = settlementTag;
    const t = setTimeout(() => setShowSettlement(true), 2000);
    return () => clearTimeout(t);
  }, [settlementTag]);

  const displayHand = useMemo(() => {
    const hand = state.myHand;
    if (sortMode === 'none') return hand;
    if (sortMode === 'sorted') return sortHandForDisplay(hand, state.trumpOrder);
    const byKey = new Map(hand.map((c) => [cardKeyOf(c), c]));
    const ordered: CardInstance[] = [];
    for (const k of manualOrder) {
      const c = byKey.get(k);
      if (c) {
        ordered.push(c);
        byKey.delete(k);
      }
    }
    for (const c of hand) if (byKey.has(cardKeyOf(c))) ordered.push(c);
    return ordered;
  }, [state.myHand, state.trumpOrder, sortMode, manualOrder]);

  const sortingAllowed = state.phase !== 'beendet'
    && state.currentTrick.length === 0
    && !state.trickResolved
    && (state.tricksTaken.reduce((a, b) => a + b, 0) === 0);

  const reorder = useCallback((from: number, gap: number) => {
    setSortMode('manual');
    const keys = displayHand.map(cardKeyOf);
    const [item] = keys.splice(from, 1);
    if (item) keys.splice(gap > from ? gap - 1 : gap, 0, item);
    setManualOrder(keys);
  }, [displayHand]);

  const { dragIndex, overGap, onPointerDown } = useCardDrag(sortingAllowed, reorder);
  const trumpSet = useMemo(() => new Set(state.trumpOrder ?? []), [state.trumpOrder]);

  if (seatIdx === null) return <div className="table">Beitreten…</div>;
  const rel = (i: number) => (i - seatIdx + 4) % 4; // 0=self, 1=left(next), 2=opposite, 3=right
  const posOf = (i: number) => ({ 0: 'bottom', 1: 'left', 2: 'top', 3: 'right' })[rel(i) as 0 | 1 | 2 | 3];
  const players = state.players;
  const isMyTurn = state.activePlayer === seatIdx;
  const lastTrickWinnerName = state.lastTrickWinner !== null ? players[state.lastTrickWinner]?.name : null;

  return (
    <div className="table">
      <div className="table-grid">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={`seat seat-${posOf(i)} ${state.activePlayer === i ? 'active-turn' : ''}`}>
            <div className="seat-name">
              <span className="avatar" aria-hidden="true">{(players[i]?.name ?? '?').charAt(0).toUpperCase()}</span>
              <span>{players[i]?.name}</span>
              {lobby?.players[i]?.isAi ? <span title="KI-Spieler" aria-label="KI-Spieler">🤖</span> : null}
              {state.weddingState?.hochzeiter === i ? <span title="Hochzeiter" aria-label="Hochzeiter">🎎</span> : null}
            </div>
            <div className="announce-chips">
              {chipsFor(state, i).map((chip, k) => (
                <span key={k} className={`announce-chip ${chip.cls}`}>{chip.label}</span>
              ))}
            </div>
            <div className="seat-cards">
              {posOf(i) === 'bottom'
                ? null
                : Array.from({ length: state.handSizes[i] ?? 0 }).map((_, k) => <div key={k} className="card back small" />)}
            </div>
            <div className="seat-tricks">{state.tricksTaken[i] ?? 0} Stiche</div>
          </div>
        ))}

        <div className="center">
          <div className="trick">
            {state.currentTrick.map((pc) => (
              <div key={`${pc.playerIdx}-${pc.card.suit}-${pc.card.rank}-${pc.card.copy}`} className={`trick-card tc-${posOf(pc.playerIdx)}`}>
                <CardView card={pc.card} winner={state.trickResolved && state.trickWinner === pc.playerIdx} />
              </div>
            ))}
          </div>
          {state.trickResolved && state.trickWinner !== null && (
            <div className="trick-winner-tag">Stich an {players[state.trickWinner]?.name}</div>
          )}
          <StatusLine state={state} />
        </div>

        {state.lastTrick && state.lastTrick.length === 4 && (
          <div className="last-trick-corner" title="Letzter (abgewickelter) Stich">
            <span className="lt-label">Letzter Stich</span>
            <div className="lt-cards">
              {state.lastTrick.map((pc) => (
                <CardView key={`lt-${pc.playerIdx}-${pc.card.suit}-${pc.card.rank}-${pc.card.copy}`} card={pc.card} mini />
              ))}
            </div>
            {lastTrickWinnerName && <div className="lt-winner">Gewonnen: {lastTrickWinnerName}</div>}
          </div>
        )}
      </div>

      {sortingAllowed && (
        <div className="hand-tools">
          <button
            className={`btn btn-sm ${sortMode === 'sorted' ? 'btn-primary' : ''}`}
            onClick={() => setSortMode((m) => (m === 'sorted' ? 'none' : 'sorted'))}
          >
            {sortMode === 'sorted' ? '✓ Trumpf zuerst' : 'Sortieren (Trumpf zuerst)'}
          </button>
          {sortMode !== 'none' && <button className="btn btn-sm" onClick={() => { setSortMode('none'); setManualOrder([]); }}>Standard</button>}
          <small className="hint2">{sortMode === 'manual' ? 'Manuell sortiert' : 'Karten lassen sich auch per Ziehen verschieben'}</small>
        </div>
      )}

      <div className={`hand ${sortingAllowed ? 'sorting' : ''}`}>
        {displayHand.map((c, idx) => {
          const id = cardKeyOf(c);
          const playable = state.playable.includes(id);
          const dragging = dragIndex === idx;
          const gapBefore = dragIndex !== null && overGap === idx;
          const gapAfter = dragIndex !== null && idx === displayHand.length - 1 && overGap === displayHand.length;
          return (
            <div
              key={id}
              data-drag-index={idx}
              onPointerDown={(e) => onPointerDown(e, idx)}
              className={`hand-slot ${dragging ? 'dragging' : ''} ${gapBefore ? 'gap-before' : ''} ${gapAfter ? 'gap-after' : ''}`}
            >
              <CardView
                card={c}
                playable={playable}
                isTrump={trumpSet.has(`${c.suit}-${c.rank}`)}
                onClick={playable && isMyTurn ? () => send({ type: 'gameAction', action: { type: 'playCard', cardId: id } }) : undefined}
              />
            </div>
          );
        })}
      </div>

      <ActionBar
        state={state}
        seatIdx={seatIdx}
        send={send}
        lobby={lobby}
        onShowSettlement={() => setShowSettlement(true)}
      />

      {showSettlement && state.result && <SettlementOverlay state={state} seatIdx={seatIdx} onClose={() => setShowSettlement(false)} />}
    </div>
  );
}

function StatusLine({ state }: { state: PublicGameState }) {
  const chips: { label: string; em?: boolean }[] = [];
  if (state.gameKind) chips.push({ label: kindLabel(state.gameKind, state.soloSuit), em: true });
  const wz = state.weddingState;
  if (wz) {
    const who = wz.hochzeiter !== null ? ` ${state.players[wz.hochzeiter]?.name ?? '?'}` : '';
    if (wz.type === 'unclarified') chips.push({ label: `🎎 Hochzeit${who} · Klärungsstich offen` });
    else if (wz.type === 'farbsolo-karo') chips.push({ label: `🎎 Hochzeit${who} → Farbsolo Karo`, em: true });
    else chips.push({ label: `🎎 Hochzeit${who} mit ${wz.partner !== null ? (state.players[wz.partner]?.name ?? '?') : '?'}`, em: true });
  }
  if (state.reEyes !== null) chips.push({ label: `Re ${state.reEyes} : ${state.kontraEyes} Kontra`, em: true });
  for (const a of state.ansagen) chips.push({ label: `${a.party === 're' ? 'Re' : 'Kontra'}: ${levelLabel(a.level)}` });
  if (chips.length === 0) return null;
  return (
    <div className="status">
      {chips.map((c, i) => <span key={i} className={`status-chip ${c.em ? 'em' : ''}`}>{c.label}</span>)}
    </div>
  );
}

function ActionBar({ state, seatIdx, send, lobby, onShowSettlement }: {
  state: PublicGameState;
  seatIdx: number;
  send: (m: ClientMessage) => void;
  lobby: { players: { name: string; isAi: boolean; connected: boolean }[] } | null;
  onShowSettlement: () => void;
}) {
  const [showTaufen, setShowTaufen] = useState(false);
  const isMyTurn = state.activePlayer === seatIdx;

  if (state.phase === 'beendet' && state.result) {
    return (
      <div className="actionbar">
        <div className="result">
          <strong>{state.result.winner === 're' ? 'Re gewinnt!' : state.result.winner === 'kontra' ? 'Kontra gewinnt!' : 'Unentschieden'}</strong>
          {' · '}{state.result.details.join(' · ')}
          <div className="scores">
            {state.result.scores.map((s, i) => (
              <span key={i}>{state.players[i]?.name}: <b className={s > 0 ? 'pos' : s < 0 ? 'neg' : ''}>{s > 0 ? '+' : ''}{s}</b></span>
            ))}
          </div>
        </div>
        <div className="result-buttons">
          <button className="btn" onClick={onShowSettlement}>Abrechnung</button>
          <button className="btn btn-primary" onClick={() => send({ type: 'nextGame' })}>
            Nächste Runde (Spiel {state.roundGameNo + 1})
          </button>
        </div>
      </div>
    );
  }

  if (state.phase === 'vorbehaltsabfrage') {
    return (
      <div className="actionbar">
        <VorbehaltPrompt state={state} seatIdx={seatIdx} send={send} />
      </div>
    );
  }

  if (state.phase === 'taufen') {
    return (
      <div className="actionbar">
        <TaufenPrompt state={state} seatIdx={seatIdx} send={send} show={() => setShowTaufen(true)} />
        {showTaufen && <TaufenDialog state={state} seatIdx={seatIdx} send={send} close={() => setShowTaufen(false)} />}
      </div>
    );
  }

  return (
    <div className="actionbar">
      <div className="ansagen">
        {state.allowedAnsagen.map((a) => (
          <button key={a.level} className="btn btn-announce" onClick={() => send({ type: 'gameAction', action: { type: 'ansage', level: a.level } })}>
            {levelLabel(a.level)}
          </button>
        ))}
      </div>
      <div className="hint">
        {isMyTurn ? 'Du bist am Zug.' : `${state.players[state.activePlayer ?? 0]?.name} ist am Zug.`}
        {lobby?.players[seatIdx]?.isAi ? ' (KI spielt für dich)' : ''}
      </div>
    </div>
  );
}

function VorbehaltPrompt({ state, seatIdx, send }: { state: PublicGameState; seatIdx: number; send: (m: ClientMessage) => void }) {
  const asked = state.vorbehaltAsked;
  if (asked === null || asked !== seatIdx) {
    return <div className="hint2">Vorbehaltsabfrage läuft – warte auf {asked !== null ? state.players[asked]?.name : '…'}…</div>;
  }
  const kreuzDamen = state.myHand.filter((c) => c.suit === 'kreuz' && c.rank === 'dame').length;
  const trumps = state.myHand.filter((c) => ['dame', 'bube'].includes(c.rank) || c.suit === 'karo' || (c.suit === 'herz' && c.rank === 'zehn')).length;
  const sottrum = state.profile?.variant === 'sottrum';
  const pflichtDone = state.pflichtsoloDone[seatIdx];
  const soloChoice = sottrum ? 'lustsolo' : kreuzDamen === 2 ? 'hochzeit' : pflichtDone ? 'lustsolo' : 'pflichtsolo';
  return (
    <div className="prompt">
      <span>Vorbehaltsabfrage:</span>
      <button className="btn" onClick={() => send({ type: 'gameAction', action: { type: 'vorbehalt', choice: 'gesund' } })}>Gesund</button>
      <button className="btn btn-primary" onClick={() => send({ type: 'gameAction', action: { type: 'vorbehalt', choice: soloChoice } })}
        title={kreuzDamen === 2 && !sottrum ? 'Hochzeit anmelden' : sottrum ? 'Solo spielen (Sitzfolge entscheidet)' : pflichtDone ? 'Lustsolo' : 'Pflichtsolo'}>
        Vorbehalt {kreuzDamen === 2 && !sottrum ? '(Hochzeit)' : sottrum ? '(Solo)' : pflichtDone ? '(Lustsolo)' : '(Pflichtsolo)'}
      </button>
      {kreuzDamen === 2 && (
        <button className="btn" onClick={() => send({ type: 'gameAction', action: { type: 'vorbehalt', choice: 'hochzeit' } })}>Hochzeit</button>
      )}
      <small>{trumps} Trümpfe in der Hand</small>
    </div>
  );
}

function TaufenPrompt({ state, seatIdx, send, show }: { state: PublicGameState; seatIdx: number; send: (m: ClientMessage) => void; show: () => void }) {
  const asked = state.taufAsked;
  if (asked === null || asked !== seatIdx) {
    return <div className="hint2">Vorbehalt wird getauft – warte auf {asked !== null ? state.players[asked]?.name : '…'}…</div>;
  }
  const kreuzDamen = state.myHand.filter((c) => c.suit === 'kreuz' && c.rank === 'dame').length;
  return (
    <div className="prompt">
      <span>Vorbehalt tauften (TSR 4.1.4):</span>
      <button className="btn btn-primary" onClick={show}>Solo oder Hochzeit wählen</button>
      <small>{kreuzDamen === 2 ? 'Du hast beide Kreuz Damen.' : ''}</small>
    </div>
  );
}

function TaufenDialog({ state, seatIdx, send, close }: { state: PublicGameState; seatIdx: number; send: (m: ClientMessage) => void; close: () => void }) {
  const kreuzDamen = state.myHand.filter((c) => c.suit === 'kreuz' && c.rank === 'dame').length;
  const pflichtDone = state.pflichtsoloDone[seatIdx];
  const suffix = !pflichtDone ? '(Pflichtsolo)' : '(Lustsolo)';
  const farbsoloSuits: { suit: 'kreuz' | 'pik' | 'herz' | 'karo'; label: string }[] = [
    { suit: 'kreuz', label: '♣ Kreuz' },
    { suit: 'pik', label: '♠ Pik' },
    { suit: 'herz', label: '♥ Herz' },
    { suit: 'karo', label: '♦ Karo' },
  ];
  return (
    <div className="modal-backdrop" onClick={close}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>Vorbehalt tauften</h3>
        {kreuzDamen === 2 && (
          <button className="btn btn-primary" onClick={() => { send({ type: 'gameAction', action: { type: 'taufen', choice: { type: 'hochzeit' } } }); close(); }}>
            Hochzeit
          </button>
        )}
        <div className="suit-choice-row">
          <span className="suit-choice-label">Farbsolo in:</span>
          {farbsoloSuits.map((s) => (
            <button
              key={s.suit}
              className={`btn suit-btn ${s.suit === 'herz' || s.suit === 'karo' ? 'suit-red' : 'suit-black'}`}
              onClick={() => { send({ type: 'gameAction', action: { type: 'taufen', choice: { type: 'solo', solo: 'farbsolo', suit: s.suit } } }); close(); }}
            >
              {s.label} <small>{suffix}</small>
            </button>
          ))}
        </div>
        <button className="btn" onClick={() => { send({ type: 'gameAction', action: { type: 'taufen', choice: { type: 'solo', solo: 'damensolo' } } }); close(); }}>
          Damensolo {suffix}
        </button>
        <button className="btn" onClick={() => { send({ type: 'gameAction', action: { type: 'taufen', choice: { type: 'solo', solo: 'bubensolo' } } }); close(); }}>
          Bubensolo {suffix}
        </button>
        {state.profile?.variant !== 'sottrum' && (
          <button className="btn" onClick={() => { send({ type: 'gameAction', action: { type: 'taufen', choice: { type: 'solo', solo: 'fleischlos' } } }); close(); }}>
            Fleischloser {suffix}
          </button>
        )}
        {state.profile?.variant === 'sottrum' && (
          <button className="btn" onClick={() => { send({ type: 'gameAction', action: { type: 'taufen', choice: { type: 'solo', solo: 'grand' } } }); close(); }}>
            Grand {suffix}
          </button>
        )}
      </div>
    </div>
  );
}
