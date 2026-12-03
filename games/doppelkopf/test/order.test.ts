import { describe, expect, it } from 'vitest';
import { buildCardOrder, isLegalPlay, trickWinner } from '../src/order';
import type { CardInstance } from '@spiel/shared';

const c = (suit: string, rank: string, copy: 0 | 1 = 0): CardInstance => ({ suit: suit as never, rank: rank as never, copy });

describe('Trumpf-Reihenfolge Normalspiel (TSR 2.3.4)', () => {
  const o = buildCardOrder('normal');
  it('hat 26 Trumpfkarten in korrekter Reihenfolge', () => {
    expect(o.trumpList).toHaveLength(13);
    expect(o.trumpList[0]![0]).toBe('herz');
    expect(o.trumpList[0]![1]).toBe('zehn');
    expect(o.trumpList[1]![0]).toBe('kreuz');
    expect(o.trumpList[1]![1]).toBe('dame');
    expect(o.trumpList[12]![0]).toBe('karo');
    expect(o.trumpList[12]![1]).toBe('neun');
  });
  it('Herz 10 ist höchster Trumpf vor Kreuz Dame', () => {
    const t = [{ playerIdx: 0, card: c('herz', 'zehn') }, { playerIdx: 1, card: c('kreuz', 'dame') }];
    expect(trickWinner(o, t)).toBe(0);
  });
  it('Karo Dame sticht Karo Ass', () => {
    const t = [{ playerIdx: 0, card: c('karo', 'ass') }, { playerIdx: 1, card: c('karo', 'dame') }];
    expect(trickWinner(o, t)).toBe(1);
  });
  it('Fehlfarben: Kreuz Ass > Kreuz König, Herz Neun ist Fehl', () => {
    expect(o.isTrump(c('herz', 'neun'))).toBe(false);
    expect(o.isTrump(c('karo', 'neun'))).toBe(true);
    expect(o.isTrump(c('herz', 'zehn'))).toBe(true);
    const t = [{ playerIdx: 0, card: c('kreuz', 'koenig') }, { playerIdx: 1, card: c('kreuz', 'ass') }];
    expect(trickWinner(o, t)).toBe(1);
  });
  it('Gleichrangige Karte: weiter vorn Sitzender gewinnt (TSR 5.3.3)', () => {
    const t = [{ playerIdx: 1, card: c('kreuz', 'dame', 1) }, { playerIdx: 2, card: c('kreuz', 'dame', 0) }];
    expect(trickWinner(o, t)).toBe(1);
  });
  it('Zwei Füchse im Stich: der zuerst gelegte gewinnt (Gleichstand, TSR 5.3.3)', () => {
    const t = [
      { playerIdx: 2, card: c('karo', 'ass', 1) },
      { playerIdx: 1, card: c('karo', 'ass', 0) },
    ];
    expect(trickWinner(o, t)).toBe(2); // früher im Stich -> ranghöher, der zweite Fuchs "sticht nicht"
  });

  it('Herz aufspielen: Herz Neun schlägt Herz Ass nicht', () => {
    const t = [{ playerIdx: 0, card: c('herz', 'ass') }, { playerIdx: 1, card: c('herz', 'neun') }];
    expect(trickWinner(o, t)).toBe(0);
  });
});

describe('Stechen auf Fehlfarbe (TSR 2.3.2 / 5.3.3)', () => {
  const o = buildCardOrder('normal');
  it('Probespiel-Fall: ♥K geführt, ♦A sticht und gewinnt vor ♥A', () => {
    // KI3: ♥K (Aufspiel), KI4: ♣9 (Abwurf), Spieler1: ♦A (Trumpf), KI2: ♥A
    const t = [
      { playerIdx: 2, card: c('herz', 'koenig') },
      { playerIdx: 3, card: c('kreuz', 'neun') },
      { playerIdx: 0, card: c('karo', 'ass') },
      { playerIdx: 1, card: c('herz', 'ass') },
    ];
    expect(trickWinner(o, t)).toBe(0); // ♦A ist Trumpf und schlägt jede Fehlkarte
  });
  it('Überstechen: ♦D sticht ♦A aus', () => {
    const t = [
      { playerIdx: 2, card: c('herz', 'koenig') },
      { playerIdx: 0, card: c('karo', 'ass') },
      { playerIdx: 1, card: c('karo', 'dame') },
      { playerIdx: 3, card: c('herz', 'ass') },
    ];
    expect(trickWinner(o, t)).toBe(1);
  });
  it('Mehrere Trümpfe: höchster gewinnt (Herz 10 toppt alles)', () => {
    const t = [
      { playerIdx: 0, card: c('kreuz', 'ass') },
      { playerIdx: 1, card: c('karo', 'ass') },
      { playerIdx: 2, card: c('herz', 'zehn') },
      { playerIdx: 3, card: c('kreuz', 'dame') },
    ];
    expect(trickWinner(o, t)).toBe(2);
  });
  it('Ohne Trumpf gewinnt die höchste Karte der aufgespielten Fehlfarbe', () => {
    const t = [
      { playerIdx: 0, card: c('herz', 'koenig') },
      { playerIdx: 1, card: c('kreuz', 'neun') },
      { playerIdx: 2, card: c('pik', 'ass') }, // Abwurf, keine Herz-Fehlkarte
      { playerIdx: 3, card: c('herz', 'ass') },
    ];
    expect(trickWinner(o, t)).toBe(3);
  });
  it('Abwurf auf Trumpf-Aufspiel gewinnt nie', () => {
    const t = [
      { playerIdx: 0, card: c('karo', 'neun') }, // ♦9 niedrigster Trumpf
      { playerIdx: 1, card: c('kreuz', 'ass') }, // keine Karo/Trumpf im Blatt? -> Abwurf unzulässig, aber Winner-Logik prüfen wir isoliert
      { playerIdx: 2, card: c('herz', 'ass') },
      { playerIdx: 3, card: c('pik', 'dame') }, // ♠D ist Trumpf und gewinnt
    ];
    expect(trickWinner(o, t)).toBe(3);
  });
});

describe('Bedienen (TSR 5.2)', () => {
  const o = buildCardOrder('normal');
  const hand = [c('kreuz', 'ass'), c('herz', 'zehn'), c('pik', 'neun')];
  it('muss Fehlfarbe bedienen', () => {
    const trick = [{ playerIdx: 0, card: c('kreuz', 'koenig') }];
    expect(isLegalPlay(o, trick, hand, c('kreuz', 'ass'))).toBe(true);
    expect(isLegalPlay(o, trick, hand, c('pik', 'neun'))).toBe(false);
  });
  it('darf stechen, wenn Fehlfarbe nicht vorhanden', () => {
    const hand2 = [c('herz', 'zehn'), c('pik', 'neun')];
    const trick = [{ playerIdx: 0, card: c('kreuz', 'koenig') }];
    expect(isLegalPlay(o, trick, hand2, c('herz', 'zehn'))).toBe(true);
    expect(isLegalPlay(o, trick, hand2, c('pik', 'neun'))).toBe(true);
  });
  it('Trumpf muss bedient werden', () => {
    const trick = [{ playerIdx: 0, card: c('karo', 'ass') }];
    expect(isLegalPlay(o, trick, hand, c('kreuz', 'ass'))).toBe(false);
    expect(isLegalPlay(o, trick, hand, c('herz', 'zehn'))).toBe(true);
  });
});

describe('Trumpf-Reihenfolge Farbsolo (TSR 2.3.5)', () => {
  it('Kreuz-Farbsolo: Kreuz Ass Trumpf über Kreuz König', () => {
    const o = buildCardOrder('farbsolo', 'kreuz');
    expect(o.isTrump(c('kreuz', 'ass'))).toBe(true);
    const t = [{ playerIdx: 0, card: c('kreuz', 'koenig') }, { playerIdx: 1, card: c('kreuz', 'ass') }];
    expect(trickWinner(o, t)).toBe(1);
  });
  it('Herz-Farbsolo: Herz 10 bleibt höchster Trumpf, Herz Ass danach', () => {
    const o = buildCardOrder('farbsolo', 'herz');
    const t = [{ playerIdx: 0, card: c('herz', 'ass') }, { playerIdx: 1, card: c('herz', 'zehn') }];
    expect(trickWinner(o, t)).toBe(1);
    expect(o.trumpList.filter((t) => t[0] === 'herz').map((t) => t[1])).toEqual(['zehn', 'dame', 'bube', 'ass', 'koenig', 'neun']);
  });
});

describe('Damen- und Bubensolo, Fleischloser (TSR 2.3.6/2.3.7)', () => {
  it('Damensolo: nur Damen sind Trumpf, Bube ist Fehl', () => {
    const o = buildCardOrder('damensolo');
    expect(o.isTrump(c('kreuz', 'dame'))).toBe(true);
    expect(o.isTrump(c('kreuz', 'bube'))).toBe(false);
    expect(o.isTrump(c('karo', 'ass'))).toBe(false);
  });
  it('Fleischloser: keine Trumpfkarten', () => {
    const o = buildCardOrder('fleischlos');
    expect(o.trumpList).toHaveLength(0);
    expect(o.isTrump(c('kreuz', 'dame'))).toBe(false);
  });
});
