import { describe, expect, it } from 'vitest';
import type { CardInstance, PlayerInfo } from '@spiel/shared';
import { RommeGame } from '../src/game';
import { canLayoff, findMelds, isValidMeld, meldValue } from '../src/melds';
import { createRommePlugin } from '../src/plugin';
import { cardValue, fullDeck } from '../src/cards';
import { ROMME_PROFILE, type RommeProfile } from '../src/types';

const c = (suit: string, rank: string, copy = 0): CardInstance => ({ suit: suit as never, rank: rank as never, copy });
const id = (card: CardInstance): string => `${card.suit}-${card.rank}-${card.copy}`;
const profile: RommeProfile = ROMME_PROFILE;

function seededRng(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

function players(n = 3): PlayerInfo[] {
  return Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `S${i}`, isAi: true, connected: true }));
}

function game(seed = 7, n = 3, config = {}): RommeGame {
  return new RommeGame({
    gameId: 'romme-test',
    players: players(n),
    dealer: n - 1,
    roundGameNo: 1,
    gamesLeftInRound: 10,
    totalScores: Array.from({ length: n }, () => 0),
    roundState: {},
    gameConfig: config,
    rng: seededRng(seed),
  });
}

describe('Rommé: Karten und Meldungen', () => {
  it('Deck: 108 Karten (2×52 + 4 Joker)', () => {
    const deck = fullDeck();
    expect(deck).toHaveLength(108);
    expect(deck.filter((c2) => c2.rank === 'joker')).toHaveLength(4);
    expect(cardValue(c('herz', 'ass'))).toBe(11);
    expect(cardValue(c('herz', 'zehn'))).toBe(10);
    expect(cardValue(c('herz', 'bube'))).toBe(10);
    expect(cardValue(c('herz', 'sieben'))).toBe(7);
    expect(cardValue(c('karo', 'joker'))).toBe(25);
  });

  it('Sequenzen: aufeinanderfolgend, Ass oben und unten, Joker füllt Lücken', () => {
    expect(isValidMeld([c('herz', 'drei'), c('herz', 'vier'), c('herz', 'fuenf')], profile)).toBe('folge');
    expect(isValidMeld([c('herz', 'ass'), c('herz', 'zwei'), c('herz', 'drei')], profile)).toBe('folge');
    expect(isValidMeld([c('herz', 'dame'), c('herz', 'koenig'), c('herz', 'ass')], profile)).toBe('folge');
    expect(isValidMeld([c('herz', 'drei'), c('herz', 'fuenf'), c('karo', 'joker')], profile)).toBe('folge');
    expect(isValidMeld([c('herz', 'drei'), c('herz', 'sechs'), c('herz', 'sieben')], profile)).toBeNull();
    expect(isValidMeld([c('herz', 'drei'), c('pik', 'vier'), c('herz', 'fuenf')], profile)).toBeNull();
  });

  it('Reihen: gleicher Rang, verschiedene Farben, Joker als Ersatz', () => {
    expect(isValidMeld([c('herz', 'achter' as never), c('pik', 'achter' as never), c('karo', 'achter' as never)], profile)).toBe('reihe');
    expect(isValidMeld([c('herz', 'neun'), c('pik', 'neun'), c('karo', 'joker')], profile)).toBe('reihe');
    expect(isValidMeld([c('herz', 'neun'), c('herz', 'neun', 1), c('pik', 'neun')], profile)).toBeNull();
  });

  it('Anlegen verlängert eine Meldung', () => {
    const meld = { kind: 'folge' as const, cards: [c('herz', 'drei'), c('herz', 'vier'), c('herz', 'fuenf')] };
    expect(canLayoff(c('herz', 'sechs'), meld, profile)).toBe(true);
    expect(canLayoff(c('herz', 'acht'), meld, profile)).toBe(false);
    expect(meldValue(meld.cards, profile)).toBe(3 + 4 + 5);
  });

  it('findMelds findet Reihen und Folgen', () => {
    const hand = [
      c('herz', 'drei'), c('herz', 'vier'), c('herz', 'fuenf'), c('herz', 'sechs'),
      c('pik', 'neun'), c('karo', 'neun'), c('kreuz', 'neun'), c('karo', 'joker'),
      c('kreuz', 'ass'), c('pik', 'zwei'), c('pik', 'koenig'), c('karo', 'dame'), c('herz', 'sieben'),
    ];
    const melds = findMelds(hand, profile);
    expect(melds.some((m) => m.kind === 'folge' && m.cards.length >= 4)).toBe(true);
    expect(melds.some((m) => m.kind === 'reihe')).toBe(true);
  });
});

describe('Rommé: Spielablauf', () => {
  it('Geben: 13 Karten je Spieler, erste Ablage offen', () => {
    const g2 = game(7, 3);
    expect(g2.hands.map((h) => h.length)).toEqual([13, 13, 13]);
    expect(g2.discardTop).toBeDefined();
    expect(g2.drawPile.length).toBe(108 - 39 - 1);
    expect(g2.activePlayer).toBe(0);
  });

  it('Zug: ziehen, melden (Erstmeldung ab 40), abwerfen', () => {
    const g = game(11);
    g.hands[0] = [
      c('herz', 'zehn'), c('herz', 'bube'), c('herz', 'dame'), // 30 Punkte
      c('pik', 'koenig'), c('pik', 'zehn'), c('pik', 'bube'), c('pik', 'dame'), // 40
      c('karo', 'ass'), c('karo', 'sieben'), c('kreuz', 'acht'), c('kreuz', 'neun'), c('kreuz', 'zehn'), c('karo', 'acht'),
    ];
    g.hatGezogen = true;
    expect(() => g.applyAction(0, {
      type: 'meld',
      melds: [[id(c('herz', 'zehn')), id(c('herz', 'bube')), id(c('herz', 'dame'))]],
    })).toThrow('40');
    g.applyAction(0, {
      type: 'meld',
      melds: [
        [id(c('herz', 'zehn')), id(c('herz', 'bube')), id(c('herz', 'dame'))],
        [id(c('pik', 'koenig')), id(c('pik', 'zehn')), id(c('pik', 'bube')), id(c('pik', 'dame'))],
      ],
    });
    expect(g.meldungen[0]).toHaveLength(2);
    expect(g.hands[0]).toHaveLength(6);
    g.applyAction(0, { type: 'discard', cardId: id(c('karo', 'sieben')) });
    expect(g.activePlayer).toBe(1);
  });

  it('Rummé: leere Hand beendet die Runde, Summe 0', () => {
    const g = game(11);
    g.hands[0] = [
      c('herz', 'zehn'), c('herz', 'bube'), c('herz', 'dame'),
      c('pik', 'dame'), c('pik', 'zehn'), c('pik', 'bube'),
    ];
    g.hands[1] = [c('karo', 'ass'), c('karo', 'sieben'), c('karo', 'acht'), c('karo', 'neun')];
    g.hands[2] = [c('kreuz', 'ass'), c('kreuz', 'sieben'), c('kreuz', 'acht'), c('kreuz', 'neun')];
    g.hatGezogen = true;
    g.applyAction(0, {
      type: 'meld',
      melds: [
        [id(c('herz', 'zehn')), id(c('herz', 'bube')), id(c('herz', 'dame'))],
        [id(c('pik', 'dame')), id(c('pik', 'zehn')), id(c('pik', 'bube'))],
      ],
    });
    expect(g.phase).toBe('beendet');
    expect(g.result!.gewinner).toBe(0);
    expect(g.result!.rumme).toBe(true);
    expect(g.result!.scores.reduce((a, b) => a + b, 0)).toBe(0);
    // Restpunkte: karo (11+7+8+9) + kreuz (11+7+8+9) = 70
    expect(g.result!.restPunkte).toEqual([0, 35, 35]);
    expect(g.result!.scores).toEqual([70, -35, -35]);
  });

  it('Anlegen an fremde Meldung', () => {
    const g = game(11);
    g.meldungen[1] = [{ kind: 'folge', cards: [c('herz', 'drei'), c('herz', 'vier'), c('herz', 'fuenf')] }];
    g.hands[0] = [c('herz', 'sechs'), c('karo', 'ass')];
    g.hatGezogen = true;
    g.applyAction(0, { type: 'layoff', cardId: id(c('herz', 'sechs')), meldIndex: 0 });
    expect(g.meldungen[1]![0]!.cards).toHaveLength(4);
    expect(g.hands[0]).toHaveLength(1);
    g.applyAction(0, { type: 'discard', cardId: id(c('karo', 'ass')) });
    expect(g.activePlayer).toBe(1);
  });
});

describe('Rommé: KI und Vollspiele', () => {
  it('Plugin treibt Spiele sauber durch (Invarianten)', () => {
    const p = createRommePlugin();
    for (let seed = 1; seed <= 10; seed++) {
      const state = p.createGame({
        gameId: 'romme-plugin',
        players: players(3),
        dealer: seed % 3,
        roundGameNo: 1,
        gamesLeftInRound: 10,
        totalScores: [0, 0, 0],
        roundState: {},
        gameConfig: p.normalizeGameConfig!({}),
        rng: seededRng(seed * 13),
      }) as RommeGame;
      for (let guard = 0; guard < 800 && !p.isFinished(state); guard++) {
        const seat = p.turnSeat(state);
        if (seat === null) break;
        p.aiTurn(state, seat, 'fortgeschritten', seededRng(guard + seed));
      }
      expect(p.isFinished(state)).toBe(true);
      const r = state.result!;
      expect(r.scores.reduce((a, b) => a + b, 0)).toBe(0);
      expect(r.gewinner).toBeGreaterThanOrEqual(0);
    }
  });

  it('Variable Sitzgrößen (2 und 4 Spieler)', () => {
    const p = createRommePlugin();
    expect(p.seatOptions).toEqual([2, 3, 4, 5, 6]);
    for (const n of [2, 4]) {
      const state = p.createGame({
        gameId: 'romme-n',
        players: players(n),
        dealer: 0,
        roundGameNo: 1,
        gamesLeftInRound: 10,
        totalScores: Array.from({ length: n }, () => 0),
        roundState: {},
        gameConfig: p.normalizeGameConfig!({}),
        rng: seededRng(50 + n),
      }) as RommeGame;
      for (let guard = 0; guard < 800 && !p.isFinished(state); guard++) {
        const seat = p.turnSeat(state);
        if (seat === null) break;
        p.aiTurn(state, seat, 'fortgeschritten', seededRng(guard + n));
      }
      expect(p.isFinished(state)).toBe(true);
      expect(state.hands).toHaveLength(n);
    }
  });
});
