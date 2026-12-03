/**
 * Skat-Kartensatz: 32 Karten (einfache Kopien), Ränge 7,8,9,10,B,D,K,A.
 * Augenwerte nach Skatordnung (A=11, 10=10, K=4, D=3, B=2, 7/8/9=0).
 */
import { buildDeck, type Card, type CardInstance, SUITS } from '@spiel/shared';

export const RANKS = ['sieben', 'acht', 'neun', 'zehn', 'bube', 'dame', 'koenig', 'ass'] as const;

const RANK_SYMBOL: Record<string, string> = {
  ass: 'A', koenig: 'K', dame: 'D', bube: 'B', zehn: '10', neun: '9', acht: '8', sieben: '7',
};

export function cardLabel(card: Card): string {
  const suit = card.suit === 'kreuz' ? '♣' : card.suit === 'pik' ? '♠' : card.suit === 'herz' ? '♥' : '♦';
  return `${suit}${RANK_SYMBOL[card.rank] ?? '?'}`;
}

export function cardEyes(card: Card): number {
  switch (card.rank) {
    case 'ass': return 11;
    case 'zehn': return 10;
    case 'koenig': return 4;
    case 'dame': return 3;
    case 'bube': return 2;
    default: return 0;
  }
}

/** 32 Karten: eine Kopie je Karte (Skat-Deck). */
export function fullDeck(): CardInstance[] {
  return buildDeck(RANKS, 1);
}

export { SUITS };
