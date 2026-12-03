/**
 * Rommé-Karten: zwei französische Blätter (104 Karten) + 4 Joker = 108.
 * Werte: Ass 11, Bild (10/B/D/K) 10, Zahlen = Nennerwert, Joker 25.
 */
import { buildDeck, jokerCards, type CardInstance, RANKS52, SUITS } from '@spiel/shared';

export function fullDeck(): CardInstance[] {
  return [...buildDeck(RANKS52, 2), ...jokerCards(4)];
}

export function cardValue(card: CardInstance, jokerWert = 25): number {
  if (card.rank === 'joker') return jokerWert;
  switch (card.rank) {
    case 'ass': return 11;
    case 'zehn': return 10;
    case 'bube': return 10;
    case 'dame': return 10;
    case 'koenig': return 10;
    default: return Number({ zwei: 2, drei: 3, vier: 4, fuenf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9 }[card.rank] ?? 0);
  }
}

/** Rangindex für Sequenzen (Ass hoch: 14, oder unten: 1). */
export function rankIndex(rank: string, assOben: boolean): number {
  const m: Record<string, number> = {
    ass: assOben ? 14 : 1,
    zwei: 2, drei: 3, vier: 4, fuenf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10,
    bube: 11, dame: 12, koenig: 13,
  };
  return m[rank] ?? 0;
}

export const cardId = (c: CardInstance): string => `${c.suit}-${c.rank}-${c.copy}`;
export { RANKS52, SUITS };
