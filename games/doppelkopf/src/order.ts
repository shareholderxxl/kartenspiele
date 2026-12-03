import type { Card, CardInstance, Suit } from '@spiel/shared';
import type { GameKind, RuleVariant } from './types';

export interface CardOrder {
  kind: GameKind;
  soloSuit: Suit | null;
  isTrump(card: Card): boolean;
  trumpKey(card: Card): number | null;
  fehlKey(card: Card): number;
  suite(card: Card): 'trump' | Suit;
  trumpList: Array<[Suit, string]>;
}

const NORMAL_TRUMP: Array<[Suit, string]> = [
  ['herz', 'zehn'], ['kreuz', 'dame'], ['pik', 'dame'], ['herz', 'dame'],
  ['karo', 'dame'], ['kreuz', 'bube'], ['pik', 'bube'], ['herz', 'bube'],
  ['karo', 'bube'], ['karo', 'ass'], ['karo', 'zehn'], ['karo', 'koenig'],
  ['karo', 'neun'],
];

/** Sottrumer Normalspiel: Karo 10 ist die Spitze, die Herzzehn ist reines Fehl. */
const SOTTRUM_NORMAL: Array<[Suit, string]> = [
  ['karo', 'zehn'], ['kreuz', 'dame'], ['pik', 'dame'], ['herz', 'dame'],
  ['karo', 'dame'], ['kreuz', 'bube'], ['pik', 'bube'], ['herz', 'bube'],
  ['karo', 'bube'], ['karo', 'ass'], ['karo', 'koenig'],
];

/** Ehren (Damen, dann Buben) – Grundstock aller Spiele beider Regelwerke. */
const EHREN: Array<[Suit, string]> = NORMAL_TRUMP.slice(1, 9);

function buildTrumpList(kind: GameKind, soloSuit: Suit | null, variant: RuleVariant): Array<[Suit, string]> {
  if (variant === 'sottrum') {
    switch (kind) {
      case 'normal':
        return [...SOTTRUM_NORMAL];
      case 'farbsolo': {
        // Zehn der Trumpffarbe ist die Spitze; die Herzzehn ist nur im Herz-Solo Trumpf
        const s = soloSuit!;
        return [[s, 'zehn'], ...EHREN, [s, 'ass'], [s, 'koenig']];
      }
      case 'grand':
        return [...EHREN];
      case 'damensolo':
        return [['kreuz', 'dame'], ['pik', 'dame'], ['herz', 'dame'], ['karo', 'dame']];
      case 'bubensolo':
        return [['kreuz', 'bube'], ['pik', 'bube'], ['herz', 'bube'], ['karo', 'bube']];
      case 'fleischlos':
        return [];
    }
  }
  switch (kind) {
    case 'normal':
      return [...NORMAL_TRUMP];
    case 'farbsolo': {
      const s = soloSuit!;
      const tail: Array<[Suit, string]> = [
        [s, 'ass'], [s, 'zehn'], [s, 'koenig'], [s, 'neun'],
      ].filter(([suit, rank]) => !(suit === 'herz' && rank === 'zehn')) as Array<[Suit, string]>;
      return [...NORMAL_TRUMP.slice(0, 9), ...tail];
    }
    case 'grand':
      return [...EHREN];
    case 'damensolo':
      return [['kreuz', 'dame'], ['pik', 'dame'], ['herz', 'dame'], ['karo', 'dame']];
    case 'bubensolo':
      return [['kreuz', 'bube'], ['pik', 'bube'], ['herz', 'bube'], ['karo', 'bube']];
    case 'fleischlos':
      return [];
  }
}

const RANK_FEHL_KEY: Record<string, number> = {
  ass: 5, zehn: 4, koenig: 3, dame: 2, bube: 1, neun: 0,
};

export function buildCardOrder(kind: GameKind, soloSuit: Suit | null = null, variant: RuleVariant = 'ddov'): CardOrder {
  const trumpList = buildTrumpList(kind, soloSuit, variant);
  const trumpKey = new Map<string, number>();
  trumpList.forEach(([suit, rank], i) => trumpKey.set(`${suit}-${rank}`, i));

  return {
    kind,
    soloSuit,
    trumpList,
    isTrump(card: Card): boolean {
      return trumpKey.has(`${card.suit}-${card.rank}`);
    },
    trumpKey(card: Card): number | null {
      const k = trumpKey.get(`${card.suit}-${card.rank}`);
      return k === undefined ? null : k;
    },
    fehlKey(card: Card): number {
      return RANK_FEHL_KEY[card.rank]!;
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
 * Führende (den Stich gewinnende) Karte eines Stichs gemäß TSR 5.3.3:
 * - Liegt ein Trumpf im Stich, gewinnt der höchste Trumpf – auch auf eine
 *   aufgespielte Fehlfarbe (Stechen, 2.3.2: jede Trumpfkarte schlägt jede Fehlkarte).
 * - Ohne Trumpf gewinnt die ranghöchste Karte der aufgespielten Fehlfarbe.
 * - Gleichrangige Karten: die vom weiter vorn Sitzenden gelegte ist die ranghöhere.
 */
export function leadingCard(order: CardOrder, trick: PlayedCard[]): PlayedCard | null {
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

/** Ermittelt den Stichgewinner gemäß TSR 5.3.3. */
export function trickWinner(order: CardOrder, trick: PlayedCard[]): number {
  return leadingCard(order, trick)!.playerIdx;
}

/** Prüft, ob das Legen einer Karte regelgerecht ist (Bedienen, TSR 5.2). */
export function isLegalPlay(order: CardOrder, trick: PlayedCard[], hand: CardInstance[], card: CardInstance): boolean {
  if (!hand.some((c) => c.suit === card.suit && c.rank === card.rank && c.copy === card.copy)) return false;
  if (trick.length === 0) return true;
  const ledSuite = order.suite(trick[0]!.card);
  const mustFollow = hand.some((c) => order.suite(c) === ledSuite);
  if (!mustFollow) return true;
  return order.suite(card) === ledSuite;
}
