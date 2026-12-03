/**
 * Schätz- und Simulationsbasis der Skat-KI.
 *
 * - spielWert: theoretischer Wert einer Ansage (Grundwert × Spitzen + Stufen)
 * - Monte-Carlo: Determinisierung des unbekannten Umlaufs inkl. Void-Constraints
 *   (bewiesene Lücken aus Abwürfen, Trumpfzwang), Ausspielen mit einer
 *   Heuristik-Politik, Bewertung der Spielverläufe über computeSkatResult.
 *
 * Die Simulation sieht keine gegnerischen Hände – sie sampelt plausible
 * Verteilungen aus den öffentlich bekannten Informationen.
 */
import type { CardInstance, Suit } from '@spiel/shared';
import { cardEyes, fullDeck } from './cards';
import {
  buildSkatOrder, leadingCard, legalInTrick, trickWinner,
  type PlayedCard, type SkatOrder,
} from './order';
import { GRUNDWERTE, NULL_WERTE, sitzRollen, spitzen } from './bidding';
import { computeRamschResult, computeSkatResult, type TrickInfo } from './result';
import type { SkatAnnouncement, TrumpSuit } from './types';

export function sameCard(a: CardInstance, b: CardInstance): boolean {
  return a.suit === b.suit && a.rank === b.rank && a.copy === b.copy;
}

export function cardPower(order: SkatOrder, c: CardInstance): number {
  const k = order.trumpKey(c);
  return k !== null ? 100 - k : order.fehlKey(c) * 10;
}

export function strongest(order: SkatOrder, cards: CardInstance[]): CardInstance {
  return [...cards].sort((a, b) => cardPower(order, b) - cardPower(order, a))[0]!;
}

export function weakest(order: SkatOrder, cards: CardInstance[]): CardInstance {
  return [...cards].sort((a, b) => cardPower(order, a) - cardPower(order, b))[0]!;
}

/** Würde c den aktuellen Stich gewinnen, wenn es jetzt käme? */
export function winsNow(order: SkatOrder, trick: PlayedCard[], c: CardInstance, me: number): boolean {
  if (trick.length === 0) return true;
  const lead = leadingCard(order, [...trick, { playerIdx: me, card: c }]);
  return lead !== null && sameCard(lead.card, c);
}

/** Theoretischer Spielwert einer Ansage (ohne Überreizen/Kontra/Verlust). */
export function spielWert(ann: SkatAnnouncement, hand: CardInstance[]): number {
  if (ann.kind === 'null') {
    return ann.ouvert ? (ann.hand ? NULL_WERTE.ouvertHand : NULL_WERTE.ouvert)
      : ann.hand ? NULL_WERTE.hand : NULL_WERTE.normal;
  }
  if (ann.kind === 'ramschen') return 20;
  const order = buildSkatOrder(
    ann.kind === 'farbe' ? 'farbe' : ann.kind,
    (ann.suit ?? null) as TrumpSuit | null,
  );
  const grund = ann.kind === 'grand' ? GRUNDWERTE.grand! : GRUNDWERTE[ann.suit!]!;
  const sp = spitzen(order, hand).anzahl;
  const stufen = 1 + (ann.hand ? 1 : 0) + (ann.schneiderAngek ? 1 : 0)
    + (ann.schwarzAngek ? 1 : 0) + (ann.ouvert ? 1 : 0);
  return grund * (sp + stufen);
}

// ─── Ausspiel-Politik (teilen Rollout und Stufe „fortgeschritten") ──────────

/**
 * Heuristik-Karte für Simulationen:
 * - Null: beide Seiten versuchen, den Stich NICHT zu gewinnen (der Alleinspieler
 *   muss stichfrei bleiben, die Gegner wollen ihm einen Stich aufzwingen).
 * - Ramsch: Augen vermeiden – billig gewinnen, sonst hoch auf den Gewinner abladen.
 * - Sonst: Alleinspieler holt Augen/zieht Trümpfe, Gegner stehlen/schmieren.
 */
export function simKarte(
  order: SkatOrder,
  trick: PlayedCard[],
  hand: CardInstance[],
  me: number,
  declarer: number | null,
  ann: SkatAnnouncement,
): CardInstance {
  const legal = legalInTrick(order, trick, hand);
  if (legal.length === 1) return legal[0]!;
  if (ann.kind === 'null') return simNull(order, trick, legal, me, declarer);
  if (ann.kind === 'ramschen' || declarer === null) return simRamsch(order, trick, legal, me);
  return simNormal(order, trick, legal, hand, me, declarer);
}

function simNormal(
  order: SkatOrder,
  trick: PlayedCard[],
  legal: CardInstance[],
  hand: CardInstance[],
  me: number,
  declarer: number,
): CardInstance {
  const isDecl = me === declarer;
  const winning = legal.filter((c) => winsNow(order, trick, c, me));
  const losing = legal.filter((c) => !winsNow(order, trick, c, me));
  const eyes = trick.reduce((s, pc) => s + cardEyes(pc.card), 0);
  const winnerSeat = trick.length > 0 ? leadingCard(order, trick)!.playerIdx : -1;

  if (trick.length === 0) {
    if (isDecl) {
      // Trumpfkontrolle -> Trümpfe ziehen, sonst hohe Fehlkarte (Ass) führen
      const trumps = legal.filter((c) => order.isTrump(c));
      const fehl = legal.filter((c) => !order.isTrump(c));
      const topTrumps = trumps.filter((c) => (order.trumpKey(c) ?? 99) <= 1).length;
      if (trumps.length >= 5 || (trumps.length >= 3 && topTrumps >= 2)) return strongest(order, trumps);
      if (fehl.length > 0) return strongest(order, fehl);
      return strongest(order, legal);
    }
    // Gegner: hohes Fehl führen (Augen sichern), sonst niedrigster Trumpf ziehen
    const fehl = legal.filter((c) => !order.isTrump(c));
    if (fehl.length > 0) return strongest(order, fehl);
    return weakest(order, legal);
  }

  if (isDecl) {
    if (winning.length > 0 && (eyes >= 4 || losing.length === 0)) {
      return [...winning].sort((a, b) => cardPower(order, a) - cardPower(order, b))[0]!;
    }
    // Nicht gewinnbar/klein: Augen sparen -> geringste Karte
    return [...(losing.length > 0 ? losing : legal)]
      .sort((a, b) => cardEyes(a) - cardEyes(b) || cardPower(order, a) - cardPower(order, b))[0]!;
  }

  // Gegner (Partei gegen den Alleinspieler)
  const partnerGewinnt = winnerSeat >= 0 && winnerSeat !== declarer;
  if (partnerGewinnt) {
    // Schmieren: Augen auf den Partner (aber keine Trümpfe verschwenden)
    const fehl = losing.filter((c) => !order.isTrump(c));
    const pool = fehl.length > 0 ? fehl : (losing.length > 0 ? losing : legal);
    return [...pool].sort((a, b) => cardEyes(b) - cardEyes(a) || cardPower(order, b) - cardPower(order, a))[0]!;
  }
  // Alleinspieler führt gewinnend -> mit der billigsten Gewinnkarte stehlen
  if (winning.length > 0 && (eyes >= 4 || losing.length === 0)) {
    return [...winning].sort((a, b) => cardPower(order, a) - cardPower(order, b))[0]!;
  }
  return [...(losing.length > 0 ? losing : legal)]
    .sort((a, b) => cardEyes(a) - cardEyes(b) || cardPower(order, a) - cardPower(order, b))[0]!;
}

function simNull(
  order: SkatOrder,
  trick: PlayedCard[],
  legal: CardInstance[],
  me: number,
  declarer: number | null,
): CardInstance {
  const winning = legal.filter((c) => winsNow(order, trick, c, me));
  const losing = legal.filter((c) => !winsNow(order, trick, c, me));
  if (trick.length === 0) return weakest(order, legal);
  // Höchste Karte abwerfen, die noch verliert – sonst billig gewinnen
  return losing.length > 0 ? strongest(order, losing) : weakest(order, legal);
}

function simRamsch(order: SkatOrder, trick: PlayedCard[], legal: CardInstance[], me: number): CardInstance {
  const winning = legal.filter((c) => winsNow(order, trick, c, me));
  const losing = legal.filter((c) => !winsNow(order, trick, c, me));
  if (trick.length === 0) return weakest(order, legal);
  if (losing.length > 0) {
    // Augen auf den aktuellen Gewinner abladen
    return [...losing].sort((a, b) => cardEyes(b) - cardEyes(a) || cardPower(order, b) - cardPower(order, a))[0]!;
  }
  return weakest(order, winning.length > 0 ? winning : legal);
}

// ─── Determinisierung ──────────────────────────────────────────────────────

/** Alle Karten, die (aus dieser Sicht) noch nicht gesehen wurden. */
export function unseenPool(seen: CardInstance[]): CardInstance[] {
  const keys = new Set(seen.map((c) => `${c.suit}-${c.rank}`));
  return fullDeck().filter((c) => !keys.has(`${c.suit}-${c.rank}`));
}

export type VoidSuites = Array<Set<'trump' | Suit>>;

/**
 * Bewiesene Lücken je Sitz aus den bisherigen Stichen:
 * wer eine geführte Farbe nicht bedient hat, hält sie nicht mehr;
 * wer bei Trumpfzwang nicht sticht, hat keine Trümpfe mehr.
 */
export function voidSuites(order: SkatOrder, tricks: PlayedCard[][], trick: PlayedCard[]): VoidSuites {
  const voids: Array<Set<'trump' | Suit>> = [0, 1, 2].map(() => new Set<'trump' | Suit>());
  for (const t of [...tricks, ...(trick.length > 0 ? [trick] : [])]) {
    const led = order.suite(t[0]!.card);
    for (const pc of t.slice(1)) {
      const s = order.suite(pc.card);
      if (s !== led) voids[pc.playerIdx]!.add(led);
      if (led !== 'trump' && s !== led && s !== 'trump') voids[pc.playerIdx]!.add('trump');
    }
  }
  return voids;
}

/** Verteilt den Pool regelkonform (Lücken-Constraints) auf die Zielgrößen. */
export function sampleDeal(
  pool: CardInstance[],
  sizes: number[],
  voids: VoidSuites,
  order: SkatOrder,
  rng: () => number,
  tries = 16,
): CardInstance[][] | null {
  for (let attempt = 0; attempt < tries; attempt++) {
    const shuffled = [...pool];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = shuffled[i]!;
      shuffled[i] = shuffled[j]!;
      shuffled[j] = tmp;
    }
    const hands: CardInstance[][] = [];
    let at = 0;
    let ok = true;
    for (let s = 0; s < sizes.length; s++) {
      const hand = shuffled.slice(at, at + (sizes[s] ?? 0));
      at += sizes[s] ?? 0;
      for (const c of hand) {
        const suite = order.suite(c);
        if (voids[s]!.has(suite)) { ok = false; break; }
      }
      hands.push(hand);
      if (!ok) break;
    }
    if (ok && at === shuffled.length) return hands;
  }
  return null;
}

/** Verteilt Karten auf die angegebenen Sitze (Reihenfolge = otherSeats). */
function dealToSeats(
  pool: CardInstance[],
  otherSeats: number[],
  sizes: number[],
  voids: VoidSuites,
  order: SkatOrder,
  rng: () => number,
): CardInstance[][] | null {
  const deal = sampleDeal(
    pool,
    otherSeats.map((s) => sizes[s] ?? 0),
    otherSeats.map((s) => voids[s]!),
    order,
    rng,
  );
  if (!deal) return null;
  const hands: CardInstance[][] = [[], [], []];
  otherSeats.forEach((s, i) => { hands[s] = deal[i]!; });
  return hands;
}

// ─── Rollout ───────────────────────────────────────────────────────────────

export interface RolloutErgebnis {
  tricks: PlayedCard[][];
  skat: CardInstance[];
  eyes: number[];
  tricksTaken: number[];
}

function naechsterImStich(trick: PlayedCard[], leader: number): number {
  const inTrick = new Set(trick.map((p) => p.playerIdx));
  for (let k = 0; k < 3; k++) {
    const s = (leader + k) % 3;
    if (!inTrick.has(s)) return s;
  }
  return -1;
}

/** Spielt den Rest des Spiels mit der Heuristik-Politik aus. */
export function rollout(
  order: SkatOrder,
  declarer: number | null,
  ann: SkatAnnouncement,
  hands: CardInstance[][],
  trick: PlayedCard[],
  tricks: PlayedCard[][],
  skat: CardInstance[],
  next: number,
  rng: () => number,
  policyNoise = 0,
): RolloutErgebnis {
  const h = hands.map((x) => [...x]);
  const allTricks = tricks.map((t) => t.map((p) => ({ ...p })));
  let cur = trick.map((p) => ({ ...p }));
  let leader = cur.length > 0 ? cur[0]!.playerIdx : next;

  for (let guard = 0; guard < 12; guard++) {
    let s = naechsterImStich(cur, leader);
    while (s >= 0) {
      const hand = h[s]!;
      if (hand.length === 0) break;
      const legal = legalInTrick(order, cur, hand);
      if (legal.length === 0) break;
      const card = policyNoise > 0 && rng() < policyNoise
        ? legal[Math.floor(rng() * legal.length)]!
        : simKarte(order, cur, hand, s, declarer, ann);
      const idx = hand.findIndex((c) => sameCard(c, card));
      if (idx >= 0) hand.splice(idx, 1);
      cur.push({ playerIdx: s, card });
      s = naechsterImStich(cur, leader);
    }
    const winner = trickWinner(order, cur);
    allTricks.push(cur);
    if (!h.some((x) => x.length > 0)) break;
    leader = winner;
    cur = [];
  }

  const eyes = [0, 0, 0];
  const tricksTaken = [0, 0, 0];
  for (const t of allTricks) {
    const w = trickWinner(order, t);
    tricksTaken[w] = (tricksTaken[w] ?? 0) + 1;
    eyes[w] = (eyes[w] ?? 0) + t.reduce((sum, pc) => sum + cardEyes(pc.card), 0);
  }
  return { tricks: allTricks, skat, eyes, tricksTaken };
}

function toTrickInfo(order: SkatOrder, tricks: PlayedCard[][]): TrickInfo[] {
  return tricks.map((t) => ({
    winner: trickWinner(order, t),
    eyes: t.reduce((sum, pc) => sum + cardEyes(pc.card), 0),
    cards: t.map((pc) => ({ playerIdx: pc.playerIdx, card: pc.card })),
  }));
}

// ─── Bewertung eines Spielverlaufs ─────────────────────────────────────────

export interface Ausgang {
  gameValue: number;
  value: number;
  gewonnen: boolean;
  ueberreizt: boolean;
  declarerEyes: number;
  declarerTricks: number;
  schneider: boolean;
  schwarz: boolean;
}

export function werteAus(
  order: SkatOrder,
  ann: SkatAnnouncement,
  declarer: number,
  declarerCards: CardInstance[],
  skat: CardInstance[],
  tricks: PlayedCard[][],
  reizwert: number,
): Ausgang {
  const skatEyes = skat.reduce((sum, c) => sum + cardEyes(c), 0);
  const info = toTrickInfo(order, tricks);
  const r = computeSkatResult({
    announcement: ann,
    declarer,
    declarerCards,
    skatEyes,
    tricks: info,
    reizwert,
    kontra: false,
    re: false,
  });
  const declarerTricks = info.filter((t) => t.winner === declarer).length;
  return {
    gameValue: r.gameValue,
    // Vorzeichen steht in scores[declarer] – r.value ist der Betrag
    value: r.scores[declarer] ?? (r.gewonnen ? r.value : -r.value),
    gewonnen: r.gewonnen,
    ueberreizt: r.ueberreizt,
    declarerEyes: info.filter((t) => t.winner === declarer).reduce((s, t) => s + t.eyes, 0) + skatEyes,
    declarerTricks,
    schneider: r.schneider,
    schwarz: r.schwarz,
  };
}

/**
 * Nutzen aus Sicht eines Sitzes (für Kartenvergleiche im Rollout):
 * Augen mit Stufen-Sprüngen (61/90/120) bzw. stichfreies Null bzw. Ramsch-Augen.
 */
export function nutzenFuer(
  order: SkatOrder,
  ann: SkatAnnouncement,
  declarer: number | null,
  me: number,
  tricks: PlayedCard[][],
  skat: CardInstance[],
): number {
  const skatEyes = skat.reduce((sum, c) => sum + cardEyes(c), 0);
  const eyes = [0, 0, 0];
  const taken = [0, 0, 0];
  for (const t of tricks) {
    const w = trickWinner(order, t);
    taken[w] = (taken[w] ?? 0) + 1;
    eyes[w] = (eyes[w] ?? 0) + t.reduce((sum, pc) => sum + cardEyes(pc.card), 0);
  }
  if (declarer === null || ann.kind === 'ramschen') {
    return -(eyes[me] ?? 0); // Ramsch: eigene Augen vermeiden
  }
  const declEyes = (eyes[declarer] ?? 0) + skatEyes;
  const declTricks = taken[declarer] ?? 0;
  if (ann.kind === 'null') {
    const u = declTricks === 0 ? 150 : -80 - declTricks * 40;
    return me === declarer ? u : -u;
  }
  let u = declEyes;
  if (declEyes >= 61) u += 60;
  if (declEyes >= 90) u += 40;
  if (declEyes >= 120) u += 25;
  // Angesagte Stufen: Verfehlen kostet das Spiel
  if (ann.schneiderAngek && declEyes < 90) u -= 160;
  if (ann.schwarzAngek && declTricks < (tricks.length > 0 ? tricks.length : 10)) u -= 160;
  return me === declarer ? u : -u;
}

// ─── Schätzungen (Start des Spiels) ────────────────────────────────────────

export interface PlanStart {
  order: SkatOrder;
  ann: SkatAnnouncement;
  reizwert: number;
  declarer: number;
  dealer: number;
  /** Karten des Alleinspielers: 10 (fertig) oder 12 (muss noch zwei drücken). */
  declarerHand: CardInstance[];
  /** Gedrückter/bekannter Skat oder null (Handspiel: bleibt liegen). */
  skat: CardInstance[] | null;
  /** true: Skat wird noch gezogen (10 Karten auf der Hand) – für das Reizen. */
  skatKommt?: boolean;
  /** Nach der Aufnahme zwei Karten drücken (Rückgabe = die zwei Karten). */
  drueckenFn?: (hand12: CardInstance[]) => CardInstance[];
}

export interface Schaetzung {
  pSieg: number;
  /** Erwarteter Spielwert (ohne Vorzeichen). */
  erwartWert: number;
  /** Erwarteter Wertungswert (inkl. Verlust-Doppelung/Überreizen) – für Entscheidungen. */
  erwartValue: number;
  pUeberreizt: number;
  pSchneider: number;
  pSchwarz: number;
  avgAugen: number;
  /** Spielwerte je Probe (für Perzentile beim Reizen). */
  werte: number[];
  samples: number;
}

export interface SchaetzOpt {
  samples: number;
  rng: () => number;
  budgetMs?: number;
  policyNoise?: number;
}

/** Eine Probe: Skat/Restlauf sampeln, ausspielen, werten. */
function eineProbe(
  plan: PlanStart,
  opt: SchaetzOpt,
  werte: number[],
  stats: { sieg: number; ueber: number; schneider: number; schwarz: number; augen: number; wert: number; n: number },
): void {
  const known = [...plan.declarerHand, ...(plan.skat ?? [])];
  const pool = unseenPool(known);
  const voids: VoidSuites = [0, 1, 2].map(() => new Set<'trump' | Suit>());

  let declarerHand = [...plan.declarerHand];
  let skat: CardInstance[];
  let poolRest: CardInstance[];

  if ((plan.skatKommt || plan.declarerHand.length === 12) && plan.drueckenFn) {
    // Skat unbekannt: zwei ziehen, aufnehmen, zwei drücken
    const rest = [...pool];
    const gezogen: CardInstance[] = [];
    const n = plan.declarerHand.length === 12 ? 0 : 2;
    for (let i = 0; i < n && rest.length > 0; i++) {
      gezogen.push(rest.splice(Math.floor(opt.rng() * rest.length), 1)[0]!);
    }
    const hand12 = [...declarerHand, ...gezogen];
    const pressed = plan.drueckenFn(hand12);
    declarerHand = hand12.filter((c) => !pressed.some((p) => sameCard(p, c)));
    skat = pressed;
    poolRest = rest;
  } else if (plan.skat) {
    skat = plan.skat;
    poolRest = [...pool];
  } else {
    // Handspiel: zwei Umlaufkarten sind der nicht aufgenommene Skat
    const rest = [...pool];
    skat = [];
    for (let i = 0; i < 2 && rest.length > 0; i++) {
      skat.push(rest.splice(Math.floor(opt.rng() * rest.length), 1)[0]!);
    }
    poolRest = rest;
  }

  const otherSeats = [0, 1, 2].filter((s) => s !== plan.declarer);
  const sizes = [0, 0, 0];
  for (const s of otherSeats) sizes[s] = 10;
  const hands = dealToSeats(poolRest, otherSeats, sizes, voids, plan.order, opt.rng);
  if (!hands) return;
  hands[plan.declarer] = declarerHand;

  const start = sitzRollen(plan.dealer).vorhand;
  const res = rollout(plan.order, plan.declarer, plan.ann, hands, [], [], skat, start, opt.rng, opt.policyNoise ?? 0);
  const aus = werteAus(plan.order, plan.ann, plan.declarer, [...declarerHand, ...skat], skat, res.tricks, plan.reizwert);
  werte.push(aus.gameValue);
  stats.wert += aus.value;
  stats.n++;
  if (aus.gewonnen) stats.sieg++;
  if (aus.ueberreizt) stats.ueber++;
  if (aus.schneider) stats.schneider++;
  if (aus.schwarz) stats.schwarz++;
  stats.augen += aus.declarerEyes;
}

/** Schätzt einen Spielverlauf ab Spielbeginn (Ansage/Spielwahl). */
export function schaetzePlan(plan: PlanStart, opt: SchaetzOpt): Schaetzung {
  const werte: number[] = [];
  const stats = { sieg: 0, ueber: 0, schneider: 0, schwarz: 0, augen: 0, wert: 0, n: 0 };
  const t0 = Date.now();
  for (let i = 0; i < opt.samples; i++) {
    if (opt.budgetMs && Date.now() - t0 > opt.budgetMs) break;
    eineProbe(plan, opt, werte, stats);
  }
  const n = Math.max(1, stats.n);
  return {
    pSieg: stats.sieg / n,
    erwartWert: werte.length > 0 ? werte.reduce((a, b) => a + b, 0) / werte.length : 0,
    erwartValue: stats.wert / n,
    pUeberreizt: stats.ueber / n,
    pSchneider: stats.schneider / n,
    pSchwarz: stats.schwarz / n,
    avgAugen: stats.augen / n,
    werte,
    samples: stats.n,
  };
}

/** Perzentil der Spielwerte (für das sichere Gebot). */
export function perzentil(werte: number[], p: number): number {
  if (werte.length === 0) return 0;
  const sorted = [...werte].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(p * sorted.length)));
  return sorted[idx]!;
}

// ─── Schätzungen mitten im Spiel (Experte) ─────────────────────────────────

export interface RestSpiel {
  order: SkatOrder;
  ann: SkatAnnouncement;
  reizwert: number;
  declarer: number | null;
  dealer: number;
  tricks: PlayedCard[][];
  trick: PlayedCard[];
  next: number;
  mySeat: number;
  myHand: CardInstance[];
  /** Restkarten je Sitz (eigene Hand inklusive). */
  restKarten: number[];
  /** Gedrückter Skat (mir bekannt) oder null. */
  skat: CardInstance[] | null;
  /** Handspiel: zwei Umlaufkarten sind der nicht aufgenommene Skat. */
  skatOffen: boolean;
}

export interface Zugschaetzung {
  nutzen: number;
  samples: number;
}

/** Schätzt den Nutzen eines Kandidatenzugs per Rollout aus Sicht mySeat. */
export function schaetzeZug(
  rest: RestSpiel,
  kandidat: CardInstance,
  opt: SchaetzOpt,
): Zugschaetzung {
  const t0 = Date.now();
  let sum = 0;
  let n = 0;
  const seen = [
    ...rest.myHand,
    ...rest.tricks.flat().map((p) => p.card),
    ...rest.trick.map((p) => p.card),
    ...(rest.skat ?? []),
  ];
  const pool = unseenPool(seen);
  const voids = voidSuites(rest.order, rest.tricks, rest.trick);

  for (let i = 0; i < opt.samples; i++) {
    if (opt.budgetMs && Date.now() - t0 > opt.budgetMs) break;
    let poolRest = [...pool];
    let skat = rest.skat ?? [];
    if (!rest.skat && (rest.skatOffen || rest.declarer !== null)) {
      // Unbekannter Skat (Handspiel oder fremdes Drücken): zwei Karten reservieren
      const rez: CardInstance[] = [];
      for (let k = 0; k < 2 && poolRest.length > 0; k++) {
        rez.push(poolRest.splice(Math.floor(opt.rng() * poolRest.length), 1)[0]!);
      }
      if (rest.skatOffen) skat = rez;
    }
    const otherSeats = [0, 1, 2].filter((s) => s !== rest.mySeat);
    const hands = dealToSeats(poolRest, otherSeats, rest.restKarten, voids, rest.order, opt.rng);
    if (!hands) continue;
    hands[rest.mySeat] = [...rest.myHand];
    const myIdx = hands[rest.mySeat]!.findIndex((c) => sameCard(c, kandidat));
    if (myIdx < 0) continue;
    hands[rest.mySeat]!.splice(myIdx, 1);
    const trick = [...rest.trick.map((p) => ({ ...p })), { playerIdx: rest.mySeat, card: kandidat }];
    const nextAfter = naechsterImStich(trick, trick[0]!.playerIdx);
    const res = rollout(
      rest.order, rest.declarer, rest.ann, hands, trick, rest.tricks, skat,
      nextAfter >= 0 ? nextAfter : rest.mySeat, opt.rng, opt.policyNoise ?? 0,
    );
    sum += nutzenFuer(rest.order, rest.ann, rest.declarer, rest.mySeat, res.tricks, skat);
    n++;
  }
  return { nutzen: n > 0 ? sum / n : 0, samples: n };
}
