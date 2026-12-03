/**
 * Rommé-Spielzustand (Meldespiel, 2–6 Spieler, 108 Karten).
 *
 * Ablauf: 13 Startkarten, pro Zug 1 Karte ziehen (Stapel oder Ablage),
 * Meldungen auslegen (Erstmeldung ab 40 Punkten), Karten an fremde Meldungen
 * anlegen, 1 Karte abwerfen. Wer die Hand leert („Rummé!"), gewinnt die Runde;
 * die Restkarten der anderen werden als Minuspunkte gewertet.
 */
import { shuffle, type CardInstance, type PlayerInfo } from '@spiel/shared';
import { cardId, cardValue, fullDeck } from './cards';
import { canLayoff, erstmeldungOk, findMelds, isValidMeld, meldValue } from './melds';
import {
  normalizeRommeProfile,
  type RommeAction, type RommeMeldung, type RommePhase, type RommeProfile,
  type RommePublicState, type RommeResult, type RommeSetup,
} from './types';

export class RommeGame {
  readonly setup: RommeSetup;
  readonly dealer: number;
  readonly rng: () => number;
  profile: RommeProfile;
  hands: CardInstance[][] = [];
  meldungen: RommeMeldung[][] = [];
  drawPile: CardInstance[] = [];
  discardPile: CardInstance[] = [];
  phase: RommePhase = 'spielen';
  activePlayer: number | null = null;
  hatGezogen = false;
  result: RommeResult | null = null;
  log: string[] = [];

  constructor(setup: RommeSetup) {
    this.setup = setup;
    this.dealer = setup.dealer;
    this.rng = setup.rng ?? Math.random;
    this.profile = normalizeRommeProfile(setup.gameConfig);
    const n = setup.players.length;
    const deck = shuffle(fullDeck(), this.rng);
    this.hands = Array.from({ length: n }, () => []);
    for (let k = 0; k < 13; k++) {
      for (let s = 0; s < n; s++) this.hands[s]!.push(deck.pop()!);
    }
    this.meldungen = Array.from({ length: n }, () => []);
    this.discardPile = [deck.pop()!];
    this.drawPile = deck;
    this.activePlayer = (this.dealer + 1) % n;
    this.log.push(`Spiel ${setup.roundGameNo}: ${n} Spieler, 13 Karten.`);
    this.log.push(`${this.name(this.activePlayer)} beginnt.`);
  }

  private name(seat: number): string {
    return this.setup.players[seat]?.name ?? `Platz ${seat + 1}`;
  }

  private get n(): number {
    return this.hands.length;
  }

  get discardTop(): CardInstance {
    return this.discardPile[this.discardPile.length - 1]!;
  }

  // ─── Aktionen ────────────────────────────────────────────────────────────

  applyAction(seat: number, action: RommeAction): void {
    if (this.phase !== 'spielen') throw new Error('Die Runde ist beendet.');
    if (seat !== this.activePlayer) throw new Error('Du bist nicht am Zug.');
    switch (action.type) {
      case 'draw': return this.draw(seat, action.from);
      case 'meld': return this.meld(seat, action.melds);
      case 'layoff': return this.layoff(seat, action.cardId, action.meldIndex);
      case 'discard': return this.discard(seat, action.cardId);
      default: throw new Error(`Unbekannte Aktion: ${String((action as { type?: string }).type)}`);
    }
  }

  private draw(seat: number, from: 'stock' | 'discard'): void {
    if (this.hatGezogen) throw new Error('Du hast bereits gezogen.');
    const hand = this.hands[seat]!;
    if (from === 'discard') {
      if (this.discardPile.length <= 1 && this.drawPile.length === 0) throw new Error('Ablage ist leer.');
      hand.push(this.discardPile.pop()!);
      this.log.push(`${this.name(seat)} nimmt von der Ablage.`);
    } else {
      hand.push(this.drawCard());
      this.log.push(`${this.name(seat)} zieht vom Stapel.`);
    }
    this.hatGezogen = true;
  }

  private meld(seat: number, melds: string[][]): void {
    if (!this.hatGezogen) throw new Error('Ziehe zuerst eine Karte.');
    const hand = this.hands[seat]!;
    const neu: RommeMeldung[] = [];
    for (const ids of melds) {
      const cards: CardInstance[] = [];
      for (const id of ids) {
        const idx = hand.findIndex((c) => cardId(c) === id);
        if (idx < 0) throw new Error(`Karte nicht auf der Hand: ${id}`);
        cards.push(hand[idx]!);
      }
      const kind = isValidMeld(cards, this.profile);
      if (!kind) throw new Error('Das ist keine gültige Meldung.');
      neu.push({ kind, cards });
    }
    if (neu.length === 0) throw new Error('Keine Meldung angegeben.');
    // Erstmeldung: Mindestwert
    if (this.meldungen[seat]!.length === 0 && !erstmeldungOk(neu, this.profile)) {
      throw new Error(`Die erste Meldung muss ${this.profile.erstWert} Punkte erreichen.`);
    }
    for (const m of neu) {
      for (const c of m.cards) {
        const idx = hand.findIndex((h) => cardId(h) === cardId(c));
        if (idx >= 0) hand.splice(idx, 1);
      }
      this.meldungen[seat]!.push(m);
    }
    this.log.push(`${this.name(seat)} legt ${neu.length} Meldung(en) (${meldValue(neu[0]!.cards, this.profile)} Punkte).`);
    if (hand.length === 0) this.finishRound(seat, true);
  }

  private layoff(seat: number, cardIdStr: string, meldIndex: number): void {
    if (!this.hatGezogen) throw new Error('Ziehe zuerst eine Karte.');
    const all = this.meldungen.flat();
    const meld = all[meldIndex];
    if (!meld) throw new Error('Meldung nicht gefunden.');
    const hand = this.hands[seat]!;
    const idx = hand.findIndex((c) => cardId(c) === cardIdStr);
    if (idx < 0) throw new Error(`Karte nicht auf der Hand: ${cardIdStr}`);
    const card = hand[idx]!;
    if (!canLayoff(card, meld, this.profile)) throw new Error('Die Karte passt nicht an diese Meldung.');
    meld.cards.push(card);
    hand.splice(idx, 1);
    this.log.push(`${this.name(seat)} legt an eine Meldung an.`);
    if (hand.length === 0) this.finishRound(seat, true);
  }

  private discard(seat: number, cardIdStr: string): void {
    if (!this.hatGezogen) throw new Error('Ziehe zuerst eine Karte.');
    const hand = this.hands[seat]!;
    const idx = hand.findIndex((c) => cardId(c) === cardIdStr);
    if (idx < 0) throw new Error(`Karte nicht auf der Hand: ${cardIdStr}`);
    this.discardPile.push(hand[idx]!);
    hand.splice(idx, 1);
    this.hatGezogen = false;
    this.log.push(`${this.name(seat)} legt ab.`);
    this.activePlayer = (seat + 1) % this.n;
  }

  private drawCard(): CardInstance {
    if (this.drawPile.length === 0) {
      const top = this.discardPile.pop()!;
      this.drawPile = shuffle(this.discardPile, this.rng);
      this.discardPile = [top];
      this.log.push('Ablage wird gemischt (ohne oberste Karte).');
      if (this.drawPile.length === 0) throw new Error('Keine Karten mehr zum Ziehen.');
    }
    return this.drawPile.pop()!;
  }

  private finishRound(gewinner: number, rumme: boolean): void {
    const restPunkte = this.hands.map((h) => h.reduce((s, c) => s + cardValue(c, this.profile.jokerWert), 0));
    const summeFremd = restPunkte.reduce((s, v, i) => (i === gewinner ? s : s + v), 0);
    const scores = restPunkte.map((v, i) => (i === gewinner ? summeFremd : -v));
    this.result = {
      scores,
      details: [
        `${rumme ? 'Rummé' : 'Auslager'}: ${this.name(gewinner)} (+${summeFremd})`,
        ...this.hands.map((h, i) => (i === gewinner ? null : `${this.name(i)}: ${restPunkte[i]} Restpunkte`)).filter(Boolean) as string[],
      ],
      breakdown: this.hands.map((_, i) => ({
        label: i === gewinner ? 'Gewinner' : `Restkarten (Platz ${i + 1})`,
        value: scores[i]!,
        kind: 'base' as const,
      })),
      restPunkte,
      gewinner,
      rumme,
    };
    this.phase = 'beendet';
    this.activePlayer = null;
    this.log.push(...this.result.details);
  }

  // ─── Sicht für Clients ───────────────────────────────────────────────────

  publicState(forSeat: number | null): RommePublicState {
    return {
      gameId: this.setup.gameId,
      players: this.setup.players,
      dealer: this.dealer,
      profile: this.profile,
      phase: this.phase,
      activePlayer: this.activePlayer,
      hatGezogen: this.hatGezogen,
      handSizes: this.hands.map((h) => h.length),
      myHand: forSeat !== null ? [...this.hands[forSeat]!] : [],
      meldungen: this.meldungen.map((list) => list.map((m) => ({ ...m, cards: [...m.cards] }))),
      discardTop: this.discardPile.length > 0 ? this.discardTop : null,
      drawCount: this.drawPile.length,
      brauchtErstmeldung: forSeat !== null && this.meldungen[forSeat]?.length === 0,
      roundGameNo: this.setup.roundGameNo,
      gamesLeftInRound: this.setup.gamesLeftInRound,
      totalScores: [...this.setup.totalScores],
      result: this.result,
      log: this.log.slice(-30),
    };
  }

  /** Meldungskandidaten der eigenen Hand (für die KI/UI). */
  kandidaten(): RommeMeldung[] {
    return findMelds(this.hands[this.activePlayer ?? 0] ?? [], this.profile);
  }
}

export type { RommeAction, RommeMeldung, RommeProfile, RommeResult, PlayerInfo };
