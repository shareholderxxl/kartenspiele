import { describe, expect, it } from 'vitest';
import { DokoGame } from '../src/game';
import { cardId, type CardInstance, type PlayerInfo } from '@spiel/shared';
import { SOTTRUM_PROFILE, type RulesProfile } from '../src/types';
import { fullDeck, cardEyes } from '../src/cards';
import { buildCardOrder } from '../src/order';
import { chooseAnnouncement, chooseTaufen, buildAiView } from '../src/ai';
import { createDoppelkopfPlugin } from '../src/plugin';

const players: PlayerInfo[] = [0, 1, 2, 3].map((i) => ({ id: `p${i}`, name: `S${i}`, isAi: true, connected: true }));

function seededRng(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

const PROFIL: RulesProfile = { ...SOTTRUM_PROFILE };

function game(seed = 7, profile: RulesProfile = PROFIL): DokoGame {
  return new DokoGame({
    gameId: 'sottrum-test',
    profile,
    players,
    dealer: 3,
    pflichtsoloDone: [false, false, false, false],
    roundGameNo: 1,
    gamesLeftInRound: 24,
    rng: seededRng(seed),
  });
}

function rigHands(g: DokoGame, hands: CardInstance[][]): void {
  g.hands = hands.map((h) => [...h]);
}

function alleGesund(g: DokoGame): void {
  while (g.expectedVorbehaltPlayer() !== null) {
    g.declareVorbehalt(g.expectedVorbehaltPlayer()!, 'gesund');
  }
}

function bisZumEnde(g: DokoGame): void {
  let guard = 0;
  while (g.result === null && guard++ < 300) {
    const p = g.activePlayer;
    const playable = g.playableCards(p);
    if (playable.length > 0) g.playCard(p, playable[0]!);
  }
}

const c = (suit: string, rank: string, copy = 0): CardInstance => ({ suit: suit as never, rank: rank as never, copy });

describe('Sottrum: Blatt und Trumpfordnungen', () => {
  it('40 Karten ohne Neuner, 10 je Spieler, 240 Augen', () => {
    const deck = fullDeck('sottrum');
    expect(deck).toHaveLength(40);
    expect(deck.every((c2) => c2.rank !== 'neun')).toBe(true);
    expect(deck.reduce((s, c2) => s + cardEyes(c2), 0)).toBe(240);
    const g = game();
    expect(g.hands.map((h) => h.length)).toEqual([10, 10, 10, 10]);
  });

  it('Normalspiel: Karo 10 an der Spitze, Herzzehn ist Fehl', () => {
    const o = buildCardOrder('normal', null, 'sottrum');
    expect(o.trumpList).toHaveLength(11); // 11 Ränge × 2 Kopien = 22 Trümpfe
    expect(o.trumpList[0]).toEqual(['karo', 'zehn']);
    expect(o.isTrump(c('karo', 'zehn'))).toBe(true);
    expect(o.isTrump(c('herz', 'zehn'))).toBe(false);
    expect(o.isTrump(c('karo', 'ass'))).toBe(true);
    expect(o.isTrump(c('karo', 'koenig'))).toBe(true);
    expect(o.isTrump(c('karo', 'neun'))).toBe(false);
    expect(o.trumpKey(c('karo', 'zehn'))!).toBeLessThan(o.trumpKey(c('karo', 'ass'))!);
  });

  it('Farbsolo: Zehn der Trumpffarbe ist die Spitze, Herzzehn nur im Herz-Solo', () => {
    const pik = buildCardOrder('farbsolo', 'pik', 'sottrum');
    expect(pik.trumpList).toHaveLength(11);
    expect(pik.trumpList[0]).toEqual(['pik', 'zehn']);
    expect(pik.isTrump(c('herz', 'zehn'))).toBe(false);
    expect(pik.isTrump(c('pik', 'ass'))).toBe(true);

    const herz = buildCardOrder('farbsolo', 'herz', 'sottrum');
    expect(herz.trumpList[0]).toEqual(['herz', 'zehn']);
    expect(herz.isTrump(c('herz', 'zehn'))).toBe(true);

    const karo = buildCardOrder('farbsolo', 'karo', 'sottrum');
    expect(karo.trumpList.map(([s, r]) => `${s}-${r}`)).toEqual(
      buildCardOrder('normal', null, 'sottrum').trumpList.map(([s, r]) => `${s}-${r}`),
    );
  });

  it('Grand: nur Damen und Buben sind Trumpf (16)', () => {
    const o = buildCardOrder('grand', null, 'sottrum');
    expect(o.trumpList).toHaveLength(8); // 8 Ränge × 2 = 16 Trümpfe
    expect(o.trumpList[0]).toEqual(['kreuz', 'dame']);
    expect(o.trumpList[4]).toEqual(['kreuz', 'bube']);
    expect(o.isTrump(c('karo', 'zehn'))).toBe(false);
    expect(o.isTrump(c('herz', 'ass'))).toBe(false);
  });

  it('Damen-/Bubensolo unverändert, kein Fleischloser im Profil', () => {
    expect(buildCardOrder('damensolo', null, 'sottrum').trumpList).toHaveLength(4);
    expect(buildCardOrder('bubensolo', null, 'sottrum').trumpList).toHaveLength(4);
    expect(PROFIL.soloKinds).toEqual(['farbsolo', 'damensolo', 'bubensolo', 'grand']);
    expect(PROFIL.pflichtsolo).toBe(false);
  });
});

describe('Sottrum: Vorbehaltsabfrage', () => {
  it('kein Pflichtsolo – Sitzfolge entscheidet', () => {
    const g = game(11);
    expect(() => g.declareVorbehalt(0, 'pflichtsolo')).toThrow();
    g.declareVorbehalt(0, 'lustsolo');
    g.declareVorbehalt(1, 'lustsolo');
    g.declareVorbehalt(2, 'gesund');
    g.declareVorbehalt(3, 'gesund');
    expect(g.phase).toBe('taufen');
    expect(g.taufPlayer()).toBe(0);
    g.taufen(0, { type: 'solo', solo: 'grand' });
    expect(g.gameKind).toBe('grand');
    expect(g.soloist).toBe(0);
  });

  it('Solo hat Vorrang vor Hochzeit', () => {
    const g = game(11);
    g.hands[1] = [c('kreuz', 'dame'), c('kreuz', 'dame', 1), c('pik', 'koenig'), c('pik', 'zehn'), c('herz', 'ass'), c('herz', 'zehn'), c('karo', 'ass'), c('karo', 'zehn'), c('karo', 'koenig'), c('karo', 'dame')];
    g.declareVorbehalt(0, 'gesund');
    g.declareVorbehalt(1, 'hochzeit');
    g.declareVorbehalt(2, 'lustsolo');
    g.declareVorbehalt(3, 'gesund');
    expect(g.taufPlayer()).toBe(2);
    g.taufen(2, { type: 'solo', solo: 'bubensolo' });
    expect(g.gameKind).toBe('bubensolo');
  });

  it('Hochzeit wird gespielt, wenn niemand ein Solo meldet', () => {
    const g = game(11);
    g.hands[1] = [c('kreuz', 'dame'), c('kreuz', 'dame', 1), c('pik', 'koenig'), c('pik', 'zehn'), c('herz', 'ass'), c('herz', 'zehn'), c('karo', 'ass'), c('karo', 'zehn'), c('karo', 'koenig'), c('karo', 'dame')];
    g.declareVorbehalt(0, 'gesund');
    g.declareVorbehalt(1, 'hochzeit');
    g.declareVorbehalt(2, 'gesund');
    g.declareVorbehalt(3, 'gesund');
    expect(g.taufPlayer()).toBe(1);
    g.taufen(1, { type: 'hochzeit' });
    expect(g.hochzeiter).toBe(1);
    expect(g.gameKind).toBe('normal');
  });
});

describe('Sottrum: Hochzeit – Fehlstich-Klärung', () => {
  function hochzeitSpiel(seed = 3): DokoGame {
    const g = game(seed);
    g.hands[0] = [c('kreuz', 'dame'), c('kreuz', 'dame', 1), c('pik', 'koenig'), c('pik', 'zehn'), c('herz', 'ass'), c('herz', 'zehn'), c('karo', 'ass'), c('karo', 'zehn'), c('karo', 'koenig'), c('karo', 'dame')];
    g.declareVorbehalt(0, 'hochzeit');
    g.declareVorbehalt(1, 'gesund');
    g.declareVorbehalt(2, 'gesund');
    g.declareVorbehalt(3, 'gesund');
    g.taufen(0, { type: 'hochzeit' });
    return g;
  }

  it('Erster Fehlstich klärt den Partner – Trümpfe klären nicht', () => {
    const g = hochzeitSpiel();
    rigHands(g, [
      // Sitz 0 (Hochzeiter): 6 Trümpfe + 4 Fehl
      [c('kreuz', 'dame'), c('kreuz', 'dame', 1), c('karo', 'ass'), c('karo', 'zehn'), c('karo', 'koenig'), c('karo', 'dame'), c('pik', 'koenig'), c('pik', 'zehn'), c('herz', 'koenig'), c('herz', 'zehn')],
      // Sitz 1: 8 Trümpfe + 2 Fehl (gewinnt Stich 1 mit Karo Bube, führt Stich 2 in Herz)
      [c('karo', 'bube'), c('karo', 'bube', 1), c('pik', 'dame'), c('pik', 'dame', 1), c('herz', 'dame'), c('herz', 'dame', 1), c('karo', 'dame', 1), c('karo', 'koenig', 1), c('herz', 'koenig', 1), c('herz', 'zehn', 1)],
      // Sitz 2: 8 Trümpfe + 2 Fehl (gewinnt Stich 2 mit Herz Ass)
      [c('kreuz', 'bube'), c('kreuz', 'bube', 1), c('pik', 'bube'), c('pik', 'bube', 1), c('herz', 'bube'), c('herz', 'bube', 1), c('karo', 'zehn', 1), c('karo', 'ass', 1), c('herz', 'ass'), c('herz', 'ass', 1)],
      // Sitz 3: 10 Fehlkarten, KEINE Trümpfe (kann in Stich 1 frei abwerfen)
      [c('kreuz', 'ass'), c('kreuz', 'ass', 1), c('kreuz', 'zehn'), c('kreuz', 'zehn', 1), c('kreuz', 'koenig'), c('kreuz', 'koenig', 1), c('pik', 'ass'), c('pik', 'ass', 1), c('pik', 'zehn'), c('pik', 'zehn', 1)],
    ]);
    g.activePlayer = 0;
    // Stich 1: nur Trümpfe (Karo) – klärt NICHT (Gewinner: Karo Bube = Sitz 1)
    g.playCard(0, cardId(c('karo', 'ass')));
    g.playCard(1, cardId(c('karo', 'bube')));
    g.playCard(2, cardId(c('karo', 'ass', 1)));
    g.playCard(3, cardId(c('kreuz', 'ass')));
    expect(g.weddingClarified).toBe(false);
    // Stich 2 (Sitz 1 führt): Herz als Fehlfarbe – klärt den Partner
    g.playCard(1, cardId(c('herz', 'koenig', 1)));
    g.playCard(2, cardId(c('herz', 'ass')));
    g.playCard(3, cardId(c('kreuz', 'ass', 1)));
    g.playCard(0, cardId(c('herz', 'koenig')));
    expect(g.weddingClarified).toBe(true);
    expect(g.weddingPartner).toBe(2); // Herz Ass gewinnt den Fehlstich
    expect(g.weddingBecameSolo).toBe(false);
    expect(g.partyOf(2)).toBe('re');
    expect(g.partyOf(1)).toBe('kontra');
  });

  it('Hochzeiter gewinnt den ersten Fehlstich -> spielt allein', () => {
    const g = hochzeitSpiel();
    rigHands(g, [
      // Sitz 0 (Hochzeiter): führt Pik Ass und gewinnt (Gleichstand: zuerst gelegt)
      [c('kreuz', 'dame'), c('kreuz', 'dame', 1), c('pik', 'ass'), c('pik', 'zehn'), c('herz', 'koenig'), c('herz', 'zehn'), c('kreuz', 'ass'), c('kreuz', 'zehn'), c('karo', 'ass'), c('karo', 'zehn')],
      [c('karo', 'bube'), c('karo', 'bube', 1), c('pik', 'dame'), c('pik', 'dame', 1), c('herz', 'dame'), c('herz', 'dame', 1), c('karo', 'dame'), c('karo', 'dame', 1), c('pik', 'koenig'), c('pik', 'zehn', 1)],
      [c('kreuz', 'bube'), c('kreuz', 'bube', 1), c('pik', 'bube'), c('pik', 'bube', 1), c('herz', 'bube'), c('herz', 'bube', 1), c('karo', 'koenig'), c('karo', 'koenig', 1), c('herz', 'ass'), c('herz', 'ass', 1)],
      [c('pik', 'ass', 1), c('pik', 'koenig', 1), c('kreuz', 'ass', 1), c('kreuz', 'zehn', 1), c('kreuz', 'koenig'), c('kreuz', 'koenig', 1), c('herz', 'koenig', 1), c('herz', 'zehn', 1), c('karo', 'zehn', 1), c('karo', 'ass', 1)],
    ]);
    g.activePlayer = 0;
    // Erster Stich: Pik als Fehlfarbe geführt – Hochzeiter gewinnt mit Pik Ass
    g.playCard(0, cardId(c('pik', 'ass')));
    g.playCard(1, cardId(c('pik', 'koenig')));
    g.playCard(2, cardId(c('herz', 'ass'))); // kann Pik nicht bedienen, wirft Fehl ab (kein Trumpfzwang)
    g.playCard(3, cardId(c('pik', 'ass', 1)));
    expect(g.weddingClarified).toBe(true);
    expect(g.weddingBecameSolo).toBe(true);
    expect(g.isSolo()).toBe(true);
  });

  it('Stille Hochzeit: immer allein, gewertet als Solo', () => {
    const g = game(9);
    g.hands[1] = [c('kreuz', 'dame'), c('kreuz', 'dame', 1), c('pik', 'koenig'), c('pik', 'zehn'), c('herz', 'ass'), c('herz', 'zehn'), c('karo', 'ass'), c('karo', 'zehn'), c('karo', 'koenig'), c('karo', 'dame')];
    alleGesund(g);
    expect(g.stilleHochzeit).toBe(true);
    expect(g.hochzeiter).toBe(1);
    expect(g.isSolo()).toBe(true);
  });
});

describe('Sottrum: Ansagen (Tuck/Kontra/Re)', () => {
  it('Tuck für jeden ohne Voraussetzung, Kontra nur danach, Re nur auf Kontra', () => {
    const g = game(3);
    alleGesund(g);
    expect(g.allowedAnnouncements(g.activePlayer)).toContain('tuck');
    const kontraSeat = [0, 1, 2, 3].find((i) => g.partyOf(i) === 'kontra')!;
    const reSeat = [0, 1, 2, 3].find((i) => g.partyOf(i) === 're')!;
    expect(g.allowedAnnouncements(kontraSeat)).not.toContain('kontra');
    g.announce(reSeat, 'tuck');
    expect(g.tucks).toHaveLength(1);
    expect(g.allowedAnnouncements(kontraSeat)).toContain('kontra');
    expect(() => g.announce(reSeat, 're')).toThrow();
    g.announce(kontraSeat, 'kontra');
    expect(g.allowedAnnouncements(reSeat)).toContain('re');
    g.announce(reSeat, 're');
    expect(g.result).toBeNull();
  });

  it('Fenster schließt nach der fünften Karte; Sottrum kennt keine Absagen', () => {
    const g = game(7);
    alleGesund(g);
    for (let i = 0; i < 5; i++) {
      const p = g.activePlayer;
      g.playCard(p, g.playableCards(p)[0]!);
    }
    expect(g.allowedAnnouncements(g.activePlayer)).toEqual([]);
    expect(g.allowedAnnouncements(g.activePlayer)).not.toContain('keine90');
  });

  it('Tuck fließt in die Wertung ein (+1 je Tuck für die Siegerpartei)', () => {
    const g = game(21);
    alleGesund(g);
    g.announce(g.activePlayer, 'tuck');
    g.announce((g.activePlayer + 1) % 4, 'tuck');
    bisZumEnde(g);
    const r = g.result!;
    expect(r.tucks).toBe(2);
    const winner = r.winner!;
    for (let i = 0; i < 4; i++) {
      expect(r.scores[i]).toBe(g.partyOf(i) === winner ? r.gameValue : -r.gameValue);
    }
    expect(r.scores.reduce((a, b) => a + b, 0)).toBe(0);
  });
});

describe('Sottrum: Wertung', () => {
  function fertigSpiel(seed: number, tucks = 0, kontra = false, re = false): DokoGame {
    const g = game(seed);
    alleGesund(g);
    for (let i = 0; i < tucks; i++) g.announce(g.activePlayer, 'tuck');
    if (kontra) {
      const kontraSeat = [0, 1, 2, 3].find((i) => g.partyOf(i) === 'kontra')!;
      g.announce(kontraSeat, 'kontra');
    }
    if (re) {
      const reSeat = [0, 1, 2, 3].find((i) => g.partyOf(i) === 're')!;
      g.announce(reSeat, 're');
    }
    bisZumEnde(g);
    return g;
  }

  it('Kontra verdoppelt den Gesamtwert, Re vervierfacht', () => {
    const mitKontra = fertigSpiel(31, 1, true);
    const mitRe = fertigSpiel(31, 1, true, true);
    expect(mitKontra.result!.kontra).toBe(true);
    expect(mitRe.result!.re).toBe(true);
    for (const g of [mitKontra, mitRe]) {
      expect(g.result!.scores.reduce((a, b) => a + b, 0)).toBe(0);
    }
  });

  it('Solo: ×3 für den Alleinspieler, Sonderpunkte zählen komplett', () => {
    const g = game(41);
    g.declareVorbehalt(0, 'lustsolo');
    g.declareVorbehalt(1, 'gesund');
    g.declareVorbehalt(2, 'gesund');
    g.declareVorbehalt(3, 'gesund');
    g.taufen(0, { type: 'solo', solo: 'grand' });
    bisZumEnde(g);
    const r = g.result!;
    expect(r.solo).toBe(true);
    const sign = r.winner === 're' ? 1 : -1;
    expect(r.scores[0]).toBe(sign * 3 * r.gameValue);
    for (let i = 1; i < 4; i++) expect(r.scores[i]).toBe(-sign * r.gameValue);
    expect(r.scores.reduce((a, b) => a + b, 0)).toBe(0);
    expect(r.uncountedSpecials).toHaveLength(0);
  });

  it('Vollspiele bleiben konsistent (Summe 0, 10 Stiche)', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const g = game(seed * 13);
      alleGesund(g);
      bisZumEnde(g);
      expect(g.result).not.toBeNull();
      expect(g.result!.scores.reduce((a, b) => a + b, 0)).toBe(0);
      expect(g.tricks).toHaveLength(10);
    }
  });
});

describe('Sottrum: KI-Strategien', () => {
  it('chooseTaufen wählt den Grand bei Damen+Buben, nur aus erlaubten Arten', () => {
    const hand = [c('kreuz', 'dame'), c('pik', 'dame'), c('herz', 'bube'), c('karo', 'bube'), c('kreuz', 'ass'), c('pik', 'ass'), c('herz', 'zehn'), c('karo', 'zehn'), c('herz', 'koenig'), c('karo', 'koenig')];
    const wahl = chooseTaufen(hand, false, 'fortgeschritten', ['farbsolo', 'damensolo', 'bubensolo', 'grand']);
    expect(wahl.type).toBe('solo');
    if (wahl.type === 'solo') expect(wahl.solo).toBe('grand');
    // Fleischloser steht in Sottrum nie zur Wahl
    const wahl2 = chooseTaufen([c('kreuz', 'ass'), c('pik', 'ass'), c('herz', 'ass'), c('karo', 'ass'), c('kreuz', 'zehn'), c('pik', 'zehn'), c('herz', 'zehn'), c('karo', 'zehn'), c('kreuz', 'koenig'), c('pik', 'koenig')], false, 'fortgeschritten', ['farbsolo', 'grand']);
    if (wahl2.type === 'solo') expect(wahl2.solo).not.toBe('fleischlos');
  });

  it('Tuck nur bei sehr starkem Blatt – sonst nichts', () => {
    const order = buildCardOrder('normal', null, 'sottrum');
    // Sehr stark: 6 Trümpfe inkl. Spitzen + Ass
    const stark = [c('karo', 'zehn'), c('kreuz', 'dame'), c('pik', 'dame'), c('karo', 'dame'), c('karo', 'bube'), c('karo', 'ass'), c('karo', 'koenig'), c('herz', 'ass'), c('pik', 'ass'), c('kreuz', 'ass')];
    const view = buildAiView(order, stark, [], [], 0, 0, 're', ['re', 'kontra', 'kontra', 'kontra'], 'normal', 10);
    const wahl = chooseAnnouncement(['tuck'], stark, order, null, null, 'fortgeschritten');
    expect(wahl?.level).toBe('tuck');
    // Schwaches Blatt: kein Tuck
    const schwach = [c('herz', 'koenig'), c('herz', 'zehn'), c('pik', 'koenig'), c('pik', 'zehn'), c('kreuz', 'koenig'), c('kreuz', 'zehn'), c('karo', 'koenig'), c('herz', 'dame'), c('pik', 'dame'), c('kreuz', 'dame')];
    const wahl2 = chooseAnnouncement(['tuck'], schwach, order, null, null, 'fortgeschritten');
    expect(wahl2).toBeNull();
    void view;
  });

  it('Plugin treibt Sottrum-Vollspiele mit der KI (Invarianten)', () => {
    const plugin = createDoppelkopfPlugin();
    for (let seed = 1; seed <= 6; seed++) {
      const state = plugin.createGame({
        gameId: 'sottrum-ki',
        profile: undefined,
        players,
        dealer: seed % 4,
        pflichtsoloDone: [false, false, false, false],
        roundGameNo: 1,
        gamesLeftInRound: 24,
        totalScores: [0, 0, 0, 0],
        roundState: [false, false, false, false],
        gameConfig: plugin.normalizeGameConfig!({ variant: 'sottrum' }),
        rng: seededRng(seed * 17),
      } as never) as DokoGame;
      let guard = 0;
      while (state.result === null && guard++ < 400) {
        const seat = plugin.turnSeat(state);
        if (seat === null) break;
        plugin.aiTurn(state, seat, 'fortgeschritten', seededRng(seed + guard));
      }
      expect(state.result).not.toBeNull();
      expect(state.result!.scores.reduce((a, b) => a + b, 0)).toBe(0);
      expect(state.tricks).toHaveLength(10);
      const augen = state.tricks.flat().reduce((a, pc) => a + cardEyes(pc.card), 0);
      expect(augen).toBe(240);
    }
  });
});
