import { describe, expect, it } from 'vitest';
import type { CardInstance } from '@spiel/shared';
import { computeRamschResult, computeSkatResult, type TrickInfo } from '../src/result';
import type { SkatAnnouncement } from '../src/types';

const c = (suit: string, rank: string): CardInstance => ({ suit: suit as never, rank: rank as never, copy: 0 });

function ann(partial: Partial<SkatAnnouncement>): SkatAnnouncement {
  return { kind: 'farbe', suit: 'karo', hand: false, ouvert: false, schneiderAngek: false, schwarzAngek: false, ...partial };
}

function tricksWith(declarer: number, declarerEyes: number, declarerTricks: number): TrickInfo[] {
  // 10 Stiche a ~12 Augen – Verteilung grob, Augen-Summe ist hier entscheidend
  const out: TrickInfo[] = [];
  let rest = declarerEyes;
  for (let i = 0; i < 10; i++) {
    const winner = i < declarerTricks ? declarer : (declarer + 1) % 3;
    const eyes = i < declarerTricks ? Math.min(12, rest) : 0;
    if (i < declarerTricks) rest -= eyes;
    out.push({ winner, eyes, cards: [] });
  }
  return out;
}

describe('Skat-Wertung', () => {
  it('Grundwert × (Spitzen + Stufen): Karo einfach ohne 1 = 18, Kreuz mit 2 = 36', () => {
    const karo = computeSkatResult({
      announcement: ann({ kind: 'farbe', suit: 'karo' }),
      declarer: 0,
      declarerCards: [c('kreuz', 'bube'), c('herz', 'ass')], // mit 1
      skatEyes: 0,
      tricks: tricksWith(0, 70, 6),
      reizwert: 18,
      kontra: false,
      re: false,
    });
    expect(karo.gameValue).toBe(18); // 9 × (1 Spitze + Spiel)
    expect(karo.gewonnen).toBe(true);
    expect(karo.scores[0]).toBe(18);

    const kreuz = computeSkatResult({
      announcement: ann({ kind: 'farbe', suit: 'kreuz' }),
      declarer: 0,
      declarerCards: [c('kreuz', 'bube'), c('pik', 'bube'), c('herz', 'ass')], // mit 2
      skatEyes: 0,
      tricks: tricksWith(0, 70, 6),
      reizwert: 24,
      kontra: false,
      re: false,
    });
    expect(kreuz.gameValue).toBe(36); // 12 × (2 + 1)
  });

  it('Gewinnstufen: Schneider +1, Schwarz +1, Hand +1', () => {
    const base = {
      announcement: ann({ kind: 'farbe', suit: 'karo' }),
      declarer: 0,
      declarerCards: [c('kreuz', 'bube'), c('herz', 'ass')], // mit 1
      skatEyes: 0,
      reizwert: 18,
      kontra: false,
      re: false,
    };
    const schneider = computeSkatResult({ ...base, tricks: tricksWith(0, 100, 8) });
    expect(schneider.gameValue).toBe(27); // 9 × (1 + 1 + 1)
    expect(schneider.schneider).toBe(true);
    const schwarz = computeSkatResult({ ...base, tricks: tricksWith(0, 120, 10) });
    expect(schwarz.gameValue).toBe(36); // 9 × (1 + 1 + 1 + 1)
    expect(schwarz.schwarz).toBe(true);
    const hand = computeSkatResult({
      ...base,
      announcement: ann({ kind: 'farbe', suit: 'karo', hand: true }),
      tricks: tricksWith(0, 70, 6),
    });
    expect(hand.gameValue).toBe(27); // 9 × (1 + 1 + 1)
  });

  it('Ouvert impliziert beide Ansagen (ISkO 2.5.8): Kreuz ouvert mit 2 = 108, Grand ouvert mit 4 = 264', () => {
    const kreuzOuvert = computeSkatResult({
      announcement: ann({ kind: 'farbe', suit: 'kreuz', hand: true, ouvert: true }),
      declarer: 0,
      declarerCards: [c('kreuz', 'bube'), c('pik', 'bube'), c('herz', 'ass')],
      skatEyes: 0,
      tricks: tricksWith(0, 120, 10),
      reizwert: 24,
      kontra: false,
      re: false,
    });
    expect(kreuzOuvert.gameValue).toBe(108); // 12 × 9

    const grandOuvert = computeSkatResult({
      announcement: ann({ kind: 'grand', suit: undefined, hand: true, ouvert: true }),
      declarer: 0,
      declarerCards: [c('kreuz', 'bube'), c('pik', 'bube'), c('herz', 'bube'), c('karo', 'bube'), c('herz', 'ass')],
      skatEyes: 0,
      tricks: tricksWith(0, 120, 10),
      reizwert: 48,
      kontra: false,
      re: false,
    });
    expect(grandOuvert.gameValue).toBe(264); // 24 × 11
  });

  it('Verloren zählt doppelt negativ, Kontra verdoppelt, Re vervierfacht', () => {
    const base = {
      announcement: ann({ kind: 'farbe', suit: 'herz' }), // Grundwert 10
      declarer: 0,
      declarerCards: [c('kreuz', 'bube'), c('herz', 'ass')], // mit 1
      skatEyes: 0,
      tricks: tricksWith(0, 50, 4),
      reizwert: 20,
      kontra: false,
      re: false,
    };
    const verloren = computeSkatResult(base);
    expect(verloren.gameValue).toBe(20); // 10 × 2
    expect(verloren.gewonnen).toBe(false);
    expect(verloren.scores[0]).toBe(-40); // doppelt
    const kontra = computeSkatResult({ ...base, kontra: true });
    expect(kontra.scores[0]).toBe(-80);
    const mitRe = computeSkatResult({ ...base, kontra: true, re: true });
    expect(mitRe.scores[0]).toBe(-160);
  });

  it('Überreizt: nächstes Grundwert-Vielfaches, das den Reizwert erreicht (ISkO 5.4.1)', () => {
    // ISkO-Beispiel: Reizwert 50, Herz mit 1 (20) -> 50 -> verloren doppelt = -100
    const r = computeSkatResult({
      announcement: ann({ kind: 'farbe', suit: 'herz' }),
      declarer: 0,
      declarerCards: [c('kreuz', 'bube'), c('herz', 'ass')], // mit 1 -> Faktor 2 = 20
      skatEyes: 0,
      tricks: tricksWith(0, 70, 6),
      reizwert: 50,
      kontra: false,
      re: false,
    });
    expect(r.ueberreizt).toBe(true);
    expect(r.gameValue).toBe(50); // 10 × 5 = nächstes Vielfaches ≥ 50
    expect(r.scores[0]).toBe(-100);
  });

  it('Angesagte Stufe verfehlt -> verloren (ISkO 2.5.7), Wert zählt die Ansage', () => {
    const r = computeSkatResult({
      announcement: ann({ kind: 'farbe', suit: 'karo', hand: true, schneiderAngek: true }),
      declarer: 0,
      declarerCards: [c('kreuz', 'bube'), c('herz', 'ass')], // mit 1
      skatEyes: 0,
      tricks: tricksWith(0, 60, 5), // Schneider nicht erreicht
      reizwert: 18,
      kontra: false,
      re: false,
    });
    expect(r.gewonnen).toBe(false);
    expect(r.gameValue).toBe(36); // 9 × (1 + 1 + Hand + Schneider angesagt)
    expect(r.scores[0]).toBe(-72);
  });

  it('Nullspiele: Festwerte 23/35/46/59, gewonnen nur ohne eigenen Stich', () => {
    const nullGewonnen = computeSkatResult({
      announcement: ann({ kind: 'null', suit: undefined }),
      declarer: 0,
      declarerCards: [c('herz', 'ass')],
      skatEyes: 0,
      tricks: tricksWith(0, 0, 0),
      reizwert: 23,
      kontra: false,
      re: false,
    });
    expect(nullGewonnen.gameValue).toBe(23);
    expect(nullGewonnen.gewonnen).toBe(true);
    const nullVerloren = computeSkatResult({
      announcement: ann({ kind: 'null', suit: undefined, hand: true, ouvert: true }),
      declarer: 0,
      declarerCards: [c('herz', 'ass')],
      skatEyes: 0,
      tricks: tricksWith(0, 11, 1), // ein eigener Stich
      reizwert: 46,
      kontra: false,
      re: false,
    });
    expect(nullVerloren.gameValue).toBe(59); // Ouvert Hand
    expect(nullVerloren.gewonnen).toBe(false);
    expect(nullVerloren.scores[0]).toBe(-118);
  });

  it('Ramsch: Verlierer = meisten Augen, Wert 20 (−20 / je +10)', () => {
    const tricks: TrickInfo[] = [
      { winner: 0, eyes: 40, cards: [] },
      { winner: 1, eyes: 30, cards: [] },
      { winner: 2, eyes: 50, cards: [] },
    ];
    const r = computeRamschResult(tricks);
    expect(r.ramsch).toBe(true);
    expect(r.ramschVerlierer).toBe(2);
    expect(r.scores).toEqual([10, 10, -20]);
    const sum = r.scores.reduce((a, b) => a + b, 0);
    expect(sum).toBe(0);
  });
});
