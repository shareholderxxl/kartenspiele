import { useMemo, useState } from 'react';
import { useGameConnection } from './connection';
import { useVoice } from '@spiel/ui-kit';
import { useTheme } from '@spiel/ui-kit';
import { RULES_MARKDOWN, SOTTRUM_MARKDOWN } from './rules';
import { Lobby } from './Lobby';
import { Table } from './Table';
import { ChatPanel } from '@spiel/ui-kit';
import { RulesModal } from '@spiel/ui-kit';
import { StandingsModal } from './Standings';
import { Sessions } from './Sessions';

export default function App() {
  const gameId = new URLSearchParams(location.search).get('game') ?? (location.pathname.includes('/game/') ? location.pathname.split('/game/')[1]!.split('/')[0]! : null);
  const { state, lobby, chat, seatIdx, error, connected, send, sendRtc, voiceHandlers } = useGameConnection(gameId);
  const [showRules, setShowRules] = useState(false);
  const [showChat, setShowChat] = useState(false);
  const [showStandings, setShowStandings] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState(() => localStorage.getItem('doko-name') ?? '');
  const [createError, setCreateError] = useState<string | null>(null);
  const { theme, toggle: toggleTheme } = useTheme();
  const standings = state?.standings ?? lobby?.standings;

  // Voice-Peers: nur verbundene menschliche Sitze (KI nimmt nicht am Sprachchat teil)
  const activeSeats = useMemo(
    () => (lobby ? lobby.players.map((p, i) => ({ p, i })).filter((x) => x.p.connected && !x.p.isAi).map((x) => x.i) : []),
    [lobby],
  );
  const voice = useVoice(sendRtc, voiceHandlers, seatIdx, activeSeats);

  if (!gameId) {
    return (
      <div className="app">
        <button className="btn theme-toggle" style={{ position: 'fixed', top: 12, right: 12 }} onClick={toggleTheme} title="Hell/Dunkel umschalten" aria-label="Hell/Dunkel umschalten">
          {theme === 'light' ? '🌙' : '☀️'}
        </button>
        <div className="welcome">
          <h1>Doppelkopf</h1>
          <p>Doppelkopf nach den Turnierspielregeln des DDoV.</p>
          <label className="field">
            <span>Dein Name</span>
            <input
              value={name}
              maxLength={24}
              placeholder="z. B. Anna"
              onChange={(e) => { setName(e.target.value); localStorage.setItem('doko-name', e.target.value); }}
            />
          </label>
          <button
            className="btn btn-primary btn-lg"
            disabled={creating || name.trim().length === 0}
            onClick={async () => {
              localStorage.setItem('doko-name', name.trim());
              setCreating(true);
              setCreateError(null);
              try {
                const res = await fetch('/api/lobby', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ game: 'doppelkopf' }) });
                if (!res.ok) throw new Error(`Server antwortete ${res.status}`);
                const data = (await res.json()) as { gameId: string };
                location.href = `/doppelkopf/game/${data.gameId}`;
              } catch (err) {
                setCreating(false);
                setCreateError(err instanceof Error ? err.message : 'Lobby konnte nicht erstellt werden.');
              }
            }}
          >
            {creating ? 'Lobby wird erstellt…' : 'Neue Lobby erstellen'}
          </button>
          {createError && <p className="banner-error" role="alert" style={{ padding: '8px 12px', borderRadius: 8 }}>{createError}</p>}

          <div className="sessions-block">
            <h2>Spielrunden</h2>
            <Sessions onResume={(id) => { localStorage.setItem('doko-name', name.trim()); location.href = `/doppelkopf/game/${id}`; }} />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="app">
      <header className="topbar">
        <span className="brand">Doppelkopf <small>DDoV</small></span>
        <div className="topbar-actions">
          <button className={`btn theme-toggle`} onClick={toggleTheme} title="Hell/Dunkel umschalten" aria-label="Hell/Dunkel umschalten">{theme === 'light' ? '🌙' : '☀️'}</button>
          {standings && standings.some((entry) => entry.games > 0 || entry.points !== 0) && (
            <button className="btn" onClick={() => setShowStandings(true)}>Tabelle</button>
          )}
          <button className="btn" onClick={() => setShowRules(true)}>Regeln</button>
          {voice.inCall ? (
            <>
              <button className={`btn ${mutedCls(voice.muted)}`} onClick={voice.toggleMute}>{voice.muted ? 'Stumm' : 'Mikro'}</button>
              <button className="btn btn-danger" onClick={voice.stop}>Voice verlassen</button>
              <span className="voice-status">🔊 {voice.connectedCount}/{Math.max(activeSeats.length - 1, 0)} verbunden</span>
            </>
          ) : (
            <button className="btn" onClick={() => void voice.start()} disabled={seatIdx === null}>Voice beitreten</button>
          )}
          <button className="btn" onClick={() => setShowChat((s) => !s)}>Chat {chat.length > 0 && !showChat ? `(${chat.length})` : ''}</button>
        </div>
      </header>
      {!connected && <div className="banner">Verbindung wird hergestellt…</div>}
      {error && <div className="banner banner-error">{error}</div>}
      {voice.error && <div className="banner banner-error">{voice.error}</div>}

      {/* Sprachchat: ferne Audio-Streams abspielen */}
      {Array.from(voice.remoteStreams.entries()).map(([seat, stream]) => (
        <audio
          key={seat}
          autoPlay
          playsInline
          ref={(el) => {
            if (el && el.srcObject !== stream) el.srcObject = stream;
          }}
        />
      ))}

      {lobby && !state && (
        <Lobby
          lobby={lobby}
          gameId={gameId}
          seatIdx={seatIdx}
          onStart={() => send({ type: 'startGame' })}
          onAiLevelChange={(level) => send({ type: 'setAiLevel', level })}
          onClaimSeat={(seat) => send({ type: 'claimSeat', seat })}
          onSetName={(name) => send({ type: 'setName', name })}
          onSetSeats={(n) => send({ type: 'setSeats', seats: n })}
          extra={<RegelwerkAuswahl config={lobby.gameConfig as { variant?: string } | undefined} isHost={seatIdx === lobby.hostSeat} onChange={(variant) => send({ type: 'setGameConfig', config: { variant } })} />}
        />
      )}
      {state && <Table state={state} seatIdx={seatIdx} send={send} lobby={lobby} />}

      {showChat && <ChatPanel chat={chat} onSend={(text) => send({ type: 'chat', text })} onClose={() => setShowChat(false)} />}
      {showRules && <RulesModal markdown={state?.profile?.variant === 'sottrum' ? SOTTRUM_MARKDOWN : RULES_MARKDOWN} onClose={() => setShowRules(false)} />}
      {showStandings && standings && <StandingsModal standings={standings} seatIdx={seatIdx} onClose={() => setShowStandings(false)} />}
    </div>
  );
}

function mutedCls(muted: boolean): string {
  return muted ? 'btn-warn' : 'btn-ok';
}

/** Regelwerk der Lobby: DDoV-Standard oder Sottrumer Regeln (nur Gastgeber ändert). */
function RegelwerkAuswahl({ config, isHost, onChange }: {
  config: { variant?: string } | undefined;
  isHost: boolean;
  onChange: (variant: 'ddov' | 'sottrum') => void;
}) {
  const variant = config?.variant === 'sottrum' ? 'sottrum' : 'ddov';
  return (
    <div className="ai-level-control">
      <span>Regelwerk</span>
      <div className="ansage-row">
        <button className={`btn btn-sm ${variant === 'ddov' ? 'btn-primary' : ''}`} disabled={!isHost} onClick={() => onChange('ddov')}>
          DDoV-Standard
        </button>
        <button className={`btn btn-sm ${variant === 'sottrum' ? 'btn-primary' : ''}`} disabled={!isHost} onClick={() => onChange('sottrum')}>
          Sottrumer Regeln
        </button>
      </div>
      <small className="hint2">
        {variant === 'sottrum'
          ? '40 Karten ohne Neuner, Karo 10 an der Spitze, Grand, Tuck/Kontra/Re.'
          : 'Turnierspielregeln 2026 mit Pflichtsolo und Absagen.'}
        {isHost ? '' : ' Nur der Gastgeber kann das Regelwerk ändern.'}
      </small>
    </div>
  );
}
