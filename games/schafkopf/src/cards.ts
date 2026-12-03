/**
 * Bayerisches Blatt: 32 Karten, Farben Eichel/Gras/Herz/Schellen.
 * Interne Slots: eichel='kreuz', gras='pik', herz='herz', schellen='karo'
 * (Anzeige über das Deck-Theme des ui-kit). Ränge: 7,8,9,10,Unter,Ober,König,Sau.
 */
import { buildDeck, type CardInstance, type Suit, SUITS } from '@spiel/shared';

export const RANKS = ['sieben', 'acht', 'neun', 'zehn', 'bube', 'dame', 'koenig', 'ass'] as const;

/** Anzeige-Ränge des bayerischen Blatts (U=Unter, O=Ober, S=Sau). */
export const BAYERISCH_LABELS: Record<string, string> = {
  ass: 'S', zehn: '10', koenig: 'K', dame: 'O', bube: 'U', neun: '9', acht: '8', sieben: '7',
};

export const SUIT_NAMES: Record<string, string> = {
  kreuz: 'Eichel', pik: 'Gras', herz: 'Herz', karo: 'Schellen',
};

export function fullDeck(): CardInstance[] {
  return buildDeck(RANKS, 1);
}

/** Augenwerte: Sau 11, Zehn 10, König 4, Ober 3, Unter 2. */
export function cardEyes(card: CardInstance): number {
  switch (card.rank) {
    case 'ass': return 11;
    case 'zehn': return 10;
    case 'koenig': return 4;
    case 'dame': return 3;
    case 'bube': return 2;
    default: return 0;
  }
}

export const cardId = (c: CardInstance): string => `${c.suit}-${c.rank}-${c.copy}`;
export { SUITS };
export type { Suit };
