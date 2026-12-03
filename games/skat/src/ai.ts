/**
 * Skat-KI in drei Stufen (AiLevel):
 * - 'einfach': schnelle Heuristik (gewinnen mit der billigsten Gewinnkarte)
 * - 'fortgeschritten': Strategie mit Parteisinn (Alleinspieler vs. zwei Gegner),
 *   Kartenzaehlung und der Rollout-Politik aus estimate.ts
 * - 'experte': Monte-Carlo-Rollouts je Kandidatenkarte (Determinisierung)
 *
 * Reizen/Ansage/Drücken nutzen dieselben Schätzungen (schaetzePlan) und
 * maximieren den Erwartungswert inkl. Überreiz-Risiko.
 */
import type { AiLevel, CardInstance, Suit } from '@spiel/shared';
import { cardEyes } from './cards';
import {
  buildSkatOrder, legalInTrick, leadingCard, type PlayedCard, type SkatOrder,
} from './order';
import { maxBidForHand, nextReizwert, REIZWERTE } from './bidding';
import {
  cardPower, perzentil, sameCard, schaetzePlan, schaetzeZug, simKarte, winsNow,
  type PlanStart, type RestSpiel, type SchaetzOpt, type Schaetzung,
} from './estimate';
import type { SkatAnnouncement, TrumpSuit } from './types';

export interface AiOpt {
  rng: () => number;
  samples?: number;
  budgetMs?: number;
  level?: AiLevel;
}

export interface SkatAiView {
  order: SkatOrder;
  hand: CardInstance[];
  currentTrick: PlayedCard[];
  tricks: PlayedCard[][];
  playerIdx: number;
  /** null = Ramsch. */
  declarer: number | null;
  announcement: SkatAnnouncement;
  reizwert: number;
  dealer: number;
  /** Gedrückter Skat (nur dem Alleinspieler bekannt), sonst null. */
  skat: CardInstance[] | null;
  handSizes: number[];
  kontra: boolean;
  re: boolean;
}

function opt2(o: AiOpt, level: AiLevel): SchaetzOpt {
  const samples = o.samples ?? (level === 'experte' ? 24 : 12);
  return {
    samples,
    rng: o.rng,
    budgetMs: o.budgetMs ?? (level === 'experte' ? 140 : 60),
    policyNoise: level === 'experte' ? 0.08 : 0,
  };
}

// ─── Drücken ───────────────────────────────────────────────────────────────

/**
 * Zwei Karten drücken: schwächste Fehlkarten, bevorzugt aus einer kurzen
 * Fehlfarbe (schafft eine Lücke für späteres Zugeben). Trümpfe und hohe
 * Karten bleiben auf der Hand.
 */
export function chooseDruecken(hand: CardInstance[], order: SkatOrder): string[] {
  const count = new Map<Suit, number>();
  for (const c of hand) {
    if (order.isTrump(c)) continue;
    count.set(c.suit, (count.get(c.suit) ?? 0) + 1);
  }
  const pressScore = (c: CardInstance): number => {
    if (order.isTrump(c)) return 1000 + (order.trumpKey(c) ?? 0);
    const kurz = (count.get(c.suit) ?? 9) <= 2 ? 0 : 100;
    return kurz + cardEyes(c) * 2 + order.fehlKey(c);
  };
  const sorted = [...hand].sort((a, b) => pressScore(a) - pressScore(b));
  // Bevorzugt zwei aus derselben kurzen Farbe
  const first = sorted[0]!;
  const sameShort = sorted.filter(
    (c) => c !== first && c.suit === first.suit && !order.isTrump(c) && pressScore(c) <= pressScore(first) + 30,
  );
  const picks = sameShort.length > 0 ? [first, sameShort[0]!] : [first, sorted[1]!];
  return picks.map((c) => `${c.suit}-${c.rank}-${c.copy}`);
}

// ─── Reizen ────────────────────────────────────────────────────────────────

export interface ReizPlan {
  ann: SkatAnnouncement;
  schaetzung: Schaetzung;
  /** Höchstes Gebot dieser Hand (Perzentil der Spielwerte, auf Reizwerte gerundet). */
  maxGebot: number;
}

function kandidatenFuer(hand: CardInstance[], skatKommt: boolean): SkatAnnouncement[] {
  const list: SkatAnnouncement[] = [];
  for (const suit of ['karo', 'herz', 'pik', 'kreuz'] as TrumpSuit[]) {
    list.push({ kind: 'farbe', suit, hand: !skatKommt, ouvert: false, schneiderAngek: false, schwarzAngek: false });
  }
  list.push({ kind: 'grand', hand: !skatKommt, ouvert: false, schneiderAngek: false, schwarzAngek: false });
  if (!skatKommt) {
    list.push({ kind: 'null', hand: true, ouvert: false, schneiderAngek: false, schwarzAngek: false });
    list.push({ kind: 'null', hand: true, ouvert: true, schneiderAngek: true, schwarzAngek: true });
  } else {
    list.push({ kind: 'null', hand: false, ouvert: false, schneiderAngek: false, schwarzAngek: false });
    list.push({ kind: 'null', hand: true, ouvert: true, schneiderAngek: true, schwarzAngek: true });
  }
  return list;
}

function planFuer(ann: SkatAnnouncement, hand: CardInstance[], dealer: number, reizwert: number, skatKommt: boolean): PlanStart {
  const order = buildSkatOrder(
    ann.kind === 'farbe' ? 'farbe' : ann.kind,
    (ann.suit ?? null) as TrumpSuit | null,
  );
  return {
    order,
    ann,
    reizwert,
    declarer: 0,
    dealer,
    declarerHand: hand,
    skat: skatKommt ? null : (ann.hand ? null : []),
    skatKommt,
    drueckenFn: (h12) => {
      const pressed = chooseDruecken(h12, order);
      return h12.filter((c) => pressed.includes(`${c.suit}-${c.rank}-${c.copy}`));
    },
  };
}

/**
 * Schätzt die beste Spielart dieser Hand und das sichere Gebot.
 * Das Gebot bleibt unter dem 30 %-Perzentil der simulierten Spielwerte –
 * so bleibt in den meisten Lagen Luft bis zum Reizwert.
 */
const reizCache = new Map<string, ReizPlan>();

export function schaetzeReiz(hand: CardInstance[], dealer: number, opt: AiOpt, level: AiLevel = 'fortgeschritten'): ReizPlan {
  const key = `${dealer}|${level}|${hand.map((c) => `${c.suit}-${c.rank}`).sort().join(',')}`;
  const cached = reizCache.get(key);
  if (cached) return cached;
  const o = opt2(opt, level);
  let best: ReizPlan | null = null;
  for (const ann of kandidatenFuer(hand, true)) {
    const s = schaetzePlan(planFuer(ann, hand, dealer, 0, true), o);
    if (s.samples === 0) continue;
    const quantil = perzentil(s.werte, 0.3);
    const maxGebot = groessterReizwert(quantil);
    const candidate: ReizPlan = { ann, schaetzung: s, maxGebot };
    if (!best || s.erwartValue > best.schaetzung.erwartValue) best = candidate;
  }
  if (!best) {
    return {
      ann: { kind: 'grand', hand: true, ouvert: false, schneiderAngek: false, schwarzAngek: false },
      schaetzung: { pSieg: 0, erwartWert: 0, erwartValue: 0, pUeberreizt: 0, pSchneider: 0, pSchwarz: 0, avgAugen: 0, werte: [], samples: 0 },
      maxGebot: 0,
    };
  }
  // Nur bieten, wenn eine realistische Gewinnchance besteht
  if (best.schaetzung.pSieg < 0.25) best.maxGebot = 0;
  if (reizCache.size > 300) reizCache.clear();
  reizCache.set(key, best);
  return best;
}

/** Größter gültiger Reizwert ≤ Wert. */
export function groessterReizwert(wert: number): number {
  let r = 0;
  for (const v of REIZWERTE) if (v <= wert) r = v;
  return r;
}

/** Reiz-Entscheidung: bieten/halten bis zum sicheren Gebot, sonst passen. */
export function chooseReiz(
  hand: CardInstance[],
  mode: 'bieten' | 'halten',
  wert: number,
  opt: AiOpt,
  dealer = 0,
  level: AiLevel = 'fortgeschritten',
): { action: 'bieten' | 'halten' | 'passe'; wert?: number } {
  const plan = schaetzeReiz(hand, dealer, opt, level);
  const max = Math.max(plan.maxGebot, level === 'einfach' ? maxBidForHand(hand) * 0.5 : 0);
  if (mode === 'halten') return wert <= max ? { action: 'halten' } : { action: 'passe' };
  const next = nextReizwert(wert);
  if (next >= 0 && next <= max) return { action: 'bieten', wert: next };
  return { action: 'passe' };
}

// ─── Skataufnahme / Ansage ─────────────────────────────────────────────────

/** Skat nehmen oder Hand spielen – je nach Erwartungswert beider Wege. */
export function chooseSkatOder(
  hand: CardInstance[],
  reizwert: number,
  dealer: number,
  opt: AiOpt,
  level: AiLevel = 'fortgeschritten',
): { type: 'skatAufnehmen' } | { type: 'hand' } {
  const o = opt2(opt, level);
  // Hand lohnt sich für starke Null-/Grand-Hände; sonst Skat nehmen
  const nullHand = schaetzePlan(planFuer({ kind: 'null', hand: true, ouvert: false, schneiderAngek: false, schwarzAngek: false }, hand, dealer, reizwert, false), o);
  const nullOuvert = schaetzePlan(planFuer({ kind: 'null', hand: true, ouvert: true, schneiderAngek: true, schwarzAngek: true }, hand, dealer, reizwert, false), o);
  const mitSkat = schaetzeReiz(hand, dealer, opt, level);
  const bestHand = Math.max(nullHand.erwartValue, nullOuvert.erwartValue);
  if (bestHand > mitSkat.schaetzung.erwartValue && bestHand > 0) return { type: 'hand' };
  return { type: 'skatAufnehmen' };
}

/**
 * Spielansage: maximiert den Erwartungswert (inkl. Überreizen und Verlust)
 * über alle Spielarten; Schneider/Schwarz/Ouvert werden nur mit hoher
 * Erfolgswahrscheinlichkeit angesagt.
 */
export function chooseAnsage(
  hand: CardInstance[],
  skat: CardInstance[] | null,
  reizwert: number,
  dealer: number,
  opt: AiOpt,
  level: AiLevel = 'fortgeschritten',
): SkatAnnouncement {
  const o = opt2(opt, level);
  const skatGenommen = skat !== null;
  const kandidaten: SkatAnnouncement[] = [];
  for (const suit of ['karo', 'herz', 'pik', 'kreuz'] as TrumpSuit[]) {
    kandidaten.push({ kind: 'farbe', suit, hand: !skatGenommen, ouvert: false, schneiderAngek: false, schwarzAngek: false });
  }
  kandidaten.push({ kind: 'grand', hand: !skatGenommen, ouvert: false, schneiderAngek: false, schwarzAngek: false });
  kandidaten.push({ kind: 'null', hand: !skatGenommen, ouvert: false, schneiderAngek: false, schwarzAngek: false });
  if (!skatGenommen) {
    kandidaten.push({ kind: 'null', hand: true, ouvert: true, schneiderAngek: true, schwarzAngek: true });
  }

  const bewertet: Array<{ ann: SkatAnnouncement; s: Schaetzung }> = [];
  for (const ann of kandidaten) {
    const plan = planFuer(ann, hand, dealer, reizwert, false);
    if (skatGenommen) plan.skat = skat;
    const s = schaetzePlan(plan, o);
    if (s.samples > 0) bewertet.push({ ann, s });
  }
  if (bewertet.length === 0) {
    return { kind: 'grand', hand: !skatGenommen, ouvert: false, schneiderAngek: false, schwarzAngek: false };
  }
  bewertet.sort((a, b) => b.s.erwartValue - a.s.erwartValue);
  const best = bewertet[0]!;

  // Angesagte Stufen nur bei hoher Trefferquote (nur Handspiele)
  if (skatGenommen) return best.ann;
  const mitAnsage: SkatAnnouncement[] = [];
  if (best.s.pSchneider >= 0.72 && best.ann.kind !== 'null') {
    mitAnsage.push({ ...best.ann, schneiderAngek: true });
    if (best.s.pSchwarz >= 0.72) {
      mitAnsage.push({ ...best.ann, schneiderAngek: true, schwarzAngek: true });
      if (best.s.pSchwarz >= 0.9) {
        mitAnsage.push({ ...best.ann, ouvert: true, schneiderAngek: true, schwarzAngek: true });
      }
    }
  }
  let bestAnn = best.ann;
  let bestVal = best.s.erwartValue;
  for (const ann of mitAnsage) {
    const plan = planFuer(ann, hand, dealer, reizwert, false);
    const s = schaetzePlan(plan, o);
    if (s.samples > 0 && s.erwartValue > bestVal) {
      bestVal = s.erwartValue;
      bestAnn = ann;
    }
  }
  return bestAnn;
}

// ─── Spielen ───────────────────────────────────────────────────────────────

/** Karte spielen: Stufe 'einfach'/'fortgeschritten' heuristisch, 'experte' per Rollout. */
export function chooseKarte(view: SkatAiView, opt: AiOpt, level: AiLevel = 'fortgeschritten'): CardInstance {
  const legal = legalInTrick(view.order, view.currentTrick, view.hand);
  if (legal.length === 1) return legal[0]!;
  if (level === 'einfach') return chooseKarteEinfach(view, legal);
  if (level === 'fortgeschritten') return simKarte(view.order, view.currentTrick, view.hand, view.playerIdx, view.declarer, view.announcement);
  return chooseKarteExperte(view, legal, opt);
}

function chooseKarteEinfach(view: SkatAiView, legal: CardInstance[]): CardInstance {
  const { order, currentTrick } = view;
  if (currentTrick.length === 0) {
    // Führen: höchste Karte
    return [...legal].sort((a, b) => cardPower(order, b) - cardPower(order, a))[0]!;
  }
  const winning = legal.filter((c) => winsNow(order, currentTrick, c, view.playerIdx));
  const losing = legal.filter((c) => !winsNow(order, currentTrick, c, view.playerIdx));
  if (winning.length > 0) {
    return [...winning].sort((a, b) => cardPower(order, a) - cardPower(order, b))[0]!;
  }
  return [...(losing.length > 0 ? losing : legal)]
    .sort((a, b) => cardEyes(a) - cardEyes(b) || cardPower(order, a) - cardPower(order, b))[0]!;
}

function chooseKarteExperte(view: SkatAiView, legal: CardInstance[], opt: AiOpt): CardInstance {
  const o = opt2(opt, 'experte');
  const rest = restZustand(view);
  // Kandidaten: alle legalen (höchstens 6 nach Heuristik priorisiert)
  let kandidaten = legal;
  if (legal.length > 6) {
    const gerankt = [...legal].sort((a, b) => cardPower(view.order, b) - cardPower(view.order, a));
    kandidaten = gerankt.slice(0, 6);
    if (!kandidaten.some((c) => sameCard(c, legal[legal.length - 1]!))) {
      kandidaten[kandidaten.length - 1] = legal[legal.length - 1]!;
    }
  }
  let best: CardInstance = kandidaten[0]!;
  let bestVal = -Infinity;
  for (const k of kandidaten) {
    const { nutzen } = schaetzeZug(rest, k, o);
    if (nutzen > bestVal) {
      bestVal = nutzen;
      best = k;
    }
  }
  return best;
}

// ─── Kontra / Re ───────────────────────────────────────────────────────────

/** Kontra (Gegenseite) bei erwartetem Alleinspieler-Verlust. */
export function chooseKontra(view: SkatAiView, opt: AiOpt, level: AiLevel = 'fortgeschritten'): boolean {
  if (level === 'einfach' || view.declarer === null) return false;
  if (view.tricks.length > 0 || view.kontra) return false;
  const legal = legalInTrick(view.order, view.currentTrick, view.hand);
  if (legal.length === 0) return false;
  const probe = schaetzeZug(restZustand(view), legal[0]!, opt2(opt, level));
  // Nutzen aus Gegnersicht: positiv = Alleinspieler verliert
  return probe.nutzen > 30;
}

function restZustand(view: SkatAiView): RestSpiel {
  return {
    order: view.order,
    ann: view.announcement,
    reizwert: view.reizwert,
    declarer: view.declarer,
    dealer: view.dealer,
    tricks: view.tricks,
    trick: view.currentTrick,
    next: view.currentTrick.length > 0 ? view.currentTrick[0]!.playerIdx : view.playerIdx,
    mySeat: view.playerIdx,
    myHand: view.hand,
    restKarten: view.handSizes,
    skat: view.skat,
    skatOffen: view.announcement.hand && view.skat === null,
  };
}

/** Re (Alleinspieler) gegen ein Kontra bei stabilem Spiel. */
export function chooseRe(view: SkatAiView, opt: AiOpt, level: AiLevel = 'fortgeschritten'): boolean {
  if (level === 'einfach' || view.declarer === null || !view.kontra || view.re) return false;
  if (view.tricks.length > 0) return false;
  const legal = legalInTrick(view.order, view.currentTrick, view.hand);
  if (legal.length === 0) return false;
  const probe = schaetzeZug(restZustand(view), legal[0]!, opt2(opt, level));
  return probe.nutzen > 60;
}

export type { AiLevel } from '@spiel/shared';
