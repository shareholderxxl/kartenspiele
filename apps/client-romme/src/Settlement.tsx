import type { RommePublicState } from '@spiel/romme';
import { CardView } from '@spiel/ui-kit';
import { StandingsTable } from './Standings';
import { formatScore, meldLabel } from './tableHelpers';

export function SettlementOverlay({ state, onClose, seatIdx }: { state: RommePublicState; onClose: () => void; seatIdx: number | null }) {
  const result = state.result;
  if (!result) return null;
  const totals = state.handSizes.map((_, i) => (state.totalScores[i] ?? 0) + (result.scores[i] ?? 0));

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal settlement-modal" onClick={(e) => e.stopPropagation()}>
        <h3>
          {state.players[result.gewinner]?.name} gewinnt{result.rumme ? ' mit Rummé' : ''}
          {' · '}Erstmeldung ab {state.profile.erstWert} Punkten
        </h3>

        <div className="settlement-grid">
          {state.handSizes.map((_, i) => (
            <div className="settle-col" key={i}>
              <div className="settle-head">
                <span className="settle-name">{state.players[i]?.name}</span>
                {i === result.gewinner && <span className="badge badge-re">raus</span>}
              </div>
              <div className="settle-eyes">{result.restPunkte[i] ?? 0} Restpunkte</div>
              {(state.meldungen[i]?.length ?? 0) > 0 && (
                <div className="settle-tricks">
                  {(state.meldungen[i] ?? []).map((m, k) => (
                    <div key={k} className="settle-trick" title={meldLabel(m)}>
                      {m.cards.map((cc, x) => <CardView key={x} card={cc} mini />)}
                    </div>
                  ))}
                </div>
              )}
              <div className={`settle-score ${result.scores[i]! > 0 ? 'pos' : result.scores[i]! < 0 ? 'neg' : ''}`}>
                {formatScore(result.scores[i] ?? 0)}
              </div>
              <div className="settle-total">Liste gesamt: <b className={totals[i]! >= 0 ? 'pos' : 'neg'}>{formatScore(totals[i] ?? 0)}</b></div>
            </div>
          ))}
        </div>

        <div className="settle-breakdown">
          <h4>Rundenwertung</h4>
          {result.breakdown.map((b, k) => (
            <div key={k} className="bd-row">
              <span>{b.label}</span>
              <b className={b.value >= 0 ? 'pos' : 'neg'}>{b.value > 0 ? '+' : ''}{b.value}</b>
            </div>
          ))}
          <div className="bd-row bd-sum">
            <span>Restkarten gesamt</span>
            <b>{result.restPunkte.reduce((a, b) => a + b, 0)}</b>
          </div>
          {result.details.map((d, k) => (
            <div key={`d-${k}`} className="bd-row bd-row-special"><span>{d}</span></div>
          ))}
        </div>

        {state.standings && state.standings.some((e) => e.games > 0) && (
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
