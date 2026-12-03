import type { CardInstance, ClientMessage } from '@spiel/shared';
import type { SkatAction, SkatAnnouncement, SkatGameKind, SkatPublicState } from '@spiel/skat';
import { nextReizwert, REIZWERTE } from '@spiel/skat';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCardDrag } from './useCardDrag';
import { SettlementOverlay } from './Settlement';
import { CardView } from '@spiel/ui-kit';
import { cardKeyOf, chipsFor, kindLabel, sortHandForDisplay, trumpKeysFor } from './tableHelpers';

export function Table({ state, seatIdx, send, lobby }: {
  state: SkatPublicState;
  seatIdx: number | null;
  send: (m: ClientMessage) => void;
  lobby: { players: { name: string; isAi: boolean; connected: boolean }[] } | null;
}) {
  const [sortMode, setSortMode] = useState<'none' | 'sorted' | 'manual'>('none');
  const [manualOrder, setManualOrder] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [showSettlement, setShowSettlement] = useState(false);
  const settlementShownFor = useRef('');

  useEffect(() => {
    setSortMode('none');
    setManualOrder([]);
    setSelected([]);
  }, [state.gameId, state.roundGameNo]);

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

  const trumpKeys = useMemo(() => trumpKeysFor(state.announcement), [state.announcement]);
  const klassisch = state.announcement?.kind !== 'null';
  const displayHand = useMemo(() => {
    const hand = state.myHand;
    if (sortMode === 'none') return hand;
    if (sortMode === 'sorted') return sortHandForDisplay(hand, trumpKeys, klassisch);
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
  }, [state.myHand, trumpKeys, klassisch, sortMode, manualOrder]);

  const drueckenMode = state.phase === 'skataufnahme' && state.declarer === seatIdx && state.skat !== null;
  const sortingAllowed = state.phase === 'spielen'
    && state.currentTrick.length === 0
    && !state.trickResolved
    && state.tricks.length === 0;

  const reorder = useCallback((from: number, gap: number) => {
    setSortMode('manual');
    const keys = displayHand.map(cardKeyOf);
    const [item] = keys.splice(from, 1);
    if (item) keys.splice(gap > from ? gap - 1 : gap, 0, item);
    setManualOrder(keys);
  }, [displayHand]);

  const { dragIndex, overGap, onPointerDown } = useCardDrag(sortingAllowed, reorder);
  const trumpSet = useMemo(() => new Set(trumpKeys), [trumpKeys]);

  const toggleSelect = useCallback((id: string) => {
    setSelected((sel) => {
      if (sel.includes(id)) return sel.filter((s) => s !== id);
      if (sel.length >= 2) return [sel[1]!, id];
      return [...sel, id];
    });
  }, []);

  if (seatIdx === null) return <div className="table">Beitreten…</div>;
  const rel = (i: number) => (i - seatIdx + 3) % 3; // 0=self, 1=links, 2=rechts
  const posOf = (i: number) => ({ 0: 'bottom', 1: 'left', 2: 'right' })[rel(i) as 0 | 1 | 2];
  const players = state.players;
  const isMyTurn = state.activePlayer === seatIdx;
  const lastTrickWinnerName = state.lastTrick && state.trickWinner !== null
    ? players[state.trickWinner]?.name
    : null;

  return (
    <div className="table">
      <div className="table-grid">
        {[0, 1, 2].map((i) => (
          <div key={i} className={`seat seat-${posOf(i)} ${state.activePlayer === i ? 'active-turn' : ''}`}>
            <div className="seat-name">
              <span className="avatar" aria-hidden="true">{(players[i]?.name ?? '?').charAt(0).toUpperCase()}</span>
              <span>{players[i]?.name}</span>
              {lobby?.players[i]?.isAi ? <span title="KI-Spieler" aria-label="KI-Spieler">🤖</span> : null}
              {state.declarer === i ? <span title="Alleinspieler" aria-label="Alleinspieler">♠</span> : null}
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
            <div className="seat-tricks">
              {(state.tricksTaken[i] ?? 0)} Stiche · {state.eyes[i] ?? 0} Augen
            </div>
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
          <StatusLine state={state} seatIdx={seatIdx} />
        </div>

        {state.lastTrick && state.lastTrick.length === 3 && (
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
      {drueckenMode && (
        <div className="hand-tools">
          <small className="hint2">Wähle zwei Karten zum Drücken ({selected.length}/2)</small>
        </div>
      )}

      <div className={`hand ${sortingAllowed ? 'sorting' : ''}`}>
        {displayHand.map((c, idx) => {
          const id = cardKeyOf(c);
          const playable = state.playable.includes(id);
          const dragging = dragIndex === idx;
          const gapBefore = dragIndex !== null && overGap === idx;
          const gapAfter = dragIndex !== null && idx === displayHand.length - 1 && overGap === displayHand.length;
          const isSelected = selected.includes(id);
          const click = drueckenMode
            ? () => toggleSelect(id)
            : playable && isMyTurn
              ? () => send({ type: 'gameAction', action: { type: 'playCard', cardId: id } satisfies SkatAction })
              : undefined;
          return (
            <div
              key={id}
              data-drag-index={idx}
              onPointerDown={(e) => onPointerDown(e, idx)}
              className={`hand-slot ${dragging ? 'dragging' : ''} ${gapBefore ? 'gap-before' : ''} ${gapAfter ? 'gap-after' : ''} ${isSelected ? 'selected-card' : ''}`}
            >
              <CardView
                card={c}
                playable={playable || drueckenMode}
                isTrump={trumpSet.has(`${c.suit}-${c.rank}`)}
                selected={isSelected}
                onClick={click}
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
        selected={selected}
        clearSelected={() => setSelected([])}
        onShowSettlement={() => setShowSettlement(true)}
      />

      {showSettlement && state.result && <SettlementOverlay state={state} seatIdx={seatIdx} onClose={() => setShowSettlement(false)} />}
    </div>
  );
}

function StatusLine({ state, seatIdx }: { state: SkatPublicState; seatIdx: number }) {
  const chips: { label: string; em?: boolean }[] = [];
  if (state.phase === 'reizen' && state.reiz) {
    const r = state.reiz;
    chips.push({
      label: r.wert > 0 ? `Reizwert ${r.wert}` : 'Reizen läuft',
      em: true,
    });
    if (r.aus.length > 0) chips.push({ label: `aus: ${r.aus.map((s) => state.players[s]?.name ?? '?').join(', ')}` });
    if (r.vorhandUebernehmen) chips.push({ label: 'Vorhand darf übernehmen', em: true });
  }
  if (state.announcement) chips.push({ label: kindLabel(state.announcement), em: true });
  if (state.kontra) chips.push({ label: state.re ? 'Kontra! Re!' : 'Kontra!', em: true });
  if (state.declarer === seatIdx && state.skat && state.phase !== 'beendet') {
    chips.push({ label: `Skat: ${state.skat.map((c) => `${suitSym(c)}${rankSym(c)}`).join(' ')}` });
  }
  return (
    <div className="status">
      {chips.map((c, i) => <span key={i} className={`status-chip ${c.em ? 'em' : ''}`}>{c.label}</span>)}
    </div>
  );
}

function suitSym(c: CardInstance): string {
  return { kreuz: '♣', pik: '♠', herz: '♥', karo: '♦' }[c.suit] ?? '?';
}

function rankSym(c: CardInstance): string {
  return { ass: 'A', zehn: '10', koenig: 'K', dame: 'D', bube: 'B', neun: '9', acht: '8', sieben: '7' }[c.rank] ?? '?';
}

function ActionBar({ state, seatIdx, send, lobby, selected, clearSelected, onShowSettlement }: {
  state: SkatPublicState;
  seatIdx: number;
  send: (m: ClientMessage) => void;
  lobby: { players: { name: string; isAi: boolean; connected: boolean }[] } | null;
  selected: string[];
  clearSelected: () => void;
  onShowSettlement: () => void;
}) {
  const act = (action: SkatAction) => send({ type: 'gameAction', action });

  if (state.phase === 'beendet' && state.result) {
    const r = state.result;
    return (
      <div className="actionbar">
        <div className="result">
          <strong>{r.gewonnen ? 'Gewonnen' : 'Verloren'}{r.ramsch ? ' (Ramsch)' : ''}</strong>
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

  if (state.phase === 'reizen') {
    return <div className="actionbar"><ReizPrompt state={state} seatIdx={seatIdx} act={act} /></div>;
  }

  if (state.phase === 'skataufnahme') {
    return (
      <div className="actionbar">
        <SkatPrompt state={state} seatIdx={seatIdx} act={act} selected={selected} clearSelected={clearSelected} />
      </div>
    );
  }

  if (state.phase === 'ansagen') {
    return <div className="actionbar"><AnsagePrompt state={state} seatIdx={seatIdx} act={act} /></div>;
  }

  // Spielen
  const isMyTurn = state.activePlayer === seatIdx;
  return (
    <div className="actionbar">
      <div className="ansagen">
        {!state.kontra && state.tricks.length === 0 && state.declarer !== seatIdx && (
          <button className="btn btn-announce" onClick={() => act({ type: 'kontra' })} title="Kontra ansagen (verdoppelt den Spielwert)">
            Kontra!
          </button>
        )}
        {state.kontra && !state.re && state.tricks.length === 0 && state.declarer === seatIdx && (
          <button className="btn btn-announce" onClick={() => act({ type: 're' })} title="Re ansagen (verdoppelt erneut)">
            Re!
          </button>
        )}
      </div>
      <div className="hint">
        {isMyTurn ? 'Du bist am Zug.' : `${state.players[state.activePlayer ?? 0]?.name} ist am Zug.`}
        {lobby?.players[seatIdx]?.isAi ? ' (KI spielt für dich)' : ''}
      </div>
    </div>
  );
}

function ReizPrompt({ state, seatIdx, act }: { state: SkatPublicState; seatIdx: number; act: (a: SkatAction) => void }) {
  const r = state.reiz;
  if (!r) return <div className="hint2">Reizen läuft…</div>;
  const amZug = state.activePlayer === seatIdx;
  const naechster = nextReizwert(r.wert);
  const kannBieten = naechster > 0 && REIZWERTE.includes(naechster);

  if (!amZug) {
    return <div className="hint2">{state.players[state.activePlayer ?? 0]?.name} ist am Reizen{r.offen ? ` – Angebot ${r.wert}` : ''}…</div>;
  }

  if (r.vorhandUebernehmen) {
    return (
      <div className="prompt">
        <span>Beide passten ohne Gebot – übernimmst du das Spiel?</span>
        <button className="btn btn-primary" onClick={() => act({ type: 'uebernehmen' })}>Übernehmen</button>
        <button className="btn" onClick={() => act({ type: 'einpassen' })}>Einpassen (Ramsch)</button>
      </div>
    );
  }

  if (r.offen) {
    return (
      <div className="prompt">
        <span>Angebot {r.wert}:</span>
        <button className="btn btn-primary" onClick={() => act({ type: 'halten' })}>Halten {r.wert}</button>
        <button className="btn" onClick={() => act({ type: 'passe' })}>Passe</button>
      </div>
    );
  }

  return (
    <div className="prompt">
      <span>{r.wert > 0 ? `Letztes Angebot ${r.wert}:` : 'Reizen:'}</span>
      {kannBieten && (
        <button className="btn btn-primary" onClick={() => act({ type: 'bieten', wert: naechster })}>Bieten {naechster}</button>
      )}
      <button className="btn" onClick={() => act({ type: 'passe' })}>Passe</button>
      <small className="hint2">{kannBieten ? 'nächster gültiger Reizwert' : 'kein höherer Reizwert möglich'}</small>
    </div>
  );
}

function SkatPrompt({ state, seatIdx, act, selected, clearSelected }: {
  state: SkatPublicState;
  seatIdx: number;
  act: (a: SkatAction) => void;
  selected: string[];
  clearSelected: () => void;
}) {
  if (state.declarer !== seatIdx) {
    return <div className="hint2">{state.players[state.declarer ?? 0]?.name} entscheidet über Skat/Hand…</div>;
  }
  if (state.skat === null) {
    return (
      <div className="prompt">
        <span>Skat aufnehmen oder Hand spielen?</span>
        <button className="btn btn-primary" onClick={() => act({ type: 'skatAufnehmen' })}>Skat aufnehmen</button>
        <button className="btn" onClick={() => act({ type: 'hand' })} title="Skat bleibt liegen (+1 Gewinnstufe)">
          Hand spielen
        </button>
      </div>
    );
  }
  return (
    <div className="prompt">
      <span>Zwei Karten drücken ({selected.length}/2):</span>
      <button
        className="btn btn-primary"
        disabled={selected.length !== 2}
        onClick={() => { act({ type: 'druecken', karten: [...selected] }); clearSelected(); }}
      >
        Drücken
      </button>
      <button className="btn" onClick={clearSelected} disabled={selected.length === 0}>Auswahl löschen</button>
    </div>
  );
}

function AnsagePrompt({ state, seatIdx, act }: { state: SkatPublicState; seatIdx: number; act: (a: SkatAction) => void }) {
  const [kind, setKind] = useState<SkatGameKind | null>(null);
  const [suit, setSuit] = useState<'karo' | 'herz' | 'pik' | 'kreuz' | null>(null);
  const [hand, setHand] = useState(false);
  const [schneider, setSchneider] = useState(false);
  const [schwarz, setSchwarz] = useState(false);
  const [ouvert, setOuvert] = useState(false);

  if (state.declarer !== seatIdx) {
    return <div className="hint2">{state.players[state.declarer ?? 0]?.name} sagt das Spiel an…</div>;
  }

  const istHand = state.skat === null;
  const kannAnsagen = kind !== null && (kind !== 'farbe' || suit !== null);
  const ann: SkatAnnouncement | null = kannAnsagen
    ? {
        kind,
        suit: kind === 'farbe' ? suit! : undefined,
        hand: istHand,
        ouvert: istHand && ouvert,
        schneiderAngek: istHand && (schneider || ouvert),
        schwarzAngek: istHand && (schwarz || ouvert),
      }
    : null;

  return (
    <div className="prompt prompt-ansage">
      <span>Spiel ansagen:</span>
      <div className="ansage-row">
        {(['karo', 'herz', 'pik', 'kreuz'] as const).map((s) => (
          <button
            key={s}
            className={`btn suit-btn ${s === 'herz' || s === 'karo' ? 'suit-red' : 'suit-black'} ${kind === 'farbe' && suit === s ? 'btn-primary' : ''}`}
            onClick={() => { setKind('farbe'); setSuit(s); }}
          >
            {{ karo: '♦ Karo', herz: '♥ Herz', pik: '♠ Pik', kreuz: '♣ Kreuz' }[s]}
          </button>
        ))}
        <button className={`btn ${kind === 'grand' ? 'btn-primary' : ''}`} onClick={() => { setKind('grand'); setSuit(null); }}>Grand</button>
        <button className={`btn ${kind === 'null' ? 'btn-primary' : ''}`} onClick={() => { setKind('null'); setSuit(null); }}>Null</button>
      </div>
      {istHand && kind !== null && kind !== 'ramschen' && (
        <div className="ansage-row">
          <button className={`btn btn-sm ${schneider ? 'btn-primary' : ''}`} disabled={ouvert} onClick={() => setSchneider((v) => !v)}>
            Schneider angesagt
          </button>
          <button className={`btn btn-sm ${schwarz ? 'btn-primary' : ''}`} disabled={ouvert} onClick={() => setSchwarz((v) => !v)}>
            Schwarz angesagt
          </button>
          <button className={`btn btn-sm ${ouvert ? 'btn-primary' : ''}`} onClick={() => setOuvert((v) => !v)}>
            Ouvert
          </button>
        </div>
      )}
      <button
        className="btn btn-primary"
        disabled={!ann}
        onClick={() => ann && act({ type: 'ansage', announcement: ann })}
      >
        {kind ? `${kindLabel(ann)} ansagen` : 'Ansagen'}
      </button>
      <small className="hint2">
        {istHand ? 'Handspiel: Skat bleibt liegen (+1 Stufe)' : 'Nach der Skataufnahme sind Ansagen nur bei Hand möglich'}
      </small>
    </div>
  );
}
