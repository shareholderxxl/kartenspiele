import type { SessionSummary } from '@spiel/shared';
import { useCallback, useEffect, useState } from 'react';

export function formatWhen(ts: number): string {
  const d = new Date(ts);
  const heute = new Date();
  const gleicherTag = d.toDateString() === heute.toDateString();
  const zeit = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  return gleicherTag ? `heute ${zeit}` : `${d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' })} ${zeit}`;
}

/** Liste gespeicherter Spielrunden mit Fortsetzen/Loeschen. */
export function Sessions({ onResume }: { onResume: (id: string) => void }) {
  const [sessions, setSessions] = useState<SessionSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/sessions?game=doppelkopf');
      if (!res.ok) throw new Error(`Server antwortete ${res.status}`);
      const data = (await res.json()) as { sessions: SessionSummary[] };
      setSessions(data.sessions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Spielrunden konnten nicht geladen werden.');
      setSessions([]);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const remove = useCallback(async (id: string) => {
    setConfirmId(null);
    try {
      await fetch(`/api/sessions/${id}`, { method: 'DELETE' });
      await load();
    } catch {
      setError('Löschen fehlgeschlagen.');
    }
  }, [load]);

  if (sessions === null) return <div className="hint">Spielrunden werden geladen…</div>;
  if (error) return <div className="banner-error" role="alert" style={{ padding: '8px 12px', borderRadius: 8 }}>{error}</div>;
  if (sessions.length === 0) return <div className="hint">Keine gespeicherten Spielrunden.</div>;

  return (
    <ul className="session-list">
      {sessions.map((s) => (
        <li key={s.id} className="session-item">
          <div className="session-info">
            <span className="session-title">
              Spielrunde vom {formatWhen(s.updatedAt)}
              <span className="session-badge">Spiel {s.gameNo}</span>
            </span>
            <span className="session-players">
              {s.humanSeats.length > 0 ? s.humanSeats.map((h) => h.name).join(', ') : 'keine Menschen'}
              {s.humanSeats.length < 4 ? ` · ${4 - s.humanSeats.length} KI` : ''}
            </span>
            <span className="session-scores">
              {s.scores.map((p, i) => `${p > 0 ? '+' : ''}${p}`).join(' : ')}
            </span>
          </div>
          <div className="session-actions">
            <button className="btn btn-primary btn-sm" onClick={() => onResume(s.id)}>Fortsetzen</button>
            {confirmId === s.id ? (
              <>
                <button className="btn btn-danger btn-sm" onClick={() => void remove(s.id)}>Wirklich löschen</button>
                <button className="btn btn-sm" onClick={() => setConfirmId(null)}>Abbrechen</button>
              </>
            ) : (
              <button className="btn btn-sm" onClick={() => setConfirmId(s.id)}>Löschen</button>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
