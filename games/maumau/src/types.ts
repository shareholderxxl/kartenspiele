/**
 * Mau-Mau-Typen: Regelprofil (Hausregeln), Aktionen, öffentliche Sicht.
 * Grundregeln: Farbe/Wert ablegen, 7 = zwei ziehen (stapelbar), 8 = aussetzen,
 * Bube = Farbe wünschen, „Mau"/„Mau Mau" beim Vorletzten/Letzten.
 */
import type { CardInstance, PlayerInfo, PlayerStanding, ScoreBreakdownItem, Suit, TrickFull } from '@spiel/shared';

/** Hausregeln – als gameConfig in der Lobby wählbar. */
export interface MauMauProfile {
  /** 9 = Richtungswechsel (bei 2 Spielern: aussetzen). */
  neunRichtung: boolean;
  /** Ass = noch einmal legen. */
  assNochmal: boolean;
  /** Bube darf auf Bube gelegt werden (sonst „Bube auf Bube stinkt"). */
  bubeAufBube: boolean;
  /** „Mau"/„Mau Mau" sind Pflicht (sonst keine Ansage nötig). */
  mauPflicht: boolean;
  /** Startkarten je Spieler (Standard 5). */
  startKarten: number;
}

export const MAUMAU_PROFILE: MauMauProfile = {
  neunRichtung: false,
  assNochmal: false,
  bubeAufBube: false,
  mauPflicht: true,
  startKarten: 5,
};

/** Normalisiert eine Lobby-Konfiguration (fehlende Felder = Standard). */
export function normalizeMauMauProfile(config: unknown): MauMauProfile {
  const c = (config ?? {}) as Partial<MauMauProfile>;
  return {
    neunRichtung: c.neunRichtung === true,
    assNochmal: c.assNochmal === true,
    bubeAufBube: c.bubeAufBube === true,
    mauPflicht: c.mauPflicht !== false,
    startKarten: [4, 5, 6, 7].includes(Number(c.startKarten)) ? Number(c.startKarten) : 5,
  };
}

export type MauMauPhase = 'spielen' | 'beendet' | 'pausiert';

export type MauMauAction =
  | { type: 'play'; cardId: string; wish?: Suit; mau?: boolean; mauMau?: boolean }
  | { type: 'draw' }
  | { type: 'pass' };

export interface MauMauResult {
  scores: number[];
  details: string[];
  breakdown: ScoreBreakdownItem[];
  /** Restkartenpunkte je Sitz (Kartenwert in der Hand). */
  restPunkte: number[];
  gewinner: number;
}

export interface MauMauPublicState {
  gameId: string;
  players: PlayerInfo[];
  dealer: number;
  profile: MauMauProfile;
  phase: MauMauPhase;
  activePlayer: number | null;
  /** Spielrichtung (1 = im Uhrzeigersinn, -1 = entgegen). */
  direction: 1 | -1;
  /** Offene Strafkarten (gestapelte Siebener). */
  pendingDraw: number;
  /** Offene Aussetzer (Achter). */
  pendingSkip: number;
  /** Aktiver Farbwunsch (Bube). */
  wish: Suit | null;
  /** Nach dem Ziehen: nur diese Karte darf gespielt werden. */
  nachZiehen: CardInstance | null;
  handSizes: number[];
  myHand: CardInstance[];
  playable: string[];
  /** Oberste Ablagekarte (null = Rundenstart). */
  discardTop: CardInstance | null;
  /** Zuletzt gespielte Karten (neueste zuerst, max. 4) – Verlaufsanzeige. */
  letzteWuerfe: CardInstance[];
  /** true: zuletzt wurde eine Karte abgelegt (längere Anzeigepause). */
  zuletztGeworfen: boolean;
  /** Verbleibende Karten im Nachziehstapel. */
  drawCount: number;
  /** Liegt „Mau" an (1 Karte)? */
  mauAn: boolean;
  roundGameNo: number;
  gamesLeftInRound: number;
  totalScores: number[];
  result: MauMauResult | null;
  log: string[];
  standings?: PlayerStanding[];
}

export interface MauMauSetup {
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

export type { CardInstance, PlayerInfo, Suit, TrickFull };
