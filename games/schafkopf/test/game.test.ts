import { describe, expect, it } from 'vitest';
import type { CardInstance, PlayerInfo } from '@spiel/shared';
import { SchafkopfGame } from '../src/game';
import { buildSchafkopfOrder, legalInTrick } from '../src/order';
import { computeSchafkopfRamsch, computeSchafkopfResult, computeSchafkopfSie, type TrickInfo } from '../src/scoring';
import { createSchafkopfPlugin } from '../src/plugin';
import { cardEyes, fullDeck } from '../src/cards';

const c = (suit: string, rank: string): CardInstance => ({ suit: suit as never, rank: rank as never, copy: 0 });
const id = (card: CardInstance): string => `${card.suit}-${card.rank}-${card.copy}`;

function seededRng(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

function players(): PlayerInfo[] {
  return [0, 1, 2, 3].map((i) => ({ id: `p${i}`, name: `S${i}`, isAi: true, connected: true }));
}

function game(seed = 7): SchafkopfGame {
  return new SchafkopfGame({
    gameId: 'sk-test',
    players: players(),
    dealer: 3,
    roundGameNo: 1,
    gamesLeftInRound: 16,
    totalScores: [0, 0, 0, 0],
    roundState: {},
    gameConfig: {},
    rng: seededRng(seed),
  });
}

function tricksOf(sitz: number, karten: CardInstance[]): TrickInfo {
  return { winner: sitz, eyes: karten.reduce((s, k) => s + cardEyes(k), 0), cards: karten.map((k) => ({ playerIdx: sitz, card: k })) };
}

describe('Schafkopf: Karten und Ordnungen', () => {
  it('Rufspiel: 14 Trümpfe (Ober > Unter > Herz)', () => {
    const o = buildSchafkopfOrder('rufspiel', null);
    expect(o.trumpList).toHaveLength(14);
    expect(o.isTrump(c('kreuz', 'dame'))).toBe(true); // Eichel-Ober
    expect(o.trumpKey(c('kreuz', 'dame'))!).toBeLessThan(o.trumpKey(c('pik', 'dame'))!);
    expect(o.trumpKey(c('kreuz', 'bube'))!).toBeLessThan(o.trumpKey(c('herz', 'ass'))!);
    expect(o.isTrump(c('herz', 'zehn'))).toBe(true);
    expect(o.isTrump(c('karo', 'ass'))).toBe(false);
  });

  it('Wenz: nur 4 Unter, Ober stehen im Fehl', () => {
    const o = buildSchafkopfOrder('wenz', null);
    expect(o.trumpList).toHaveLength(4);
    expect(o.isTrump(c('herz', 'dame'))).toBe(false);
    expect(o.fehlKey(c('herz', 'dame'))).toBeGreaterThan(o.fehlKey(c('herz', 'neun')));
    expect(o.fehlKey(c('herz', 'koenig'))).toBeGreaterThan(o.fehlKey(c('herz', 'dame')));
  });

  it('Farbsolo: 14 Trümpfe mit angesagter Farbe', () => {
    const o = buildSchafkopfOrder('farbsolo', 'karo');
    expect(o.trumpList).toHaveLength(14);
    expect(o.isTrump(c('karo', 'ass'))).toBe(true);
    expect(o.isTrump(c('herz', 'ass'))).toBe(false);
  });

  it('Bedienen ohne Trumpfzwang', () => {
    const o = buildSchafkopfOrder('rufspiel', null);
    const trick = [{ playerIdx: 0, card: c('karo', 'ass') }];
    const hand = [c('pik', 'sieben'), c('herz', 'sieben')]; // kann Karo nicht bedienen
    expect(legalInTrick(o, trick, hand)).toHaveLength(2); // frei – Trumpfzwang gibt es nicht
    const hand2 = [c('karo', 'sieben'), c('herz', 'ass')];
    expect(legalInTrick(o, trick, hand2).map(id)).toEqual([id(c('karo', 'sieben'))]); // bedienen
  });

  it('Rufsau muss zugegeben werden', () => {
    const o = buildSchafkopfOrder('rufspiel', null);
    const trick = [{ playerIdx: 0, card: c('karo', 'zehn') }];
    const hand = [c('karo', 'ass'), c('karo', 'sieben'), c('herz', 'ass')];
    expect(legalInTrick(o, trick, hand, 'karo').map(id)).toEqual([id(c('karo', 'ass'))]);
  });
});

describe('Schafkopf: Spielverhandlung', () => {
  it('Rufspiel: gerufene Sau darf nicht selbst gehalten werden', () => {
    const g = game(11);
    g.hands[0] = [c('karo', 'ass'), c('herz', 'dame'), c('herz', 'bube'), c('kreuz', 'zehn'), c('pik', 'neun'), c('herz', 'ass'), c('herz', 'zehn'), c('herz', 'koenig')];
    expect(() => g.ansage(0, { kind: 'rufspiel', suit: 'karo', tout: false })).toThrow('nicht selbst halten');
  });

  it('Rufspiel: Herz-Sau ist Trumpf und kann nicht gerufen werden', () => {
    const g = game(11);
    expect(() => g.ansage(0, { kind: 'rufspiel', suit: 'herz', tout: false })).toThrow('Herz');
  });

  it('Ansage muss höher sein als die bisherige', () => {
    const g = game(11);
    g.hands[0] = [c('karo', 'ass'), c('herz', 'dame'), c('herz', 'bube'), c('kreuz', 'zehn'), c('pik', 'neun'), c('pik', 'zehn'), c('herz', 'zehn'), c('herz', 'koenig')];
    g.hands[1] = [c('kreuz', 'dame'), c('pik', 'dame'), c('karo', 'bube'), c('herz', 'neun'), c('herz', 'acht'), c('herz', 'sieben'), c('karo', 'zehn'), c('karo', 'koenig')];
    g.ansage(0, { kind: 'rufspiel', suit: 'kreuz', tout: false });
    expect(() => g.ansage(1, { kind: 'rufspiel', suit: 'karo', tout: false })).toThrow('nicht höher');
    g.ansage(1, { kind: 'wenz', suit: undefined, tout: false });
    g.ansage(2, null);
    g.ansage(3, null);
    expect(g.phase).toBe('spielen');
    expect(g.declarer).toBe(1);
    expect(g.angebot!.kind).toBe('wenz');
  });

  it('Alle passen -> Ramsch', () => {
    const g = game(23);
    g.ansage(0, null);
    g.ansage(1, null);
    g.ansage(2, null);
    g.ansage(3, null);
    expect(g.phase).toBe('spielen');
    expect(g.declarer).toBeNull();
  });
});

describe('Schafkopf: Wertung', () => {
  it('Rufspiel gewonnen: je +1, Schneider +2, Schwarz +3', () => {
    const o = buildSchafkopfOrder('rufspiel', null);
    const basis = {
      order: o,
      angebot: { kind: 'rufspiel' as const, suit: 'karo' as const, tout: false },
      declarer: 0,
      partner: 2,
      declarerCards: [c('herz', 'dame'), c('herz', 'ass')],
      kontra: false,
      re: false,
    };
    const gewonnen = computeSchafkopfResult({ ...basis, tricks: fakeTricks(61, 0, 2, 5) });
    expect(gewonnen.gewonnen).toBe(true);
    expect(gewonnen.schneider).toBe(false);
    expect(gewonnen.scores).toEqual([1, -1, 1, -1]);

    const schneider = computeSchafkopfResult({ ...basis, tricks: fakeTricks(90, 0, 2, 5) });
    expect(schneider.schneider).toBe(true);
    expect(schneider.scores).toEqual([2, -2, 2, -2]);

    const schwarz = computeSchafkopfResult({ ...basis, tricks: fakeTricks(120, 0, 2, 8) });
    expect(schwarz.schwarz).toBe(true);
    expect(schwarz.scores).toEqual([3, -3, 3, -3]);

    const verloren = computeSchafkopfResult({ ...basis, tricks: fakeTricks(40, 0, 2, 5) });
    expect(verloren.gewonnen).toBe(false);
    expect(verloren.scores).toEqual([-1, 1, -1, 1]);
  });

  it('Solo: Alleinspieler ±6, Gegner je ±2; Kontra verdoppelt', () => {
    const o = buildSchafkopfOrder('farbsolo', 'herz');
    const solo = computeSchafkopfResult({
      order: o,
      angebot: { kind: 'farbsolo', suit: 'herz', tout: false },
      declarer: 1,
      partner: -1,
      declarerCards: [c('herz', 'dame')],
      tricks: fakeTricks(90, 1, -1, 5),
      kontra: true,
      re: false,
    });
    expect(solo.gewonnen).toBe(true);
    expect(solo.schneider).toBe(true);
    // Schneider-Wert 9 ×2 (Kontra): Alleinspieler +18, Gegner je -6
    expect(solo.scores).toEqual([-6, 18, -6, -6]);
  });

  it('Tout-Verlust zählt vollen Tout-Wert', () => {
    const o = buildSchafkopfOrder('wenz', null);
    const tout = computeSchafkopfResult({
      order: o,
      angebot: { kind: 'wenz', suit: undefined, tout: true },
      declarer: 0,
      partner: -1,
      declarerCards: [],
      tricks: fakeTricks(50, 0, -1, 5),
      kontra: false,
      re: false,
    });
    expect(tout.gewonnen).toBe(false);
    expect(tout.scores).toEqual([-18, 6, 6, 6]);
  });

  it('Sie und Ramsch', () => {
    const sie = computeSchafkopfSie(2);
    expect(sie.scores).toEqual([-8, -8, 24, -8]);
    expect(sie.sie).toBe(true);
    const ramsch = computeSchafkopfRamsch(fakeTricks(80, 0, -1, 5));
    expect(ramsch.ramsch).toBe(true);
    expect(ramsch.scores.reduce((a, b) => a + b, 0)).toBe(0);
    expect(ramsch.ramschVerlierer).toBe(0);
  });
});

describe('Schafkopf: Vollspiele', () => {
  it('Plugin treibt Spiele sauber durch (Invarianten)', () => {
    const p = createSchafkopfPlugin();
    for (let seed = 1; seed <= 12; seed++) {
      const state = p.createGame({
        gameId: 'sk-plugin',
        players: players(),
        dealer: seed % 4,
        roundGameNo: 1,
        gamesLeftInRound: 16,
        totalScores: [0, 0, 0, 0],
        roundState: {},
        gameConfig: p.normalizeGameConfig!({}),
        rng: seededRng(seed * 17),
      }) as SchafkopfGame;
      for (let guard = 0; guard < 400 && !p.isFinished(state); guard++) {
        const seat = p.turnSeat(state);
        if (seat === null) break;
        p.aiTurn(state, seat, 'fortgeschritten', seededRng(guard + seed));
      }
      expect(p.isFinished(state)).toBe(true);
      const r = state.result!;
      expect(r.scores.reduce((a, b) => a + b, 0)).toBe(0);
      if (!r.sie && !r.ramsch) {
        expect(state.tricks).toHaveLength(8);
        const eyes = state.tricks.flat().reduce((s, pc) => s + cardEyes(pc.card), 0);
        expect(eyes).toBe(120);
      }
    }
  });

  it('Vollbild: 32 Karten im Deck', () => {
    expect(fullDeck()).toHaveLength(32);
  });
});

/** 8 Stiche mit exakter Augenverteilung: Spielerpartei bekommt `augen` Augen
 *  in `partyTricks` Stichen, die Gegenseite den Rest. */
function fakeTricks(augen: number, sitzA: number, sitzB: number, partyTricks = 5): TrickInfo[] {
  const karten: CardInstance[] = [
    c('karo', 'ass'), c('karo', 'zehn'), c('karo', 'koenig'), c('karo', 'sieben'),
  ];
  const party = [sitzA, sitzB].filter((x) => x >= 0);
  const opponents = [0, 1, 2, 3].filter((x) => !party.includes(x));
  const out: TrickInfo[] = [];
  let partyRest = augen;
  let gegnerRest = 120 - augen;
  for (let t = 0; t < 8; t++) {
    const winner = t < partyTricks
      ? party[t % party.length]!
      : opponents[(t - partyTricks) % opponents.length]!;
    const isParty = party.includes(winner);
    const eyes = isParty ? partyRest : gegnerRest;
    if (isParty) partyRest = 0;
    else gegnerRest = 0;
    out.push({ winner, eyes, cards: karten.map((k) => ({ playerIdx: winner, card: k })) });
  }
  return out;
}
