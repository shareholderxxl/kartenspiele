import type { CardInstance, ClientMessage } from '@spiel/shared';
import type { RommeAction, RommeMeldung, RommePublicState } from '@spiel/romme';
import { cardId, cardValue } from '@spiel/romme';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SettlementOverlay } from './Settlement';
import { CardView } from '@spiel/ui-kit';
import { sortHand } from './tableHelpers';

export function Table({ state, seatIdx, send, lobby }: {
  state: RommePublicState;
  seatIdx: number | null;
  send: (m: ClientMessage) => void;
  lobby: { players: { name: string; isAi: boolean; connected: boolean }[] } | null;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [showSettlement, setShowSettlement] = useState(false);
  const settlementShownFor = useRef('');

  useEffect(() => { setSelected([]); }, [state.gameId, state.roundGameNo, state.activePlayer]);

  const settlementTag = state.phase === 'beendet' && state.result ? `${state.gameId}-${state.roundGameNo}` : '';
  useEffect(() => {
    if (!settlementTag || settlementShownFor.current === settlementTag) return;
    settlementShownFor.current = settlementTag;
    const t = setTimeout(() => setShowSettlement(true), 1500);
    return () => clearTimeout(t);
  }, [settlementTag]);

  const hand = useMemo(() => sortHand(state.myHand), [state.myHand]);
  const isMyTurn = state.activePlayer === seatIdx;
  const act = useCallback((a: RommeAction) => send({ type: 'gameAction', action: a }), [send]);

  const toggle = useCallback((id: string) => {
    setSelected((sel) => (sel.includes(id) ? sel.filter((s) => s !== id) : [...sel, id]));
  }, []);

  const alleMeldungen: RommeMeldung[] = useMemo(() => state.meldungen.flat(), [state.meldungen]);

  if (seatIdx === null) return <div className="table">Beitreten…</div>;

  return (
    <div className="table">
      <div className="opponents-row">
        {state.players.map((p, i) => (
          <div key={i} className={`opponent-panel ${state.activePlayer === i ? 'active-turn' : ''} ${i === seatIdx ? 'me' : ''}`}>
            <div className="seat-name">
              <span className="avatar" aria-hidden="true">{(p.name ?? '?').charAt(0).toUpperCase()}</span>
              <span>{p.name}</span>
              {lobby?.players[i]?.isAi ? ' 🤖' : ''}
              {i === state.activePlayer ? <span className="announce-chip chip-solo">am Zug</span> : null}
            </div>
            <div className="hint2">{state.handSizes[i]} Karten{(state.meldungen[i]?.length ?? 0) > 0 ? ` · ${state.meldungen[i]!.length} Meldung(en)` : ''}</div>
            <div className="meld-areas">
              {(state.meldungen[i] ?? []).map((m, k) => (
                <div key={k} className="meld">
                  {m.cards.map((cc, x) => (
                    <CardView key={x} card={cc} mini />
                  ))}
                  {isMyTurn && selected.length === 1 && (
                    <button
                      className="btn btn-sm"
                      title="Angelegte Karte anhängen"
                      onClick={() => act({ type: 'layoff', cardId: selected[0]!, meldIndex: alleMeldungen.indexOf(m) })}
                    >
                      +
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="center">
        <div className="pile-area">
          <div className="pile">
            <span className="lt-label">Stapel ({state.drawCount})</span>
            <div className="card back" />
          </div>
          <div className="pile">
            <span className="lt-label">Ablage</span>
            {state.discardTop && <CardView card={state.discardTop} />}
          </div>
        </div>
        <div className="status">
          {state.brauchtErstmeldung && isMyTurn && (
            <span className="status-chip em">Erstmeldung ab {state.profile.erstWert} Punkten</span>
          )}
          {state.hatGezogen && isMyTurn && <span className="status-chip em">Gezogen – melden/abwerfen</span>}
        </div>
      </div>

      <div className="hand">
        {hand.map((c) => {
          const id = cardId(c);
          const isSelected = selected.includes(id);
          return (
            <div key={id} className={`hand-slot ${isSelected ? 'selected-card' : ''}`}>
              <CardView
                card={c}
                playable={isMyTurn}
                selected={isSelected}
                onClick={isMyTurn ? () => toggle(id) : undefined}
              />
            </div>
          );
        })}
      </div>

      <ActionBar
        state={state}
        seatIdx={seatIdx}
        selected={selected}
        act={act}
        send={send}
        lobby={lobby}
        clearSelected={() => setSelected([])}
        onShowSettlement={() => setShowSettlement(true)}
      />

      {showSettlement && state.result && (
        <SettlementOverlay state={state} seatIdx={seatIdx} onClose={() => setShowSettlement(false)} />
      )}
    </div>
  );
}

function ActionBar({ state, seatIdx, selected, act, send, lobby, clearSelected, onShowSettlement }: {
  state: RommePublicState;
  seatIdx: number;
  selected: string[];
  act: (a: RommeAction) => void;
  send: (m: ClientMessage) => void;
  lobby: { players: { name: string; isAi: boolean; connected: boolean }[] } | null;
  clearSelected: () => void;
  onShowSettlement: () => void;
}) {
  const isMyTurn = state.activePlayer === seatIdx;

  if (state.phase === 'beendet' && state.result) {
    return (
      <div className="actionbar">
        <div className="result">
          <strong>Gewinner: {state.players[state.result.gewinner]?.name}{state.result.rumme ? ' (Rummé)' : ''}</strong>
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
        {isMyTurn && !state.hatGezogen && (
          <>
            <button className="btn btn-primary" onClick={() => act({ type: 'draw', from: 'stock' })}>Vom Stapel ziehen</button>
            {state.discardTop && (
              <button className="btn" onClick={() => act({ type: 'draw', from: 'discard' })}>Von der Ablage nehmen</button>
            )}
          </>
        )}
        {isMyTurn && state.hatGezogen && (
          <>
            <button
              className="btn btn-primary"
              disabled={selected.length < 3}
              onClick={() => {
                act({ type: 'meld', melds: [selected] });
                clearSelected();
              }}
            >
              Melden ({selected.length} Karten)
            </button>
            <button
              className="btn"
              disabled={selected.length !== 1}
              onClick={() => {
                act({ type: 'discard', cardId: selected[0]! });
                clearSelected();
              }}
            >
              Abwerfen
            </button>
            <small className="hint2">Zum Anlegen: Karte wählen und „+" an der Meldung klicken</small>
          </>
        )}
      </div>
      <div className="hint">
        {isMyTurn ? 'Du bist am Zug.' : `${state.players[state.activePlayer ?? 0]?.name} ist am Zug.`}
        {lobby?.players[seatIdx]?.isAi ? ' (KI spielt für dich)' : ''}
        {selected.length > 0 && ` · ${selected.length} Karte(n) gewählt (${selected.map((id) => cardValue(state.myHand.find((c) => cardId(c) === id)!, state.profile.jokerWert)).reduce((a, b) => a + b, 0)} Pkt.)`}
      </div>
    </div>
  );
}
