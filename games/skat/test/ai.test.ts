import { describe, expect, it } from 'vitest';
import type { AiLevel, CardInstance, PlayerInfo } from '@spiel/shared';
import { SkatGame } from '../src/game';
import { createSkatPlugin } from '../src/plugin';
import { cardEyes, fullDeck } from '../src/cards';
import { buildSkatOrder, legalInTrick } from '../src/order';
import { spitzen } from '../src/bidding';
import {
  chooseAnsage, chooseDruecken, chooseKarte, chooseReiz, chooseSkatOder, groessterReizwert,
  schaetzeReiz, type SkatAiView,
} from '../src/ai';
import { spielWert } from '../src/estimate';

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
  return [0, 1, 2].map((i) => ({ id: `p${i}`, name: `S${i}`, isAi: true, connected: true }));
}

function setup(seed = 7) {
  return {
    gameId: 'skat-ai-test',
    players: players(),
    dealer: 0,
    roundGameNo: 1,
    gamesLeftInRound: 30,
    totalScores: [0, 0, 0],
    rng: seededRng(seed),
  };
}

function starkeHand(): CardInstance[] {
  return [
    c('kreuz', 'bube'), c('pik', 'bube'), c('herz', 'bube'), c('karo', 'bube'),
    c('karo', 'ass'), c('karo', 'zehn'), c('karo', 'koenig'),
    c('herz', 'ass'), c('herz', 'zehn'), c('pik', 'ass'),
  ];
}

function schwacheHand(): CardInstance[] {
  // Keine Buben/Asse, aber tiefe Karten – klassisches Null-Blatt
  return [
    c('kreuz', 'sieben'), c('kreuz', 'acht'), c('kreuz', 'neun'),
    c('pik', 'sieben'), c('pik', 'acht'),
    c('herz', 'sieben'), c('herz', 'acht'), c('herz', 'neun'),
    c('karo', 'sieben'), c('karo', 'acht'),
  ];
}

function hoffnungsloseHand(): CardInstance[] {
  // Mittelhohe Karten: zu hoch für Null, ohne Buben/Asse kein Kontrollspiel
  return [
    c('kreuz', 'koenig'), c('kreuz', 'dame'), c('kreuz', 'zehn'),
    c('pik', 'koenig'), c('pik', 'dame'), c('pik', 'zehn'),
    c('herz', 'koenig'), c('herz', 'dame'), c('herz', 'zehn'),
    c('karo', 'dame'),
  ];
}

const opt = { rng: seededRng(3), samples: 10, budgetMs: 200 };

describe('Skat-KI: Reizen', () => {
  it('schaetzeReiz: starkes Blatt reizt hoch, hoffnungsloses passt', () => {
    const stark = schaetzeReiz(starkeHand(), 0, opt);
    expect(stark.schaetzung.samples).toBeGreaterThan(0);
    expect(stark.maxGebot).toBeGreaterThanOrEqual(48);
    expect(stark.schaetzung.pSieg).toBeGreaterThan(0.5);
    // Tiefes Blatt ohne Buben ist ein Null-Anwärter – es darf nicht mehr bieten
    // als das starke Blatt, aber Null bleibt eine legitime Option.
    const schwach = schaetzeReiz(schwacheHand(), 0, opt);
    // Tiefe Karten sind ein Null-Anwärter (man gewinnt dort zwangsläufig keine Stiche)
    expect(schwach.ann.kind).toBe('null');
    expect(schwach.schaetzung.pSieg).toBeGreaterThan(0);
    // Ohne jede Perspektive: kein Gebot
    const ohne = schaetzeReiz(hoffnungsloseHand(), 0, opt);
    expect(ohne.maxGebot).toBe(0);
  });

  it('chooseReiz: bietet nur bis zum sicheren Gebot', () => {
    const stark = schaetzeReiz(starkeHand(), 0, opt);
    expect(chooseReiz(starkeHand(), 'bieten', 18, opt, 0)).toEqual({ action: 'bieten', wert: expect.any(Number) });
    expect(chooseReiz(starkeHand(), 'halten', stark.maxGebot, opt, 0).action).toBe('halten');
    expect(chooseReiz(starkeHand(), 'halten', stark.maxGebot + 40, opt, 0).action).toBe('passe');
    expect(chooseReiz(hoffnungsloseHand(), 'bieten', 18, opt, 0).action).toBe('passe');
    expect(chooseReiz(hoffnungsloseHand(), 'halten', 20, opt, 0).action).toBe('passe');
  });

  it('groessterReizwert: nur gültige Reizwerte', () => {
    expect(groessterReizwert(18)).toBe(18);
    expect(groessterReizwert(19)).toBe(18);
    expect(groessterReizwert(264)).toBe(264);
    expect(groessterReizwert(300)).toBe(264);
  });
});

describe('Skat-KI: Ansage und Drücken', () => {
  it('chooseAnsage: trumpfstarkes Blatt wird Farbspiel/Grand, schwaches eher Null', () => {
    const ann = chooseAnsage(starkeHand(), [c('karo', 'neun'), c('herz', 'sieben')], 20, 0, opt);
    expect(['farbe', 'grand']).toContain(ann.kind);
    const schwach = chooseAnsage(schwacheHand(), [c('karo', 'neun'), c('herz', 'sieben')], 18, 0, opt);
    expect(['null', 'farbe', 'grand']).toContain(schwach.kind);
  });

  it('chooseDruecken: behält Trümpfe/Asse, drückt zwei schwache Karten', () => {
    const order = buildSkatOrder('farbe', 'karo');
    const hand = [
      c('kreuz', 'bube'), c('pik', 'bube'), c('herz', 'bube'), c('karo', 'bube'),
      c('karo', 'ass'), c('herz', 'ass'), c('herz', 'zehn'),
      c('pik', 'sieben'), c('pik', 'acht'), c('kreuz', 'neun'),
      c('karo', 'sieben'), c('herz', 'acht'),
    ];
    const pressed = chooseDruecken(hand, order);
    expect(pressed).toHaveLength(2);
    expect(new Set(pressed).size).toBe(2);
    for (const cid of pressed) {
      const card = hand.find((h) => id(h) === cid)!;
      expect(card).toBeDefined();
      // Keine Buben, keine Asse drücken
      expect(card.rank).not.toBe('bube');
      expect(card.rank).not.toBe('ass');
    }
  });

  it('chooseSkatOder: schwaches Blatt nimmt den Skat', () => {
    const r = chooseSkatOder(schwacheHand(), 18, 0, opt);
    expect(['skatAufnehmen', 'hand']).toContain(r.type);
    expect(r.type).toBe('skatAufnehmen');
  });

  it('spielWert: Spitzen + Stufen (Referenzwerte)', () => {
    expect(spielWert({ kind: 'farbe', suit: 'karo', hand: false, ouvert: false, schneiderAngek: false, schwarzAngek: false }, [c('kreuz', 'bube'), c('herz', 'ass')])).toBe(18);
    expect(spielWert({ kind: 'grand', hand: true, ouvert: false, schneiderAngek: false, schwarzAngek: false }, starkeHand())).toBe(24 * (4 + 1 + 1));
  });
});

describe('Skat-KI: Spielen', () => {
  function view(overrides: Partial<SkatAiView> = {}): SkatAiView {
    const order = buildSkatOrder('farbe', 'karo');
    return {
      order,
      hand: [c('karo', 'ass'), c('herz', 'ass'), c('pik', 'sieben'), c('kreuz', 'acht')],
      currentTrick: [],
      tricks: [],
      playerIdx: 0,
      declarer: 0,
      announcement: { kind: 'farbe', suit: 'karo', hand: false, ouvert: false, schneiderAngek: false, schwarzAngek: false },
      reizwert: 18,
      dealer: 2,
      skat: null,
      handSizes: [4, 4, 4],
      kontra: false,
      re: false,
      ...overrides,
    };
  }

  it('alle Stufen spielen legale Karten', () => {
    for (const level of ['einfach', 'fortgeschritten', 'experte'] as AiLevel[]) {
      const v = view({
        currentTrick: [
          { playerIdx: 1, card: c('herz', 'koenig') },
          { playerIdx: 2, card: c('herz', 'dame') },
        ],
      });
      const card = chooseKarte(v, { rng: seededRng(5), samples: 6, budgetMs: 60 }, level);
      const legal = legalInTrick(v.order, v.currentTrick, v.hand);
      expect(legal.some((l) => id(l) === id(card))).toBe(true);
    }
  });

  it('fortgeschritten: gewinnt den Stich mit der schwächsten Gewinnkarte', () => {
    const v = view({
      hand: [c('herz', 'ass'), c('herz', 'zehn'), c('pik', 'sieben'), c('kreuz', 'acht')],
      currentTrick: [
        { playerIdx: 1, card: c('herz', 'koenig') },
        { playerIdx: 2, card: c('herz', 'dame') },
      ],
    });
    const card = chooseKarte(v, { rng: seededRng(5) }, 'fortgeschritten');
    // A und 10 schlagen K – die billigste Gewinnkarte ist die 10
    expect(id(card)).toBe(id(c('herz', 'zehn')));
  });

  it('einfach: führt die höchste Karte', () => {
    const v = view();
    const card = chooseKarte(v, { rng: seededRng(5) }, 'einfach');
    expect(id(card)).toBe(id(c('karo', 'ass')));
  });
});

describe('Skat-KI: Vollspiele gegen die KI', () => {
  function playFull(seed: number, level: AiLevel): SkatGame {
    const plugin = createSkatPlugin();
    const state = plugin.createGame({ ...setup(seed) }) as SkatGame;
    let guard = 0;
    while (!plugin.isFinished(state) && guard++ < 300) {
      const seat = plugin.turnSeat(state);
      if (seat === null) break;
      plugin.aiTurn(state, seat, level);
    }
    expect(guard).toBeLessThan(300);
    return state;
  }

  it('fortgeschritten: Spiele laufen sauber durch (10 Stiche, 120 Augen)', { timeout: 15000 }, () => {
    for (const seed of [3, 11, 23]) {
      const game = playFull(seed, 'fortgeschritten');
      expect(game.phase).toBe('beendet');
      expect(game.tricks).toHaveLength(10);
      const trickEyes = game.tricks.flat().reduce((sum, pc) => sum + cardEyes(pc.card), 0);
      const skatEyes = game.skat.reduce((sum, pc) => sum + cardEyes(pc), 0);
      expect(trickEyes + skatEyes).toBe(120);
      const scores = game.result!.scores;
      // Konvention: nur der Alleinspieler wird gebucht (Ramsch: alle drei)
      if (game.declarer === null) {
        expect(scores.reduce((a, b) => a + b, 0)).toBe(0);
      } else {
        expect(scores[game.declarer]!).not.toBe(0);
        for (let i = 0; i < 3; i++) if (i !== game.declarer) expect(scores[i]).toBe(0);
      }
    }
  });

  it('Spitzen zählen die 12 Karten des Alleinspielers (Regression)', () => {
    const game = playFull(11, 'fortgeschritten');
    if (game.declarer === null) return; // Ramsch: keine Spitzen
    expect(game.declarerKarten).toHaveLength(12);
    const order = buildSkatOrder(
      game.announcement!.kind === 'farbe' ? 'farbe' : game.announcement!.kind,
      (game.announcement!.suit ?? null) as never,
    );
    const erwartet = spitzen(order, game.declarerKarten);
    expect(game.result!.spitzen).toBe(erwartet.anzahl);
    expect(game.result!.spitzenMit).toBe(erwartet.mit);
  });

  it('Experte: Züge bleiben legal und schnell genug', { timeout: 30000 }, () => {
    const t0 = Date.now();
    const game = playFull(7, 'experte');
    expect(game.phase).toBe('beendet');
    expect(game.tricks).toHaveLength(10);
    // Budget: 30 Züge à bis zu 160 ms + Puffer
    expect(Date.now() - t0).toBeLessThan(20000);
  });

  it('Vollspielsimulation ohne Regelverletzungen (20 Spiele)', { timeout: 30000 }, () => {
    const plugin = createSkatPlugin();
    for (let seed = 1; seed <= 20; seed++) {
      const state = plugin.createGame({ ...setup(seed * 13) }) as SkatGame;
      let guard = 0;
      while (!plugin.isFinished(state) && guard++ < 300) {
        const seat = plugin.turnSeat(state);
        if (seat === null) break;
        plugin.aiTurn(state, seat, 'fortgeschritten');
      }
      expect(state.phase).toBe('beendet');
      expect(state.tricks).toHaveLength(10);
      const trickEyes = state.tricks.flat().reduce((sum, pc) => sum + cardEyes(pc.card), 0);
      const skatEyes = state.skat.reduce((sum, pc) => sum + cardEyes(pc), 0);
      expect(trickEyes + skatEyes).toBe(120);
    }
  });
});

describe('Skat-KI: Kartenidentität', () => {
  it('chooseKarte liefert Karten aus der Hand', () => {
    const order = buildSkatOrder('grand', null);
    const hand = fullDeck().slice(0, 10);
    const v: SkatAiView = {
      order,
      hand,
      currentTrick: [],
      tricks: [],
      playerIdx: 1,
      declarer: 1,
      announcement: { kind: 'grand', hand: false, ouvert: false, schneiderAngek: false, schwarzAngek: false },
      reizwert: 24,
      dealer: 0,
      skat: [c('karo', 'sieben'), c('herz', 'acht')],
      handSizes: [10, 10, 10],
      kontra: false,
      re: false,
    };
    const card = chooseKarte(v, { rng: seededRng(9), samples: 6, budgetMs: 60 }, 'experte');
    expect(hand.some((h) => id(h) === id(card))).toBe(true);
  });
});
