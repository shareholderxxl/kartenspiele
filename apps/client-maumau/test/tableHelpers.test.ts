import { describe, expect, it } from 'vitest';
import { kindLabel, sortHandForDisplay } from '../src/tableHelpers';

const card = (suit: string, rank: string) => ({ suit, rank, copy: 0 });

describe('Mau-Mau-Helfer', () => {
  it('sortiert nach Farbe und Rang', () => {
    const hand = [card('herz', 'sieben'), card('karo', 'ass'), card('kreuz', 'zehn'), card('herz', 'bube')];
    const sorted = sortHandForDisplay(hand as never).map((c) => `${c.suit}-${c.rank}`);
    expect(sorted).toEqual(['kreuz-zehn', 'herz-bube', 'herz-sieben', 'karo-ass']);
  });

  it('kindLabel listet die Hausregeln', () => {
    const label = kindLabel({ neunRichtung: true, assNochmal: false, bubeAufBube: true, mauPflicht: true, startKarten: 5 });
    expect(label).toContain('9 = Richtungswechsel');
    expect(label).toContain('Bube auf Bube');
    expect(label).toContain('Mau-Pflicht');
    expect(label).not.toContain('Ass = nochmal');
  });
});
