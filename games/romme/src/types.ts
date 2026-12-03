/**
 * Rommé-Typen: Regelprofil, Aktionen, öffentliche Sicht.
 * Deutsches Rommé: zwei Blätter (104 Karten) + 4 Joker, Meldungen aus
 * Drillingen/Vieren oder Sequenzen (mind. 3), Erstmeldung ab 40 Punkten.
 */
import type { CardInstance, PlayerInfo, PlayerStanding, ScoreBreakdownItem } from '@spiel/shared';

export interface RommeProfile {
  /** Mindestpunkte der ersten Meldung. */
  erstWert: number;
  /** Joker-Wert für die Restkartenwertung. */
  jokerWert: number;
  /** Ass kann in Sequenzen unten (A-2-3) und oben (D-K-A) liegen. */
  assBeidseitig: boolean;
}

export const ROMME_PROFILE: RommeProfile = {
  erstWert: 40,
  jokerWert: 25,
  assBeidseitig: true,
};

export function normalizeRommeProfile(config: unknown): RommeProfile {
  const c = (config ?? {}) as Partial<RommeProfile>;
  return {
    erstWert: [0, 30, 40, 50].includes(Number(c.erstWert)) ? Number(c.erstWert) : 40,
    jokerWert: c.jokerWert === 50 ? 50 : 25,
    assBeidseitig: c.assBeidseitig !== false,
  };
}

export type RommePhase = 'spielen' | 'beendet' | 'pausiert';

/** Eine Meldung: Sequenz (kind='folge') oder Drilling/Vierling (kind='reihe'). */
export interface RommeMeldung {
  kind: 'folge' | 'reihe';
  cards: CardInstance[];
}

export type RommeAction =
  | { type: 'draw'; from: 'stock' | 'discard' }
  | { type: 'meld'; melds: string[][] }
  | { type: 'layoff'; cardId: string; meldIndex: number }
  | { type: 'discard'; cardId: string };

export interface RommeResult {
  scores: number[];
  details: string[];
  breakdown: ScoreBreakdownItem[];
  /** Restkartenpunkte je Sitz. */
  restPunkte: number[];
  gewinner: number;
  rumme: boolean;
}

export interface RommePublicState {
  gameId: string;
  players: PlayerInfo[];
  dealer: number;
  profile: RommeProfile;
  phase: RommePhase;
  activePlayer: number | null;
  /** true = Spieler hat gezogen und muss ablegen/melden. */
  hatGezogen: boolean;
  handSizes: number[];
  myHand: CardInstance[];
  /** Offene Meldungen je Sitz. */
  meldungen: RommeMeldung[][];
  /** Oberste Ablagekarte (für den Zug vom Ablagestapel). */
  discardTop: CardInstance | null;
  drawCount: number;
  /** Noch keine Meldung: Erstmeldung ab profile.erstWert. */
  brauchtErstmeldung: boolean;
  roundGameNo: number;
  gamesLeftInRound: number;
  totalScores: number[];
  result: RommeResult | null;
  log: string[];
  standings?: PlayerStanding[];
}

export interface RommeSetup {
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

export type { CardInstance, PlayerInfo };
