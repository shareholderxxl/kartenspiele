import { describe, expect, it } from 'vitest';
import type { CardInstance, PlayerInfo } from '@spiel/shared';
import { MauMauGame } from '../src/game';
import { cardId, cardValue, fullDeck } from '../src/cards';
import { normalizeMauMauProfile, type MauMauProfile } from '../src/types';

const c = (suit: string, rank: string): CardInstance => ({ suit: suit as never, rank: rank as never, copy: 0 });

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

function game(over: Partial<MauMauProfile> = {}, n = 3, seed = 7): MauMauGame {
  return new MauMauGame({
    gameId: 'mm-test',
    players: players(n),
    dealer: n - 1,
    roundGameNo: 1,
    gamesLeftInRound: 12,
    totalScores: Array.from({ length: n }, () => 0),
    roundState: {},
    gameConfig: { ...over },
    rng: seededRng(seed),
  });
}

/** Setzt Hand, Ablage und Nachziehstapel kontrolliert. */
function rig(g: MauMauGame, hands: CardInstance[][], top: CardInstance, pile: CardInstance[] = []): void {
  g.hands = hands.map((h) => [...h]);
  g.discardPile = [top];
  g.drawPile = [...pile];
  g.activePlayer = 0;
  g.pendingDraw = 0;
  g.pendingSkip = 0;
  g.wish = null;
  g.nachZiehen = null;
}

describe('Mau Mau: Geben und Start', () => {
  it('verteilt Startkarten und legt eine Nicht-Effektkarte offen', () => {
    const g = game({}, 3);
    expect(g.hands.map((h) => h.length)).toEqual([5, 5, 5]);
    expect(['bube', 'sieben', 'acht']).not.toContain(g.discardTop.rank);
    expect(g.drawPile.length).toBe(32 - 15 - 1);
    expect(g.activePlayer).toBe(0); // links vom Geber (2)
    expect(g.phase).toBe('spielen');
  });

  it('normalizeMauMauProfile: fehlende Felder fallen auf Standard', () => {
    const p = normalizeMauMauProfile({ neunRichtung: true, startKarten: 99 });
    expect(p).toEqual({ neunRichtung: true, assNochmal: false, bubeAufBube: false, mauPflicht: true, startKarten: 5 });
  });
});

describe('Mau Mau: Ablegen', () => {
  it('erlaubt Farbe oder Wert – sonst nicht', () => {
    const g = game({ mauPflicht: false });
    rig(g, [[c('herz', 'koenig'), c('pik', 'acht'), c('kreuz', 'sieben')], [c('karo', 'ass')], [c('pik', 'ass')]], c('herz', 'sieben'));
    // Herz-Koenig passt (Farbe), Kreuz-Sieben passt (Rang), Pik-Acht nicht
    expect(g.playable(0).map(cardId)).toEqual([cardId(c('herz', 'koenig')), cardId(c('kreuz', 'sieben'))]);
    expect(() => g.apply(0, { type: 'play', cardId: cardId(c('pik', 'acht')) })).toThrow('passt nicht');
  });

  it('Bube wünscht Farbe – Wunsch muss bedient werden', () => {
    const g = game({ mauPflicht: false });
    rig(g, [[c('herz', 'bube'), c('pik', 'acht')], [c('karo', 'ass'), c('kreuz', 'sieben')], [c('pik', 'ass')]], c('herz', 'sieben'));
    g.apply(0, { type: 'play', cardId: cardId(c('herz', 'bube')), wish: 'karo' });
    expect(g.wish).toBe('karo');
    // Spieler 1 muss Karo bedienen, hat aber nur Karo-Ass
    expect(g.playable(1).map(cardId)).toEqual([cardId(c('karo', 'ass'))]);
    expect(() => g.apply(1, { type: 'play', cardId: cardId(c('kreuz', 'sieben')) })).toThrow('passt nicht');
  });

  it('Bube auf Bube: verboten (Standard) bzw. erlaubt (Schalter)', () => {
    const g = game({ mauPflicht: false });
    rig(g, [[c('herz', 'bube'), c('pik', 'acht')], [c('pik', 'bube'), c('karo', 'acht')], [c('pik', 'ass')]], c('herz', 'sieben'));
    g.apply(0, { type: 'play', cardId: cardId(c('herz', 'bube')), wish: 'karo' });
    expect(g.playable(1).map(cardId)).toEqual([cardId(c('karo', 'acht'))]); // nur Wunschfarbe
    const g2 = game({ mauPflicht: false, bubeAufBube: true });
    rig(g2, [[c('herz', 'bube'), c('pik', 'acht')], [c('pik', 'bube'), c('karo', 'acht')], [c('pik', 'ass')]], c('herz', 'sieben'));
    g2.apply(0, { type: 'play', cardId: cardId(c('herz', 'bube')), wish: 'karo' });
    expect(g2.playable(1).map(cardId)).toEqual([cardId(c('pik', 'bube')), cardId(c('karo', 'acht'))]);
    g2.apply(1, { type: 'play', cardId: cardId(c('pik', 'bube')), wish: 'herz' });
    expect(g2.wish).toBe('herz');
  });

  it('Beim Buben ist eine Wünschfarbe Pflicht', () => {
    const g = game({ mauPflicht: false });
    rig(g, [[c('herz', 'bube'), c('pik', 'acht')], [c('karo', 'ass')], [c('pik', 'ass')]], c('herz', 'sieben'));
    expect(() => g.apply(0, { type: 'play', cardId: cardId(c('herz', 'bube')) })).toThrow('Farbe gewünscht');
  });
});

describe('Mau Mau: Effekte', () => {
  it('Sieben stapelt – der nächste zieht 2/4/6', () => {
    const g = game({ mauPflicht: false });
    rig(g, [[c('herz', 'sieben'), c('pik', 'acht')], [c('pik', 'sieben'), c('karo', 'sieben')], [c('kreuz', 'ass'), c('karo', 'neun')]], c('herz', 'ass'), Array.from({ length: 20 }, (_, i) => c('kreuz', 'acht')));
    g.apply(0, { type: 'play', cardId: cardId(c('herz', 'sieben')) });
    expect(g.pendingDraw).toBe(2);
    g.apply(1, { type: 'play', cardId: cardId(c('pik', 'sieben')) });
    expect(g.pendingDraw).toBe(4);
    g.apply(2, { type: 'draw' });
    expect(g.hands[2]!.length).toBe(2 + 4);
    expect(g.pendingDraw).toBe(0);
    expect(g.activePlayer).toBe(0);
  });

  it('Acht lässt den nächsten aussetzen', () => {
    const g = game({ mauPflicht: false });
    rig(g, [[c('herz', 'acht'), c('pik', 'acht')], [c('karo', 'ass')], [c('pik', 'ass')]], c('herz', 'ass'));
    g.apply(0, { type: 'play', cardId: cardId(c('herz', 'acht')) });
    expect(g.activePlayer).toBe(2); // Spieler 1 setzt aus
  });

  it('Neun wechselt die Richtung (nur mit Schalter)', () => {
    const g = game({ mauPflicht: false, neunRichtung: true }, 4);
    rig(g, [[c('herz', 'neun'), c('pik', 'neun')], [c('karo', 'ass')], [c('pik', 'ass')], [c('kreuz', 'ass')]], c('herz', 'ass'));
    g.apply(0, { type: 'play', cardId: cardId(c('herz', 'neun')) });
    expect(g.direction).toBe(-1);
    expect(g.activePlayer).toBe(3); // rückwärts
    const g2 = game({ mauPflicht: false });
    rig(g2, [[c('herz', 'neun'), c('pik', 'neun')], [c('karo', 'ass')], [c('pik', 'ass')]], c('herz', 'ass'));
    g2.apply(0, { type: 'play', cardId: cardId(c('herz', 'neun')) });
    expect(g2.direction).toBe(1);
    expect(g2.activePlayer).toBe(1);
  });

  it('Ass lässt noch einmal legen (nur mit Schalter)', () => {
    const g = game({ mauPflicht: false, assNochmal: true });
    rig(g, [[c('herz', 'ass'), c('herz', 'koenig')], [c('karo', 'ass')], [c('pik', 'ass')]], c('herz', 'zehn'));
    g.apply(0, { type: 'play', cardId: cardId(c('herz', 'ass')) });
    expect(g.activePlayer).toBe(0); // bleibt am Zug
    g.apply(0, { type: 'play', cardId: cardId(c('herz', 'koenig')) });
    expect(g.phase).toBe('beendet'); // letzte Karte = Rundenschluss
    const g2 = game({ mauPflicht: false });
    rig(g2, [[c('herz', 'ass'), c('herz', 'koenig')], [c('karo', 'ass')], [c('pik', 'ass')]], c('herz', 'zehn'));
    g2.apply(0, { type: 'play', cardId: cardId(c('herz', 'ass')) });
    expect(g2.activePlayer).toBe(1);
    // ohne Schalter kein Nochmal
  });
});

describe('Mau Mau: Ziehen', () => {
  it('Gezogene Karte darf sofort gelegt oder passiert werden', () => {
    const g = game({ mauPflicht: false });
    rig(g, [[c('pik', 'acht')], [c('karo', 'ass')], [c('pik', 'ass')]], c('herz', 'ass'), [c('herz', 'koenig')]);
    g.apply(0, { type: 'draw' });
    expect(g.hands[0]!.length).toBe(2);
    expect(g.nachZiehen).not.toBeNull();
    expect(g.playable(0).map(cardId)).toEqual([cardId(c('herz', 'koenig'))]); // nur die gezogene
    g.apply(0, { type: 'pass' });
    expect(g.activePlayer).toBe(1);
  });

  it('Nicht passende gezogene Karte beendet den Zug sofort', () => {
    const g = game({ mauPflicht: false });
    rig(g, [[c('pik', 'acht')], [c('karo', 'ass')], [c('pik', 'ass')]], c('herz', 'ass'), [c('karo', 'neun')]);
    g.apply(0, { type: 'draw' });
    expect(g.nachZiehen).toBeNull();
    expect(g.activePlayer).toBe(1);
  });

  it('Leerer Nachziehstapel wird neu gemischt (ohne oberste Ablage)', () => {
    const g = game({ mauPflicht: false });
    rig(g, [[c('pik', 'acht')], [c('karo', 'ass')], [c('pik', 'ass')]], c('herz', 'ass'), []);
    g.discardPile = [c('herz', 'ass'), c('herz', 'koenig'), c('herz', 'zehn'), c('herz', 'neun')];
    g.drawPile = [];
    g.apply(0, { type: 'draw' });
    expect(g.discardPile).toHaveLength(1);
    expect(g.hands[0]!.length).toBe(2);
  });
});

describe('Mau Mau: Mau-Pflicht und Wertung', () => {
  it('Mau/Mau Mau sind Pflicht – sonst Fehler', () => {
    const g = game({ mauPflicht: true });
    rig(g, [[c('herz', 'koenig'), c('herz', 'sieben')], [c('karo', 'ass'), c('pik', 'acht')], [c('pik', 'ass'), c('pik', 'neun')]], c('herz', 'ass'), [c('kreuz', 'neun'), c('pik', 'sieben'), c('karo', 'sieben'), c('kreuz', 'acht'), c('pik', 'acht'), c('karo', 'acht')]);
    expect(() => g.apply(0, { type: 'play', cardId: cardId(c('herz', 'koenig')) })).toThrow('Mau');
    g.apply(0, { type: 'play', cardId: cardId(c('herz', 'koenig')), mau: true });
    expect(g.hands[0]).toHaveLength(1);
    // Zug geht rum, dann die letzte Karte
    g.apply(1, { type: 'draw' });
    g.apply(2, { type: 'draw' });
    expect(g.activePlayer).toBe(0);
    expect(() => g.apply(0, { type: 'play', cardId: cardId(c('herz', 'sieben')) })).toThrow('Mau Mau');
    g.apply(0, { type: 'play', cardId: cardId(c('herz', 'sieben')), mauMau: true });
    expect(g.phase).toBe('beendet');
    expect(g.result!.gewinner).toBe(0);
  });

  it('Ohne Mau-Pflicht sind keine Ansagen nötig', () => {
    const g = game({ mauPflicht: false });
    rig(g, [[c('herz', 'koenig'), c('herz', 'sieben')], [c('karo', 'ass'), c('pik', 'acht')], [c('pik', 'ass'), c('pik', 'neun')]], c('herz', 'ass'), [c('kreuz', 'neun'), c('pik', 'sieben'), c('karo', 'sieben'), c('kreuz', 'acht'), c('pik', 'acht'), c('karo', 'acht')]);
    g.apply(0, { type: 'play', cardId: cardId(c('herz', 'koenig')) });
    g.apply(1, { type: 'draw' });
    g.apply(2, { type: 'draw' });
    g.apply(0, { type: 'play', cardId: cardId(c('herz', 'sieben')) });
    expect(g.phase).toBe('beendet');
    expect(g.result!.gewinner).toBe(0);
  });

  it('Wertung: Restkarten als Minuspunkte, Gewinner +Summe (Summe 0)', () => {
    const g = game({ mauPflicht: false });
    rig(g, [[c('herz', 'koenig'), c('herz', 'sieben')], [c('karo', 'ass'), c('karo', 'bube')], [c('pik', 'zehn'), c('pik', 'neun')]], c('herz', 'ass'), [c('kreuz', 'neun'), c('pik', 'sieben'), c('karo', 'sieben'), c('kreuz', 'acht'), c('pik', 'acht'), c('karo', 'acht')]);
    g.apply(0, { type: 'play', cardId: cardId(c('herz', 'koenig')) });
    g.apply(1, { type: 'draw' });
    g.apply(2, { type: 'draw' });
    g.apply(0, { type: 'play', cardId: cardId(c('herz', 'sieben')) });
    const r = g.result!;
    expect(r.gewinner).toBe(0);
    // Rest: S1 = ass(11)+bube(20) = 31, S2 = zehn(10) = 10
    expect(r.restPunkte).toEqual([0, 31, 10]);
    expect(r.scores).toEqual([41, -31, -10]);
    expect(r.scores.reduce((a, b) => a + b, 0)).toBe(0);
  });

  it('Kartenwerte: Bube 20, Ass 11, Zehn 10, K 4, D 3, Zahlen 0', () => {
    expect(cardValue(c('herz', 'bube'))).toBe(20);
    expect(cardValue(c('herz', 'ass'))).toBe(11);
    expect(cardValue(c('herz', 'zehn'))).toBe(10);
    expect(cardValue(c('herz', 'koenig'))).toBe(4);
    expect(cardValue(c('herz', 'dame'))).toBe(3);
    expect(cardValue(c('herz', 'neun'))).toBe(0);
    expect(fullDeck()).toHaveLength(32);
  });
});

describe('Mau Mau: Sichtbarkeit', () => {
  it('publicState zeigt nur die eigene Hand und die Ablage', () => {
    const g = game({}, 3, 11);
    const s0 = g.publicState(0);
    const s1 = g.publicState(1);
    expect(s0.myHand).toHaveLength(5);
    expect(s1.myHand).toHaveLength(5);
    expect(s0.myHand.map(cardId)).not.toEqual(s1.myHand.map(cardId));
    expect(s0.handSizes).toEqual([5, 5, 5]);
    expect(s0.discardTop).not.toBeNull();
    expect(s0.profile.startKarten).toBe(5);
  });
});

describe('Mau Mau: Verlauf und Tempo', () => {
  it('letzteWuerfe zeigt die letzten vier gespielten Karten (neueste zuerst)', () => {
    const g = game({ mauPflicht: false }, 3, 21);
    g.hands[0] = [c('herz', 'koenig'), c('herz', 'zehn'), c('herz', 'neun'), c('herz', 'acht'), c('herz', 'sieben')];
    g.hands[1] = [c('pik', 'ass')];
    g.hands[2] = [c('karo', 'ass')];
    g.discardPile = [c('herz', 'dame')];
    g.drawPile = Array.from({ length: 20 }, () => c('kreuz', 'sieben'));
    g.activePlayer = 0;
    g.wish = null;
    g.pendingDraw = 0;
    g.apply(0, { type: 'play', cardId: cardId(c('herz', 'koenig')) });
    g.apply(1, { type: 'draw' });
    g.apply(2, { type: 'draw' });
    g.apply(0, { type: 'play', cardId: cardId(c('herz', 'zehn')) });
    const s0 = g.publicState(0);
    expect(s0.letzteWuerfe.map(cardId)).toEqual([
      cardId(c('herz', 'zehn')), cardId(c('herz', 'koenig')), cardId(c('herz', 'dame')),
    ]);
    expect(s0.letzteWuerfe.length).toBeLessThanOrEqual(4);
  });

  it('zuletztGeworfen: Pause nach Wurf, kein Wurf-Flag nach dem Ziehen', () => {
    const g = game({ mauPflicht: false }, 3, 21);
    rig(g, [[c('herz', 'koenig'), c('herz', 'sieben')], [c('pik', 'ass'), c('pik', 'zehn')], [c('karo', 'ass')]], c('herz', 'dame'), [c('kreuz', 'neun')]);
    expect(g.zuletztGeworfen).toBe(false);
    g.apply(0, { type: 'play', cardId: cardId(c('herz', 'koenig')) });
    expect(g.zuletztGeworfen).toBe(true);
    expect(g.publicState(1).zuletztGeworfen).toBe(true);
    g.apply(1, { type: 'draw' });
    expect(g.zuletztGeworfen).toBe(false);
    expect(g.publicState(1).zuletztGeworfen).toBe(false);
  });
});
