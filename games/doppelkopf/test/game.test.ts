import { describe, expect, it } from 'vitest';
import { DokoGame } from '../src/game';
import { cardId, type PlayerInfo } from '@spiel/shared';
import { DDOV_PROFILE } from '../src/types';

const players: PlayerInfo[] = [0, 1, 2, 3].map((i) => ({ id: `p${i}`, name: `Spieler${i}`, isAi: true, connected: true }));

function playRandomFullGame(seed: number) {
  let s = seed;
  const rng = () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
  const game = new DokoGame({
    gameId: 'test',
    profile: { ...DDOV_PROFILE, pflichtsolo: false, allowLustsolo: true },
    players,
    dealer: 0,
    pflichtsoloDone: [true, true, true, true],
    roundGameNo: 1,
    gamesLeftInRound: 23,
    rng,
  });
  // Vorbehaltsabfrage: alle gesund
  let guard = 0;
  while (game.expectedVorbehaltPlayer() !== null && guard++ < 10) {
    game.declareVorbehalt(game.expectedVorbehaltPlayer()!, 'gesund');
  }
  // Komplettes Spiel spielen: immer erste spielbare Karte
  guard = 0;
  while (game.result === null && guard++ < 1000) {
    for (let p = 0; p < 4; p++) {
      const playable = game.playableCards(p);
      if (game.activePlayer === p && playable.length > 0) {
        game.playCard(p, playable[Math.floor(rng() * playable.length)]!);
      }
    }
    void cardId;
  }
  return game;
}

describe('Taufen mit beliebiger Farbsolo-Farbe', () => {
  it('Pik/Herz/Kreuz-Farbsolo wird korrekt getauft (UI-Bug-Regression)', () => {
    const players = [0, 1, 2, 3].map((i) => ({ id: `p${i}`, name: `S${i}`, isAi: true, connected: true }));
    for (const suit of ['pik', 'herz', 'kreuz', 'karo'] as const) {
      const game = new DokoGame({
        gameId: 'taufen', profile: { ...DDOV_PROFILE, pflichtsolo: false },
        players, dealer: 0, pflichtsoloDone: [true, true, true, true],
        roundGameNo: 1, gamesLeftInRound: 23, rng: () => 0.5,
      });
      while (game.expectedVorbehaltPlayer() !== null) {
        const p = game.expectedVorbehaltPlayer()!;
        game.declareVorbehalt(p, p === 1 ? 'lustsolo' : 'gesund');
      }
      expect(game.phase).toBe('taufen');
      expect(game.taufPlayer()).toBe(1);
      game.taufen(1, { type: 'solo', solo: 'farbsolo', suit });
      expect(game.phase).toBe('spielen');
      expect(game.gameKind).toBe('farbsolo');
      expect(game.soloSuit).toBe(suit);
      // Trumpf-Reihenfolge: Spitze wie Normalspiel + Ass/10/K/9 der gewaehlten Farbe
      expect(game.order.trumpList[0]).toEqual(['herz', 'zehn']);
      const suitIdx = game.order.trumpList.findIndex(([s]) => s === suit && (s === 'herz' ? true : true));
      void suitIdx;
      const suitTrumps = game.order.trumpList.filter(([s]) => s === suit).map(([, r]) => r);
      if (suit === 'herz') {
        expect(suitTrumps).toEqual(['zehn', 'dame', 'bube', 'ass', 'koenig', 'neun']);
      } else {
        expect(suitTrumps).toEqual(['dame', 'bube', 'ass', 'zehn', 'koenig', 'neun']);
      }
    }
  });
});

describe('Komplettes Spiel (Ende-zu-Ende)', () => {
  it('spielt 12 Stiche und ermittelt ein Ergebnis', () => {
    const game = playRandomFullGame(42);
    expect(game.tricks).toHaveLength(12);
    expect(game.result).not.toBeNull();
    expect(game.result!.scores).toHaveLength(4);
    const sum = game.result!.scores.reduce((a, b) => a + b, 0);
    expect(sum).toBe(0); // Quersumme (TSR 7.3.3)
  });

  it('100 zufällige Spiele: Quersumme immer 0, alle Hände leer', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const game = playRandomFullGame(seed);
      expect(game.hands.every((h) => h.length === 0)).toBe(true);
      const sum = game.result!.scores.reduce((a, b) => a + b, 0);
      expect(sum).toBe(0);
    }
  });

  it('fertiger Stich bleibt sichtbar liegen, bis der Sieger neu aufspielt', () => {
    let s2 = 5;
    const rng = () => { s2 = (s2 * 1103515245 + 12345) % 2147483648; return s2 / 2147483648; };
    const game = new DokoGame({
      gameId: 't2', profile: { ...DDOV_PROFILE, pflichtsolo: false },
      players, dealer: 0, pflichtsoloDone: [true, true, true, true],
      roundGameNo: 1, gamesLeftInRound: 23, rng,
    });
    while (game.expectedVorbehaltPlayer() !== null) game.declareVorbehalt(game.expectedVorbehaltPlayer()!, 'gesund');
    // ersten Stich spielen
    for (let k = 0; k < 4; k++) {
      const p = game.activePlayer;
      const playable = game.playableCards(p);
      game.playCard(p, playable[0]!);
    }
    expect(game.trickResolved).toBe(true);
    expect(game.currentTrick).toHaveLength(4); // sichtbar bleiben
    const st = game.publicState(0);
    expect(st.trickResolved).toBe(true);
    expect(st.currentTrick).toHaveLength(4);
    expect(st.trickWinner).not.toBeNull();
    // Sieger spielt neu auf -> alter Stich wird geräumt
    const w = st.trickWinner!;
    const before = game.tricks.length;
    game.playCard(w, game.playableCards(w)[0]!);
    expect(game.trickResolved).toBe(false);
    expect(game.currentTrick).toHaveLength(1);
    expect(game.tricks.length).toBe(before);
  });

  it('trumpOrder ist schon während der Vorbehaltsabfrage verfügbar (Regelwissen TSR 2.3.4)', () => {
    const game = new DokoGame({
      gameId: 't3', profile: DDOV_PROFILE,
      players, dealer: 0, pflichtsoloDone: [false, false, false, false],
      roundGameNo: 1, gamesLeftInRound: 24, rng: () => 0.5,
    });
    const st = game.publicState(0);
    expect(st.phase).toBe('vorbehaltsabfrage');
    expect(st.trumpOrder).not.toBeNull();
    expect(st.trumpOrder).toHaveLength(13);
    expect(st.trumpOrder![0]).toBe('herz-zehn');
    expect(st.trumpOrder![1]).toBe('kreuz-dame');
  });

  it('announcementsByPlayer meldet Spieler und Level', () => {
    const game = new DokoGame({
      gameId: 't4', profile: { ...DDOV_PROFILE, pflichtsolo: false },
      players, dealer: 0, pflichtsoloDone: [true, true, true, true],
      roundGameNo: 1, gamesLeftInRound: 23, rng: () => 0.5,
    });
    game.announcements.push({ playerIdx: 2, level: 'kontra' }, { playerIdx: 0, level: 'keine90' });
    const st = game.publicState(1);
    expect(st.announcementsByPlayer).toEqual([
      { playerIdx: 2, level: 'kontra' },
      { playerIdx: 0, level: 'keine90' },
    ]);
  });

  it('öffentlicher Zustand verhält sich korrekt', () => {
    const game = playRandomFullGame(7);
    const st = game.publicState(0);
    expect(st.myHand).toHaveLength(0);
    expect(st.phase).toBe('beendet');
    expect(st.tricksTaken.reduce((a, b) => a + b, 0)).toBe(12);
    expect(st.trumpOrder!.length).toBeGreaterThan(0);
  });
});
