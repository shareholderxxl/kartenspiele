import type { CardInstance, PlayerInfo, Suit } from '@spiel/shared';
import { cardId, parseCardId, shuffle } from '@spiel/shared';
import {
  ABSAGE_LEVEL_EYES, CLAIM_LEVEL_OF,
  type AbsageLevel, type Ansage, type GameKind, type GamePhase,
  type Party, type PublicGameState, type RulesProfile, type SoloKind,
  type VorbehaltKind as VorbehaltKindChoice,
} from './types';
import { fullDeck } from './cards';
import { buildCardOrder, isLegalPlay, trickWinner, type CardOrder, type PlayedCard } from './order';
import { computeResult, computeSottrumResult, type Claims, type GameCoreState } from './scoring';

export interface GameSetup {
  gameId: string;
  profile: RulesProfile;
  players: PlayerInfo[];
  dealer: number;
  pflichtsoloDone: boolean[];
  roundGameNo: number;
  gamesLeftInRound: number;
  totalScores?: number[];
  vorgefuehrt?: boolean;
  vorgefuehrtSeat?: number;
  rng?: () => number;
}

export interface TaufenChoice {
  type: 'solo' | 'hochzeit';
  solo?: SoloKind;
  suit?: Suit;
}

interface Announcement {
  playerIdx: number;
  level: Ansage | AbsageLevel;
}

interface PartyClaims {
  wordSaid: boolean;
  absagen: Set<AbsageLevel>;
  responseWindow: number | null;
}

function newPartyClaims(): PartyClaims {
  return { wordSaid: false, absagen: new Set(), responseWindow: null };
}

export class DokoGame {
  readonly setup: GameSetup;
  phase: GamePhase = 'vorbehaltsabfrage';
  order: CardOrder = buildCardOrder('normal');
  gameKind: GameKind | null = null;
  soloSuit: Suit | null = null;
  soloist: number | null = null;
  hochzeiter: number | null = null;
  stilleHochzeit = false;
  weddingClarified = false;
  weddingAnnounced = false;
  weddingBecameSolo = false;
  weddingPartner: number | null = null;
  weddingClarifyTrickIdx: number | null = null;
  vorgefuehrt: boolean;

  hands: CardInstance[][] = [];
  tricks: PlayedCard[][] = [];
  currentTrick: PlayedCard[] = [];
  trickResolved = false;
  trickLeader: number;
  activePlayer: number;

  declarations: { playerIdx: number; intent: VorbehaltKindChoice }[] = [];
  answered: Set<number> = new Set();
  questioning: 'pflichtsolo' | 'lustsolo' | null = null;
  questionQueue: number[] = [];
  taufPending: number | null = null;

  announcements: Announcement[] = [];
  /** Ausgesprochene Tucks (Sottrum): Spieler-Indizes, +1 je Tuck für die Siegerpartei. */
  tucks: number[] = [];
  claims: { re: PartyClaims; kontra: PartyClaims } = { re: newPartyClaims(), kontra: newPartyClaims() };

  result: ReturnType<typeof computeResult> | null = null;
  soloVorbehaltKind: 'pflichtsolo' | 'lustsolo' = 'lustsolo';
  log: string[] = [];

  constructor(setup: GameSetup) {
    this.setup = setup;
    this.vorgefuehrt = setup.vorgefuehrt ?? false;
    const sottrum = setup.profile.variant === 'sottrum';
    const deck = shuffle(fullDeck(setup.profile.variant), setup.rng ?? Math.random);
    const je = sottrum ? 10 : 12;
    this.hands = [0, 1, 2, 3].map((i) => deck.slice(i * je, i * je + je));
    this.trickLeader = (setup.dealer + 1) % 4;
    this.activePlayer = this.trickLeader;
    if (setup.vorgefuehrt && setup.vorgefuehrtSeat !== undefined) {
      this.phase = 'taufen';
      this.taufPending = setup.vorgefuehrtSeat;
      this.soloVorbehaltKind = 'pflichtsolo';
      this.log.push(`Vorgeführtes Pflichtsolo: ${setup.players[setup.vorgefuehrtSeat]!.name} muss ein Solo spielen (TSR 4.2.3).`);
    } else {
      this.log.push(`Karten gegeben von ${setup.players[setup.dealer]!.name}. Vorbehaltsabfrage beginnt.`);
    }
  }

  // ---------- Vorbehaltsabfrage ----------

  expectedVorbehaltPlayer(): number | null {
    if (this.phase !== 'vorbehaltsabfrage') return null;
    for (let i = 0; i < 4; i++) {
      const p = (this.setup.dealer + 1 + i) % 4;
      if (!this.answered.has(p)) return p;
    }
    return null;
  }

  declareVorbehalt(playerIdx: number, choice: 'gesund' | VorbehaltKindChoice): void {
    if (playerIdx !== this.expectedVorbehaltPlayer()) {
      throw new Error('Du bist gerade nicht mit der Vorbehaltsabfrage dran.');
    }
    // Erst validieren, dann den Zug verbrauchen (abgelehnte Meldung kostet nicht den Zug)
    if (choice !== 'gesund') this.validateVorbehaltIntent(playerIdx, choice);
    this.answered.add(playerIdx);
    if (choice === 'gesund') {
      this.log.push(`${this.setup.players[playerIdx]!.name} sagt gesund.`);
    } else {
      this.declarations.push({ playerIdx, intent: choice });
      this.log.push(`${this.setup.players[playerIdx]!.name} meldet Vorbehalt an.`);
    }
    if (this.expectedVorbehaltPlayer() === null) this.resolveVorbehalte();
  }

  private validateVorbehaltIntent(playerIdx: number, kind: VorbehaltKindChoice): void {
    const prof = this.setup.profile;
    if (kind === 'pflichtsolo' && (this.vorgefuehrt || !prof.pflichtsolo || this.setup.pflichtsoloDone[playerIdx])) {
      throw new Error('Du hast bereits ein Pflichtsolo gespielt bzw. wirst vorgeführt.');
    }
    if (kind === 'lustsolo' && (!prof.allowLustsolo || (prof.pflichtsolo && !this.setup.pflichtsoloDone[playerIdx]))) {
      throw new Error('Lustsolo erst nach eigenem Pflichtsolo (TSR 4.3.1).');
    }
    if (kind === 'hochzeit' && this.countKreuzDamen(playerIdx) !== 2) {
      throw new Error('Hochzeit nur mit beiden Kreuz Damen (TSR 4.4).');
    }
  }

  private countKreuzDamen(playerIdx: number): number {
    return this.hands[playerIdx]!.filter((c) => c.suit === 'kreuz' && c.rank === 'dame').length;
  }

  private resolveVorbehalte(): void {
    const decls = this.declarations;
    if (decls.length === 0) {
      this.startGame('normal', null, null);
      return;
    }
    if (decls.length === 1) {
      this.phase = 'taufen';
      this.taufPending = decls[0]!.playerIdx;
      this.log.push(`${this.setup.players[this.taufPending]!.name} muss seinen Vorbehalt tauften.`);
      return;
    }
    this.phase = 'taufen';
    this.questioning = 'pflichtsolo';
    this.questionQueue = decls
      .filter((d) => d.intent === 'pflichtsolo' && !this.vorgefuehrt && this.setup.profile.pflichtsolo && !this.setup.pflichtsoloDone[d.playerIdx])
      .map((d) => d.playerIdx);
    this.log.push('Mehrere Vorbehalte: Reihenfolge laut TSR 4.1.5 – zuerst Pflichtsolo, dann Lustsolo.');
    this.advanceQuestioning();
  }

  currentQuestionPlayer(): number | null {
    return this.questionQueue[0] ?? null;
  }

  answerQuestion(playerIdx: number, accept: boolean, solo?: SoloKind, suit?: Suit): void {
    if (this.questioning === null || this.currentQuestionPlayer() !== playerIdx) {
      throw new Error('Keine Vorbehalt-Frage an dich.');
    }
    this.questionQueue.shift();
    if (accept) {
      if (this.questioning === 'pflichtsolo') {
        this.finishSoloDetermination(playerIdx, 'pflichtsolo', solo, suit);
      } else {
        this.finishSoloDetermination(playerIdx, 'lustsolo', solo, suit);
      }
      return;
    }
    this.advanceQuestioning();
  }

  private advanceQuestioning(): void {
    while (this.questionQueue.length === 0) {
      if (this.questioning === 'pflichtsolo') {
        this.questioning = 'lustsolo';
        this.questionQueue = this.declarations
          .filter((d) => d.intent === 'lustsolo' && this.setup.profile.allowLustsolo && (!this.setup.profile.pflichtsolo || this.setup.pflichtsoloDone[d.playerIdx]))
          .map((d) => d.playerIdx);
        if (this.questionQueue.length > 0) return;
        this.questioning = null;
      }
      // Niemand will ein Solo: Hochzeiter (falls vorhanden) tauften Hochzeit – sonst Normalspiel.
      const wedding = this.declarations.find((d) => d.intent === 'hochzeit');
      if (wedding) {
        this.taufPending = wedding.playerIdx;
        this.questioning = null;
        return;
      }
      this.questioning = null;
      this.startGame('normal', null, null);
      return;
    }
  }

  taufPlayer(): number | null {
    if (this.phase !== 'taufen') return null;
    return this.taufPending ?? this.currentQuestionPlayer();
  }

  taufen(playerIdx: number, choice: TaufenChoice): void {
    if (this.taufPlayer() !== playerIdx) throw new Error('Du musst jetzt nicht tauften.');
    if (choice.type === 'hochzeit') {
      if (this.countKreuzDamen(playerIdx) !== 2) throw new Error('Hochzeit nur mit beiden Kreuz Damen.');
      this.startGame('normal', null, playerIdx, 'angemeldet');
      return;
    }
    const solo = choice.solo;
    if (!solo || !this.setup.profile.soloKinds.includes(solo)) throw new Error('Diese Soloart ist nicht erlaubt.');
    const suit = solo === 'farbsolo' ? (choice.suit ?? 'karo') : null;
    const intent = this.vorgefuehrt
      ? 'pflichtsolo'
      : (this.questioning ?? this.declarations.find((d) => d.playerIdx === playerIdx)?.intent ?? 'lustsolo');
    this.finishSoloDetermination(playerIdx, intent === 'hochzeit' ? 'lustsolo' : intent, solo, suit);
  }

  taufOptions(): { solos: { kind: SoloKind; suits: Suit[] | null }[]; hochzeit: boolean } {
    const p = this.taufPlayer();
    if (p === null) return { solos: [], hochzeit: false };
    const suits: Suit[] = ['kreuz', 'pik', 'herz', 'karo'];
    return {
      solos: this.setup.profile.soloKinds.map((k) => ({ kind: k, suits: k === 'farbsolo' ? suits : null })),
      hochzeit: this.countKreuzDamen(p) === 2,
    };
  }

  private finishSoloDetermination(playerIdx: number, kind: 'pflichtsolo' | 'lustsolo', solo?: SoloKind, suit: Suit | null = null): void {
    if (!solo) throw new Error('Soloart muss angegeben werden.');
    const isPflicht = kind === 'pflichtsolo' || this.vorgefuehrt;
    this.soloVorbehaltKind = isPflicht ? 'pflichtsolo' : 'lustsolo';
    this.startGame(solo, suit, null, undefined, playerIdx, kind, isPflicht);
  }

  private startGame(
    kind: GameKind,
    soloSuit: Suit | null,
    hochzeiter: number | null = null,
    weddingMode?: 'angemeldet' | 'stille',
    soloist: number | null = null,
    soloVorbehalt: 'pflichtsolo' | 'lustsolo' = 'lustsolo',
    soloIsPflicht = false,
  ): void {
    this.phase = 'spielen';
    this.gameKind = kind;
    this.soloSuit = soloSuit;
    this.order = buildCardOrder(kind, soloSuit, this.setup.profile.variant);
    this.soloist = soloist;
    this.hochzeiter = hochzeiter;
    if (kind === 'normal' && hochzeiter !== null) {
      // Announced wedding: clarification pending. Stille Hochzeit is a consequence of 'gesund' with both ♣D.
      if (weddingMode === 'stille') {
        this.stilleHochzeit = true;
        this.log.push('Stille Hochzeit (wird erst beim Legen der zweiten Kreuz Dame entschieden).');
      } else if (weddingMode === 'angemeldet') {
        this.weddingAnnounced = true;
        this.log.push(`${this.setup.players[hochzeiter]!.name} tauft Hochzeit – Klärungsstich innerhalb der ersten drei Stiche.`);
      }
    }
    if (kind === 'normal' && hochzeiter === null) {
      const silent = [0, 1, 2, 3].find((i) => this.countKreuzDamen(i) === 2);
      if (silent !== undefined) {
        this.stilleHochzeit = true;
        this.hochzeiter = silent;
      }
    }
    if (kind !== 'normal') {
      this.soloist = soloist!;
      this.trickLeader = soloVorbehalt === 'pflichtsolo' && soloIsPflicht ? this.soloist : (this.setup.dealer + 1) % 4;
      this.log.push(`Solo (${kind}${soloSuit ? ` in ${soloSuit}` : ''}) von ${this.setup.players[soloist!]!.name} – ${soloVorbehalt === 'pflichtsolo' ? 'Pflichtsolo' : 'Lustsolo'}.`);
    } else {
      this.trickLeader = (this.setup.dealer + 1) % 4;
    }
    this.activePlayer = this.trickLeader;
    this.log.push(`${this.setup.players[this.trickLeader]!.name} hat Aufspiel.`);
  }

  // ---------- Parteien ----------

  isSolo(): boolean {
    return (this.gameKind !== null && this.gameKind !== 'normal') || this.weddingBecameSolo || this.stilleHochzeit;
  }

  /** Interne (wahre) Parteizugehörigkeit. */
  partyOf(playerIdx: number): Party {
    if (this.gameKind !== 'normal') {
      return playerIdx === this.soloist ? 're' : 'kontra';
    }
    if (this.stilleHochzeit && !this.weddingClarified) {
      // Wahrheit: Hochzeiter allein ist Re – aber das ist öffentlich noch nicht klar.
      return playerIdx === this.hochzeiter ? 're' : 'kontra';
    }
    const hasKreuzDame = (i: number) => {
      const played = this.tricks.flat().filter((pc) => pc.playerIdx === i);
      const inHand = this.hands[i]!;
      return [...played.map((pc) => pc.card), ...inHand].filter((c) => c.suit === 'kreuz' && c.rank === 'dame').length > 0;
    };
    if (this.hochzeiter !== null && this.weddingClarified && !this.weddingBecameSolo) {
      return playerIdx === this.hochzeiter || playerIdx === this.weddingPartner ? 're' : 'kontra';
    }
    if (this.hochzeiter !== null) {
      return playerIdx === this.hochzeiter ? 're' : 'kontra';
    }
    return hasKreuzDame(playerIdx) ? 're' : 'kontra';
  }

  /** Öffentlich erkennbare Parteizugehörigkeit (TSR 5.5). */
  /** Oeffentlich erkennbare Parteizugehoerigkeit: Solo, gelegte Kreuz Damen UND
   *  regelkonforme Ansagen (TSR 5.5.1: Solo, gelegte Dame, An-/Absagen klären die Partei). */
  publicPartyOf(playerIdx: number): Party | null {
    if (this.gameKind !== 'normal' && !this.stilleHochzeit) {
      return playerIdx === this.soloist ? 're' : 'kontra';
    }
    // Ansagen offenbaren die Partei (TSR 5.5.1.4) – auch vor dem Legen der Dame.
    const announced = this.announcements.find(
      (a) => a.playerIdx === playerIdx && (a.level === 're' || a.level === 'kontra'),
    );
    if (announced) return announced.level === 're' ? 're' : 'kontra';
    if (this.stilleHochzeit) {
      if (!this.weddingClarified) return null;
      return this.partyOf(playerIdx);
    }
    if (this.hochzeiter !== null) {
      if (!this.weddingClarified) return null;
      return this.partyOf(playerIdx);
    }
    const playedKreuzDame = this.tricks.flat().some((pc) => pc.playerIdx === playerIdx && pc.card.suit === 'kreuz' && pc.card.rank === 'dame');
    if (!playedKreuzDame) return null;
    return 're';
  }

  allPartiesPublic(): boolean {
    if (this.gameKind !== 'normal' && !this.stilleHochzeit) return true;
    return [0, 1, 2, 3].every((i) => this.publicPartyOf(i) !== null);
  }

  partyEyes(party: Party): number {
    return this.tricks
      .filter((t) => this.partyOf(trickWinner(this.order, t)) === party)
      .reduce((sum, t) => sum + t.reduce((s, pc) => s + eyesOf(pc.card), 0), 0);
  }

  // ---------- Ansagen / Absagen ----------

  private weddingWindowOffset(): number {
    if (this.hochzeiter === null || !this.weddingClarified) return 0;
    return this.weddingClarifyTrickIdx ?? 0;
  }

  private baseWindow(): number {
    return 11 - this.weddingWindowOffset();
  }

  allowedAnnouncements(playerIdx: number): Array<Ansage | AbsageLevel> {
    if (this.phase !== 'spielen' || this.result !== null) return [];
    if (this.setup.profile.variant === 'sottrum') {
      // Sottrum: Fenster bis zur fünften Karte; Tuck für alle, Kontra/Re gestuft
      const gespielt = this.tricks.length * 4 + this.currentTrick.length;
      if (gespielt >= 5) return [];
      const out: Array<Ansage | AbsageLevel> = [];
      const party = this.partyOf(playerIdx);
      if (!this.tucks.includes(playerIdx)) out.push('tuck');
      if (this.tucks.length > 0 && !this.claims.kontra.wordSaid && party === 'kontra') out.push('kontra');
      if (this.claims.kontra.wordSaid && !this.claims.re.wordSaid && party === 're') out.push('re');
      return out;
    }
    if (this.gameKind === 'normal' && this.hochzeiter !== null && !this.weddingClarified) return [];
    const party = this.partyOf(playerIdx);
    const mine = party === 're' ? this.claims.re : this.claims.kontra;
    const other = party === 're' ? this.claims.kontra : this.claims.re;
    const handSize = this.hands[playerIdx]!.length;
    const out: Array<Ansage | AbsageLevel> = [];

    const myWord: Ansage = party === 're' ? 're' : 'kontra';
    if (!mine.wordSaid && (handSize >= this.baseWindow() || (mine.responseWindow !== null && handSize >= mine.responseWindow))) {
      if (this.isWordClaimValid(playerIdx, party)) out.push(myWord);
    }
    if (mine.wordSaid) {
      for (const level of ['keine90', 'keine60', 'keine30', 'schwarz'] as AbsageLevel[]) {
        if (mine.absagen.has(level)) continue;
        const win = ABSAGE_LEVEL_EYES[level];
        if (handSize < win - 9 + 2) {
          // Windows: keine90>=10, keine60>=9, keine30>=8, schwarz>=7
        }
        const required = { keine90: 10, keine60: 9, keine30: 8, schwarz: 7 }[level] - this.weddingWindowOffset();
        if (handSize >= required) {
          const oppEyes = this.partyEyes(party === 're' ? 'kontra' : 're');
          const oppTricks = party === 're'
            ? this.tricks.filter((t) => this.partyOf(trickWinner(this.order, t)) === 'kontra').length
            : this.tricks.filter((t) => this.partyOf(trickWinner(this.order, t)) === 're').length;
          if (level === 'schwarz' ? oppTricks === 0 : oppEyes < CLAIM_LEVEL_OF[level]) {
            out.push(level);
          }
        }
      }
    }
    void other;
    return out;
  }

  private isWordClaimValid(playerIdx: number, party: Party): boolean {
    if (this.gameKind !== 'normal') return party === (playerIdx === this.soloist ? 're' : 'kontra');
    if (this.hochzeiter !== null && !this.stilleHochzeit && !this.weddingClarified) return false;
    const holdsKreuzDame = [...this.hands[playerIdx]!, ...this.tricks.flat().filter((pc) => pc.playerIdx === playerIdx).map((pc) => pc.card)]
      .some((c) => c.suit === 'kreuz' && c.rank === 'dame');
    return party === 're' ? holdsKreuzDame : !holdsKreuzDame;
  }

  announce(playerIdx: number, level: Ansage | AbsageLevel): void {
    if (!this.allowedAnnouncements(playerIdx).includes(level)) {
      throw new Error('Diese An- bzw. Absage ist jetzt nicht zulässig (TSR 6).');
    }

    // Sottrum: Tuck (jeder), Kontra (nur nach Tuck), Re (nur auf Kontra)
    if (this.setup.profile.variant === 'sottrum') {
      if (level === 'tuck') {
        this.tucks.push(playerIdx);
        this.log.push(`${this.setup.players[playerIdx]!.name} sagt "Tuck".`);
      } else if (level === 'kontra') {
        if (this.tucks.length === 0) throw new Error('Kontra nur, wenn zuvor „Tuck" gesagt wurde.');
        this.claims.kontra.wordSaid = true;
        this.log.push(`${this.setup.players[playerIdx]!.name} sagt "Kontra".`);
      } else {
        if (!this.claims.kontra.wordSaid) throw new Error('Re nur als Reaktion auf Kontra.');
        this.claims.re.wordSaid = true;
        this.log.push(`${this.setup.players[playerIdx]!.name} sagt "Re".`);
      }
      this.announcements.push({ playerIdx, level });
      return;
    }

    // DDoV: Wortansagen (Re/Kontra) mit Erwiderungsfenster, danach Absagen
    const party = this.partyOf(playerIdx);
    const mine = party === 're' ? this.claims.re : this.claims.kontra;
    const other = party === 're' ? this.claims.kontra : this.claims.re;
    const handSize = this.hands[playerIdx]!.length;
    if (level === 're' || level === 'kontra') {
      mine.wordSaid = true;
      if (!other.wordSaid) {
        other.responseWindow = Math.max(other.responseWindow ?? 0, handSize - 1);
      }
      this.log.push(`${this.setup.players[playerIdx]!.name} sagt "${level === 're' ? 'Re' : 'Kontra'}".`);
    } else {
      mine.absagen.add(level as AbsageLevel);
      if (!other.wordSaid) {
        const required = { keine90: 10, keine60: 9, keine30: 8, schwarz: 7 }[level as AbsageLevel];
        other.responseWindow = Math.max(other.responseWindow ?? 0, required - 1 - this.weddingWindowOffset());
      }
      this.log.push(`${this.setup.players[playerIdx]!.name} sagt "${labelOfAbsage(level as AbsageLevel)}".`);
    }
    this.announcements.push({ playerIdx, level });
  }

  // ---------- Karten spielen ----------

  playableCards(playerIdx: number): string[] {
    if (this.phase !== 'spielen' || this.activePlayer !== playerIdx || this.result !== null) return [];
    const trick = this.trickResolved ? [] : this.currentTrick;
    return this.hands[playerIdx]!.filter((c) => isLegalPlay(this.order, trick, this.hands[playerIdx]!, c)).map(cardId);
  }

  playCard(playerIdx: number, cardIdStr: string): void {
    if (this.phase !== 'spielen') throw new Error('Es wird gerade nicht gespielt.');
    if (this.activePlayer !== playerIdx) throw new Error('Du bist nicht dran.');
    if (this.result !== null) throw new Error('Das Spiel ist beendet.');
    if (this.trickResolved) {
      this.currentTrick = [];
      this.trickResolved = false;
    }
    const card = parseCardId(cardIdStr);
    const hand = this.hands[playerIdx]!;
    if (!isLegalPlay(this.order, this.currentTrick, hand, card)) {
      throw new Error('Karte ist nicht regelgerecht spielbar (Bedienen, TSR 5.2).');
    }
    const idx = hand.findIndex((c) => c.suit === card.suit && c.rank === card.rank && c.copy === card.copy);
    hand.splice(idx, 1);
    this.currentTrick.push({ playerIdx, card });

    if (this.currentTrick.length === 4) {
      const winner = trickWinner(this.order, this.currentTrick);
      const trick = [...this.currentTrick];
      this.tricks.push(trick);
      this.trickResolved = true;
      const eyes = trick.reduce((s, pc) => s + eyesOf(pc.card), 0);
      this.log.push(`Stich ${this.tricks.length} an ${this.setup.players[winner]!.name} (${eyes} Augen).`);
      if (this.stilleHochzeit && !this.weddingClarified) {
        const hochzeiterDamenPlayed = this.tricks.flat().filter((pc) => pc.playerIdx === this.hochzeiter && pc.card.suit === 'kreuz' && pc.card.rank === 'dame').length;
        if (hochzeiterDamenPlayed >= 2) {
          this.weddingClarified = true;
          this.weddingClarifyTrickIdx = this.tricks.length - 1;
          this.log.push('Stille Hochzeit aufgeklärt: Der Hochzeiter spielt allein gegen drei Spieler.');
        }
      }
      if (this.setup.profile.variant === 'sottrum' && this.gameKind === 'normal' && this.hochzeiter !== null && !this.stilleHochzeit && !this.weddingClarified) {
        // Sottrum: nur Fehlstiche klären (Stich mit aufgespielter Fehlfarbe)
        const ledIsFehl = this.order.suite(this.currentTrick[0]!.card) !== 'trump';
        if (ledIsFehl) {
          this.weddingClarified = true;
          this.weddingClarifyTrickIdx = this.tricks.length - 1;
          if (winner === this.hochzeiter) {
            this.weddingBecameSolo = true;
            this.log.push('Fehlstich-Klärung: Der Hochzeiter gewinnt den ersten Fehlstich – er spielt allein.');
          } else {
            this.weddingPartner = winner;
            this.log.push(`Fehlstich-Klärung: ${this.setup.players[winner]!.name} ist Partner des Hochzeiters.`);
          }
        }
      }
      if (this.setup.profile.variant !== 'sottrum' && this.gameKind === 'normal' && this.hochzeiter !== null && !this.stilleHochzeit && !this.weddingClarified && this.tricks.length <= 3) {
        if (winner !== this.hochzeiter) {
          this.weddingClarified = true;
          this.weddingClarifyTrickIdx = this.tricks.length - 1;
          this.weddingPartner = winner;
          this.log.push(`Klärungsstich: ${this.setup.players[winner]!.name} ist Re-Partner des Hochzeiters.`);
        } else if (this.tricks.length === 3) {
          this.weddingClarified = true;
          this.weddingBecameSolo = true;
          this.weddingClarifyTrickIdx = this.tricks.length - 1;
          this.log.push('Der Hochzeiter macht die ersten drei Stiche – das Spiel wird als Farbsolo in Karo fortgesetzt.');
        }
      }
      const sticheGesamt = this.setup.profile.variant === 'sottrum' ? 10 : 12;
      if (this.tricks.length === sticheGesamt) {
        this.finish();
        return;
      }
      this.trickLeader = winner;
      this.activePlayer = winner;
    } else {
      this.activePlayer = (playerIdx + 1) % 4;
    }
  }

  private finish(): void {
    // Sottrum: blieb die Hochzeit ungeklärt (kein Fehlstich), spielt der
    // Hochzeiter allein – analog Solo.
    if (this.setup.profile.variant === 'sottrum' && this.gameKind === 'normal' && this.hochzeiter !== null && !this.stilleHochzeit && !this.weddingClarified) {
      this.weddingClarified = true;
      this.weddingBecameSolo = true;
      this.log.push('Kein Fehlstich im Spiel – der Hochzeiter hat allein gespielt.');
    }
    const reEyes = this.partyEyes('re');
    const kontraEyes = this.partyEyes('kontra');
    const core: GameCoreState = {
      kind: this.isSolo() ? 'soloLike' : 'normal',
      soloist: this.soloist ?? this.hochzeiter,
      reEyes,
      kontraEyes,
      tricks: this.tricks.map((t) => {
        const w = trickWinner(this.order, t);
        return {
          winner: w,
          eyes: t.reduce((s, pc) => s + eyesOf(pc.card), 0),
          winningCard: (() => {
            const pc = t.find((x) => x.playerIdx === w)!;
            return { suit: pc.card.suit, rank: pc.card.rank };
          })(),
          cards: t.map((pc) => ({ playerIdx: pc.playerIdx, suit: pc.card.suit, rank: pc.card.rank })),
        };
      }),
      claims: {
        re: {
          wordSaid: this.claims.re.wordSaid,
          absagen: [...this.claims.re.absagen],
        },
        kontra: {
          wordSaid: this.claims.kontra.wordSaid,
          absagen: [...this.claims.kontra.absagen],
        },
      },
      partyOf: (i: number) => this.partyOf(i),
    };
    this.result = this.setup.profile.variant === 'sottrum'
      ? computeSottrumResult(core, this.setup.players.map((p) => p.name), {
          tucks: this.tucks.length,
          kontra: this.claims.kontra.wordSaid,
          re: this.claims.re.wordSaid,
        })
      : computeResult(core, this.setup.players.map((p) => p.name));
    this.phase = 'beendet';
    this.log.push(this.result.details.join(' | '));
  }

  // ---------- Öffentlicher Zustand ----------

  publicState(forPlayer: number | null): PublicGameState {
    const players = this.setup.players;
    const handSizes = this.hands.map((h) => h.length);
    const currentTrick = this.currentTrick.map((pc) => ({ playerIdx: pc.playerIdx, card: pc.card }));
    const prevIdx = this.trickResolved ? this.tricks.length - 2 : this.tricks.length - 1;
    const lastTrick = prevIdx >= 0 ? this.tricks[prevIdx]!.map((pc) => ({ playerIdx: pc.playerIdx, card: pc.card })) : null;
    const partiesPublic = this.allPartiesPublic();
    const revealEyes = partiesPublic || this.phase === 'beendet';
    const myHand = forPlayer !== null ? [...this.hands[forPlayer]!] : [];
    return {
      gameId: this.setup.gameId,
      profile: this.setup.profile,
      players,
      dealer: this.setup.dealer,
      activePlayer: this.phase === 'spielen' ? this.activePlayer : null,
      phase: this.phase,
      vorbehaltAsked: this.expectedVorbehaltPlayer(),
      taufAsked: this.taufPlayer(),
      trickResolved: this.trickResolved,
      lastTrickWinner: prevIdx >= 0 ? trickWinner(this.order, this.tricks[prevIdx]!) : null,
      announcementsByPlayer: this.announcements.map((a) => ({ playerIdx: a.playerIdx, level: a.level })),
      soloist: this.soloist,
      tricksFull: this.phase === 'beendet'
        ? this.tricks.map((t) => {
            const w = trickWinner(this.order, t);
            return {
              winner: w,
              eyes: t.reduce((sum, pc) => sum + eyesOf(pc.card), 0),
              cards: t.map((pc) => ({ playerIdx: pc.playerIdx, card: pc.card })),
            };
          })
        : null,
      totalScores: [...(this.setup.totalScores ?? [0, 0, 0, 0])],
      roundGameNo: this.setup.roundGameNo,
      gamesLeftInRound: this.setup.gamesLeftInRound,
      pflichtsoloDone: [...this.setup.pflichtsoloDone],
      gameKind: this.phase === 'vorbehaltsabfrage' ? null : this.weddingBecameSolo ? 'farbsolo' : this.gameKind,
      soloSuit: this.soloSuit,
      trumpOrder: this.order.trumpList.map(([s, r]) => `${s}-${r}`),
      handSizes,
      myHand,
      playable: forPlayer !== null ? this.playableCards(forPlayer) : [],
      currentTrick,
      lastTrick,
      trickWinner: this.trickResolved && this.tricks.length > 0 ? trickWinner(this.order, this.tricks[this.tricks.length - 1]!) : null,
      tricksTaken: this.tricksTakenByPlayer,
      reEyes: revealEyes ? this.partyEyes('re') : null,
      kontraEyes: revealEyes ? this.partyEyes('kontra') : null,
      partyKnown: Object.fromEntries([0, 1, 2, 3].map((i) => [i, this.publicPartyOf(i)])) as Record<number, Party | null>,
      weddingState: this.hochzeiter !== null && this.gameKind === 'normal' && !this.stilleHochzeit
        ? {
            type: this.weddingClarified ? (this.weddingBecameSolo ? 'farbsolo-karo' : 'normal') : 'unclarified',
            clarifyingTrick: this.weddingClarifyTrickIdx,
            hochzeiter: this.weddingAnnounced ? this.hochzeiter : (this.weddingClarified ? this.hochzeiter : null),
            partner: this.weddingClarified && !this.weddingBecameSolo ? this.weddingPartner : null,
          }
        : null,
      stilleHochzeit: this.stilleHochzeit && this.weddingClarified,
      ansagen: this.announcements.map((a) => ({
        party: this.partyOf(a.playerIdx),
        level: a.level,
      })),
      allowedAnsagen: forPlayer !== null
        ? this.allowedAnnouncements(forPlayer).map((level) => ({ level, party: this.partyOf(forPlayer) }))
        : [],
      result: this.result,
      log: [...this.log],
    };
  }

  get tricksTakenByPlayer(): number[] {
    const out = [0, 0, 0, 0];
    for (const t of this.tricks) out[trickWinner(this.order, t)] = (out[trickWinner(this.order, t)] ?? 0) + 1;
    return out;
  }
}

export function eyesOf(card: CardInstance): number {
  switch (card.rank) {
    case 'ass': return 11;
    case 'zehn': return 10;
    case 'koenig': return 4;
    case 'dame': return 3;
    case 'bube': return 2;
    case 'neun': return 0;
    default: return 0;
  }
}

function labelOfAbsage(level: AbsageLevel): string {
  return { keine90: 'keine 90', keine60: 'keine 60', keine30: 'keine 30', schwarz: 'schwarz' }[level];
}
