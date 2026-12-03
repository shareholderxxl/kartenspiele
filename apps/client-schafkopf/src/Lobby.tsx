import type { AiLevel, PlayerStanding } from '@spiel/shared';
import { useState } from 'react';
import { StandingsTable } from './Standings';

interface LobbyData {
  hostName: string;
  hostSeat: number;
  aiLevel: AiLevel;
  status: 'open' | 'resume';
  players: { name: string; isAi: boolean; connected: boolean; claimed?: boolean }[];
  standings: PlayerStanding[];
  seatCount: number;
  seatOptions?: number[];
  gameConfig?: unknown;
}

export function Lobby({ lobby, gameId, seatIdx, onStart, onAiLevelChange, onClaimSeat, onSetName, onSetSeats, extra }: {
  lobby: LobbyData;
  gameId: string;
  seatIdx: number | null;
  onStart: () => void;
  onAiLevelChange: (level: AiLevel) => void;
  onClaimSeat: (seat: number) => void;
  onSetName: (name: string) => void;
  onSetSeats?: (n: number) => void;
  /** Spiel-spezifische Regeln/Schalter (z.B. Mau-Mau-Hausregeln). */
  extra?: React.ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  const filled = lobby.players.filter((p) => p.isAi).length;
  const humans = lobby.players.filter((p) => !p.isAi);
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const hasStandings = lobby.standings.some((s) => s.games > 0);
  const openSeats = lobby.players.map((p, i) => ({ p, i })).filter((x) => !x.p.isAi && !x.p.claimed);
  const mySeatPending = seatIdx === null && lobby.status === 'resume';
  if (lobby.status === 'resume') {
    return (
      <div className="lobby">
        <h2>Spielrunde fortsetzen</h2>
        <p className="hint">
          Spiel {lobby.players.length > 0 ? '' : ''}Eine gespeicherte Runde wird geladen. Wähle den Platz, der du bist –
          die Runde startet automatisch, sobald alle menschlichen Spieler da sind.
        </p>
        <div className="slots">
          {lobby.players.map((p, i) => {
            const mine = i === seatIdx;
            return (
              <div key={i} className={`slot ${mine ? 'me' : ''}`}>
                <span className="slot-pos">
                  Platz {i + 1}
                  {p.isAi ? ' · KI' : p.claimed ? ' · belegt' : ' · wartet'}
                </span>
                <span>{p.name}</span>
                {!p.isAi && !p.claimed && (
                  <button className="btn btn-primary btn-sm" onClick={() => onClaimSeat(i)}>Das bin ich</button>
                )}
                {mine && <span className="hint2">Dein Platz</span>}
              </div>
            );
          })}
        </div>
        <p className="hint">
          {openSeats.length === 0
            ? 'Alle Spieler anwesend – die Runde startet …'
            : `Wartet noch auf ${openSeats.length} menschliche${openSeats.length === 1 ? 'n' : ''} Spieler.`}
        </p>
        {mySeatPending && <p className="hint2">Du hast noch keinen Platz gewählt.</p>}
        <p className="hint">Regeln: DDoV-Turnierspielregeln (Stand 21.02.2026)</p>
      </div>
    );
  }

  return (
    <div className="lobby">
      <h2>Lobby</h2>
      <div className="share">
        <input readOnly value={location.href} onFocus={(e) => e.target.select()} />
        <button className="btn" onClick={() => {
          void navigator.clipboard.writeText(location.href);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        }}>{copied ? 'Kopiert!' : 'Link kopieren'}</button>
        {canShare && (
          <button className="btn" onClick={() => { void navigator.share({ title: 'Doppelkopf', url: location.href }).catch(() => undefined); }}>Teilen</button>
        )}
      </div>
      <div className="slots">
        {lobby.players.map((p, i) => (
          <div key={i} className={`slot ${i === seatIdx ? 'me' : ''}`}>
            <span className="slot-pos">Platz {i + 1}</span>
            <span>{p.name}{p.isAi ? ' 🤖' : ''}{!p.connected && !p.isAi ? ' (getrennt)' : ''}</span>
          </div>
        ))}
      </div>
      <p className="hint">
        {humans.length}/{lobby.seatCount} menschliche Spieler · {filled} KI-Spieler{filled > 0 ? ' (füllen offene Plätze)' : ''}
      </p>
      <label className="ai-level-control">
        <span>KI-Spielstärke</span>
        <select
          value={lobby.aiLevel}
          disabled={seatIdx !== lobby.hostSeat}
          onChange={(e) => onAiLevelChange(e.target.value as AiLevel)}
        >
          <option value="einfach">Einfach – grundlegende Strategie</option>
          <option value="fortgeschritten">Fortgeschritten – Kartengedächtnis und Partnerlogik</option>
          <option value="experte">Experte – Simulation, denkt kurz nach</option>
        </select>
        {seatIdx !== lobby.hostSeat && <small className="hint2">Nur der Gastgeber kann die KI-Stufe ändern.</small>}
      </label>
      {lobby.seatOptions && lobby.seatOptions.length > 1 && onSetSeats && (
        <label className="ai-level-control">
          <span>Tischgröße</span>
          <div className="ansage-row">
            {lobby.seatOptions.map((n) => (
              <button
                key={n}
                className={`btn btn-sm ${lobby.seatCount === n ? 'btn-primary' : ''}`}
                disabled={seatIdx !== lobby.hostSeat}
                onClick={() => onSetSeats(n)}
              >
                {n} Spieler
              </button>
            ))}
          </div>
          {seatIdx !== lobby.hostSeat && <small className="hint2">Nur der Gastgeber kann die Tischgröße ändern.</small>}
        </label>
      )}
      {extra}
      <label className="field">
        <span>Dein Name</span>
        <input
          defaultValue={seatIdx !== null ? lobby.players[seatIdx]?.name ?? '' : ''}
          maxLength={24}
          onBlur={(e) => { const v = e.target.value.trim(); if (v) onSetName(v); }}
        />
      </label>
      <button className="btn btn-primary btn-lg" onClick={onStart} disabled={seatIdx === null}>
        Spiel starten
      </button>
      <p className="hint">Regeln: DDoV-Turnierspielregeln (Stand 21.02.2026)</p>
      {hasStandings && (
        <div className="standings-card">
          <h4>Punktestand</h4>
          <StandingsTable standings={lobby.standings} meSeat={seatIdx} />
        </div>
      )}
    </div>
  );
}
