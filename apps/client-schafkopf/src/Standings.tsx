import type { PlayerStanding } from '@spiel/shared';

export function StandingsTable({ standings, meSeat }: { standings: PlayerStanding[]; meSeat?: number | null }) {
  const sorted = [...standings].sort((a, b) => b.points - a.points || b.wins - a.wins);
  return (
    <table className="standings">
      <thead>
        <tr>
          <th>Spieler</th>
          <th>Spiele</th>
          <th>Siege</th>
          <th>Soli</th>
          <th>Punkte</th>
        </tr>
      </thead>
      <tbody>
        {sorted.map((st) => (
          <tr key={st.seat} className={st.seat === meSeat ? 'is-me' : ''}>
            <td>{st.name}</td>
            <td>{st.games}</td>
            <td>{st.wins}</td>
            <td>{(st.extra?.solos ?? 0) > 0 ? `${st.extra?.soloWins ?? 0}/${st.extra?.solos}` : '–'}</td>
            <td className={`points ${st.points > 0 ? 'pos' : st.points < 0 ? 'neg' : ''}`}>
              {st.points > 0 ? '+' : ''}{st.points}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function StandingsModal({ standings, seatIdx, onClose }: { standings: PlayerStanding[]; seatIdx: number | null; onClose: () => void }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Tabelle" onClick={(e) => e.stopPropagation()}>
        <h3>Tabelle</h3>
        <StandingsTable standings={standings} meSeat={seatIdx} />
        <button className="btn" onClick={onClose}>Schließen</button>
      </div>
    </div>
  );
}
