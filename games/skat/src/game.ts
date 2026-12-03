/**
 * Skat-Spielzustand (Kern-Skatordnung): Geben, Reizen, Skataufnahme/Hand,
 * Ansage, 10 Stiche, Abrechnung. 3 Sitze; Geber = Hinterhand, Vorhand führt aus.
 */
import { shuffle, type CardInstance, type PlayerInfo } from '@spiel/shared';
import { cardEyes, fullDeck } from './cards';
import {
  buildSkatOrder, isLegalPlay, legalInTrick, leadingCard, trickWinner,
  type PlayedCard, type SkatOrder,
} from './order';
import { applyReiz, reizAmZug, sitzRollen, startReiz, type ReizAktion } from './bidding';
import { computeRamschResult, computeSkatResult, type TrickInfo } from './result';
import type {
  ReizState, SkatAnnouncement, SkatPublicState, SkatResult,
} from './types';

export interface SkatSetup {
  gameId: string;
  players: PlayerInfo[];
  dealer: number;
  roundGameNo: number;
  gamesLeftInRound: number;
  totalScores: number[];
  rng?: () => number;
}

export class SkatGame {
  readonly setup: SkatSetup;
  readonly dealer: number;
  readonly rng: () => number;
  hands: CardInstance[][] = [[], [], []];
  skat: CardInstance[] = [];
  order: SkatOrder | null = null;
  phase: 'reizen' | 'skataufnahme' | 'ansagen' | 'spielen' | 'beendet' | 'pausiert' = 'reizen';
  reiz: ReizState;
  reizwert = 0;
  declarer: number | null = null;
  /** Skat aufgenommen (muss noch 2 Karten drücken)? */
  skatGenommen = false;
  /** Die 12 Karten des Alleinspielers (Hand + Skat) – zählen für die Spitzen. */
  declarerKarten: CardInstance[] = [];
  announcement: SkatAnnouncement | null = null;
  kontra = false;
  re = false;
  currentTrick: PlayedCard[] = [];
  tricks: PlayedCard[][] = [];
  trickResolved = false;
  lastTrick: PlayedCard[] | null = null;
  activePlayer: number | null = null;
  result: SkatResult | null = null;
  log: string[] = [];

  constructor(setup: SkatSetup) {
    this.setup = setup;
    this.dealer = setup.dealer;
    this.rng = setup.rng ?? Math.random;
    const deck = shuffle(fullDeck(), this.rng);
    this.hands = [deck.slice(0, 10), deck.slice(10, 20), deck.slice(20, 30)];
    this.skat = deck.slice(30, 32);
    this.reiz = startReiz(setup.dealer);
    this.phase = 'reizen';
    this.activePlayer = reizAmZug(this.reiz);
    const { vorhand, mittelhand, hinterhand } = sitzRollen(setup.dealer);
    this.log.push(
      `Spiel ${setup.roundGameNo}: Geber ${this.name(hinterhand)} (Hinterhand), `
      + `Vorhand ${this.name(vorhand)}, Mittelhand ${this.name(mittelhand)}.`,
    );
  }

  private name(seat: number): string {
    return this.setup.players[seat]?.name ?? `Platz ${seat + 1}`;
  }

  /** Wer ist am Zug (inkl. Reizen/Skat/Ansage). */
  get turnSeat(): number | null {
    if (this.phase === 'reizen') {
      return this.reiz.vorhandUebernehmen ? sitzRollen(this.dealer).vorhand : reizAmZug(this.reiz);
    }
    if (this.phase === 'skataufnahme' || this.phase === 'ansagen') return this.declarer;
    if (this.phase === 'spielen') return this.activePlayer;
    return null;
  }

  // ─── Reizen ────────────────────────────────────────────────────────────────

  reizen(seat: number, action: 'bieten' | 'halten' | 'passe', wert?: number): void {
    if (this.phase !== 'reizen') throw new Error('Das Reizen ist bereits beendet.');
    if (this.reiz.vorhandUebernehmen) throw new Error('Vorhand muss sich jetzt entscheiden.');
    const a: ReizAktion = action === 'bieten' ? { type: 'bieten', wert: wert! } : { type: action };
    const { state, ergebnis } = applyReiz(this.reiz, this.dealer, seat, a);
    this.reiz = state;
    if (action === 'bieten') this.log.push(`${this.name(seat)} bietet ${wert}.`);
    else if (action === 'halten') this.log.push(`${this.name(seat)} hält ${state.wert}.`);
    else this.log.push(`${this.name(seat)} passt.`);

    if (ergebnis.vorhandUebernehmen) {
      this.reiz.vorhandUebernehmen = true;
      this.activePlayer = sitzRollen(this.dealer).vorhand;
      this.log.push('Beide passten ohne Gebot – Vorhand darf übernehmen.');
      return;
    }
    if (ergebnis.eingepasst) {
      this.startRamsch();
      return;
    }
    if (ergebnis.fertig) {
      this.declarer = ergebnis.alleinspieler;
      this.reizwert = ergebnis.wert;
      this.phase = 'skataufnahme';
      this.activePlayer = this.declarer;
      this.log.push(`${this.name(this.declarer)} wird Alleinspieler (Reizwert ${this.reizwert}).`);
      return;
    }
    this.activePlayer = reizAmZug(this.reiz);
  }

  /** ISkO 3.3.6: beide anderen passten vor jedem Gebot – Vorhand übernimmt. */
  uebernehmen(seat: number): void {
    if (this.phase !== 'reizen' || !this.reiz.vorhandUebernehmen) throw new Error('Übernehmen ist hier nicht möglich.');
    if (seat !== sitzRollen(this.dealer).vorhand) throw new Error('Nur Vorhand darf übernehmen.');
    this.declarer = seat;
    this.reizwert = 0;
    this.phase = 'skataufnahme';
    this.activePlayer = seat;
    this.log.push(`${this.name(seat)} übernimmt ohne Gebot.`);
  }

  /** Alle passen: Ramsch (Vereinsregel) statt Eingepasst-Neuteilung. */
  einpassen(seat: number): void {
    if (this.phase !== 'reizen' || !this.reiz.vorhandUebernehmen) throw new Error('Einpassen ist hier nicht möglich.');
    if (seat !== sitzRollen(this.dealer).vorhand) throw new Error('Nur Vorhand darf einpassen.');
    this.startRamsch();
  }

  private startRamsch(): void {
    this.declarer = null;
    this.reizwert = 0;
    this.order = buildSkatOrder('ramschen', null);
    this.announcement = { kind: 'ramschen', hand: true, ouvert: false, schneiderAngek: false, schwarzAngek: false };
    this.phase = 'spielen';
    this.activePlayer = sitzRollen(this.dealer).vorhand;
    this.log.push('Ramsch: Buben sind Trümpfe, jede/r spielt für sich.');
  }

  // ─── Skataufnahme / Hand ───────────────────────────────────────────────────

  skatAufnehmen(seat: number): void {
    if (this.phase !== 'skataufnahme' || seat !== this.declarer) throw new Error('Skat aufnehmen ist jetzt nicht möglich.');
    if (this.skatGenommen) throw new Error('Der Skat wurde bereits aufgenommen.');
    this.hands[seat] = [...this.hands[seat]!, ...this.skat];
    this.skatGenommen = true;
    this.log.push(`${this.name(seat)} nimmt den Skat auf.`);
  }

  /** Zwei Karten in den Skat drücken (nach der Aufnahme). */
  druecken(seat: number, karten: string[]): void {
    if (this.phase !== 'skataufnahme' || seat !== this.declarer || !this.skatGenommen) {
      throw new Error('Drücken ist jetzt nicht möglich.');
    }
    if (karten.length !== 2) throw new Error('Es müssen genau zwei Karten gedrückt werden.');
    const hand = this.hands[seat]!;
    const gedrueckt: CardInstance[] = [];
    for (const id of karten) {
      const idx = hand.findIndex((c) => `${c.suit}-${c.rank}-${c.copy}` === id);
      if (idx < 0) throw new Error(`Karte nicht auf der Hand: ${id}`);
      gedrueckt.push(hand[idx]!);
      hand.splice(idx, 1);
    }
    this.skat = gedrueckt;
    this.phase = 'ansagen';
    this.activePlayer = seat;
    this.log.push(`${this.name(seat)} drückt zwei Karten.`);
  }

  /** Handspiel: Skat bleibt unberührt liegen. */
  handSpielen(seat: number): void {
    if (this.phase !== 'skataufnahme' || seat !== this.declarer) throw new Error('Handspiel ist jetzt nicht möglich.');
    if (this.skatGenommen) throw new Error('Der Skat wurde bereits aufgenommen.');
    this.phase = 'ansagen';
    this.activePlayer = seat;
    this.log.push(`${this.name(seat)} sagt ein Handspiel an.`);
  }

  // ─── Ansage ────────────────────────────────────────────────────────────────

  ansagen(seat: number, ann: SkatAnnouncement): void {
    if (this.phase !== 'ansagen' || seat !== this.declarer) throw new Error('Ansage ist jetzt nicht möglich.');
    const hand = this.skatGenommen ? ann.hand : true; // ohne Skat-Aufnahme ist es immer Hand
    if ((ann.schneiderAngek || ann.schwarzAngek || ann.ouvert) && !hand) {
      throw new Error('Schneider/Schwarz angesagt und Ouvert sind nur beim Handspiel möglich.');
    }
    if (ann.kind === 'farbe' && !ann.suit) throw new Error('Farbspiel ohne Trumpffarbe.');
    const normalized: SkatAnnouncement = {
      kind: ann.kind,
      suit: ann.kind === 'farbe' ? ann.suit : undefined,
      hand,
      ouvert: ann.ouvert,
      schneiderAngek: ann.schneiderAngek || ann.ouvert,
      schwarzAngek: ann.schwarzAngek || ann.ouvert,
    };
    this.announcement = normalized;
    this.order = buildSkatOrder(
      normalized.kind === 'farbe' ? 'farbe' : normalized.kind,
      normalized.suit ?? null,
    );
    this.declarerKarten = [...this.hands[seat]!, ...this.skat];
    this.phase = 'spielen';
    this.activePlayer = sitzRollen(this.dealer).vorhand;
    const beschreibung = [
      normalized.kind === 'farbe' ? `Farbspiel ${normalized.suit}` : normalized.kind,
      normalized.hand ? 'Hand' : null,
      normalized.ouvert ? 'Ouvert' : null,
      normalized.schneiderAngek && !normalized.ouvert ? 'Schneider angesagt' : null,
      normalized.schwarzAngek && !normalized.ouvert ? 'Schwarz angesagt' : null,
    ].filter(Boolean).join(', ');
    this.log.push(`${this.name(seat)} sagt ${beschreibung}.`);
  }

  kontraAnsage(seat: number): void {
    if (this.phase !== 'spielen' || this.tricks.length > 0) throw new Error('Kontra ist nur vor dem ersten Stich möglich.');
    if (seat === this.declarer) throw new Error('Der Alleinspieler kann nicht Kontra sagen.');
    if (this.kontra) throw new Error('Kontra wurde bereits gesagt.');
    this.kontra = true;
    this.log.push(`${this.name(seat)} sagt Kontra!`);
  }

  reAnsage(seat: number): void {
    if (this.phase !== 'spielen' || this.tricks.length > 0) throw new Error('Re ist nur vor dem ersten Stich möglich.');
    if (seat !== this.declarer) throw new Error('Nur der Alleinspieler kann Re sagen.');
    if (!this.kontra || this.re) throw new Error('Re ist jetzt nicht möglich.');
    this.re = true;
    this.log.push(`${this.name(seat)} sagt Re!`);
  }

  // ─── Spiel ─────────────────────────────────────────────────────────────────

  playableCards(seat: number): string[] {
    if (!this.order || this.phase !== 'spielen' || seat !== this.activePlayer) return [];
    const trick = this.trickResolved ? [] : this.currentTrick;
    return legalInTrick(this.order, trick, this.hands[seat]!)
      .map((c) => `${c.suit}-${c.rank}-${c.copy}`);
  }

  playCard(seat: number, cardId: string): void {
    if (this.phase !== 'spielen') throw new Error('Es wird gerade nicht gespielt.');
    if (seat !== this.activePlayer) throw new Error('Du bist nicht am Zug.');
    const hand = this.hands[seat]!;
    const idx = hand.findIndex((c) => `${c.suit}-${c.rank}-${c.copy}` === cardId);
    if (idx < 0) throw new Error(`Karte nicht auf der Hand: ${cardId}`);
    // Gelöster Stich zählt nicht mehr: Führung ist frei
    if (this.trickResolved) {
      this.currentTrick = [];
      this.trickResolved = false;
    }
    const card = hand[idx]!;
    if (!isLegalPlay(this.order!, this.currentTrick, hand, card)) throw new Error('Zug ist nicht regelkonform.');
    hand.splice(idx, 1);
    this.currentTrick.push({ playerIdx: seat, card });

    if (this.currentTrick.length < 3) {
      this.activePlayer = (seat + 1) % 3;
      return;
    }
    // Stich vollständig
    const winner = trickWinner(this.order!, this.currentTrick);
    this.tricks.push(this.currentTrick);
    this.lastTrick = this.currentTrick;
    this.trickResolved = true;
    this.activePlayer = winner;
    if (this.tricks.length === 10) {
      this.finishGame();
    }
  }

  private finishGame(): void {
    const tricksInfo: TrickInfo[] = this.tricks.map((t) => ({
      winner: trickWinner(this.order!, t),
      eyes: t.reduce((sum, pc) => sum + cardEyes(pc.card), 0),
      cards: t.map((pc) => ({ playerIdx: pc.playerIdx, card: pc.card })),
    }));
    const skatEyes = this.skat.reduce((sum, c) => sum + cardEyes(c), 0);
    if (this.declarer === null) {
      // Ramsch: der Skat geht an den Gewinner des letzten Stichs (Vereinsregel)
      const last = tricksInfo[tricksInfo.length - 1]!;
      last.eyes += skatEyes;
      this.result = computeRamschResult(tricksInfo);
    } else {
      this.result = computeSkatResult({
        announcement: this.announcement!,
        declarer: this.declarer,
        declarerCards: this.declarerKarten,
        skatEyes,
        tricks: tricksInfo,
        reizwert: this.reizwert,
        kontra: this.kontra,
        re: this.re,
      });
    }
    this.phase = 'beendet';
    this.activePlayer = null;
    this.log.push(...this.result.details);
  }

  // ─── Sicht für Clients ─────────────────────────────────────────────────────

  publicState(forSeat: number | null): SkatPublicState {
    return {
      gameId: this.setup.gameId,
      players: this.setup.players,
      dealer: this.dealer,
      phase: this.phase,
      activePlayer: this.activePlayer,
      declarer: this.declarer,
      reiz: this.phase === 'reizen' ? this.reiz : null,
      announcement: this.announcement,
      // Skat erst nach der Aufnahme für den Alleinspieler sichtbar (Entscheidung
      // Hand/Aufnahme erfolgt blind), nach der Wertung für alle.
      skat: this.phase === 'beendet' || (forSeat !== null && forSeat === this.declarer && this.skatGenommen)
        ? [...this.skat]
        : null,
      handSizes: this.hands.map((h) => h.length),
      myHand: forSeat !== null ? [...this.hands[forSeat]!] : [],
      playable: forSeat !== null ? this.playableCards(forSeat) : [],
      currentTrick: [...this.currentTrick],
      lastTrick: this.lastTrick ? [...this.lastTrick] : null,
      trickResolved: this.trickResolved,
      trickWinner: this.currentTrick.length === 3 ? trickWinner(this.order!, this.currentTrick) : null,
      tricks: this.tricks.map((t) => [...t]),
      tricksTaken: [0, 1, 2].map((i) => this.tricks.filter((t) => this.order && trickWinner(this.order, t) === i).length),
      eyes: [0, 1, 2].map((i) => this.tricks
        .filter((t) => this.order && trickWinner(this.order, t) === i)
        .reduce((sum, t) => sum + t.reduce((s, pc) => s + cardEyes(pc.card), 0), 0)),
      kontra: this.kontra,
      re: this.re,
      result: this.result,
      roundGameNo: this.setup.roundGameNo,
      gamesLeftInRound: this.setup.gamesLeftInRound,
      totalScores: [...this.setup.totalScores],
      log: this.log.slice(-30),
    };
  }
}
