import type { PublicGameState } from '@spiel/doppelkopf';
import { CardView } from '@spiel/ui-kit';
import { StandingsTable } from './Standings';

export function SettlementOverlay({ state, onClose, seatIdx }: { state: PublicGameState; onClose: () => void; seatIdx: number | null }) {
  const result = state.result;
  if (!result) return null;
  const tricksFull = state.tricksFull ?? [];
  const solo = result.solo;

  const rows = [0, 1, 2, 3].map((i) => {
    const tricks = tricksFull.filter((t) => t.winner === i);
    const eyes = tricks.reduce((s, t) => s + t.eyes, 0);
    const party = solo
      ? (i === state.soloist ? 'Solist' : 'Kontra')
      : (state.partyKnown[i] === 're' ? 'Re' : 'Kontra');
    return { i, tricks, eyes, party };
  });

  const totals = [0, 1, 2, 3].map((i) => (state.totalScores[i] ?? 0) + (result.scores[i] ?? 0));
  const scoreSum = result.scores.reduce((a, b) => a + b, 0);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal settlement-modal" onClick={(e) => e.stopPropagation()}>
        <h3>
          {result.winner === 're' ? 'Re gewinnt' : result.winner === 'kontra' ? 'Kontra gewinnt' : 'Keine Partei hat ihr Ziel erreicht'}
          {' · '}
          {state.reEyes ?? 0} : {state.kontraEyes ?? 0} Augen
        </h3>

        <div className="settlement-grid">
          {rows.map((r) => (
            <div className="settle-col" key={r.i}>
              <div className="settle-head">
                <span className="settle-name">{state.players[r.i]?.name}</span>
                <span className={`badge ${r.party === 'Re' || r.party === 'Solist' ? 'badge-re' : 'badge-kontra'}`}>{r.party}</span>
              </div>
              <div className="settle-eyes">{r.eyes} Augen · {r.tricks.length} Stiche</div>
              <div className="settle-tricks">
                {r.tricks.map((t, k) => (
                  <div className="settle-trick" key={k} title={`Stich ${k + 1}: ${t.eyes} Augen`}>
                    {t.cards.map((pc, c) => <CardView key={c} card={pc.card} mini />)}
                    <span className="settle-eyes-sm">{t.eyes}</span>
                  </div>
                ))}
                {r.tricks.length === 0 && <div className="hint2">keine Stiche</div>}
              </div>
              <div className={`settle-score ${result.scores[r.i]! > 0 ? 'pos' : result.scores[r.i]! < 0 ? 'neg' : ''}`}>
                {result.scores[r.i]! > 0 ? '+' : ''}{result.scores[r.i]}
              </div>
              <div className="settle-total">Liste gesamt: <b className={totals[r.i]! >= 0 ? 'pos' : 'neg'}>{totals[r.i]! > 0 ? '+' : ''}{totals[r.i]}</b></div>
            </div>
          ))}
        </div>

        <div className="settle-breakdown">
          <h4>Spielpunkte (TSR 7.2)</h4>
          {result.breakdown.length === 0 && <div className="hint2">Keine Punkte vergeben.</div>}
          {result.breakdown.filter((b) => b.kind !== 'special').map((b, k) => (
            <div key={k} className="bd-row">
              <span>{b.label}</span>
              <b className={b.value >= 0 ? 'pos' : 'neg'}>{b.value > 0 ? '+' : ''}{b.value}</b>
            </div>
          ))}
          {result.breakdown.some((b) => b.kind === 'special') && (
            <>
              <div className="bd-group">Sonderpunkte (TSR 7.2.3):</div>
              {result.breakdown.filter((b) => b.kind === 'special').map((b, k) => (
                <div key={k} className="bd-row bd-row-special">
                  <span>{b.label}</span>
                  <b className={b.value >= 0 ? 'pos' : 'neg'}>{b.value > 0 ? '+' : ''}{b.value}</b>
                </div>
              ))}
              <div className="bd-row bd-sub">
                <span>Sonderpunkte gesamt</span>
                <b>{result.breakdown.filter((b) => b.kind === 'special').reduce((a, b) => a + b.value, 0)}</b>
              </div>
            </>
          )}
          {result.uncountedSpecials.length > 0 && (
            <>
              <div className="bd-group bd-muted-group">Nicht gewertete Sonderpunkte (Solo, TSR 7.2.4):</div>
              {result.uncountedSpecials.map((sp, k) => (
                <div key={k} className="bd-row bd-row-uncounted">
                  <span>{sp.label}{sp.playerIdx !== null ? ` – ${state.players[sp.playerIdx]?.name ?? ''}` : ''}</span>
                  <i className="hint2">nicht gewertet</i>
                </div>
              ))}
            </>
          )}
          {result.breakdown.length > 0 && (
            <div className="bd-row bd-sum">
              <span>Spielwert</span>
              <b>{result.gameValue}</b>
            </div>
          )}
          {scoreSum !== 0 && <div className="hint2">Hinweis: Quersumme {scoreSum} (durch Strafpunkte bedingte Ausnahme, TSR 7.3.3)</div>}
        </div>

        {state.standings && state.standings.some((entry) => entry.games > 0) && (
          <div className="standings-card">
            <h4>Punktestand</h4>
            <StandingsTable standings={state.standings} meSeat={seatIdx} />
          </div>
        )}

        <button className="btn btn-primary" onClick={onClose}>Schließen</button>
      </div>
    </div>
  );
}
