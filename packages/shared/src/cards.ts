/**
 * Spiel-agnostische Kartengrundlagen. Rangnamen und Kartenwertung gehören in die
 * Spiele selbst (siehe games/doppelkopf/src/cards.ts): Doppelkopf hat 6 Ränge und
 * 2 Kopien je Karte (48), Skat 8 Ränge und 1 Kopie (32).
 */
export type Suit = 'kreuz' | 'pik' | 'herz' | 'karo';

export interface Card {
  suit: Suit;
  rank: string;
}

export interface CardInstance extends Card {
  /** Kopie-Index (0 = einfach; 1+ bei Doppelblättern/Jokern). */
  copy: number;
}

export const SUITS: readonly Suit[] = ['kreuz', 'pik', 'herz', 'karo'];

/** 13 Ränge des französischen Vollblatts (für Rommé/52er-Spiele). */
export const RANKS52: readonly string[] = [
  'zwei', 'drei', 'vier', 'fuenf', 'sechs', 'sieben', 'acht', 'neun', 'zehn',
  'bube', 'dame', 'koenig', 'ass',
];

export function cardId(card: CardInstance): string {
  return `${card.suit}-${card.rank}-${card.copy}`;
}

export function parseCardId(id: string): CardInstance {
  const [suit, rank, copy] = id.split('-');
  return { suit: suit as Suit, rank: rank!, copy: Number(copy) };
}

/** Baut ein Deck aus den Rängen eines Spiels (Kopien je Rang). */
export function buildDeck(ranks: readonly string[], copies: number): CardInstance[] {
  const deck: CardInstance[] = [];
  for (const suit of SUITS) {
    for (const rank of ranks) {
      for (let copy = 0; copy < copies; copy++) {
        deck.push({ suit, rank, copy });
      }
    }
  }
  return deck;
}

/** Joker-Karten (Spielcode 'joker', Farbe nur als Platzhalter). */
export function jokerCards(count: number): CardInstance[] {
  return Array.from({ length: count }, (_, copy) => ({ suit: 'karo' as Suit, rank: 'joker', copy }));
}

export function shuffle<T>(items: T[], rng: () => number = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i]!;
    out[i] = out[j]!;
    out[j] = tmp;
  }
  return out;
}
