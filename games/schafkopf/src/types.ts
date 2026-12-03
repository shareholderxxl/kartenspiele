/**
 * Schafkopf-Typen: Spielarten, Ansagen, Wertung, öffentliche Sicht.
 * Regelwerk: „reiner Schafkopf" (Schafkopfschule e.V.) – Rufspiel, Farbsolo,
 * Wenz, Farbwenz, Tout, Sie; Schneider/Schwarz; Turniertarif.
 */
import type { CardInstance, PlayerInfo, PlayerStanding, ScoreBreakdownItem, Suit } from '@spiel/shared';

export type SchafkopfGameKind = 'rufspiel' | 'farbsolo' | 'wenz' | 'farbwenz';

export type SchafkopfPhase = 'ansagen' | 'spielen' | 'beendet' | 'pausiert';

/** Rangfolge der Spiele (höher gewinnt die Spielverhandlung). */
export const KIND_RANK: Record<SchafkopfGameKind, number> = {
  rufspiel: 1,
  farbwenz: 2,
  wenz: 3,
  farbsolo: 4,
};

export interface SchafkopfAngebot {
  kind: SchafkopfGameKind;
  /** Trumpffarbe (farbsolo/farbwenz) bzw. gerufene Sau (rufspiel). */
  suit?: Suit;
  /** Tout: keine Stiche der Gegenseite. */
  tout: boolean;
}

export interface SchafkopfProfile {
  /** Ramsch bei „alle passen" (sonst wird neu gegeben). */
  ramsch: boolean;
  /** Farbwenz als Spielart erlaubt. */
  farbwenz: boolean;
}

export const SCHAFKOPF_PROFILE: SchafkopfProfile = { ramsch: true, farbwenz: true };

export function normalizeSchafkopfProfile(config: unknown): SchafkopfProfile {
  const c = (config ?? {}) as Partial<SchafkopfProfile>;
  return { ramsch: c.ramsch !== false, farbwenz: c.farbwenz !== false };
}

export interface SchafkopfResult {
  scores: number[];
  details: string[];
  breakdown: ScoreBreakdownItem[];
  /** Augen der Spielerpartei (inkl. Alleinspieler). */
  spielerAugen: number;
  gegnerAugen: number;
  gewonnen: boolean;
  schneider: boolean;
  schwarz: boolean;
  /** Laufende (nur zur Anzeige, Turniertarif zahlt sie nicht). */
  laufende: number;
  /** Punkte je Sitz nach Turniertarif. */
  punkte: number[];
  declarer: number;
  angebot: SchafkopfAngebot;
  /** Partner des Alleinspielers (Rufspiel), sonst -1. */
  partner: number;
  kontra: boolean;
  re: boolean;
  sie: boolean;
  ramsch: boolean;
  ramschVerlierer: number;
}

export interface SchafkopfPublicState {
  gameId: string;
  players: PlayerInfo[];
  dealer: number;
  profile: SchafkopfProfile;
  phase: SchafkopfPhase;
  activePlayer: number | null;
  /** Wer darf spielen (Spielverhandlung)? */
  bietReihenfolge: number[];
  /** Abgegebene Ansagen (Sitz -> Angebot oder 'weiter'). */
  ansagen: Array<{ seat: number; angebot: SchafkopfAngebot | null }>;
  declarer: number | null;
  /** Partner (nur sichtbar, wenn aufgedeckt). */
  partner: number | null;
  angebot: SchafkopfAngebot | null;
  /** Gerufene Sau (Rufspiel). */
  gerufen: Suit | null;
  handSizes: number[];
  myHand: CardInstance[];
  playable: string[];
  currentTrick: { playerIdx: number; card: CardInstance }[];
  lastTrick: { playerIdx: number; card: CardInstance }[] | null;
  trickResolved: boolean;
  trickWinner: number | null;
  tricks: { playerIdx: number; card: CardInstance }[][];
  tricksTaken: number[];
  eyes: number[];
  kontra: boolean;
  re: boolean;
  result: SchafkopfResult | null;
  roundGameNo: number;
  gamesLeftInRound: number;
  totalScores: number[];
  log: string[];
  standings?: PlayerStanding[];
}

export type SchafkopfAction =
  | { type: 'ansage'; angebot: SchafkopfAngebot | null }
  | { type: 'playCard'; cardId: string }
  | { type: 'kontra' }
  | { type: 're' };

export interface SchafkopfSetup {
  gameId: string;
  players: PlayerInfo[];
  dealer: number;
  roundGameNo: number;
  gamesLeftInRound: number;
  totalScores: number[];
  roundState: unknown;
  gameConfig: unknown;
  rng?: () => number;
}

export type { CardInstance, PlayerInfo, Suit };
