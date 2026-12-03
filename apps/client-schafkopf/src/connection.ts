import { useEffect, useRef, useState, useCallback } from 'react';
import type { AiLevel, ChatEntry, ClientMessage, PlayerStanding, ServerMessage } from '@spiel/shared';
import type { SchafkopfAction, SchafkopfPublicState } from '@spiel/schafkopf';
import type { VoiceSignal } from '@spiel/ui-kit';

export function useGameConnection(gameId: string | null) {
  const [state, setState] = useState<SchafkopfPublicState | null>(null);
  const [lobby, setLobby] = useState<{ hostName: string; hostSeat: number; aiLevel: AiLevel; status: 'open' | 'resume'; players: { name: string; isAi: boolean; connected: boolean; claimed?: boolean }[]; standings: PlayerStanding[]; gameConfig: unknown; seatCount: number; seatOptions?: number[] } | null>(null);
  const [chat, setChat] = useState<ChatEntry[]>([]);
  const [seatIdx, setSeatIdx] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const voiceHandlers = useRef<((s: VoiceSignal) => void)[]>([]);

  const send = useCallback((msg: ClientMessage) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
    }
  }, []);

  useEffect(() => {
    if (!gameId) return;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${location.host}/ws?game=${encodeURIComponent(gameId)}`);
    wsRef.current = ws;

    ws.onopen = () => {
      setConnected(true);
      const playerId = localStorage.getItem(`schafkopf-player-${gameId}`) ?? undefined;
      const name = localStorage.getItem('schafkopf-name') ?? '';
      send({ type: 'join', name, ...(playerId ? { playerId } : {}) } as ClientMessage);
    };
    ws.onclose = () => setConnected(false);
    ws.onmessage = (ev) => {
      const msg = JSON.parse(String(ev.data)) as ServerMessage & { type: string };
      switch (msg.type) {
        case 'gameState':
          setState(msg.state as SchafkopfPublicState);
          break;
        case 'lobby':
          setLobby({ hostName: msg.lobby.hostName, hostSeat: msg.lobby.hostSeat, aiLevel: msg.lobby.aiLevel, status: msg.lobby.status, players: msg.lobby.players, standings: msg.lobby.standings, gameConfig: msg.lobby.gameConfig, seatCount: msg.lobby.seatCount, seatOptions: msg.lobby.seatOptions });
          break;
        case 'chat':
          setChat((c) => [...c.slice(-200), { from: msg.from, text: msg.text, ts: Date.now() }]);
          break;
        case 'chatLog':
          setChat(msg.entries);
          break;
        case 'joined':
          setSeatIdx(msg.seatIdx);
          localStorage.setItem(`schafkopf-player-${gameId}`, msg.playerId);
          break;
        case 'kicked':
          setError(msg.reason);
          setTimeout(() => { location.href = '/schafkopf/'; }, 3000);
          break;
        case 'rtc':
          for (const h of voiceHandlers.current) h({ from: msg.from, payload: msg.payload });
          break;
        case 'error':
          setError(msg.message);
          setTimeout(() => setError(null), 4000);
          break;
        default:
          break;
      }
    };
    return () => ws.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameId]);

  /** Spiel-spezifische Aktion (gameAction-Nutzlast). */
  const sendGame = useCallback((action: SchafkopfAction) => {
    send({ type: 'gameAction', action });
  }, [send]);

  const sendRtc = useCallback((to: number, payload: unknown) => {
    send({ type: 'rtc', to, payload } as ClientMessage);
  }, [send]);

  return { state, lobby, chat, seatIdx, error, connected, send, sendGame, sendRtc, voiceHandlers };
}
