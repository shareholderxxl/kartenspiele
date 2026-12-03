/**
 * Mau-Mau-Karten: französisches Blatt 32 Karten (7–A), einfache Kopien.
 * Restkartenwertung (Standard): Bube 20, Ass 11, Zehn 10, König 4, Dame 3,
 * Zahlenkarten 9/8/7 = 0 (Skat-Werte mit Bube-Bonus).
 */
import { buildDeck, type CardInstance, SUITS } from '@spiel/shared';

export const RANKS = ['sieben', 'acht', 'neun', 'zehn', 'bube', 'dame', 'koenig', 'ass'] as const;

export function fullDeck(): CardInstance[] {
  return buildDeck(RANKS, 1);
}

export const RANK_SYMBOL: Record<string, string> = {
  ass: 'A', zehn: '10', koenig: 'K', dame: 'D', bube: 'B', neun: '9', acht: '8', sieben: '7',
};

export const RANK_LABELS: Record<string, string> = { ...RANK_SYMBOL };

/** Punktwert einer Restkarte (für die Rundenwertung). */
export function cardValue(card: CardInstance): number {
  switch (card.rank) {
    case 'bube': return 20;
    case 'ass': return 11;
    case 'zehn': return 10;
    case 'koenig': return 4;
    case 'dame': return 3;
    default: return 0;
  }
}

export const cardId = (c: CardInstance): string => `${c.suit}-${c.rank}-${c.copy}`;
export { SUITS };
