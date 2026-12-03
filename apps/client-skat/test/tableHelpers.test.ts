import { describe, expect, it } from 'vitest';
import type { SkatAnnouncement } from '@spiel/skat';
import { chipsFor, formatScore, kindLabel, reizStufen, sortHandForDisplay, trumpKeysFor } from '../src/tableHelpers';

const card = (suit: string, rank: string) => ({ suit, rank, copy: 0 });

const ann = (over: Partial<SkatAnnouncement> = {}): SkatAnnouncement => ({
  kind: 'farbe', suit: 'karo', hand: false, ouvert: false, schneiderAngek: false, schwarzAngek: false, ...over,
});

describe('sortHandForDisplay', () => {
  it('sortiert Trumpf zuerst nach Trumpfordnung, dann Fehl nach Farbe', () => {
    const hand = [card('herz', 'neun'), card('karo', 'ass'), card('kreuz', 'ass'), card('kreuz', 'bube')];
    const keys = trumpKeysFor(ann());
    const sorted = sortHandForDisplay(hand as never, keys).map((c) => `${c.suit}-${c.rank}`);
    // Kreuz-Bube (1. Trumpf) vor Karo-Ass (5. Trumpf), dann Fehl
    expect(sorted).toEqual(['kreuz-bube', 'karo-ass', 'kreuz-ass', 'herz-neun']);
  });

  it('Null: keine Trümpfe, Rangfolge A > K > D > B > 10', () => {
    const hand = [card('herz', 'zehn'), card('herz', 'ass'), card('herz', 'bube'), card('herz', 'koenig')];
    const sorted = sortHandForDisplay(hand as never, trumpKeysFor(ann({ kind: 'null', suit: undefined })), false).map((c) => c.rank);
    expect(sorted).toEqual(['ass', 'koenig', 'bube', 'zehn']);
  });
});

describe('kindLabel', () => {
  it('benennt Spielart und Stufen', () => {
    expect(kindLabel(ann())).toBe('Farbspiel Karo');
    expect(kindLabel(ann({ kind: 'grand', suit: undefined, hand: true }))).toBe('Grand (Hand)');
    expect(kindLabel(ann({ kind: 'null', suit: undefined, hand: true, ouvert: true, schneiderAngek: true, schwarzAngek: true })))
      .toBe('Null (Hand, Ouvert)');
    expect(kindLabel(ann({ kind: 'grand', suit: undefined, hand: true, schneiderAngek: true })))
      .toBe('Grand (Hand, Schneider angesagt)');
    expect(kindLabel(null)).toBe('');
  });
});

describe('chipsFor', () => {
  it('markiert Alleinspieler und Kontra/Re', () => {
    const state = {
      declarer: 1,
      kontra: true,
      re: true,
      announcement: ann(),
    } as never;
    const chips = chipsFor(state, 1);
    expect(chips.some((c) => c.label === 'Alleinspieler')).toBe(true);
    expect(chips.some((c) => c.label === 'Re')).toBe(true);
    expect(chips.some((c) => c.label.startsWith('Farbspiel'))).toBe(true);
    const gegner = chipsFor(state, 0);
    expect(gegner.some((c) => c.label === 'Kontra')).toBe(true);
    expect(gegner.some((c) => c.label === 'Alleinspieler')).toBe(false);
  });
});

describe('Helfer', () => {
  it('reizStufen: aufsteigend ab der Untergrenze', () => {
    expect(reizStufen(18).slice(0, 3)).toEqual([18, 20, 22]);
    expect(reizStufen(264)).toEqual([264]);
    expect(reizStufen(300)).toEqual([]);
  });
  it('formatScore: Plus nur bei positiven Werten', () => {
    expect(formatScore(12)).toBe('+12');
    expect(formatScore(-30)).toBe('-30');
    expect(formatScore(0)).toBe('0');
  });
});
