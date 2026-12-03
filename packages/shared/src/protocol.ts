/**
 * Spiel-agnostisches Protokoll zwischen Client und Server. Spiel-spezifische
 * Zustände und Aktionen laufen als undurchsichtige Nutzlasten (`gameState` /
 * `gameAction`), die das jeweilige GamePlugin validiert und serialisiert.
 */
import type { CardInstance } from './cards';

export type AiLevel = 'einfach' | 'fortgeschritten' | 'experte';

export interface PlayerInfo {
  id: string;
  name: string;
  isAi: boolean;
  connected: boolean;
  /** Menschlicher Sitz im Fortsetzen-Modus beansprucht? */
  claimed?: boolean;
}

export interface TrickFull {
  winner: number;
  eyes: number;
  cards: { playerIdx: number; card: CardInstance }[];
}

export interface ScoreBreakdownItem {
  label: string;
  value: number;
  kind: 'base' | 'special';
}

export interface ChatEntry {
  from: string;
  text: string;
  ts: number;
}

export interface PlayerStanding {
  seat: number;
  name: string;
  games: number;
  wins: number;
  points: number;
  /** Spiel-spezifische Zusatzspalten (z.B. Solos bei Doppelkopf). */
  extra?: Record<string, number>;
}

export interface SessionSummary {
  id: string;
  gameType: string;
  createdAt: number;
  updatedAt: number;
  gameNo: number;
  gamesLeft: number;
  humanSeats: { seat: number; name: string }[];
  scores: number[];
}

export interface LobbyView {
  /** Lobby-ID (URL/Session). */
  gameId: string;
  /** Spieltyp (z.B. 'doppelkopf', 'skat'). */
  gameType: string;
  gameName: string;
  /** Spiel-spezifische Konfiguration (z.B. RulesProfile). */
  gameConfig: unknown;
  hostName: string;
  hostSeat: number;
  players: PlayerInfo[];
  aiLevel: AiLevel;
  standings: PlayerStanding[];
  /** Aktuelle Tischgröße (Anzahl Sitzplätze). */
  seatCount: number;
  /** Wählbare Tischgrößen (fehlt = fix). */
  seatOptions?: number[];
  /** 'open' = neue Runde, 'resume' = gespeicherte Runde wartet auf Sitzwahl. */
  status: 'open' | 'resume';
}

export type ClientMessage =
  | { type: 'join'; name: string }
  | { type: 'startGame' }
  | { type: 'claimSeat'; seat: number }
  | { type: 'setName'; name: string }
  | { type: 'setAiLevel'; level: AiLevel }
  | { type: 'setSeats'; seats: number }
  | { type: 'setGameConfig'; config: unknown }
  | { type: 'sitKis' }
  | { type: 'nextGame' }
  | { type: 'chat'; text: string }
  | { type: 'rtc'; to: number; payload: unknown }
  | { type: 'gameAction'; action: unknown };

export type ServerMessage =
  | { type: 'lobby'; lobby: LobbyView }
  | { type: 'gameState'; state: unknown }
  | { type: 'chat'; from: string; text: string }
  | { type: 'error'; message: string }
  | { type: 'kicked'; reason: string }
  | { type: 'rtc'; from: number; payload: unknown }
  | { type: 'chatLog'; entries: ChatEntry[] }
  | { type: 'joined'; playerId: string; seatIdx: number | null };
