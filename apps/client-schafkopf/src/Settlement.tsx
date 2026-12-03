import type { SchafkopfPublicState } from '@spiel/schafkopf';
import { CardView } from '@spiel/ui-kit';
import { BAYERISCH_LABELS } from '@spiel/schafkopf';
import { StandingsTable } from './Standings';
import { formatScore, kindLabel, suitName } from './tableHelpers';

export function SettlementOverlay({ state, onClose, seatIdx }: { state: SchafkopfPublicState; onClose: () => void; seatIdx: number | null }) {
  const result = state.result;
  if (!result) return null;

  const rows = [0, 1, 2, 3].map((i) => {
    const tricks = state.tricks.filter((t) => t.some((pc) => pc.playerIdx === i));
    void tricks;
    return { i, eyes: state.eyes[i] ?? 0, tricks: state.tricksTaken[i] ?? 0 };
  });
  const totals = [0, 1, 2, 3].map((i) => (state.totalScores[i] ?? 0) + (result.scores[i] ?? 0));

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal settlement-modal" onClick={(e) => e.stopPropagation()}>
        <h3>
          {result.ramsch
            ? `Ramsch – Verlierer: ${state.players[result.ramschVerlierer]?.name ?? '?'}`
            : result.sie
              ? 'Sie!'
              : result.gewonnen
                ? 'Spielerpartei gewinnt'
                : 'Gegenseite gewinnt'}
          {' · '}{kindLabel(result.angebot)}{state.gerufen ? ` · gerufen: ${suitName(state.gerufen)}` : ''}
        </h3>

        <div className="settlement-grid">
          {rows.map((r) => (
            <div className="settle-col" key={r.i}>
              <div className="settle-head">
                <span className="settle-name">{state.players[r.i]?.name}</span>
                {result.declarer === r.i && <span className="badge badge-re">Allein</span>}
                {result.partner === r.i && <span className="badge badge-re">Partner</span>}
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
          <h4>Wertung (Turniertarif)</h4>
          {result.breakdown.map((b, k) => (
            <div key={k} className="bd-row">
              <span>{b.label}</span>
              <b>{b.value}</b>
            </div>
          ))}
          <div className="bd-row bd-sum">
            <span>Augen</span>
            <b>{result.spielerAugen} : {result.gegnerAugen}</b>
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

export function TrickCards({ trick }: { trick: { playerIdx: number; card: import('@spiel/shared').CardInstance }[] }) {
  return (
    <div className="settle-trick">
      {trick.map((pc, c) => <CardView key={c} card={pc.card} mini theme="bayerisch" rankLabels={BAYERISCH_LABELS} />)}
    </div>
  );
}
