/**
 * GamePlugin – die Nahtstelle zwischen Plattform (Server/Lobby) und Spiel.
 * Der Multi-Game-Server verwaltet Lobbys/Sitzrunden/Chat/Tempo und treibt die
 * KI über `aiTurn` an; alles Spiel-Spezifische steckt hinter dieser Schnittstelle.
 */
import type { AiLevel, PlayerInfo, ScoreBreakdownItem } from './protocol';

/** Ergebnis eines Spiels in spiel-agnostischer Form (Punkte je Sitz). */
export interface GameResultView {
  scores: number[];
  details: string[];
  breakdown: ScoreBreakdownItem[];
  /** Zusatz-Spalten für Standings je Sitz (z.B. { solos: 1, soloWins: 0 }). */
  statsDelta: Record<string, number>[];
  /** Spiel-spezifische Details (z.B. Spielwert/Solo) für die Abrechnung. */
  extra?: Record<string, unknown>;
}

export interface CreateGameOpts {
  /** Lobby-/Runden-ID (landet im Spielzustand, z.B. fuer Abrechnungs-Tags). */
  gameId: string;
  players: PlayerInfo[];
  dealer: number;
  rng: () => number;
  roundGameNo: number;
  gamesLeftInRound: number;
  totalScores: number[];
  /** Spiel-spezifischer Rundenzustand (z.B. Pflichtsolo-Fortschritt). */
  roundState: unknown;
  /** Aktives Regelprofil der Lobby (Rundenkonfiguration, z.B. Hausregeln). */
  gameConfig: unknown;
}

export interface AfterGameOpts {
  state: unknown;
  roundState: unknown;
  dealer: number;
}

export interface GamePlugin {
  readonly gameId: string;
  readonly gameName: string;
  /** Standard-Anzahl Sitzplätze (Doppelkopf 4, Skat 3). */
  readonly seats: number;
  /** Wählbare Tischgrößen (z.B. [2,3,4] für Mau Mau) – sonst fix `seats`. */
  readonly seatOptions?: readonly number[];
  /** Konfiguration neuer Lobbys (z.B. RulesProfile), landet in LobbyView.gameConfig. */
  readonly gameConfig: unknown;
  /** Standard-Spiele je Runde (Rundenziel), Lobby kann es überschreiben. */
  readonly gamesPerRound: number;

  /** Spiel-spezifischer Initial-Zustand einer Runde (z.B. pflichtsoloDone). */
  defaultRoundState(): unknown;

  createGame(opts: CreateGameOpts): unknown;

  /** Wer ist am Zug (inkl. Vorbehalte/Ansagen/Reizen) – null wenn niemand. */
  turnSeat(state: unknown): number | null;
  isFinished(state: unknown): boolean;
  isPaused(state: unknown): boolean;
  /** Stich/Wurf gerade erfolgt: länger warten, damit Menschen ihn sehen. */
  isTrickHold(state: unknown): boolean;
  /** Eigene Halte-Dauer in ms (sonst TRICK_HOLD_MS des Servers, Standard 3000). */
  holdDelayMs?: number;

  /** Eine menschliche Aktion (gameAction-Nutzlast); wirft Fehler bei illegal. */
  applyAction(state: unknown, seat: number, action: unknown): void;
  /** Vollständiger KI-Zug inkl. etwaiger Ansagen; mutiert `state`. */
  aiTurn(state: unknown, seat: number, level: AiLevel, rng: () => number): void;

  /** Sicht eines Sitzes auf den Spielzustand (Hand, spielbare Karten, Stich…). */
  serializeFor(state: unknown, seat: number | null): unknown;

  /** Ergebnis sobald beendet (inkl. Standings-Delta), sonst null. */
  result(state: unknown): GameResultView | null;

  /** Validiert/normalisiert eine Lobby-Konfiguration (Hausregeln); optional. */
  normalizeGameConfig?(config: unknown): unknown;

  /**
   * Runden-Buchhaltung nach einem Spiel (Geber-Wechsel, Sonderregeln).
   * Gibt den nächsten Rundenzustand und Geber zurück.
   */
  afterGame(opts: AfterGameOpts): { roundState: unknown; dealer: number };
}
