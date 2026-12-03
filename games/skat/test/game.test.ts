import { describe, expect, it } from 'vitest';
import type { CardInstance, PlayerInfo } from '@spiel/shared';
import { SkatGame } from '../src/game';
import { createSkatPlugin } from '../src/plugin';
import { cardEyes } from '../src/cards';
import { buildSkatOrder } from '../src/order';

const c = (suit: string, rank: string): CardInstance => ({ suit: suit as never, rank: rank as never, copy: 0 });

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
    gameId: 'skat-test',
    players: players(),
    dealer: 0,
    roundGameNo: 1,
    gamesLeftInRound: 30,
    totalScores: [0, 0, 0],
    rng: seededRng(seed),
  };
}

describe('Skat-Spiel', () => {
  it('Geben: 10/10/10 Karten + 2 im Skat, Startphase Reizen', () => {
    const game = new SkatGame(setup());
    expect(game.hands.map((h) => h.length)).toEqual([10, 10, 10]);
    expect(game.skat).toHaveLength(2);
    expect(game.phase).toBe('reizen');
    expect(game.turnSeat).toBe(2); // Mittelhand (Geber = 0 = Hinterhand)
  });

  it('Vollständiges Spiel: Reizen -> Skat -> Ansage -> 10 Stiche -> Wertung', () => {
    const game = new SkatGame(setup(11));
    // Reizen: Mittelhand bietet 18, Vorhand passt; Hinterhand bietet 20, Mittelhand passt
    game.reizen(2, 'bieten', 18);
    game.reizen(1, 'passe');
    game.reizen(0, 'bieten', 20);
    game.reizen(2, 'passe');
    expect(game.phase).toBe('skataufnahme');
    expect(game.declarer).toBe(0);
    expect(game.reizwert).toBe(20);

    // Skat aufnehmen, zwei Karten drücken
    game.skatAufnehmen(0);
    const hand = game.hands[0]!;
    const zwei = hand.slice(0, 2).map((cd) => `${cd.suit}-${cd.rank}-${cd.copy}`);
    game.druecken(0, zwei);
    expect(game.hands[0]).toHaveLength(10);
    expect(game.skat).toHaveLength(2);
    expect(game.phase).toBe('ansagen');

    // Ansage: Karo mit Hand (Skat wurde aufgenommen -> hand=false)
    game.ansagen(0, { kind: 'farbe', suit: 'karo', hand: false, ouvert: false, schneiderAngek: false, schwarzAngek: false });
    expect(game.phase).toBe('spielen');
    expect(game.order!.kind).toBe('farbe');

    // 10 Stiche: immer die erste legale Karte spielen
    let guard = 0;
    while (game.phase === 'spielen' && guard++ < 50) {
      const seat = game.turnSeat!;
      const playable = game.playableCards(seat);
      expect(playable.length).toBeGreaterThan(0);
      game.playCard(seat, playable[0]!);
    }
    expect(game.phase).toBe('beendet');
    expect(game.tricks).toHaveLength(10);
    expect(game.result).not.toBeNull();
    // Augen inkl. Skat ergeben 120
    const eyes = game.tricks.reduce((sum, t) => sum + t.reduce((s, pc) => s + cardEyes(pc.card), 0), 0)
      + game.skat.reduce((s, cd) => s + cardEyes(cd), 0);
    expect(eyes).toBe(120);
    const scores = game.result!.scores;
    expect(scores.filter((s) => s !== 0).length).toBeGreaterThanOrEqual(1);
  });

  it('Trumpfzwang: Abwerfen bei Fehlknappheit ist verboten, wenn Trümpfe vorhanden sind', () => {
    const game = new SkatGame({
      ...setup(3),
      players: players(),
    });
    // Erzwinge ein deterministisches Blatt: Spieler 0 bekommt Karo-Bube + Herz-Ass
    game.hands[0] = [c('karo', 'bube'), c('herz', 'ass')];
    game.hands[1] = [c('karo', 'ass'), c('kreuz', 'sieben')];
    game.hands[2] = [c('kreuz', 'ass'), c('pik', 'sieben')];
    game.skat = [c('kreuz', 'sieben'), c('pik', 'acht')];
    game.phase = 'spielen';
    game.order = buildSkatOrder('farbe', 'karo');
    game.declarer = 0;
    game.announcement = { kind: 'farbe', suit: 'karo', hand: true, ouvert: false, schneiderAngek: false, schwarzAngek: false };
    game.activePlayer = 2;
    // Spieler 2 führt Kreuz-Ass, Spieler 0 muss bedienen, hat nur Trumpf -> Trumpfzwang
    game.playCard(2, 'kreuz-ass-0');
    expect(() => game.playCard(0, 'herz-ass-0')).toThrow(); // Herz-Ass ist Fehl -> verboten
    game.playCard(0, 'karo-bube-0'); // Trumpf erlaubt
    expect(game.currentTrick).toHaveLength(2);
  });

  it('Handspiel: Skat bleibt liegen und zählt trotzdem für die Spitzen', () => {
    const game = new SkatGame(setup(5));
    game.reizen(2, 'passe'); // Mittelhand passt sofort
    game.reizen(0, 'passe'); // Hinterhand passt -> Vorhand darf übernehmen
    expect(game.reiz.vorhandUebernehmen).toBe(true);
    game.uebernehmen(1);
    expect(game.declarer).toBe(1);
    game.handSpielen(1);
    expect(game.skat).toHaveLength(2); // unberührt
    expect(game.phase).toBe('ansagen');
    game.ansagen(1, { kind: 'grand', suit: undefined, hand: true, ouvert: false, schneiderAngek: false, schwarzAngek: false });
    expect(game.order!.kind).toBe('grand');
  });

  it('Ansage-Regeln: Ouvert/Schneider angesagt nur im Handspiel', () => {
    const game = new SkatGame(setup(17));
    game.reizen(2, 'bieten', 18);
    game.reizen(1, 'passe');
    game.reizen(0, 'bieten', 20);
    game.reizen(2, 'passe');
    game.skatAufnehmen(0);
    const hand = game.hands[0]!;
    game.druecken(0, hand.slice(0, 2).map((cd) => `${cd.suit}-${cd.rank}-${cd.copy}`));
    // Ohne Hand sind Ansagen nicht zulaessig
    expect(() => game.ansagen(0, { kind: 'farbe', suit: 'karo', hand: false, ouvert: true, schneiderAngek: false, schwarzAngek: false })).toThrow();
    expect(() => game.ansagen(0, { kind: 'farbe', suit: 'karo', hand: false, ouvert: false, schneiderAngek: true, schwarzAngek: false })).toThrow();
    // Gueltig: einfach mit Skat
    game.ansagen(0, { kind: 'farbe', suit: 'karo', hand: false, ouvert: false, schneiderAngek: false, schwarzAngek: false });
    expect(game.phase).toBe('spielen');
  });

  it('Alle passen -> Ramsch (Buben-Trümpfe, Verlierer zahlt 20)', () => {
    const game = new SkatGame(setup(9));
    game.reizen(2, 'passe');
    game.reizen(0, 'passe');
    game.einpassen(1); // Vorhand passt ein -> Ramsch
    expect(game.phase).toBe('spielen');
    expect(game.order!.kind).toBe('ramschen');
    let guard = 0;
    while (game.phase === 'spielen' && guard++ < 50) {
      const seat = game.turnSeat!;
      game.playCard(seat, game.playableCards(seat)[0]!);
    }
    expect(game.result!.ramsch).toBe(true);
    expect(game.result!.scores.reduce((a, b) => a + b, 0)).toBe(0);
    expect(game.result!.scores).toContain(-20);
    expect(game.result!.scores).toContain(10);
  });

  it('Öffentlicher Zustand: Skat nur für den Alleinspieler sichtbar', () => {
    const game = new SkatGame(setup(21));
    game.reizen(2, 'bieten', 18);
    game.reizen(1, 'passe');
    game.reizen(0, 'bieten', 20);
    game.reizen(2, 'passe');
    game.skatAufnehmen(0);
    const hand = game.hands[0]!;
    game.druecken(0, hand.slice(0, 2).map((cd) => `${cd.suit}-${cd.rank}-${cd.copy}`));
    const st0 = game.publicState(0);
    const st1 = game.publicState(1);
    expect(st0.skat).toHaveLength(2);
    expect(st1.skat).toBeNull();
    expect(st0.myHand).toHaveLength(10);
    expect(st1.myHand).toHaveLength(10);
  });

  it('Plugin treibt ein ganzes Spiel bis zum Ende (3 KI-Sitze)', () => {
    const plugin = createSkatPlugin();
    const state = plugin.createGame({
      gameId: 'skat-plugin',
      players: players(),
      dealer: 0,
      rng: seededRng(13),
      roundGameNo: 1,
      gamesLeftInRound: 30,
      totalScores: [0, 0, 0],
      roundState: {},
    }) as SkatGame;
    let guard = 0;
    while (!plugin.isFinished(state) && guard++ < 500) {
      const seat = plugin.turnSeat(state);
      expect(seat).not.toBeNull();
      plugin.aiTurn(state, seat!, 'fortgeschritten', seededRng(guard));
    }
    expect(plugin.isFinished(state)).toBe(true);
    const res = plugin.result(state);
    expect(res).not.toBeNull();
    expect(res!.scores).toHaveLength(3);
    // Wertung: bei Farbe/Grand/Null zählt nur der Alleinspieler, im Ramsch alle
    const nonZero = res!.scores.filter((s) => s !== 0);
    expect(nonZero.length).toBeGreaterThanOrEqual(1);
  });
});

describe('Skat-Sichtbarkeit', () => {
  it('Der Skat bleibt vor der Aufnahme verborgen – auch dem Alleinspieler', () => {
    const game = new SkatGame(setup(11));
    game.reizen(2, 'bieten', 18);
    game.reizen(1, 'passe');
    game.reizen(0, 'bieten', 20);
    game.reizen(2, 'passe');
    expect(game.phase).toBe('skataufnahme');
    // Blind entscheiden: keiner sieht die Skatkarten
    expect(game.publicState(0).skat).toBeNull();
    expect(game.publicState(1).skat).toBeNull();
    game.skatAufnehmen(0);
    // Nach der Aufnahme sieht der Alleinspieler seine Karten (Skat + Hand)
    expect(game.publicState(0).skat).toHaveLength(2);
    expect(game.publicState(1).skat).toBeNull();
  });
});
