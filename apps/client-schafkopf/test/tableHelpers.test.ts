import { describe, expect, it } from 'vitest';
import type { SchafkopfAngebot } from '@spiel/schafkopf';
import { chipsFor, kindLabel, sortHandForDisplay, trumpKeysFor } from '../src/tableHelpers';

const card = (suit: string, rank: string) => ({ suit, rank, copy: 0 });

describe('Schafkopf-Helfer', () => {
  it('Trumpfsortierung: Ober zuerst', () => {
    const angebot: SchafkopfAngebot = { kind: 'rufspiel', suit: 'karo', tout: false };
    const keys = trumpKeysFor(angebot);
    const hand = [card('herz', 'ass'), card('kreuz', 'dame'), card('karo', 'bube'), card('pik', 'sieben')];
    const sorted = sortHandForDisplay(hand as never, keys).map((c) => `${c.suit}-${c.rank}`);
    expect(sorted).toEqual(['kreuz-dame', 'karo-bube', 'herz-ass', 'pik-sieben']);
  });

  it('kindLabel und Chips', () => {
    expect(kindLabel({ kind: 'wenz', tout: true })).toBe('Wenz Tout');
    expect(kindLabel({ kind: 'farbsolo', suit: 'herz', tout: false })).toBe('Farbsolo Herz');
    const state = { declarer: 1, partner: 3, gerufen: 'karo', kontra: true, re: false, angebot: { kind: 'rufspiel', suit: 'karo', tout: false } } as never;
    expect(chipsFor(state, 1).some((c) => c.label === 'Alleinspieler')).toBe(true);
    expect(chipsFor(state, 3).some((c) => c.label === 'Partner')).toBe(true);
    expect(chipsFor(state, 0).some((c) => c.label === 'Kontra')).toBe(true);
  });
});
