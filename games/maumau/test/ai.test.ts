import { describe, expect, it } from 'vitest';
import type { PlayerInfo } from '@spiel/shared';
import { MauMauGame } from '../src/game';
import { chooseAktion, chooseWish, kandidaten, policyAktion } from '../src/ai';
import { createMauMauPlugin } from '../src/plugin';
import { cardId } from '../src/cards';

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

function game(seed = 7, n = 3, config = {}): MauMauGame {
  return new MauMauGame({
    gameId: 'mm-ai',
    players: players(n),
    dealer: n - 1,
    roundGameNo: 1,
    gamesLeftInRound: 12,
    totalScores: Array.from({ length: n }, () => 0),
    roundState: {},
    gameConfig: config,
    rng: seededRng(seed),
  });
}

describe('Mau-Mau-KI', () => {
  it('policyAktion spielt immer legale Züge und ruft Mau/Mau Mau', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const g = game(seed);
      for (let guard = 0; guard < 200 && g.phase === 'spielen'; guard++) {
        const seat = g.activePlayer!;
        const act = policyAktion(g, seat, seededRng(seed + guard));
        // Aktionsvalidität (inkl. Mau-Pflicht) – wirft bei Fehler
        g.apply(seat, act);
      }
      expect(g.phase).toBe('beendet');
    }
  });

  it('chooseAktion liefert auf allen Stufen legale Aktionen', () => {
    for (const level of ['einfach', 'fortgeschritten', 'experte'] as const) {
      const g = game(3 + level.length);
      for (let guard = 0; guard < 120 && g.phase === 'spielen'; guard++) {
        const seat = g.activePlayer!;
        const act = chooseAktion(g, seat, level, seededRng(9 + guard));
        g.apply(seat, act);
      }
      expect(g.phase).toBe('beendet');
    }
  });

  it('chooseWish bevorzugt die häufigste eigene Farbe', () => {
    const hand = [c('herz', 'koenig'), c('herz', 'neun'), c('pik', 'sieben'), c('karo', 'bube')];
    expect(chooseWish(hand)).toBe('herz');
  });

  it('kandidaten umfasst Ziehen und alle Wunschfarben beim Buben', () => {
    const g = game(5);
    g.hands[0] = [c('herz', 'bube')];
    g.discardPile = [c('herz', 'ass')];
    g.wish = null;
    const k = kandidaten(g, 0);
    expect(k.filter((a) => a.type === 'play' && 'wish' in a && a.wish)).toHaveLength(4);
    expect(k.some((a) => a.type === 'draw')).toBe(true);
  });

  it('Vollspiele gegen die KI enden mit konsistenter Wertung (Summe 0)', () => {
    for (let seed = 1; seed <= 15; seed++) {
      const g = game(seed, 3);
      for (let guard = 0; guard < 300 && g.phase === 'spielen'; guard++) {
        const seat = g.activePlayer!;
        g.apply(seat, chooseAktion(g, seat, 'fortgeschritten', seededRng(seed * 31 + guard)));
      }
      expect(g.phase).toBe('beendet');
      const r = g.result!;
      expect(r.scores.reduce((a, b) => a + b, 0)).toBe(0);
      const restTotal = r.restPunkte.reduce((a, b) => a + b, 0);
      expect(r.scores[r.gewinner]!).toBe(restTotal - r.restPunkte[r.gewinner]!);
    }
  });
});

describe('Mau-Mau-Plugin', () => {
  it('Sitzgrößen und Regelprofil', () => {
    const p = createMauMauPlugin();
    expect(p.seats).toBe(4);
    expect(p.seatOptions).toEqual([2, 3, 4]);
    const prof = p.normalizeGameConfig!({ assNochmal: true }) as Record<string, unknown>;
    expect(prof.assNochmal).toBe(true);
    expect(prof.mauPflicht).toBe(true);
  });

  it('Plugin: Halte-Dauer nach Wurf (1,5 s) und TrickHold-Flag', () => {
    const p = createMauMauPlugin();
    expect(p.holdDelayMs).toBe(1500);
    const state = p.createGame({
      gameId: 'mm-tempo',
      players: players(3),
      dealer: 0,
      roundGameNo: 1,
      gamesLeftInRound: 12,
      totalScores: [0, 0, 0],
      roundState: {},
      gameConfig: p.normalizeGameConfig!({}),
      rng: seededRng(5),
    }) as MauMauGame;
    expect(p.isTrickHold(state)).toBe(false);
    const seat = p.turnSeat(state)!;
    // Erster Zug: Karte ablegen (wenn möglich) -> Flag true
    const playable = state.playable(seat);
    if (playable.length > 0) {
      p.aiTurn(state, seat, 'fortgeschritten', seededRng(1));
      if (state.phase === 'spielen' && state.zuletztGeworfen) {
        expect(p.isTrickHold(state)).toBe(true);
      }
    }
  });

  it('Plugin treibt ein Vollspiel mit wechselnder Sitzzahl', () => {
    const p = createMauMauPlugin();
    for (const n of [2, 3, 4]) {
      const state = p.createGame({
        gameId: 'mm-plugin',
        players: players(n),
        dealer: 0,
        roundGameNo: 1,
        gamesLeftInRound: 12,
        totalScores: Array.from({ length: n }, () => 0),
        roundState: {},
        gameConfig: p.normalizeGameConfig!({}),
        rng: seededRng(40 + n),
      }) as MauMauGame;
      for (let guard = 0; guard < 400 && !p.isFinished(state); guard++) {
        const seat = p.turnSeat(state);
        if (seat === null) break;
        p.aiTurn(state, seat, 'fortgeschritten', seededRng(guard + n));
      }
      expect(p.isFinished(state)).toBe(true);
      expect(p.result(state)!.scores.reduce((a, b) => a + b, 0)).toBe(0);
    }
  });

  it('Karten-IDs sind stabil', () => {
    expect(cardId(c('herz', 'zehn'))).toBe('herz-zehn-0');
  });
});

function c(suit: string, rank: string) {
  return { suit: suit as never, rank: rank as never, copy: 0 };
}
