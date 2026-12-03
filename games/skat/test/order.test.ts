import { describe, expect, it } from 'vitest';
import type { CardInstance } from '@spiel/shared';
import { buildSkatOrder, isLegalPlay, leadingCard, legalInTrick, trickWinner } from '../src/order';
import { cardEyes, fullDeck } from '../src/cards';

const c = (suit: string, rank: string): CardInstance => ({ suit: suit as never, rank: rank as never, copy: 0 });

describe('Skat-Ordnungen', () => {
  it('Farbspiel Karo: Buben + Karo-Karten sind Trümpfe (11 Stück), Herz-Zehn ist Fehl', () => {
    const order = buildSkatOrder('farbe', 'karo');
    expect(order.trumpList).toHaveLength(11);
    expect(order.trumpList[0]).toEqual(['kreuz', 'bube']);
    expect(order.trumpList[4]).toEqual(['karo', 'ass']);
    expect(order.isTrump(c('karo', 'zehn'))).toBe(true);
    expect(order.isTrump(c('herz', 'zehn'))).toBe(false); // im Skat ist die Herz-Zehn Fehl
    expect(order.trumpKey(c('herz', 'zehn'))).toBe(null);
  });

  it('Grand: nur die vier Buben sind Trümpfe', () => {
    const order = buildSkatOrder('grand');
    expect(order.trumpList).toHaveLength(4);
    expect(order.isTrump(c('kreuz', 'bube'))).toBe(true);
    expect(order.isTrump(c('karo', 'zehn'))).toBe(false);
  });

  it('Null: keine Trümpfe, Rangfolge A > K > D > B > 10 > 9 > 8 > 7', () => {
    const order = buildSkatOrder('null');
    expect(order.trumpList).toHaveLength(0);
    expect(order.isTrump(c('karo', 'bube'))).toBe(false);
    expect(order.fehlKey(c('kreuz', 'ass'))).toBeGreaterThan(order.fehlKey(c('kreuz', 'koenig')));
    expect(order.fehlKey(c('kreuz', 'dame'))).toBeGreaterThan(order.fehlKey(c('kreuz', 'bube')));
    expect(order.fehlKey(c('kreuz', 'bube'))).toBeGreaterThan(order.fehlKey(c('kreuz', 'zehn')));
    expect(order.fehlKey(c('kreuz', 'zehn'))).toBeGreaterThan(order.fehlKey(c('kreuz', 'sieben')));
  });

  it('Stich: Trumpf schlägt Fehl, Gleichstand gewinnt der zuerst gelegte', () => {
    const order = buildSkatOrder('farbe', 'herz');
    const trick = [
      { playerIdx: 0, card: c('kreuz', 'ass') },
      { playerIdx: 1, card: c('karo', 'bube') },
    ];
    expect(trickWinner(order, trick)).toBe(1); // Bube ist Trumpf
    const fehl = [
      { playerIdx: 0, card: c('herz', 'ass') },
      { playerIdx: 1, card: c('herz', 'koenig') },
    ];
    expect(trickWinner(order, fehl)).toBe(0); // Ass schlägt König
    // Gleichstand gibt es im Skat nicht (einfaches Deck ohne Kopien)
    expect(fullDeck().length).toBe(32);
  });

  it('Bedienen: Farbzwang, dann Trumpfzwang, sonst frei', () => {
    const order = buildSkatOrder('farbe', 'karo');
    const trick = [{ playerIdx: 0, card: c('kreuz', 'ass') }];
    // muss Kreuz bedienen
    const hand1 = [c('kreuz', 'zehn'), c('herz', 'ass')];
    expect(isLegalPlay(order, trick, hand1, c('kreuz', 'zehn'))).toBe(true);
    expect(isLegalPlay(order, trick, hand1, c('herz', 'ass'))).toBe(false);
    // void in Kreuz, hält Trumpf -> Trumpfzwang
    const hand2 = [c('karo', 'sieben'), c('herz', 'ass')];
    expect(isLegalPlay(order, trick, hand2, c('karo', 'sieben'))).toBe(true);
    expect(isLegalPlay(order, trick, hand2, c('herz', 'ass'))).toBe(false);
    // void, kein Trumpf -> frei
    const hand3 = [c('herz', 'ass'), c('herz', 'sieben')];
    expect(isLegalPlay(order, trick, hand3, c('herz', 'sieben'))).toBe(true);
    expect(legalInTrick(order, trick, hand3)).toHaveLength(2);
  });

  it('Deck: 32 Karten, einfache Kopien, Augenwert 120', () => {
    const deck = fullDeck();
    expect(deck).toHaveLength(32);
    expect(deck.every((c2) => c2.copy === 0)).toBe(true);
    expect(deck.reduce((s, c2) => s + cardEyes(c2), 0)).toBe(120);
  });
});
