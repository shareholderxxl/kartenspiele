import type { SkatPublicState } from '@spiel/skat';
import { CardView } from '@spiel/ui-kit';
import { StandingsTable } from './Standings';
import { formatScore, kindLabel } from './tableHelpers';

export function SettlementOverlay({ state, onClose, seatIdx }: { state: SkatPublicState; onClose: () => void; seatIdx: number | null }) {
  const result = state.result;
  if (!result) return null;

  const rows = [0, 1, 2].map((i) => ({
    i,
    eyes: state.eyes[i] ?? 0,
    tricks: state.tricksTaken[i] ?? 0,
  }));

  const totals = [0, 1, 2].map((i) => (state.totalScores[i] ?? 0) + (result.scores[i] ?? 0));

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal settlement-modal" onClick={(e) => e.stopPropagation()}>
        <h3>
          {result.ramsch
            ? `Ramsch – Verlierer: ${state.players[result.ramschVerlierer]?.name ?? '?'}`
            : result.gewonnen
              ? `Gewonnen${result.ueberreizt ? ' (überreizt)' : ''}`
              : 'Verloren'}
          {' · '}
          {kindLabel(state.announcement)}
        </h3>

        <div className="settlement-grid">
          {rows.map((r) => (
            <div className="settle-col" key={r.i}>
              <div className="settle-head">
                <span className="settle-name">{state.players[r.i]?.name}</span>
                {state.declarer === r.i && <span className="badge badge-re">Allein</span>}
                {result.ramsch && result.ramschVerlierer === r.i && <span className="badge badge-kontra">Verlierer</span>}
              </div>
              <div className="settle-eyes">{r.eyes} Augen · {r.tricks} Stiche</div>
              <div className={`settle-score ${result.scores[r.i]! > 0 ? 'pos' : result.scores[r.i]! < 0 ? 'neg' : ''}`}>
                {formatScore(result.scores[r.i] ?? 0)}
              </div>
              <div className="settle-total">Liste gesamt: <b className={totals[r.i]! >= 0 ? 'pos' : 'neg'}>{formatScore(totals[r.i] ?? 0)}</b></div>
            </div>
          ))}
        </div>

        <div className="settle-breakdown">
          <h4>Spielwert (Kern-Skatordnung)</h4>
          {result.breakdown.length === 0 && <div className="hint2">Keine Wertung (Ramsch).</div>}
          {result.breakdown.map((b, k) => (
            <div key={k} className="bd-row">
              <span>{b.label}</span>
              <b>{b.value}</b>
            </div>
          ))}
          {result.breakdown.length > 0 && (
            <>
              <div className="bd-row bd-sum">
                <span>{result.gewonnen ? 'Gewonnen' : 'Verloren'}{result.kontra ? (result.re ? ' (Kontra/Re ×4)' : ' (Kontra ×2)') : ''}</span>
                <b className={result.scores[state.declarer ?? 0]! >= 0 ? 'pos' : 'neg'}>{formatScore(result.scores[state.declarer ?? 0] ?? 0)}</b>
              </div>
              <div className="bd-row">
                <span>Spitzen</span>
                <b>{result.spitzenMit ? `mit ${result.spitzen}` : `ohne ${result.spitzen}`}</b>
              </div>
            </>
          )}
          {result.details.map((d, k) => (
            <div key={`d-${k}`} className="bd-row bd-row-special">
              <span>{d}</span>
            </div>
          ))}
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

/** Stich-Übersicht der Abrechnung (Karten des letzten Spiels). */
export function TrickCards({ trick }: { trick: { playerIdx: number; card: import('@spiel/shared').CardInstance }[] }) {
  return (
    <div className="settle-trick">
      {trick.map((pc, c) => <CardView key={c} card={pc.card} mini />)}
    </div>
  );
}
