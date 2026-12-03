/**
 * Schafkopf-Spielzustand (4 Spieler, bayerisches Blatt, 120 Augen).
 *
 * Ablauf: Geben (8 Karten je Spieler) -> vereinfachte Spielverhandlung
 * (Ansagen mit steigendem Rang) -> 8 Stiche -> Wertung nach Turniertarif.
 * Rufspiel: der Alleinspieler ruft eine Sau (nicht gehalten, Farbe mit Beikarte),
 * deren Halter sein verdeckter Partner ist (Rufsau muss zugegeben werden).
 * Sie (4 Ober + 4 Unter) gewinnt ohne Ausspiel; alle passen -> Ramsch.
 */
import { shuffle, type CardInstance, type PlayerInfo, type Suit } from '@spiel/shared';
import { cardEyes, fullDeck } from './cards';
import {
  buildSchafkopfOrder, isLegalPlay, legalInTrick, trickWinner,
  type PlayedCard, type SchafkopfOrder,
} from './order';
import {
  computeSchafkopfRamsch, computeSchafkopfResult, computeSchafkopfSie,
  type TrickInfo,
} from './scoring';
import {
  KIND_RANK, normalizeSchafkopfProfile,
  type SchafkopfAction, type SchafkopfAngebot, type SchafkopfGameKind,
  type SchafkopfPhase, type SchafkopfProfile, type SchafkopfPublicState,
  type SchafkopfResult, type SchafkopfSetup,
} from './types';

export class SchafkopfGame {
  readonly setup: SchafkopfSetup;
  readonly dealer: number;
  readonly rng: () => number;
  profile: SchafkopfProfile;
  hands: CardInstance[][] = [[], [], [], []];
  order: SchafkopfOrder | null = null;
  phase: SchafkopfPhase = 'ansagen';
  activePlayer: number | null = null;
  /** Spielverhandlung: Ansagen je Sitz in Reihenfolge. */
  ansagen: Array<{ seat: number; angebot: SchafkopfAngebot | null }> = [];
  declarer: number | null = null;
  partner = -1;
  gerufen: Suit | null = null;
  angebot: SchafkopfAngebot | null = null;
  kontra = false;
  re = false;
  currentTrick: PlayedCard[] = [];
  tricks: PlayedCard[][] = [];
  trickResolved = false;
  lastTrick: PlayedCard[] | null = null;
  result: SchafkopfResult | null = null;
  log: string[] = [];

  constructor(setup: SchafkopfSetup) {
    this.setup = setup;
    this.dealer = setup.dealer;
    this.rng = setup.rng ?? Math.random;
    this.profile = normalizeSchafkopfProfile(setup.gameConfig);
    const deck = shuffle(fullDeck(), this.rng);
    this.hands = [deck.slice(0, 8), deck.slice(8, 16), deck.slice(16, 24), deck.slice(24, 32)];
    // Sie?
    for (let s = 0; s < 4; s++) {
      if (this.hasSie(this.hands[s]!)) {
        this.result = computeSchafkopfSie(s);
        this.phase = 'beendet';
        this.declarer = s;
        this.log.push(`Spiel ${setup.roundGameNo}: Sie bei Platz ${s + 1}!`);
        return;
      }
    }
    this.phase = 'ansagen';
    this.activePlayer = (this.dealer + 1) % 4;
    this.log.push(`Spiel ${setup.roundGameNo}: Geber Platz ${this.dealer + 1}.`);
  }

  private name(seat: number): string {
    return this.setup.players[seat]?.name ?? `Platz ${seat + 1}`;
  }

  private hasSie(hand: CardInstance[]): boolean {
    const need = [
      ['kreuz', 'dame'], ['pik', 'dame'], ['herz', 'dame'], ['karo', 'dame'],
      ['kreuz', 'bube'], ['pik', 'bube'], ['herz', 'bube'], ['karo', 'bube'],
    ];
    return need.every(([s, r]) => hand.some((c) => c.suit === s && c.rank === r));
  }

  // ─── Spielverhandlung ────────────────────────────────────────────────────

  /** Bestes Spiel dieser Hand (oder null = weiter). */
  bestesSpiel(hand: CardInstance[]): SchafkopfAngebot | null {
    const counts = (s: Suit) => hand.filter((c) => c.suit === s && c.rank !== 'dame' && c.rank !== 'bube').length;
    const hatSau = (s: Suit) => hand.some((c) => c.suit === s && c.rank === 'ass');
    const trumps = (kind: SchafkopfGameKind, suit: Suit | null) => {
      const o = buildSchafkopfOrder(kind, suit);
      return hand.filter((c) => o.isTrump(c));
    };

    // Farbsolo: Ober/Unter stark + lange Farbe
    for (const suit of ['karo', 'herz', 'pik', 'kreuz'] as Suit[]) {
      const t = trumps('farbsolo', suit);
      const top = t.filter((c) => (buildSchafkopfOrder('farbsolo', suit).trumpKey(c) ?? 99) <= 3).length;
      if (t.length >= 6 && top >= 2) return { kind: 'farbsolo', suit, tout: t.length >= 8 && top >= 3 };
    }
    // Wenz/Farbwenz: viele Unter
    const unter = hand.filter((c) => c.rank === 'bube');
    if (unter.length >= 3) {
      const unterTop = unter.filter((c) => c.suit === 'kreuz' || c.suit === 'pik').length;
      if (this.profile.farbwenz && unter.length >= 3) {
        for (const suit of ['karo', 'herz', 'pik', 'kreuz'] as Suit[]) {
          if (counts(suit) >= 3) return { kind: 'farbwenz', suit, tout: false };
        }
      }
      if (unter.length >= 3 && unterTop >= 1) return { kind: 'wenz', suit: undefined, tout: unter.length >= 4 };
    }
    // Rufspiel: Herz als Trumpf, eine rufbare Sau
    const herzTrumps = trumps('rufspiel', null);
    const rufbar = (['karo', 'pik', 'kreuz'] as Suit[]).filter((s) => !hatSau(s) && counts(s) > 0);
    if (herzTrumps.length >= 5 && rufbar.length > 0) {
      return { kind: 'rufspiel', suit: rufbar[0]!, tout: false };
    }
    return null;
  }

  /** Wendet eine Ansage an (Spielverhandlung). */
  ansage(seat: number, angebot: SchafkopfAngebot | null): void {
    if (this.phase !== 'ansagen') throw new Error('Die Spielverhandlung ist beendet.');
    if (seat !== this.activePlayer) throw new Error('Du bist nicht am Zug.');
    if (angebot) {
      const min = this.ansagen.filter((a) => a.angebot).length;
      const rank = KIND_RANK[angebot.kind] + (angebot.tout ? 1 : 0);
      const bisher = Math.max(0, ...this.ansagen.map((a) => (a.angebot ? KIND_RANK[a.angebot.kind] + (a.angebot.tout ? 1 : 0) : 0)));
      if (rank < bisher || (rank === bisher && bisher > 0)) {
        throw new Error('Das Spiel ist nicht höher als die bisherige Ansage.');
      }
      if (angebot.kind === 'rufspiel' && angebot.suit) {
        if (angebot.suit === 'herz') throw new Error('Herz-Sau ist Trumpf und kann nicht gerufen werden.');
        if (this.hands[seat]!.some((c) => c.suit === angebot.suit && c.rank === 'ass')) {
          throw new Error('Die gerufene Sau darf man nicht selbst halten.');
        }
        if (!this.hands[seat]!.some((c) => c.suit === angebot.suit && c.rank !== 'dame' && c.rank !== 'bube')) {
          throw new Error('Für die gerufene Sau braucht man eine Beikarte.');
        }
      }
      void min;
      this.ansagen.push({ seat, angebot });
      this.log.push(`${this.name(seat)}: ${angebot.kind}${angebot.suit ? ` (${angebot.suit})` : ''}${angebot.tout ? ' Tout' : ''}.`);
    } else {
      this.ansagen.push({ seat, angebot: null });
      this.log.push(`${this.name(seat)}: weiter.`);
    }
    // Nächster Sitz; alle waren dran -> entscheiden
    const next = (seat + 1) % 4;
    if (this.ansagen.length >= 4) {
      this.resolveBidding();
      return;
    }
    this.activePlayer = next;
  }

  private resolveBidding(): void {
    const beste = this.ansagen
      .filter((a) => a.angebot)
      .sort((a, b) => {
        const ra = KIND_RANK[a.angebot!.kind] + (a.angebot!.tout ? 1 : 0);
        const rb = KIND_RANK[b.angebot!.kind] + (b.angebot!.tout ? 1 : 0);
        return rb - ra;
      })[0];
    if (!beste) {
      if (this.profile.ramsch) {
        this.startRamsch();
      } else {
        // Neu geben: vereinfacht als Ramsch ohne Punkte -> Partie als unentschieden
        this.startRamsch();
      }
      return;
    }
    this.declarer = beste.seat;
    this.angebot = beste.angebot!;
    this.order = buildSchafkopfOrder(this.angebot!.kind, this.angebot!.suit ?? null);
    if (this.angebot!.kind === 'rufspiel') {
      this.gerufen = this.angebot!.suit!;
      for (let s = 0; s < 4; s++) {
        if (this.hands[s]!.some((c) => c.suit === this.gerufen && c.rank === 'ass')) {
          this.partner = s;
          break;
        }
      }
      this.log.push(`${this.name(this.declarer)} spielt Rufspiel (${this.gerufen}-Sau), Partner unbekannt.`);
    } else {
      this.log.push(`${this.name(this.declarer)} spielt ${this.angebot!.kind}${this.angebot!.tout ? ' Tout' : ''}.`);
    }
    this.phase = 'spielen';
    this.activePlayer = (this.dealer + 1) % 4;
    this.log.push(`${this.name(this.activePlayer)} führt aus.`);
  }

  private startRamsch(): void {
    this.declarer = null;
    this.angebot = { kind: 'rufspiel', tout: false };
    this.order = buildSchafkopfOrder('wenz', null); // Ramsch: Buben als Trumpf (vereinfacht)
    this.phase = 'spielen';
    this.activePlayer = (this.dealer + 1) % 4;
    this.log.push('Alle passen – Ramsch (Buben sind Trumpf).');
  }

  // ─── Spiel ───────────────────────────────────────────────────────────────

  playableCards(seat: number): string[] {
    if (!this.order || this.phase !== 'spielen' || seat !== this.activePlayer) return [];
    const trick = this.trickResolved ? [] : this.currentTrick;
    return legalInTrick(this.order, trick, this.hands[seat]!, this.gerufen)
      .map((c) => `${c.suit}-${c.rank}-${c.copy}`);
  }

  applyAction(seat: number, action: SchafkopfAction): void {
    switch (action.type) {
      case 'ansage': return this.ansage(seat, action.angebot);
      case 'playCard': return this.playCard(seat, action.cardId);
      case 'kontra': return this.kontraAnsage(seat);
      case 're': return this.reAnsage(seat);
      default: throw new Error(`Unbekannte Aktion: ${String((action as { type?: string }).type)}`);
    }
  }

  kontraAnsage(seat: number): void {
    if (this.phase !== 'spielen' || this.tricks.length > 0) throw new Error('Kontra ist nur vor dem ersten Stich möglich.');
    if (seat === this.declarer || (this.partner >= 0 && seat === this.partner)) throw new Error('Die Spielerpartei kann nicht Kontra sagen.');
    if (this.kontra) throw new Error('Kontra wurde bereits gesagt.');
    this.kontra = true;
    this.log.push(`${this.name(seat)} sagt Kontra!`);
  }

  reAnsage(seat: number): void {
    if (this.phase !== 'spielen' || this.tricks.length > 0) throw new Error('Re ist nur vor dem ersten Stich möglich.');
    if (seat !== this.declarer && seat !== this.partner) throw new Error('Nur die Spielerpartei kann Re sagen.');
    if (!this.kontra || this.re) throw new Error('Re ist jetzt nicht möglich.');
    this.re = true;
    this.log.push(`${this.name(seat)} sagt Re!`);
  }

  playCard(seat: number, cardId: string): void {
    if (this.phase !== 'spielen') throw new Error('Es wird gerade nicht gespielt.');
    if (seat !== this.activePlayer) throw new Error('Du bist nicht am Zug.');
    const hand = this.hands[seat]!;
    const idx = hand.findIndex((c) => `${c.suit}-${c.rank}-${c.copy}` === cardId);
    if (idx < 0) throw new Error(`Karte nicht auf der Hand: ${cardId}`);
    if (this.trickResolved) {
      this.currentTrick = [];
      this.trickResolved = false;
    }
    const card = hand[idx]!;
    if (!isLegalPlay(this.order!, this.currentTrick, hand, card, this.gerufen, seat)) {
      throw new Error('Zug ist nicht regelkonform.');
    }
    hand.splice(idx, 1);
    this.currentTrick.push({ playerIdx: seat, card });

    if (this.currentTrick.length < 4) {
      this.activePlayer = (seat + 1) % 4;
      return;
    }
    const winner = trickWinner(this.order!, this.currentTrick);
    this.tricks.push(this.currentTrick);
    this.lastTrick = this.currentTrick;
    this.trickResolved = true;
    this.activePlayer = winner;
    if (this.tricks.length === 8) this.finishGame();
  }

  private finishGame(): void {
    const tricksInfo: TrickInfo[] = this.tricks.map((t) => ({
      winner: trickWinner(this.order!, t),
      eyes: t.reduce((sum, pc) => sum + cardEyes(pc.card), 0),
      cards: t.map((pc) => ({ ...pc })),
    }));
    if (this.declarer === null) {
      this.result = computeSchafkopfRamsch(tricksInfo);
    } else {
      this.result = computeSchafkopfResult({
        order: this.order!,
        angebot: this.angebot!,
        declarer: this.declarer,
        partner: this.partner,
        declarerCards: [...this.hands[this.declarer]!, ...this.tricks.flat().filter((pc) => pc.playerIdx === this.declarer).map((pc) => pc.card), ...this.tricks.flat().filter((pc) => pc.playerIdx === this.partner).map((pc) => pc.card)],
        tricks: tricksInfo,
        kontra: this.kontra,
        re: this.re,
      });
    }
    this.phase = 'beendet';
    this.activePlayer = null;
    this.log.push(...this.result.details);
  }

  // ─── Sicht für Clients ───────────────────────────────────────────────────

  publicState(forSeat: number | null): SchafkopfPublicState {
    return {
      gameId: this.setup.gameId,
      players: this.setup.players,
      dealer: this.dealer,
      profile: this.profile,
      phase: this.phase,
      activePlayer: this.activePlayer,
      bietReihenfolge: [0, 1, 2, 3].map((i) => (this.dealer + 1 + i) % 4),
      ansagen: [...this.ansagen],
      declarer: this.declarer,
      partner: this.phase === 'beendet' || this.partnerRevealed() ? this.partner : null,
      angebot: this.angebot,
      gerufen: this.gerufen,
      handSizes: this.hands.map((h) => h.length),
      myHand: forSeat !== null ? [...this.hands[forSeat]!] : [],
      playable: forSeat !== null ? this.playableCards(forSeat) : [],
      currentTrick: [...this.currentTrick],
      lastTrick: this.lastTrick ? [...this.lastTrick] : null,
      trickResolved: this.trickResolved,
      trickWinner: this.currentTrick.length === 4 ? trickWinner(this.order!, this.currentTrick) : null,
      tricks: this.tricks.map((t) => [...t]),
      tricksTaken: [0, 1, 2, 3].map((i) => this.tricks.filter((t) => this.order && trickWinner(this.order, t) === i).length),
      eyes: [0, 1, 2, 3].map((i) => this.tricks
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

  private partnerRevealed(): boolean {
    if (this.partner < 0 || !this.gerufen) return this.partner >= 0 && this.phase === 'beendet';
    return this.tricks.some((t) => t.some((pc) => pc.playerIdx === this.partner && pc.card.suit === this.gerufen && pc.card.rank === 'ass'));
  }
}

export type { SchafkopfAction, SchafkopfAngebot, SchafkopfProfile, SchafkopfResult, PlayerInfo };
