/**
 * Skat-spezifische Typen (Kern-Skatordnung): Spielarten, Reizen, Ansagen,
 * Zustand und Ergebnis. Generische Teile liegen in @spiel/shared.
 */
import type { CardInstance, PlayerInfo, PlayerStanding, ScoreBreakdownItem, Suit, TrickFull } from '@spiel/shared';

/** Spielarten: Farbspiele, Grand, Null (mit Hand/Ouvert-Varianten), Ramsch. */
export type SkatGameKind = 'farbe' | 'grand' | 'null' | 'ramschen';
/** Trumpffarbe der Farbspiele. */
export type TrumpSuit = Suit;

export type SkatPhase =
  | 'reizen'
  | 'skataufnahme'
  | 'ansagen'
  | 'spielen'
  | 'beendet'
  | 'pausiert';

/**
 * Vollständige Spielansage des Alleinspielers (nach Reizen/Skataufnahme).
 * Schneider/Schwarz angesagt und Ouvert sind nur bei Handspielen zulaessig.
 */
export interface SkatAnnouncement {
  kind: SkatGameKind;
  /** Nur bei kind='farbe': Trumpffarbe. */
  suit?: TrumpSuit;
  hand: boolean;
  ouvert: boolean;
  schneiderAngek: boolean;
  schwarzAngek: boolean;
}

/** Reiz-Zustand: ein Duell (sagender bietet, hoerender haelt/passt). */
export interface ReizState {
  /** 1 = Mittelhand gegen Vorhand, 2 = Hinterhand gegen den Ueberlebenden. */
  duel: 1 | 2;
  sagender: number;
  hoerender: number;
  /** Zuletzt gebotener Wert (0 = noch nichts geboten). */
  wert: number;
  /** Steht ein Angebot aus? (dann muss der Hoerender antworten) */
  offen: boolean;
  /** Ausgeschiedene Spieler (gepasst). */
  aus: number[];
  /** Sonderfall ISkO 3.3.6: beide anderen passten vor jedem Gebot. */
  vorhandUebernehmen: boolean;
}

export interface SkatResult {
  scores: number[];
  details: string[];
  breakdown: ScoreBreakdownItem[];
  /** Spielwert (vor Kontra/Re-Verdopplung und Verlust-Verdopplung). */
  gameValue: number;
  /** Endgueltig gewerteter Wert (inkl. Kontra/Re, Verlust-Vervielfachung). */
  value: number;
  gewonnen: boolean;
  ueberreizt: boolean;
  kontra: boolean;
  re: boolean;
  /** Spitzen (Matadore) des Alleinspielers: mit/ohne N. */
  spitzen: number;
  spitzenMit: boolean;
  schneider: boolean;
  schwarz: boolean;
  ramsch: boolean;
  /** Ramsch: Verlierer (hoechste Augenzahl) oder -1. */
  ramschVerlierer: number;
}

export interface SkatPublicState {
  gameId: string;
  players: PlayerInfo[];
  dealer: number;
  phase: SkatPhase;
  activePlayer: number | null;
  /** Wer ist Alleinspieler (nach dem Reizen), sonst null. */
  declarer: number | null;
  reiz: ReizState | null;
  /** Angekuendigte Spielart (nach der Ansage). */
  announcement: SkatAnnouncement | null;
  /** Vom Alleinspieler aufgenommener Skat (nur fuer ihn sichtbar). */
  skat: CardInstance[] | null;
  handSizes: number[];
  myHand: CardInstance[];
  playable: string[];
  currentTrick: { playerIdx: number; card: CardInstance }[];
  lastTrick: { playerIdx: number; card: CardInstance }[] | null;
  trickResolved: boolean;
  trickWinner: number | null;
  tricks: { playerIdx: number; card: CardInstance }[][];
  tricksTaken: number[];
  /** Augen je Spieler (laufend). */
  eyes: number[];
  kontra: boolean;
  re: boolean;
  result: SkatResult | null;
  roundGameNo: number;
  gamesLeftInRound: number;
  totalScores: number[];
  log: string[];
  standings?: PlayerStanding[];
}

/** Spiel-Aktionen (Nutzlast von ClientMessage gameAction). */
export type SkatAction =
  | { type: 'bieten'; wert: number }
  | { type: 'halten' }
  | { type: 'passe' }
  | { type: 'einpassen' }
  | { type: 'uebernehmen' }
  | { type: 'skatAufnehmen' }
  | { type: 'druecken'; karten: string[] }
  | { type: 'hand' }
  | { type: 'ansage'; announcement: SkatAnnouncement }
  | { type: 'kontra' }
  | { type: 're' }
  | { type: 'playCard'; cardId: string };
