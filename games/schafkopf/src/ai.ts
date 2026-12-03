/**
 * Schafkopf-KI: Spielverhandlung über die Blattstärke (bestesSpiel),
 * Stichspiel mit Parteisinn (Spielerpartei holt Augen, Gegner stehlen/schmieren).
 */
import type { AiLevel, CardInstance } from '@spiel/shared';
import { cardEyes } from './cards';
import { buildSchafkopfOrder, legalInTrick, leadingCard, type PlayedCard, type SchafkopfOrder } from './order';
import type { SchafkopfGame } from './game';
import type { SchafkopfAngebot } from './types';

export interface SchafkopfAiOpt {
  rng: () => number;
}

function power(order: SchafkopfOrder, c: CardInstance): number {
  const k = order.trumpKey(c);
  return k !== null ? 100 - k : order.fehlKey(c) * 10;
}

function winsNow(order: SchafkopfOrder, trick: PlayedCard[], c: CardInstance, me: number): boolean {
  if (trick.length === 0) return true;
  const lead = leadingCard(order, [...trick, { playerIdx: me, card: c }]);
  return lead !== null && lead.card.suit === c.suit && lead.card.rank === c.rank && lead.card.copy === c.copy;
}

/** Ansage in der Spielverhandlung: bestes Spiel oder „weiter". */
export function chooseAngebot(g: SchafkopfGame, seat: number): SchafkopfAngebot | null {
  const angebot = g.bestesSpiel(g.hands[seat]!);
  if (!angebot) return null;
  const rank = { rufspiel: 1, farbwenz: 2, wenz: 3, farbsolo: 4 }[angebot.kind] + (angebot.tout ? 1 : 0);
  const bisher = Math.max(0, ...g.ansagen.map((a) => (a.angebot ? ({ rufspiel: 1, farbwenz: 2, wenz: 3, farbsolo: 4 }[a.angebot.kind] + (a.angebot.tout ? 1 : 0)) : 0)));
  // Nur ansagen, wenn höher als bisher (erste Ansage darf starten)
  return rank > bisher ? angebot : null;
}

/** Karte spielen: Parteisinn – Spielerpartei holt Augen, Gegner stehlen/schmieren. */
export function chooseKarte(g: SchafkopfGame, seat: number): CardInstance {
  const order = g.order!;
  const trick = g.trickResolved ? [] : g.currentTrick;
  const hand = g.hands[seat]!;
  const legal = legalInTrick(order, trick, hand, g.gerufen);
  const isSpieler = seat === g.declarer || (g.partner >= 0 && seat === g.partner);

  if (trick.length === 0) {
    return lead(order, legal, isSpieler, hand);
  }

  const winning = legal.filter((c) => winsNow(order, trick, c, seat));
  const losing = legal.filter((c) => !winsNow(order, trick, c, seat));
  const eyes = trick.reduce((s, pc) => s + cardEyes(pc.card), 0);
  const winner = leadingCard(order, trick)!.playerIdx;
  const partnerGewinnt = !isSpieler && g.partner >= 0 && winner === g.partner;

  if (isSpieler) {
    if (winning.length > 0 && (eyes >= 4 || losing.length === 0)) {
      return [...winning].sort((a, b) => power(order, a) - power(order, b))[0]!;
    }
    return [...(losing.length > 0 ? losing : legal)]
      .sort((a, b) => cardEyes(a) - cardEyes(b) || power(order, a) - power(order, b))[0]!;
  }

  if (partnerGewinnt) {
    // Schmieren: Augen auf den Partner (keine Trümpfe verschwenden)
    const fehl = losing.filter((c) => !order.isTrump(c));
    const pool = fehl.length > 0 ? fehl : (losing.length > 0 ? losing : legal);
    return [...pool].sort((a, b) => cardEyes(b) - cardEyes(a) || power(order, b) - power(order, a))[0]!;
  }
  if (winning.length > 0 && (eyes >= 4 || losing.length === 0)) {
    return [...winning].sort((a, b) => power(order, a) - power(order, b))[0]!;
  }
  return [...(losing.length > 0 ? losing : legal)]
    .sort((a, b) => cardEyes(a) - cardEyes(b) || power(order, a) - power(order, b))[0]!;
}

function lead(order: SchafkopfOrder, legal: CardInstance[], isSpieler: boolean, hand: CardInstance[]): CardInstance {
  const trumps = legal.filter((c) => order.isTrump(c));
  const fehl = legal.filter((c) => !order.isTrump(c));
  if (isSpieler) {
    // Trümpfe ziehen, wenn genug da sind
    if (trumps.length >= 5 || (trumps.length >= 3 && (order.trumpKey(trumps[0]!) ?? 99) <= 1)) {
      return [...trumps].sort((a, b) => power(order, b) - power(order, a))[0]!;
    }
    if (fehl.length > 0) return [...fehl].sort((a, b) => power(order, b) - power(order, a))[0]!;
    return [...legal].sort((a, b) => power(order, b) - power(order, a))[0]!;
  }
  // Gegner: hohe Fehlkarte führen, sonst niedrigster Trumpf
  if (fehl.length > 0) return [...fehl].sort((a, b) => power(order, b) - power(order, a))[0]!;
  void hand;
  return [...legal].sort((a, b) => power(order, a) - power(order, b))[0]!;
}

export function chooseAction(g: SchafkopfGame, seat: number, level: AiLevel): { type: string; [k: string]: unknown } {
  void level;
  if (g.phase === 'ansagen') {
    return { type: 'ansage', angebot: chooseAngebot(g, seat) };
  }
  const legal = legalInTrick(g.order!, g.trickResolved ? [] : g.currentTrick, g.hands[seat]!, g.gerufen);
  if (g.phase === 'spielen' && g.tricks.length === 0 && g.currentTrick.length === 0) {
    if (!g.kontra && seat !== g.declarer && (g.partner < 0 || seat !== g.partner)) {
      // Kontra bei schwacher Spielerpartei (viele Augen in der eigenen Hand)
      const eyes = g.hands[seat]!.reduce((s, c) => s + cardEyes(c), 0);
      if (eyes >= 32) return { type: 'kontra' };
    }
    if (g.kontra && !g.re && (seat === g.declarer || seat === g.partner)) {
      return { type: 're' };
    }
  }
  const karte = chooseKarte(g, seat);
  void legal;
  return { type: 'playCard', cardId: `${karte.suit}-${karte.rank}-${karte.copy}` };
}

export { buildSchafkopfOrder };
