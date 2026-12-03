/**
 * Mau-Mau-Spielzustand (Ablegespiel, 2–4 Spieler, 32 Karten).
 *
 * Ablauf: 5 Startkarten, ablegen nach Farbe/Wert (Bube wild), sonst ziehen.
 * Effekte: 7 = zwei ziehen (stapelbar), 8 = aussetzen, Bube = Farbe wünschen,
 * optional 9 = Richtungswechsel und Ass = noch einmal.
 * „Mau" (1 Karte) und „Mau Mau" (letzte Karte) sind optional Pflicht.
 * Wertung: Restkarten als Minuspunkte, Gewinner +Summe (nullsummen-konform).
 */
import { shuffle, type CardInstance, type PlayerInfo, type Suit } from '@spiel/shared';
import { cardId, cardValue, fullDeck } from './cards';
import { computeMauMauResult, type TricklessResult } from './result';
import {
  normalizeMauMauProfile, type MauMauAction, type MauMauPhase, type MauMauProfile,
  type MauMauPublicState, type MauMauResult, type MauMauSetup,
} from './types';

export class MauMauGame {
  readonly setup: MauMauSetup;
  readonly dealer: number;
  readonly rng: () => number;
  profile: MauMauProfile;
  hands: CardInstance[][] = [];
  drawPile: CardInstance[] = [];
  discardPile: CardInstance[] = [];
  phase: MauMauPhase = 'spielen';
  activePlayer: number | null = null;
  direction: 1 | -1 = 1;
  pendingDraw = 0;
  pendingSkip = 0;
  wish: Suit | null = null;
  /** Nach dem Ziehen: nur diese Karte darf gespielt werden. */
  nachZiehen: CardInstance | null = null;
  /** Zuletzt eine Karte abgelegt (für die Anzeigepause zwischen den Zügen). */
  zuletztGeworfen = false;
  result: MauMauResult | null = null;
  log: string[] = [];

  constructor(setup: MauMauSetup) {
    this.setup = setup;
    this.dealer = setup.dealer;
    this.rng = setup.rng ?? Math.random;
    this.profile = normalizeMauMauProfile(setup.gameConfig);
    const n = setup.players.length;
    const deck = shuffle(fullDeck(), this.rng);
    this.hands = Array.from({ length: n }, () => []);
    for (let k = 0; k < this.profile.startKarten; k++) {
      for (let s = 0; s < n; s++) this.hands[s]!.push(deck.pop()!);
    }
    // Erste Ablagekarte: keine Effektkarte (sonst gilt sie wirkungslos)
    let start = deck.pop()!;
    while (start.rank === 'bube' || start.rank === 'sieben' || start.rank === 'acht') {
      deck.unshift(start);
      start = deck.pop()!;
    }
    this.discardPile = [start];
    this.drawPile = deck;
    this.activePlayer = (this.dealer + 1) % n;
    this.log.push(`Spiel ${setup.roundGameNo}: ${n} Spieler, ${this.profile.startKarten} Startkarten.`);
    this.log.push(`${this.name(this.activePlayer)} beginnt (Ablage ${start.rank}).`);
  }

  /** Kopie für Simulationen (Rollouts der KI). */
  clone(): MauMauGame {
    const g = Object.create(MauMauGame.prototype) as MauMauGame;
    (g as unknown as Record<string, unknown>).setup = this.setup;
    (g as unknown as Record<string, unknown>).dealer = this.dealer;
    (g as unknown as Record<string, unknown>).rng = Math.random;
    g.profile = { ...this.profile };
    g.hands = this.hands.map((h) => [...h]);
    g.drawPile = [...this.drawPile];
    g.discardPile = [...this.discardPile];
    g.phase = this.phase;
    g.activePlayer = this.activePlayer;
    g.direction = this.direction;
    g.pendingDraw = this.pendingDraw;
    g.pendingSkip = this.pendingSkip;
    g.wish = this.wish;
    g.nachZiehen = this.nachZiehen;
    g.result = this.result;
    g.log = [];
    return g;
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

  // ─── Regelfragen ─────────────────────────────────────────────────────────

  /** Darf diese Karte jetzt abgelegt werden? */
  isLegal(card: CardInstance): boolean {
    if (this.nachZiehen) return cardId(card) === cardId(this.nachZiehen);
    if (this.pendingDraw > 0) return card.rank === 'sieben'; // nur Siebener stapeln
    const top = this.discardTop;
    if (this.wish) {
      if (card.suit === this.wish && card.rank !== 'bube') return true;
      return card.rank === 'bube' && this.profile.bubeAufBube;
    }
    if (card.rank === 'bube') return !(top.rank === 'bube' && !this.profile.bubeAufBube);
    return card.suit === top.suit || card.rank === top.rank;
  }

  playable(seat: number): CardInstance[] {
    if (this.phase !== 'spielen' || seat !== this.activePlayer) return [];
    return this.hands[seat]!.filter((c) => this.isLegal(c));
  }

  // ─── Aktionen ────────────────────────────────────────────────────────────

  apply(seat: number, action: MauMauAction): void {
    if (this.phase !== 'spielen') throw new Error('Die Runde ist beendet.');
    if (seat !== this.activePlayer) throw new Error('Du bist nicht am Zug.');
    switch (action.type) {
      case 'play': return this.play(seat, action);
      case 'draw': return this.draw(seat);
      case 'pass': return this.pass(seat);
      default: throw new Error(`Unbekannte Aktion: ${String((action as { type?: string }).type)}`);
    }
  }

  private play(seat: number, action: Extract<MauMauAction, { type: 'play' }>): void {
    const hand = this.hands[seat]!;
    const idx = hand.findIndex((c) => cardId(c) === action.cardId);
    if (idx < 0) throw new Error(`Karte nicht auf der Hand: ${action.cardId}`);
    const card = hand[idx]!;
    if (!this.isLegal(card)) throw new Error('Diese Karte passt nicht.');
    if (card.rank === 'bube' && (!action.wish || !['karo', 'herz', 'pik', 'kreuz'].includes(action.wish))) {
      throw new Error('Beim Buben muss eine Farbe gewünscht werden.');
    }
    // Mau-Pflicht: Ansage beim Vorletzten/Letzten
    if (this.profile.mauPflicht) {
      if (hand.length === 2 && !action.mau) throw new Error('„Mau" vergessen – rufe „Mau", bevor du die vorletzte Karte legst.');
      if (hand.length === 1 && !action.mauMau) throw new Error('„Mau Mau" vergessen – rufe es vor der letzten Karte.');
    }

    hand.splice(idx, 1);
    this.discardPile.push(card);
    this.nachZiehen = null;
    this.zuletztGeworfen = true;

    // Wunsch zurücksetzen, sobald er erfüllt wird (nicht-Bube in Wunschfarbe)
    if (this.wish && card.rank !== 'bube' && card.suit === this.wish) this.wish = null;
    if (this.wish && card.rank === 'bube') this.wish = null; // wird gleich neu gesetzt

    // Effekte
    let nochmal = false;
    switch (card.rank) {
      case 'sieben':
        this.pendingDraw += 2;
        this.log.push(`${this.name(seat)} legt ${card.rank} – ${this.pendingDraw} Strafkarten offen.`);
        break;
      case 'acht':
        this.pendingSkip += 1;
        this.log.push(`${this.name(seat)} legt ${card.rank} – nächste(r) setzt aus.`);
        break;
      case 'neun':
        if (this.profile.neunRichtung) {
          if (this.n === 2) {
            this.pendingSkip += 1;
            this.log.push(`${this.name(seat)} legt neun – Gegner setzt aus.`);
          } else {
            this.direction = this.direction === 1 ? -1 : 1;
            this.log.push(`${this.name(seat)} legt neun – Richtung wechselt.`);
          }
        }
        break;
      case 'ass':
        if (this.profile.assNochmal) {
          nochmal = true;
          this.log.push(`${this.name(seat)} legt ass – darf noch einmal.`);
        }
        break;
      case 'bube':
        this.wish = action.wish!;
        this.log.push(`${this.name(seat)} wünscht ${action.wish}.`);
        break;
      default:
        break;
    }
    if (this.profile.mauPflicht) {
      if (hand.length === 1) this.log.push(`${this.name(seat)}: „Mau!"`);
      if (hand.length === 0) this.log.push(`${this.name(seat)}: „Mau Mau!"`);
    }

    if (hand.length === 0) {
      this.finishRound(seat);
      return;
    }
    if (nochmal) return; // bleibt am Zug
    this.advance(seat);
  }

  private draw(seat: number): void {
    if (this.nachZiehen) throw new Error('Nach dem Ziehen ist entweder die Karte zu legen oder zu passen.');
    const hand = this.hands[seat]!;
    if (this.pendingDraw > 0) {
      const n = this.pendingDraw;
      this.pendingDraw = 0;
      for (let i = 0; i < n; i++) hand.push(this.drawCard());
      this.zuletztGeworfen = false;
      this.log.push(`${this.name(seat)} zieht ${n} Strafkarten.`);
      this.advance(seat);
      return;
    }
    const card = this.drawCard();
    hand.push(card);
    this.zuletztGeworfen = false;
    this.log.push(`${this.name(seat)} zieht eine Karte.`);
    if (this.isLegal(card)) {
      this.nachZiehen = card; // darf sofort gelegt werden oder passen
    } else {
      this.advance(seat);
    }
  }

  private pass(seat: number): void {
    if (!this.nachZiehen) throw new Error('Passen ist nur nach dem Ziehen möglich.');
    this.nachZiehen = null;
    this.zuletztGeworfen = false;
    this.log.push(`${this.name(seat)} passt.`);
    this.advance(seat);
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

  /** Nächster Sitz inkl. offener Aussetzer. */
  private advance(from: number): void {
    let seat = from;
    let steps = 1 + this.pendingSkip;
    this.pendingSkip = 0;
    while (steps-- > 0) seat = (seat + this.direction + this.n) % this.n;
    this.activePlayer = seat;
  }

  private finishRound(gewinner: number): void {
    const r: TricklessResult = computeMauMauResult(this.hands, gewinner);
    this.result = { ...r };
    this.phase = 'beendet';
    this.activePlayer = null;
    this.log.push(...r.details);
  }

  // ─── Sicht für Clients ───────────────────────────────────────────────────

  publicState(forSeat: number | null): MauMauPublicState {
    return {
      gameId: this.setup.gameId,
      players: this.setup.players,
      dealer: this.dealer,
      profile: this.profile,
      phase: this.phase,
      activePlayer: this.activePlayer,
      direction: this.direction,
      pendingDraw: this.pendingDraw,
      pendingSkip: this.pendingSkip,
      wish: this.wish,
      nachZiehen: this.nachZiehen,
      handSizes: this.hands.map((h) => h.length),
      myHand: forSeat !== null ? [...this.hands[forSeat]!] : [],
      playable: forSeat !== null ? this.playable(forSeat).map(cardId) : [],
      discardTop: this.discardPile.length > 0 ? this.discardTop : null,
      letzteWuerfe: this.discardPile.slice(-4).reverse(),
      zuletztGeworfen: this.zuletztGeworfen,
      drawCount: this.drawPile.length,
      mauAn: forSeat !== null && this.hands[forSeat]!.length === 2 && this.activePlayer === forSeat,
      roundGameNo: this.setup.roundGameNo,
      gamesLeftInRound: this.setup.gamesLeftInRound,
      totalScores: [...this.setup.totalScores],
      result: this.result,
      log: this.log.slice(-30),
    };
  }
}

export type { MauMauAction, MauMauProfile, MauMauResult, PlayerInfo };
