import type { CardInstance, ClientMessage, Suit } from '@spiel/shared';
import type { MauMauAction, MauMauPublicState } from '@spiel/maumau';
import { RANK_LABELS, cardId } from '@spiel/maumau';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SettlementOverlay } from './Settlement';
import { CardView } from '@spiel/ui-kit';
import { sortHandForDisplay } from './tableHelpers';

export function Table({ state, seatIdx, send, lobby }: {
  state: MauMauPublicState;
  seatIdx: number | null;
  send: (m: ClientMessage) => void;
  lobby: { players: { name: string; isAi: boolean; connected: boolean }[] } | null;
}) {
  const [wishFor, setWishFor] = useState<string | null>(null);
  const [showSettlement, setShowSettlement] = useState(false);
  const settlementShownFor = useRef('');

  useEffect(() => { setWishFor(null); }, [state.gameId, state.roundGameNo]);

  const settlementTag = state.phase === 'beendet' && state.result ? `${state.gameId}-${state.roundGameNo}` : '';
  useEffect(() => {
    if (!settlementTag || settlementShownFor.current === settlementTag) return;
    settlementShownFor.current = settlementTag;
    const t = setTimeout(() => setShowSettlement(true), 1500);
    return () => clearTimeout(t);
  }, [settlementTag]);

  const hand = useMemo(() => sortHandForDisplay(state.myHand), [state.myHand]);
  const isMyTurn = state.activePlayer === seatIdx;
  const meinZug = isMyTurn && state.phase === 'spielen';

  const act = useCallback((a: MauMauAction) => send({ type: 'gameAction', action: a }), [send]);

  const playCard = useCallback((c: CardInstance) => {
    const id = cardId(c);
    const flags: Partial<Extract<MauMauAction, { type: 'play' }>> = {};
    if (state.myHand.length === 2) flags.mau = true;
    if (state.myHand.length === 1) flags.mauMau = true;
    if (c.rank === 'bube') {
      setWishFor(id);
      return;
    }
    act({ type: 'play', cardId: id, ...flags });
  }, [act, state.myHand.length]);

  const playWish = useCallback((suit: Suit) => {
    if (!wishFor) return;
    const flags: Partial<Extract<MauMauAction, { type: 'play' }>> = {};
    if (state.myHand.length === 2) flags.mau = true;
    if (state.myHand.length === 1) flags.mauMau = true;
    act({ type: 'play', cardId: wishFor, wish: suit, ...flags });
    setWishFor(null);
  }, [act, state.myHand.length, wishFor]);

  if (seatIdx === null) return <div className="table">Beitreten…</div>;
  const n = state.handSizes.length;
  const rel = (i: number) => (i - seatIdx + n) % n;
  const posOf = (i: number): string => {
    if (rel(i) === 0) return 'bottom';
    if (n === 2) return 'top';
    if (n === 3) return rel(i) === 1 ? 'left' : 'right';
    return ({ 1: 'left', 2: 'top', 3: 'right' } as Record<number, string>)[rel(i)] ?? 'top';
  };

  return (
    <div className="table">
      <div className="table-grid">
        {Array.from({ length: n }, (_, i) => (
          <div key={i} className={`seat seat-${posOf(i)} ${state.activePlayer === i ? 'active-turn' : ''}`}>
            <div className="seat-name">
              <span className="avatar" aria-hidden="true">{(state.players[i]?.name ?? '?').charAt(0).toUpperCase()}</span>
              <span>{state.players[i]?.name}</span>
              {lobby?.players[i]?.isAi ? <span title="KI-Spieler" aria-label="KI-Spieler">🤖</span> : null}
              {state.nachZiehen && state.activePlayer === i ? <span title="Nach dem Ziehen">🂠</span> : null}
            </div>
            <div className="seat-cards">
              {posOf(i) === 'bottom'
                ? null
                : Array.from({ length: state.handSizes[i] ?? 0 }).map((_, k) => <div key={k} className="card back small" />)}
            </div>
            <div className="seat-tricks">{state.handSizes[i] ?? 0} Karten</div>
          </div>
        ))}

        {state.letzteWuerfe.length > 0 && (
          <div className="last-trick-corner wurf-historie" title="Zuletzt gespielte Karten">
            <span className="lt-label">Zuletzt gespielt</span>
            <div className="lt-cards">
              {state.letzteWuerfe.slice(0, 4).map((cc, k) => (
                <CardView key={`${cc.suit}-${cc.rank}-${cc.copy}-${k}`} card={cc} mini rankLabels={RANK_LABELS} />
              ))}
            </div>
          </div>
        )}

        <div className="center">
          <div className="pile-area">
            <div className="pile">
              <span className="lt-label">Nachziehen ({state.drawCount})</span>
              <div className="card back" />
            </div>
            <div className="pile">
              <span className="lt-label">Ablage</span>
              {state.discardTop && (
                <CardView card={state.discardTop} rankLabels={RANK_LABELS} />
              )}
            </div>
          </div>
          <StatusLine state={state} />
        </div>
      </div>

      {wishFor && (
        <div className="modal-backdrop" onClick={() => setWishFor(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Farbe wünschen</h3>
            <div className="suit-choice-row">
              {(['karo', 'herz', 'pik', 'kreuz'] as Suit[]).map((s) => (
                <button
                  key={s}
                  className={`btn suit-btn ${s === 'herz' || s === 'karo' ? 'suit-red' : 'suit-black'}`}
                  onClick={() => playWish(s)}
                >
                  {{ karo: '♦ Karo', herz: '♥ Herz', pik: '♠ Pik', kreuz: '♣ Kreuz' }[s]}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="hand">
        {hand.map((c) => {
          const id = cardId(c);
          const playable = state.playable.includes(id);
          return (
            <div key={id} className="hand-slot">
              <CardView
                card={c}
                playable={playable && meinZug}
                rankLabels={RANK_LABELS}
                onClick={playable && meinZug ? () => playCard(c) : undefined}
              />
            </div>
          );
        })}
      </div>

      <ActionBar state={state} seatIdx={seatIdx} act={act} lobby={lobby} send={send} onShowSettlement={() => setShowSettlement(true)} />
      {showSettlement && state.result && (
        <SettlementOverlay state={state} seatIdx={seatIdx} onClose={() => setShowSettlement(false)} />
      )}
    </div>
  );
}

function StatusLine({ state }: { state: MauMauPublicState }) {
  const chips: { label: string; em?: boolean }[] = [];
  if (state.wish) chips.push({ label: `Wunsch: ${state.wish}`, em: true });
  if (state.pendingDraw > 0) chips.push({ label: `${state.pendingDraw} Strafkarten offen`, em: true });
  if (state.pendingSkip > 0) chips.push({ label: 'Aussetzer offen' });
  if (state.direction === -1) chips.push({ label: 'Richtung: gegen Uhrzeigersinn' });
  if (state.nachZiehen) chips.push({ label: 'Gezogene Karte kann gelegt werden', em: true });
  if (state.mauAn) chips.push({ label: 'Mau!', em: true });
  return (
    <div className="status">
      {chips.map((c, i) => <span key={i} className={`status-chip ${c.em ? 'em' : ''}`}>{c.label}</span>)}
    </div>
  );
}

function ActionBar({ state, seatIdx, act, lobby, onShowSettlement, send }: {
  state: MauMauPublicState;
  seatIdx: number;
  act: (a: MauMauAction) => void;
  lobby: { players: { name: string; isAi: boolean; connected: boolean }[] } | null;
  onShowSettlement: () => void;
  send: (m: ClientMessage) => void;
}) {
  const isMyTurn = state.activePlayer === seatIdx;

  if (state.phase === 'beendet' && state.result) {
    return (
      <div className="actionbar">
        <div className="result">
          <strong>Gewinner: {state.players[state.result.gewinner]?.name}</strong>
          {' · '}Restpunkte {state.result.restPunkte.join(' : ')}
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

  return (
    <div className="actionbar">
      <div className="ansagen">
        {isMyTurn && state.nachZiehen && (
          <>
            <button className="btn btn-primary" onClick={() => act({ type: 'pass' })}>Passen</button>
            <small className="hint2">Oder die gezogene Karte legen (Klick auf die Handkarte)</small>
          </>
        )}
        {isMyTurn && !state.nachZiehen && (
          <button
            className="btn"
            onClick={() => act({ type: 'draw' })}
            title={state.pendingDraw > 0 ? `${state.pendingDraw} Strafkarten ziehen` : 'Karte ziehen'}
          >
            {state.pendingDraw > 0 ? `Ziehen (${state.pendingDraw})` : 'Ziehen'}
          </button>
        )}
        {state.mauAn && isMyTurn && <span className="announce-chip chip-absage">Mau! rufen</span>}
      </div>
      <div className="hint">
        {state.phase === 'spielen'
          ? isMyTurn
            ? 'Du bist am Zug.'
            : `${state.players[state.activePlayer ?? 0]?.name} ist am Zug.`
          : 'Runde beendet.'}
        {lobby?.players[seatIdx]?.isAi ? ' (KI spielt für dich)' : ''}
      </div>
    </div>
  );
}
