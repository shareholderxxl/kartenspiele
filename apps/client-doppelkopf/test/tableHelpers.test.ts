import { describe, expect, it } from 'vitest';
import { chipsFor, kindLabel, sortHandForDisplay } from '../src/tableHelpers';

const card = (suit: string, rank: string, copy: 0 | 1 = 0) => ({ suit, rank, copy });

describe('sortHandForDisplay', () => {
  it('sortiert Trumpf zuerst nach Trumpfordnung, dann Fehl nach Kreuz/Pik/Herz', () => {
    const hand = [card('herz', 'neun'), card('karo', 'neun'), card('kreuz', 'ass'), card('herz', 'zehn')];
    const trumpOrder = ['herz-zehn', 'karo-neun'];
    const sorted = sortHandForDisplay(hand as never, trumpOrder).map((c) => `${c.suit}-${c.rank}`);
    expect(sorted).toEqual(['herz-zehn', 'karo-neun', 'kreuz-ass', 'herz-neun']);
  });
});

describe('kindLabel', () => {
  it('benennt Farbsolo mit der Farbe', () => {
    expect(kindLabel('farbsolo', 'pik')).toBe('Farbsolo Pik');
    expect(kindLabel('normal', null)).toBe('Normalspiel');
  });
});

describe('chipsFor', () => {
  const state = {
    gameKind: 'farbsolo', soloist: 1,
    partyKnown: { 0: null, 1: 're', 2: null, 3: null },
    weddingState: null,
    announcementsByPlayer: [{ playerIdx: 1, level: 're' }, { playerIdx: 2, level: 'keine90' }],
  };
  it('zeigt Solist und Re ohne Doppel-Chip', () => {
    const chips = chipsFor(state as never, 1).map((c) => c.label);
    expect(chips).toContain('Solist');
    expect(chips.filter((c) => c === 'Re')).toHaveLength(1);
  });
  it('zeigt Absagen beim richtigen Spieler', () => {
    expect(chipsFor(state as never, 2).map((c) => c.label)).toContain('keine 90');
    expect(chipsFor(state as never, 3)).toHaveLength(0);
  });
});
