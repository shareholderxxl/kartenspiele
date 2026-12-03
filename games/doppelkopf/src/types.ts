/**
 * Doppelkopf-spezifische Typen (Spielarten, Parteien, Zustand, Ergebnis).
 * Generische Teile (Karten, Protokoll-Hülle, Plugin-Schnittstelle) liegen in
 * @spiel/shared.
 */
import type { CardInstance, PlayerInfo, PlayerStanding, ScoreBreakdownItem, Suit, TrickFull } from '@spiel/shared';

export type GameKind = 'normal' | 'farbsolo' | 'damensolo' | 'bubensolo' | 'fleischlos' | 'grand';
export type SoloKind = 'farbsolo' | 'damensolo' | 'bubensolo' | 'fleischlos' | 'grand';
export type RuleVariant = 'ddov' | 'sottrum';
export type Party = 're' | 'kontra';
export type VorbehaltKind = 'pflichtsolo' | 'lustsolo' | 'hochzeit';
export type Ansage = 're' | 'kontra' | 'tuck';
export type AbsageLevel = 'keine90' | 'keine60' | 'keine30' | 'schwarz';

export interface RulesProfile {
  id: string;
  name: string;
  /** Regelwerk: 'ddov' = Turnierspielregeln, 'sottrum' = Sottrumer Regeln. */
  variant: RuleVariant;
  pflichtsolo: boolean;
  gamesPerRound: number;
  allowLustsolo: boolean;
  soloKinds: SoloKind[];
}

/** Sottrumer Regeln: 40er-Blatt ohne Neuner, Zehn an der Spitze, Grand,
 *  Hochzeit über Fehlstiche, Tuck/Kontra/Re, keine Absagen, kein Pflichtsolo. */
export const SOTTRUM_PROFILE: RulesProfile = {
  id: 'sottrum',
  name: 'Sottrumer Regeln',
  variant: 'sottrum',
  pflichtsolo: false,
  gamesPerRound: 24,
  allowLustsolo: true,
  soloKinds: ['farbsolo', 'damensolo', 'bubensolo', 'grand'],
};

export const DDOV_PROFILE: RulesProfile = {
  id: 'ddov-standard',
  name: 'DDoV-Standard (Turnierspielregeln 2026)',
  variant: 'ddov',
  pflichtsolo: true,
  gamesPerRound: 24,
  allowLustsolo: true,
  soloKinds: ['farbsolo', 'damensolo', 'bubensolo', 'fleischlos'],
};

export const ABSAGE_LEVEL_EYES: Record<AbsageLevel, number> = {
  keine90: 120, keine60: 90, keine30: 60, schwarz: 30,
};

export const CLAIM_LEVEL_OF: Record<AbsageLevel, number> = {
  keine90: 90, keine60: 60, keine30: 30, schwarz: 1,
};

export type GamePhase =
  | 'waiting'
  | 'vorbehaltsabfrage'
  | 'taufen'
  | 'spielen'
  | 'beendet'
  | 'pausiert';

export interface SpecialPoint {
  label: string;
  party: Party;
  playerIdx: number | null;
}

export interface GameResult {
  winner: Party | null;
  gameValue: number;
  solo: boolean;
  scores: number[];
  details: string[];
  breakdown: ScoreBreakdownItem[];
  specials: SpecialPoint[];
  /** Sonderpunkte, die es im Spiel gegeben hätte, aber im Solo laut TSR 7.2.4 nicht zählen. */
  uncountedSpecials: SpecialPoint[];
  /** Anzahl ausgesprochener Tucks (Sottrum: +1 je Tuck für die Siegerpartei). */
  tucks: number;
  /** Kontra/Re angesagt (Sottrum: Verdopplung des Gesamtwerts). */
  kontra: boolean;
  re: boolean;
}

export interface PublicGameState {
  gameId: string;
  profile: RulesProfile;
  players: PlayerInfo[];
  dealer: number;
  activePlayer: number | null;
  phase: GamePhase;
  vorbehaltAsked: number | null;
  taufAsked: number | null;
  trickResolved: boolean;
  lastTrickWinner: number | null;
  announcementsByPlayer: { playerIdx: number; level: Ansage | AbsageLevel }[];
  soloist: number | null;
  tricksFull: TrickFull[] | null;
  totalScores: number[];
  roundGameNo: number;
  gamesLeftInRound: number;
  pflichtsoloDone: boolean[];
  gameKind: GameKind | null;
  soloSuit: Suit | null;
  trumpOrder: string[] | null;
  handSizes: number[];
  myHand: CardInstance[];
  playable: string[];
  currentTrick: { playerIdx: number; card: CardInstance }[];
  lastTrick: { playerIdx: number; card: CardInstance }[] | null;
  trickWinner: number | null;
  tricksTaken: number[];
  reEyes: number | null;
  kontraEyes: number | null;
  partyKnown: Record<number, Party | null>;
  weddingState: { type: 'unclarified' | 'normal' | 'farbsolo-karo'; clarifyingTrick: number | null; hochzeiter: number | null; partner: number | null } | null;
  stilleHochzeit: boolean;
  ansagen: { party: Party; level: Ansage | AbsageLevel }[];
  allowedAnsagen: { level: Ansage | AbsageLevel; party: Party }[];
  result: GameResult | null;
  log: string[];
  /** Laufender Stand ueber alle Spiele der Lobby (vom Server ergaenzt). */
  standings?: PlayerStanding[];
}

/** Spiel-Aktionen (Nutzlast von ClientMessage gameAction). */
export type DokoAction =
  | { type: 'vorbehalt'; choice: 'gesund' | VorbehaltKind }
  | { type: 'taufen'; choice: { type: 'solo'; solo: SoloKind; suit?: Suit } | { type: 'hochzeit' } }
  | { type: 'ansage'; level: Ansage | AbsageLevel }
  | { type: 'playCard'; cardId: string };
