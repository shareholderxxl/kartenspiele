import type { CardInstance } from '@spiel/shared';
import { rankIndex } from '@spiel/romme';

export const cardKeyOf = (c: { suit: string; rank: string; copy: number }): string => `${c.suit}-${c.rank}-${c.copy}`;

/** Hand sortieren: Joker links, dann Farbe (Eichel/Gras/Herz/Schellen), Rang absteigend. */
export function sortHand(hand: CardInstance[]): CardInstance[] {
  const suitOrder: Record<string, number> = { kreuz: 0, pik: 1, herz: 2, karo: 3 };
  return [...hand].sort((a, b) => {
    if (a.rank === 'joker' && b.rank !== 'joker') return -1;
    if (b.rank === 'joker' && a.rank !== 'joker') return 1;
    if (a.rank === 'joker' && b.rank === 'joker') return a.copy - b.copy;
    if (suitOrder[a.suit] !== suitOrder[b.suit]) return suitOrder[a.suit]! - suitOrder[b.suit]!;
    return rankIndex(b.rank, true) - rankIndex(a.rank, true);
  });
}

export function formatScore(n: number): string {
  return n > 0 ? `+${n}` : `${n}`;
}

export function meldLabel(m: { kind: string; cards: CardInstance[] }): string {
  return m.kind === 'folge' ? `Folge (${m.cards.length})` : `Reihe (${m.cards.length})`;
}
