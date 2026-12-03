/**
 * Doppelkopf-Kartensatz: 48 Karten (2 Kopien je Karte), Ränge 9/B/D/K/10/A.
 * Augenwerte nach TSR 2.2 (A=11, 10=10, K=4, D=3, B=2, 9=0).
 */
import { buildDeck, type Card, type CardInstance, SUITS } from '@spiel/shared';

export const RANKS = ['neun', 'bube', 'dame', 'koenig', 'zehn', 'ass'] as const;
/** Sottrum: ohne Neuner (40 Karten, weiterhin 240 Augen). */
export const RANKS_40 = ['bube', 'dame', 'koenig', 'zehn', 'ass'] as const;

const RANK_SYMBOL: Record<string, string> = {
  ass: 'A', zehn: '10', koenig: 'K', dame: 'D', bube: 'B', neun: '9',
};

export function cardLabel(card: Card): string {
  return `${card.suit === 'kreuz' ? '♣' : card.suit === 'pik' ? '♠' : card.suit === 'herz' ? '♥' : '♦'}${RANK_SYMBOL[card.rank] ?? '?'}`;
}

export function cardEyes(card: Card): number {
  switch (card.rank) {
    case 'ass': return 11;
    case 'zehn': return 10;
    case 'koenig': return 4;
    case 'dame': return 3;
    case 'bube': return 2;
    case 'neun': return 0;
    default: return 0;
  }
}

/** 48 Karten (DDoV) bzw. 40 Karten ohne Neuner (Sottrum); zwei Kopien je Karte. */
export function fullDeck(variant: 'ddov' | 'sottrum' = 'ddov'): CardInstance[] {
  return buildDeck(variant === 'sottrum' ? RANKS_40 : RANKS, 2);
}

export { SUITS };
