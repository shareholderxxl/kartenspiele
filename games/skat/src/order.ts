/**
 * Skat-Ordnungen: Trumpf-Reihenfolgen je Spielart, Bedienen (Trumpfzwang),
 * Stich-Ermittlung (TSR: Gleichstand -> vordere Karte gewinnt).
 *
 * Trumpf-Reihenfolge (Farbspiel, z.B. Karo):
 *   J♣ > J♠ > J♥ > J♦ > A♦ > 10♦ > K♦ > Q♦ > 9♦ > 8♦ > 7♦
 * Grand/Ramsch: nur die vier Buben (J♣ > J♠ > J♥ > J♦).
 * Null: keine Trümpfe, Rangfolge A > K > Q > J > 10 > 9 > 8 > 7.
 */
import type { Card, CardInstance, Suit } from '@spiel/shared';
import type { SkatGameKind, TrumpSuit } from './types';

export interface SkatOrder {
  kind: SkatGameKind;
  suit: TrumpSuit | null;
  isTrump(card: Card): boolean;
  trumpKey(card: Card): number | null;
  fehlKey(card: Card): number;
  suite(card: Card): 'trump' | Suit;
  /** Trumpf-Reihenfolge (auch Spitzen-/Matadore-Kette). */
  trumpList: Array<[Suit, string]>;
}

const JACKS: Array<[Suit, string]> = [
  ['kreuz', 'bube'], ['pik', 'bube'], ['herz', 'bube'], ['karo', 'bube'],
];
/** Trumpf-Reihenfolge eines Spiels. */
export function buildTrumpList(kind: SkatGameKind, suit: TrumpSuit | null): Array<[Suit, string]> {
  switch (kind) {
    case 'farbe': {
      const s = suit!;
      return [...JACKS, [s, 'ass'], [s, 'zehn'], [s, 'koenig'], [s, 'dame'], [s, 'neun'], [s, 'acht'], [s, 'sieben']];
    }
    case 'grand':
    case 'ramschen':
      return [...JACKS];
    case 'null':
      return [];
  }
}

/** Rangfolge in den Fehlfarben (Null: Bube/Zehn in Reihe, sonst klassisch). */
const FEHL_KEYS: Record<string, Record<string, number>> = {
  klassisch: { ass: 7, zehn: 6, koenig: 5, dame: 4, bube: 3, neun: 2, acht: 1, sieben: 0 },
  null: { ass: 7, koenig: 6, dame: 5, bube: 4, zehn: 3, neun: 2, acht: 1, sieben: 0 },
};

export function buildSkatOrder(kind: SkatGameKind, suit: TrumpSuit | null = null): SkatOrder {
  const trumpList = buildTrumpList(kind, suit);
  const trumpKey = new Map<string, number>();
  trumpList.forEach(([s, rank], i) => trumpKey.set(`${s}-${rank}`, i));
  const fehl = kind === 'null' ? FEHL_KEYS.null! : FEHL_KEYS.klassisch!;

  return {
    kind,
    suit: kind === 'farbe' ? suit : null,
    trumpList,
    isTrump(card: Card): boolean {
      return trumpKey.has(`${card.suit}-${card.rank}`);
    },
    trumpKey(card: Card): number | null {
      const k = trumpKey.get(`${card.suit}-${card.rank}`);
      return k === undefined ? null : k;
    },
    fehlKey(card: Card): number {
      return fehl[card.rank] ?? 0;
    },
    suite(card: Card): 'trump' | Suit {
      return trumpKey.has(`${card.suit}-${card.rank}`) ? 'trump' : card.suit;
    },
  };
}

export interface PlayedCard {
  playerIdx: number;
  card: CardInstance;
}

/**
 * Führende (den Stich gewinnende) Karte:
 * - Trumpf im Stich -> höchster Trumpf; Gleichstand gewinnt die zuerst gelegte.
 * - Ohne Trumpf -> ranghöchste Karte der aufgespielten Fehlfarbe.
 */
export function leadingCard(order: SkatOrder, trick: PlayedCard[]): PlayedCard | null {
  if (trick.length === 0) return null;
  const trumps = trick.filter((pc) => order.isTrump(pc.card));
  if (trumps.length > 0) {
    let best = trumps[0]!;
    for (const t of trumps.slice(1)) {
      if (order.trumpKey(t.card)! < order.trumpKey(best.card)!) best = t;
    }
    return best;
  }
  const led = trick[0]!;
  const ledSuite = order.suite(led.card);
  let best = led;
  for (const pc of trick.slice(1)) {
    if (order.suite(pc.card) !== ledSuite) continue;
    if (order.fehlKey(pc.card) > order.fehlKey(best.card)) best = pc;
  }
  return best;
}

export function trickWinner(order: SkatOrder, trick: PlayedCard[]): number {
  return leadingCard(order, trick)!.playerIdx;
}

/**
 * Bedienen nach Skat-Regeln: geführte Farbe/Trumpf bedienen; wer nicht bedienen
 * kann, MUSS stechen (Trumpfzwang), wenn er Trümpfe hält; sonst frei abwerfen.
 */
export function isLegalPlay(order: SkatOrder, trick: PlayedCard[], hand: CardInstance[], card: CardInstance): boolean {
  if (!hand.some((c) => c.suit === card.suit && c.rank === card.rank && c.copy === card.copy)) return false;
  if (trick.length === 0) return true;
  const ledSuite = order.suite(trick[0]!.card);
  const mustFollow = hand.some((c) => order.suite(c) === ledSuite);
  if (mustFollow) return order.suite(card) === ledSuite;
  // Void: Trumpfzwang
  const hasTrump = hand.some((c) => order.isTrump(c));
  if (hasTrump) return order.isTrump(card);
  return true;
}

/** Legale Karten eines Sitzes im laufenden Stich. */
export function legalInTrick(order: SkatOrder, trick: PlayedCard[], hand: CardInstance[]): CardInstance[] {
  const playable = hand.filter((c) => isLegalPlay(order, trick, hand, c));
  return playable.length > 0 ? playable : [...hand];
}
