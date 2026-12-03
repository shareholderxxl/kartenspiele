import type { CardInstance, ClientMessage, Suit } from '@spiel/shared';
import type { SchafkopfAction, SchafkopfAngebot, SchafkopfGameKind, SchafkopfPublicState } from '@spiel/schafkopf';
import { BAYERISCH_LABELS } from '@spiel/schafkopf';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCardDrag } from './useCardDrag';
import { SettlementOverlay } from './Settlement';
import { CardView } from '@spiel/ui-kit';
import { cardKeyOf, chipsFor, kindLabel, sortHandForDisplay, trumpKeysFor } from './tableHelpers';

export function Table({ state, seatIdx, send, lobby }: {
  state: SchafkopfPublicState;
  seatIdx: number | null;
  send: (m: ClientMessage) => void;
  lobby: { players: { name: string; isAi: boolean; connected: boolean }[] } | null;
}) {
  const [sortMode, setSortMode] = useState<'none' | 'sorted' | 'manual'>('none');
  const [manualOrder, setManualOrder] = useState<string[]>([]);
  const [showSettlement, setShowSettlement] = useState(false);
  const settlementShownFor = useRef('');

  useEffect(() => {
    setSortMode('none');
    setManualOrder([]);
  }, [state.gameId, state.roundGameNo]);

  const settlementTag = state.phase === 'beendet' && state.result ? `${state.gameId}-${state.roundGameNo}` : '';
  useEffect(() => {
    if (!settlementTag || settlementShownFor.current === settlementTag) return;
    settlementShownFor.current = settlementTag;
    const t = setTimeout(() => setShowSettlement(true), 2000);
    return () => clearTimeout(t);
  }, [settlementTag]);

  const trumpKeys = useMemo(() => trumpKeysFor(state.angebot), [state.angebot]);
  const displayHand = useMemo(() => {
    const hand = state.myHand;
    if (sortMode === 'none') return hand;
    if (sortMode === 'sorted') return sortHandForDisplay(hand, trumpKeys);
    const byKey = new Map(hand.map((c) => [cardKeyOf(c), c]));
    const ordered: CardInstance[] = [];
    for (const k of manualOrder) {
      const cc = byKey.get(k);
      if (cc) { ordered.push(cc); byKey.delete(k); }
    }
    for (const cc of hand) if (byKey.has(cardKeyOf(cc))) ordered.push(cc);
    return ordered;
  }, [state.myHand, trumpKeys, sortMode, manualOrder]);

  const sortingAllowed = state.phase === 'spielen' && state.currentTrick.length === 0 && !state.trickResolved && state.tricks.length === 0;
  const reorder = useCallback((from: number, gap: number) => {
    setSortMode('manual');
    const keys = displayHand.map(cardKeyOf);
    const [item] = keys.splice(from, 1);
    if (item) keys.splice(gap > from ? gap - 1 : gap, 0, item);
    setManualOrder(keys);
  }, [displayHand]);
  const { dragIndex, overGap, onPointerDown } = useCardDrag(sortingAllowed, reorder);
  const trumpSet = useMemo(() => new Set(trumpKeys), [trumpKeys]);

  if (seatIdx === null) return <div className="table">Beitreten…</div>;
  const rel = (i: number) => (i - seatIdx + 4) % 4;
  const posOf = (i: number) => ({ 0: 'bottom', 1: 'left', 2: 'top', 3: 'right' })[rel(i) as 0 | 1 | 2 | 3];
  const players = state.players;
  const isMyTurn = state.activePlayer === seatIdx;
  const lastTrickWinnerName = state.lastTrick && state.trickWinner !== null ? players[state.trickWinner]?.name : null;

  return (
    <div className="table">
      <div className="table-grid">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={`seat seat-${posOf(i)} ${state.activePlayer === i ? 'active-turn' : ''}`}>
            <div className="seat-name">
              <span className="avatar" aria-hidden="true">{(players[i]?.name ?? '?').charAt(0).toUpperCase()}</span>
              <span>{players[i]?.name}</span>
              {lobby?.players[i]?.isAi ? <span title="KI-Spieler" aria-label="KI-Spieler">🤖</span> : null}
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
            <div className="seat-tricks">{state.tricksTaken[i] ?? 0} Stiche · {state.eyes[i] ?? 0} Augen</div>
          </div>
        ))}

        <div className="center">
          <div className="trick">
            {state.currentTrick.map((pc) => (
              <div key={`${pc.playerIdx}-${pc.card.suit}-${pc.card.rank}-${pc.card.copy}`} className={`trick-card tc-${posOf(pc.playerIdx)}`}>
                <CardView
                  card={pc.card}
                  winner={state.trickResolved && state.trickWinner === pc.playerIdx}
                  theme="bayerisch"
                  rankLabels={BAYERISCH_LABELS}
                />
              </div>
            ))}
          </div>
          {state.trickResolved && state.trickWinner !== null && (
            <div className="trick-winner-tag">Stich an {players[state.trickWinner]?.name}</div>
          )}
          <StatusLine state={state} />
        </div>

        {state.lastTrick && state.lastTrick.length === 4 && (
          <div className="last-trick-corner" title="Letzter Stich">
            <span className="lt-label">Letzter Stich</span>
            <div className="lt-cards">
              {state.lastTrick.map((pc) => (
                <CardView key={`lt-${pc.playerIdx}-${pc.card.suit}-${pc.card.rank}-${pc.card.copy}`} card={pc.card} mini theme="bayerisch" rankLabels={BAYERISCH_LABELS} />
              ))}
            </div>
            {lastTrickWinnerName && <div className="lt-winner">Gewonnen: {lastTrickWinnerName}</div>}
          </div>
        )}
      </div>

      {sortingAllowed && (
        <div className="hand-tools">
          <button className={`btn btn-sm ${sortMode === 'sorted' ? 'btn-primary' : ''}`} onClick={() => setSortMode((m) => (m === 'sorted' ? 'none' : 'sorted'))}>
            {sortMode === 'sorted' ? '✓ Trumpf zuerst' : 'Sortieren (Trumpf zuerst)'}
          </button>
          {sortMode !== 'none' && <button className="btn btn-sm" onClick={() => { setSortMode('none'); setManualOrder([]); }}>Standard</button>}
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
                theme="bayerisch"
                rankLabels={BAYERISCH_LABELS}
                onClick={playable && isMyTurn ? () => send({ type: 'gameAction', action: { type: 'playCard', cardId: id } satisfies SchafkopfAction }) : undefined}
              />
            </div>
          );
        })}
      </div>

      <ActionBar state={state} seatIdx={seatIdx} send={send} lobby={lobby} onShowSettlement={() => setShowSettlement(true)} />
      {showSettlement && state.result && <SettlementOverlay state={state} seatIdx={seatIdx} onClose={() => setShowSettlement(false)} />}
    </div>
  );
}

function StatusLine({ state }: { state: SchafkopfPublicState }) {
  const chips: { label: string; em?: boolean }[] = [];
  if (state.angebot) chips.push({ label: kindLabel(state.angebot), em: true });
  if (state.gerufen) chips.push({ label: `Gerufen: ${state.gerufen}-Sau` });
  if (state.kontra) chips.push({ label: state.re ? 'Kontra! Re!' : 'Kontra!', em: true });
  return (
    <div className="status">
      {chips.map((c, i) => <span key={i} className={`status-chip ${c.em ? 'em' : ''}`}>{c.label}</span>)}
    </div>
  );
}

function ActionBar({ state, seatIdx, send, lobby, onShowSettlement }: {
  state: SchafkopfPublicState;
  seatIdx: number;
  send: (m: ClientMessage) => void;
  lobby: { players: { name: string; isAi: boolean; connected: boolean }[] } | null;
  onShowSettlement: () => void;
}) {
  const [tout, setTout] = useState(false);
  const isMyTurn = state.activePlayer === seatIdx;

  if (state.phase === 'beendet' && state.result) {
    const r = state.result;
    return (
      <div className="actionbar">
        <div className="result">
          <strong>{r.ramsch ? 'Ramsch' : r.gewonnen ? 'Spielerpartei gewinnt' : 'Gegenseite gewinnt'}</strong>
          {' · '}{r.details.join(' · ')}
          <div className="scores">
            {r.scores.map((s, i) => (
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

  if (state.phase === 'ansagen') {
    return (
      <div className="actionbar">
        <AnsagePrompt state={state} seatIdx={seatIdx} send={send} tout={tout} setTout={setTout} />
      </div>
    );
  }

  return (
    <div className="actionbar">
      <div className="ansagen">
        {!state.kontra && state.tricks.length === 0 && state.declarer !== seatIdx && state.partner !== seatIdx && (
          <button className="btn btn-announce" onClick={() => send({ type: 'gameAction', action: { type: 'kontra' } })}>Kontra!</button>
        )}
        {state.kontra && !state.re && state.tricks.length === 0 && (state.declarer === seatIdx || state.partner === seatIdx) && (
          <button className="btn btn-announce" onClick={() => send({ type: 'gameAction', action: { type: 're' } })}>Re!</button>
        )}
      </div>
      <div className="hint">
        {isMyTurn ? 'Du bist am Zug.' : `${state.players[state.activePlayer ?? 0]?.name} ist am Zug.`}
        {lobby?.players[seatIdx]?.isAi ? ' (KI spielt für dich)' : ''}
      </div>
    </div>
  );
}

function AnsagePrompt({ state, seatIdx, send, tout, setTout }: {
  state: SchafkopfPublicState;
  seatIdx: number;
  send: (m: ClientMessage) => void;
  tout: boolean;
  setTout: (v: boolean) => void;
}) {
  const [kind, setKind] = useState<SchafkopfGameKind | null>(null);
  const [suit, setSuit] = useState<Suit | null>(null);

  if (state.activePlayer !== seatIdx) {
    return <div className="hint2">{state.players[state.activePlayer ?? 0]?.name} entscheidet{state.ansagen.length > 0 ? ` – bisher: ${state.ansagen.filter((a) => a.angebot).length} Ansage(n)` : ''}…</div>;
  }

  const abgegeben = state.ansagen.filter((a) => a.angebot);
  const kannWeiter = true;
  const brauchtFarbe = kind === 'rufspiel' || kind === 'farbsolo' || kind === 'farbwenz';
  const angebot: SchafkopfAngebot | null =
    kind && (!brauchtFarbe || suit)
      ? { kind, suit: brauchtFarbe ? suit! : undefined, tout }
      : null;

  return (
    <div className="prompt prompt-ansage">
      <span>Spielverhandlung ({abgegeben.length} Ansage{abgegeben.length === 1 ? '' : 'n'}):</span>
      <div className="ansage-row">
        <button className={`btn ${kind === 'rufspiel' ? 'btn-primary' : ''}`} onClick={() => { setKind('rufspiel'); setSuit(null); }}>Rufspiel</button>
        <button className={`btn ${kind === 'wenz' ? 'btn-primary' : ''}`} onClick={() => { setKind('wenz'); setSuit(null); }}>Wenz</button>
        <button className={`btn ${kind === 'farbwenz' ? 'btn-primary' : ''}`} onClick={() => { setKind('farbwenz'); setSuit(null); }}>Farbwenz</button>
        <button className={`btn ${kind === 'farbsolo' ? 'btn-primary' : ''}`} onClick={() => { setKind('farbsolo'); setSuit(null); }}>Farbsolo</button>
      </div>
      {kind && kind !== 'wenz' && (
        <div className="ansage-row">
          <span className="hint2">{kind === 'rufspiel' ? 'Gerufene Sau:' : 'Trumpffarbe:'}</span>
          {(['karo', 'herz', 'pik', 'kreuz'] as Suit[])
            .filter((s) => kind !== 'rufspiel' || s !== 'herz')
            .map((s) => (
              <button
                key={s}
                className={`btn btn-sm suit-btn ${s === 'herz' || s === 'karo' ? 'suit-red' : 'suit-black'} ${suit === s ? 'btn-primary' : ''}`}
                onClick={() => setSuit(s)}
              >
                {{ karo: '♦ Schellen', herz: '♥ Herz', pik: '♠ Gras', kreuz: '♣ Eichel' }[s]}
              </button>
            ))}
        </div>
      )}
      <div className="ansage-row">
        <button className={`btn btn-sm ${tout ? 'btn-primary' : ''}`} disabled={kind !== 'wenz' && kind !== 'farbsolo' && kind !== 'farbwenz'} onClick={() => setTout(!tout)}>
          Tout (keine Stiche der Gegenseite)
        </button>
        <button
          className="btn btn-primary"
          disabled={!angebot}
          onClick={() => angebot && send({ type: 'gameAction', action: { type: 'ansage', angebot } })}
        >
          {angebot ? `${kindLabel(angebot)} spielen` : 'Ansagen'}
        </button>
        {kannWeiter && (
          <button className="btn" onClick={() => send({ type: 'gameAction', action: { type: 'ansage', angebot: null } })}>Weiter</button>
        )}
      </div>
      <small className="hint2">Erste Ansage mindestens Rufspiel, danach höher – oder „Weiter"</small>
    </div>
  );
}
