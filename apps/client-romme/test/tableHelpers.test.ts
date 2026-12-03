import { describe, expect, it } from 'vitest';
import { meldLabel, sortHand } from '../src/tableHelpers';

const card = (suit: string, rank: string, copy = 0) => ({ suit, rank, copy });

describe('Rommé-Helfer', () => {
  it('sortiert Joker zuerst, dann Farbe/Rang', () => {
    const hand = [card('herz', 'sieben'), card('karo', 'ass'), card('karo', 'joker'), card('herz', 'zehn')];
    const sorted = sortHand(hand as never).map((c) => `${c.suit}-${c.rank}`);
    expect(sorted).toEqual(['karo-joker', 'herz-zehn', 'herz-sieben', 'karo-ass']);
  });

  it('meldLabel benennt Meldungsarten', () => {
    expect(meldLabel({ kind: 'folge', cards: [card('herz', 'drei'), card('herz', 'vier'), card('herz', 'fuenf')] })).toBe('Folge (3)');
    expect(meldLabel({ kind: 'reihe', cards: [card('herz', 'neun'), card('pik', 'neun'), card('karo', 'neun')] })).toBe('Reihe (3)');
  });
});
