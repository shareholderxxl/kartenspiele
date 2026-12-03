/**
 * Schafkopf-Ordnungen: Trumpf-Reihenfolgen je Spielart und Bedienen.
 *
 * Rufspiel/Farbsolo: 4 Ober > 4 Unter > Trumpffarbe (S,10,K,9,8,7) = 14 Trümpfe.
 * Wenz: nur die 4 Unter; Ober stehen im Fehl zwischen König und Neun.
 * Farbwenz: 4 Unter + angesagte Farbe (S,10,K,O,9,8,7) = 11 Trümpfe.
 *
 * Bedienen: geführte Farbe/Trumpf zugeben; KEIN Trumpfzwang, KEIN Stichzwang.
 */
import type { Card, CardInstance, Suit } from '@spiel/shared';
import type { SchafkopfGameKind } from './types';

export interface SchafkopfOrder {
  kind: SchafkopfGameKind;
  suit: Suit | null;
  isTrump(card: Card): boolean;
  trumpKey(card: Card): number | null;
  /** Fehl-Rangfolge (höher = stärker). */
  fehlKey(card: Card): number;
  suite(card: Card): 'trump' | Suit;
  /** Trumpf-Reihenfolge (auch Laufende-Kette). */
  trumpList: Array<[Suit, string]>;
}

const OBER: Array<[Suit, string]> = [
  ['kreuz', 'dame'], ['pik', 'dame'], ['herz', 'dame'], ['karo', 'dame'],
];
const UNTER: Array<[Suit, string]> = [
  ['kreuz', 'bube'], ['pik', 'bube'], ['herz', 'bube'], ['karo', 'bube'],
];
const FARBE_SA = [['ass', 7], ['zehn', 6], ['koenig', 5], ['neun', 3], ['acht', 2], ['sieben', 1]] as const;
/** Wenz: Ober zwischen König und Neun. */
const WENZ_FEHL: Record<string, number> = {
  ass: 7, zehn: 6, koenig: 5, dame: 4, neun: 3, acht: 2, sieben: 1,
};
const FEHL: Record<string, number> = {
  ass: 7, zehn: 6, koenig: 5, dame: 3, bube: 2, neun: 3, acht: 2, sieben: 1,
};
// Korrekte Fehl-Rangfolge ohne Ober/Unter (die sind Trumpf):
const FEHL_KLASSISCH: Record<string, number> = {
  ass: 7, zehn: 6, koenig: 5, neun: 4, acht: 3, sieben: 2,
};

export function buildTrumpList(kind: SchafkopfGameKind, suit: Suit | null): Array<[Suit, string]> {
  switch (kind) {
    case 'rufspiel':
      return [...OBER, ...UNTER, ...FARBE_SA.map(([r]) => ['herz', r] as [Suit, string])];
    case 'farbsolo':
      return [...OBER, ...UNTER, ...FARBE_SA.map(([r]) => [suit!, r] as [Suit, string])];
    case 'farbwenz':
      return [...UNTER, ...[['ass', 7], ['zehn', 6], ['koenig', 5], ['dame', 4], ['neun', 3], ['acht', 2], ['sieben', 1]].map(([r]) => [suit!, r as string] as [Suit, string])];
    case 'wenz':
      return [...UNTER];
  }
}

export function buildSchafkopfOrder(kind: SchafkopfGameKind, suit: Suit | null = null): SchafkopfOrder {
  const trumpList = buildTrumpList(kind, suit);
  const trumpKey = new Map<string, number>();
  trumpList.forEach(([s, rank], i) => trumpKey.set(`${s}-${rank}`, i));
  const fehlTable = kind === 'wenz' || kind === 'farbwenz' ? WENZ_FEHL : FEHL_KLASSISCH;

  return {
    kind,
    suit: kind === 'farbsolo' || kind === 'farbwenz' ? suit : null,
    trumpList,
    isTrump(card: Card): boolean {
      return trumpKey.has(`${card.suit}-${card.rank}`);
    },
    trumpKey(card: Card): number | null {
      const k = trumpKey.get(`${card.suit}-${card.rank}`);
      return k === undefined ? null : k;
    },
    fehlKey(card: Card): number {
      return fehlTable[card.rank] ?? 0;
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

/** Führende (gewinnende) Karte eines Stichs: Trumpf vor Fehl, Gleichstand = zuerst. */
export function leadingCard(order: SchafkopfOrder, trick: PlayedCard[]): PlayedCard | null {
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

export function trickWinner(order: SchafkopfOrder, trick: PlayedCard[]): number {
  return leadingCard(order, trick)!.playerIdx;
}

/**
 * Bedienen: geführte Farbe/Trumpf zugeben, sonst frei (kein Trumpfzwang).
 * Sonderregel Rufspiel: wird die Farbe der gerufenen Sau angespielt, muss der
 * Halter der Sau diese zugeben (einfache Form ohne Davonlaufen).
 */
export function isLegalPlay(
  order: SchafkopfOrder,
  trick: PlayedCard[],
  hand: CardInstance[],
  card: CardInstance,
  gerufen: Suit | null = null,
  playerIdx = -1,
): boolean {
  if (!hand.some((c) => c.suit === card.suit && c.rank === card.rank && c.copy === card.copy)) return false;
  if (trick.length === 0) return true;
  const ledSuite = order.suite(trick[0]!.card);
  const mustFollow = hand.some((c) => order.suite(c) === ledSuite);
  if (mustFollow && order.suite(card) !== ledSuite) return false;
  // Rufsau-Pflicht: Farbe der gerufenen Sau angespielt -> Sau zugeben
  if (gerufen && order.suite(trick[0]!.card) === gerufen && !order.isTrump(card)) {
    const sau = hand.find((c) => c.suit === gerufen && c.rank === 'ass');
    if (sau && (card.suit !== gerufen || card.rank !== 'ass')) {
      void playerIdx;
      return false;
    }
  }
  return true;
}

export function legalInTrick(
  order: SchafkopfOrder,
  trick: PlayedCard[],
  hand: CardInstance[],
  gerufen: Suit | null = null,
): CardInstance[] {
  const playable = hand.filter((c) => isLegalPlay(order, trick, hand, c, gerufen));
  return playable.length > 0 ? playable : [...hand];
}
