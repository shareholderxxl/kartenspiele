import type { AiLevel, CardInstance, Card, Suit } from '@spiel/shared';
import { cardId } from '@spiel/shared';
import type { GameKind } from './types';
import { cardEyes, fullDeck } from './cards';
import { buildCardOrder, leadingCard, type CardOrder, type PlayedCard } from './order';

/**
 * Heuristische Doppelkopf-KI (V1).
 * Basiert auf öffentlichen Informationen: eigene Hand, gespielte Stiche,
 * Trumpfverbrauch und Partei-Annahmen. Kein Kartenerinnerungs-Modell über
 * Zufallssimulation – bewusst spielbar statt unbesiegbar.
 */

export interface AiView {
  order: CardOrder;
  hand: CardInstance[];
  currentTrick: PlayedCard[];
  tricks: PlayedCard[][];
  activePlayer: number;
  playerIdx: number;
  /** Eigene Partei (aus Sicht der KI, ggf. Annahme). */
  party: 're' | 'kontra' | null;
  /** Anzahl noch nicht gespielter Karten je Karte (2 = beide im Umlauf). */
  remaining: Map<string, number>;
  /** Nur oeffentlich bekannte Parteien; der eigene Sitz ist serverseitig bekannt. */
  publicParties: Array<'re' | 'kontra' | null>;
  /** 'soloLike' fuer Soli (inkl. Hochzeit->Farbsolo/stille Hochzeit), sonst 'normal'. */
  gameKind: 'normal' | 'soloLike';
  /** Karten je Spieler zu Spielbeginn (DDoV 12, Sottrum 10). */
  startHandSize?: number;
  /** Deck des Regelwerks (für die Zählung verbleibender Karten). */
  deck?: CardInstance[];
}

export function cardKey(c: Card): string {
  return `${c.suit}-${c.rank}`;
}

export function countTrump(order: CardOrder, hand: CardInstance[]): number {
  return hand.filter((c) => order.isTrump(c)).length;
}

function remainingMap(hand: CardInstance[], tricks: PlayedCard[][], currentTrick: PlayedCard[], deck: CardInstance[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const c of deck) m.set(cardKey(c), (m.get(cardKey(c)) ?? 0) + 1);
  const bump = (c: Card) => m.set(cardKey(c), Math.max(0, (m.get(cardKey(c)) ?? 0) - 1));
  for (const t of tricks) for (const pc of t) bump(pc.card);
  for (const pc of currentTrick) bump(pc.card);
  for (const c of hand) bump(c);
  return m;
}

export function buildAiView(
  order: CardOrder,
  hand: CardInstance[],
  currentTrick: PlayedCard[],
  tricks: PlayedCard[][],
  activePlayer: number,
  playerIdx: number,
  party: 're' | 'kontra' | null,
  publicParties: Array<'re' | 'kontra' | null> = [],
  gameKind: 'normal' | 'soloLike' = 'normal',
  startHandSize = 12,
): AiView {
  const deck = startHandSize === 10 ? fullDeck('sottrum') : fullDeck();
  return {
    order,
    hand,
    currentTrick,
    tricks,
    activePlayer,
    playerIdx,
    party,
    remaining: remainingMap(hand, tricks, currentTrick, deck),
    publicParties,
    gameKind,
    startHandSize,
    deck,
  };
}

/** Stärkungswert einer Karte (niedrig = schützenswert/Abwurf, hoch = gut zum Führen). */
export function cardPower(order: CardOrder, card: CardInstance): number {
  if (order.isTrump(card)) {
    const k = order.trumpKey(card)!;
    return 100 - k; // 100 = höchster Trumpf
  }
  return order.fehlKey(card) * 10 + (card.rank === 'zehn' ? 5 : 0);
}

/** Würde die Karte aktuell gewinnen, wenn der Stich so endete? */
function wouldWin(view: AiView, card: CardInstance): boolean {
  if (view.currentTrick.length === 0) return true;
  const lead = leadingCard(view.order, [...view.currentTrick, { playerIdx: view.playerIdx, card }]);
  return lead !== null && lead.card === card;
}

export function chooseCard(view: AiView, level: AiLevel = 'einfach'): CardInstance {
  // 'experte' ohne Simulationskontext faellt auf Fortgeschritten zurueck;
  // der Server ruft fuer die Experten-Stufe direkt chooseCardExpert() auf.
  if (level !== 'einfach') return chooseCardAdvanced(view);
  return chooseCardSimple(view);
}

function chooseCardSimple(view: AiView): CardInstance {
  const { hand, order } = view;
  const playable = hand.filter((c) => {
    if (view.currentTrick.length === 0) return true;
    const ledSuite = view.order.suite(view.currentTrick[0]!.card);
    const canFollow = hand.some((h) => view.order.suite(h) === ledSuite);
    if (!canFollow) return true;
    return view.order.suite(c) === ledSuite;
  });
  const options = playable.length > 0 ? playable : hand;
  const trumpsLeft = countTrump(order, options);
  const leading = view.currentTrick.length === 0;

  if (leading) {
    return chooseLead(view, options, trumpsLeft);
  }
  return chooseFollow(view, options);
}

function legalCards(view: AiView): CardInstance[] {
  return view.hand.filter((c) => {
    if (view.currentTrick.length === 0) return true;
    const ledSuite = view.order.suite(view.currentTrick[0]!.card);
    const canFollow = view.hand.some((h) => view.order.suite(h) === ledSuite);
    return !canFollow || view.order.suite(c) === ledSuite;
  });
}

/** Stufe 2: strategische Lead-/Follow-Logik mit Kartenzaehlung und Partnerhypothese. */
function chooseCardAdvanced(view: AiView): CardInstance {
  const options = legalCards(view);
  if (options.length <= 1) return options[0] ?? view.hand[0]!;
  if (view.currentTrick.length === 0) return chooseLeadAdvanced(view, options);
  return chooseFollowAdvanced(view, options);
}

// ---------- Gemeinsame Bewertungshelfer (Stufe 2/3) ----------

/** Anzahl unbekannter Truempe, die noch im Umlauf sein koennten. */
export function countUnseenTrumps(view: AiView): number {
  let n = 0;
  for (const [key, count] of view.remaining) {
    if (count <= 0) continue;
    const [suit, rank] = key.split('-');
    const k = view.order.trumpKey({ suit: suit as Suit, rank: rank as never });
    if (k !== null) n += count;
  }
  return n;
}

/** Gibt es wahrscheinlich noch Truempe, die die Referenzkarte ueberstechen koennten? */
export function betterTrumpsOutstanding(view: AiView, refCard: CardInstance): boolean {
  const refKey = view.order.isTrump(refCard) ? view.order.trumpKey(refCard)! : 99; // Fehl: jeder Trumpf schlaegt
  for (const [key, count] of view.remaining) {
    if (count <= 0) continue;
    const [suit, rank] = key.split('-');
    const k = view.order.trumpKey({ suit: suit as Suit, rank: rank as never });
    if (k !== null && k < refKey) return true;
  }
  return false;
}

/** Ungesehene FEHLKARTEN einer Farbe (Trumpfkarten dieser Farbe zaehlen NICHT als bedienbar). */
function countUnseenOfSuit(view: AiView, suit: Suit): number {
  let n = 0;
  for (const [key, count] of view.remaining) {
    if (count <= 0 || !key.startsWith(`${suit}-`)) continue;
    const [s, r] = key.split('-');
    if (view.order.isTrump({ suit: s as Suit, rank: r as never })) continue; // Trumpf, nicht bedienbar
    n += count;
  }
  return n;
}

/**
 * Wahrscheinlichkeit, dass mindestens ein Spieler HINTER uns den Stich mit einem
 * besseren Trumpf übernimmt. Berücksichtigt die Void-Wahrscheinlichkeit der Hinterhand
 * gegenüber der geforderten Fehlfarbe: Bei der ERSTFÜHRUNG einer Farbe halten die
 * Gegner sie noch und müssen bedienen – das Stechrisiko ist dann winzig (der Fuchs
 * darf stechen). Ist die Farbe fast leer, sind die Gegner überwiegend void und das
 * Überstech-Risiko hoch (Fuchs geschont). Bekannte Partner hinter uns zählen nicht
 * als Risiko (sie schmieren, statt zu stechen).
 */
export function overRuffProbability(view: AiView, refCard: CardInstance, ledCard: CardInstance | null): number {
  const order = view.order;
  let unseen = 0;
  let better = 0;
  const refKey = order.isTrump(refCard) ? order.trumpKey(refCard)! : -1;
  for (const [key, count] of view.remaining) {
    if (count <= 0) continue;
    unseen += count;
    const k = order.trumpKey({ suit: key.split('-')[0] as Suit, rank: key.split('-')[1] as never });
    if (k !== null && (refKey < 0 || k < refKey)) better += count;
  }
  if (better === 0 || unseen === 0) return 0;

  const playersAfter = 4 - view.currentTrick.length - 1;
  const seatsAfter: number[] = [];
  for (let k = 1; k <= playersAfter; k++) {
    const seat = (view.activePlayer + k) % 4;
    if (seat === view.playerIdx) continue;
    if (view.party !== null && view.publicParties[seat] === view.party) continue; // Partner rufft nicht
    seatsAfter.push(seat);
  }

  // Ungesehene Karten der geforderten Fehlfarbe (0 = Trumpf-Aufspiel bzw. Führung)
  const ledSuit = ledCard && !order.isTrump(ledCard) ? ledCard.suit : null;
  const unseenLed = ledSuit ? countUnseenOfSuit(view, ledSuit) : 0;

  let pNoRuff = 1;
  for (const seat of seatsAfter) {
    const inTrick = view.currentTrick.some((pc) => pc.playerIdx === seat);
    const h = Math.max(0, (view.startHandSize ?? 12) - view.tricks.length - (inTrick ? 1 : 0));
    // P(void in geforderter Farbe): ohne eine der X Karten in h Zügen
    let pVoid = 1;
    if (ledSuit) {
      for (let i = 0; i < h; i++) {
        pVoid *= (unseen - unseenLed - i) / (unseen - i);
        if (unseen - unseenLed - i <= 0) { pVoid = 0; break; }
      }
    }
    // P(mindestens ein besserer Trumpf unter h Karten)
    let pNoBetter = 1;
    for (let i = 0; i < h; i++) {
      pNoBetter *= (unseen - better - i) / (unseen - i);
    }
    pNoRuff *= 1 - pVoid * (1 - pNoBetter);
  }
  return Math.min(1, 1 - pNoRuff);
}

/** Verschwendungsschutz: nur der Fuchs wird geschont – unter 10 Augen nie,
 *  sonst nur, wenn das Überstech-Risiko (Void-Modell) hoch ist. */
/** Ab diesem Überstech-Risiko gilt eine Karte als zu riskant (einheitliche Schwelle). */
export const OVERRUFF_SAFE_PROB = 0.35;

export function isWastefulTrump(view: AiView, card: CardInstance, playersAfter: number, eyes = 0, ledCard: CardInstance | null = null): boolean {
  if (!view.order.isTrump(card)) return false;
  if (isFox(card)) {
    if (eyes < 10) return true; // Fuchs nie auf billige Stiche
    return overRuffProbability(view, card, ledCard) >= OVERRUFF_SAFE_PROB;
  }
  return false;
}

/**
 * Kandidaten fuer das Ueberstechen eines Gegners/unklaren Gewinners – risiko-gerecht:
 * der schwaechste haltbare Trumpf genuegt; ist keiner sicher genug, wird der staerkste
 * (Nicht-Fuchs) gewaehlt. Leere Liste = nicht stechen (Fuchs schonen, abwerfen).
 */
export function overruffChoices(view: AiView, winning: CardInstance[], eyes: number, playersAfter: number): CardInstance[] {
  if (winning.length === 0) return [];
  const ledCard = view.currentTrick[0]!.card;
  const nonFox = winning.filter((c) => !isFox(c));
  const safe = nonFox.filter((c) => overRuffProbability(view, c, ledCard) < OVERRUFF_SAFE_PROB);
  if (safe.length > 0) return safe;
  if (nonFox.length > 0) return [strongestCard(view, nonFox)];
  // Nur der Fuchs gewinnt: Fuchs-Schonung beachten (>=10 Augen und Risiko < 35 % bzw. Hinterhand)
  if (!isWastefulTrump(view, winning[0]!, playersAfter, eyes, ledCard)) return [winning[0]!];
  return [];
}

/** Staerkste Karte (Trumpf vor Fehl, niedrigerer Trumpfkey = staerker). */
export function strongestCard(view: AiView, cards: CardInstance[]): CardInstance {
  return [...cards].sort((a, b) => {
    const ta = view.order.isTrump(a) ? 0 : 1;
    const tb = view.order.isTrump(b) ? 0 : 1;
    if (ta !== tb) return ta - tb;
    if (ta === 0) return view.order.trumpKey(a)! - view.order.trumpKey(b)!;
    return view.order.fehlKey(b) - view.order.fehlKey(a);
  })[0]!;
}

export const isFox = (c: CardInstance): boolean => c.suit === 'karo' && c.rank === 'ass';

/** Schmieren: wertvollste Karte unter der fuehrenden Partnerkarte abwerfen.
 *  Einheitliche Waegung: Augenwert minus Trumpf-Erhaltungswert –
 *  Fehl (Ass/10 vor König/Neun) hat Vorrang; im Trumpf schmiert nur der ♦10 (10 Augen),
 *  Dame/Bube/Neun werden gespart statt in den Stich geworfen. */
function schmierenCard(view: AiView, nonWinning: CardInstance[]): CardInstance {
  const feedScore = (c: CardInstance): number => {
    const eyes = cardEyes(c);
    if (!view.order.isTrump(c)) return eyes;
    const key = view.order.trumpKey(c)!;
    if (c.suit === 'karo' && c.rank === 'ass') return -50; // Fuchs niemals schmieren
    return eyes - (11 - key) * 1.5; // ♦K/♦10 schmieren, Neun ist neutral, Dame/Bube werden geschont
  };
  return [...nonWinning].sort((a, b) => {
    const fa = feedScore(a);
    const fb = feedScore(b);
    if (fa !== fb) return fb - fa;
    return cardPower(view.order, a) - cardPower(view.order, b);
  })[0]!;
}

function chooseFollowAdvanced(view: AiView, options: CardInstance[]): CardInstance {
  const order = view.order;
  const playersAfter = 4 - view.currentTrick.length - 1;
  const currentWinner = leadingCard(order, view.currentTrick)!.playerIdx;
  const currentWinnerParty = view.publicParties[currentWinner] ?? null;
  const eyes = view.currentTrick.reduce((sum, pc) => sum + cardEyes(pc.card), 0);
  const winning = options.filter((c) => wouldWin(view, c));
  const nonWinning = options.filter((c) => !wouldWin(view, c));

  // 1) Bekannter Partner gewinnt: Stich nicht uebernehmen – schmieren oder Trümpfe sparen.
  if (currentWinnerParty === view.party) {
    const trickSafe = playersAfter === 0 || !betterTrumpsOutstanding(view, currentWinner !== view.playerIdx ? leadingCard(order, view.currentTrick)!.card : view.currentTrick[0]!.card);
    if (trickSafe && nonWinning.length > 0) return schmierenCard(view, nonWinning);
    if (nonWinning.length > 0) return lowestCard(view, nonWinning);
    // Nur Gewinnkarten (Bedienen erzwingt): den guenstigsten Overstich nehmen.
    return lowestCard(view, winning);
  }

  // 2)+3) Ueberstechen (Gegner oder unklar): risiko-gerechte Trumpfhoehe –
  // schwaechster haltbarer Trumpf, sonst der staerkste; Fuchs nur als letzte Option.
  if (winning.length > 0) {
    const choices = overruffChoices(view, winning, eyes, playersAfter);
    if (choices.length > 0) return lowestCard(view, choices);
    // Nicht stechen (Fuchs schonen) -> billigster Abwurf (Fehl vor Trumpf, Fuchs zuletzt)
    return lowestCard(view, nonWinning.length > 0 ? nonWinning : options);
  }
  return lowestCard(view, options);
}

/** Nachweisliche Voids des Solisten (aus getaetigten Abwuerfen). */
function soloistVoidSuites(view: AiView): Suit[] {
  const soloist = [0, 1, 2, 3].find((i) => i !== view.playerIdx && view.publicParties[i] === 're');
  if (soloist === undefined) return [];
  const voids = new Set<Suit>();
  for (const t of view.tricks) {
    const ledSuite = view.order.suite(t[0]!.card);
    if (ledSuite === 'trump') continue;
    for (const pc of t.slice(1)) {
      if (pc.playerIdx === soloist && view.order.suite(pc.card) !== ledSuite) voids.add(ledSuite);
    }
  }
  return [...voids];
}

function chooseLeadAdvanced(view: AiView, options: CardInstance[]): CardInstance {
  const order = view.order;
  const solo = view.gameKind === 'soloLike';
  const trumps = options.filter((c) => order.isTrump(c));
  const fehlt = options.filter((c) => !order.isTrump(c));

  // Kontra-Solo-Verteidigung: Farbe anspielen, in der der Solist nachweislich void ist
  // (er muss trumpfen und verliert Trumpfkontrolle).
  if (solo && view.party === 'kontra') {
    for (const s of soloistVoidSuites(view)) {
      const cards = options.filter((c) => !order.isTrump(c) && c.suit === s);
      if (cards.length > 0) {
        return cards.sort((a, b) => cardPower(order, b) - cardPower(order, a))[0]!;
      }
    }
  }

  // Freistich: Re fuehrt die Kreuz Dame, um den Partner zu finden – NUR im Normalspiel
  // (der Solospieler hat keinen Partner und verschwendet sonst einen Trumpf).
  const kreuzDame = options.find((c) => c.suit === 'kreuz' && c.rank === 'dame');
  if (!solo && kreuzDame && view.tricks.length === 0 && view.party === 're') return kreuzDame;

  // Geschuetzter Fuchs anfuehren (Void-Modell statt fester Rankliste).
  const fox = trumps.find((c) => isFox(c));
  if (fox && trumps.length >= 5 && overRuffProbability(view, fox, null) < 0.5) return fox;

  // Fehl-Ass zuerst, solange es vermutlich steht: Bei der Erstführung einer Farbe
  // halten die Gegner sie noch (Void-Modell), später steigt das Risiko – und ganz
  // spät (keine besseren Trümpfe mehr im Umlauf) steht das Ass ohnehin.
  const aces = fehlt.filter((c) => c.rank === 'ass');
  let aceLead: CardInstance | null = null;
  if (aces.length > 0) {
    const bestAce = aces.sort((a, b) => order.fehlKey(b) - order.fehlKey(a))[0]!;
    if (overRuffProbability(view, bestAce, bestAce) < 0.5) aceLead = bestAce;
  }
  if (aceLead) return aceLead;

  // Trumpf-Auszug von oben: im Solo erst mit Plan (3-4 Züge realistisch = >= 6 Trümpfe),
  // sonst kommen die Gegner mit niedrigen Trümpfen und unsere Asse laufen später nicht mehr.
  const pullThreshold = solo ? 6 : 5;
  if (trumps.length >= pullThreshold) {
    const sorted = [...trumps].sort((a, b) => order.trumpKey(a)! - order.trumpKey(b)!);
    for (const t of sorted) {
      if (isFox(t) && betterTrumpsOutstanding(view, t)) continue;
      return t;
    }
  }

  // Kurze Fehlfarbe zuerst (Void-Aufbau) und dort die stärkste Karte.
  if (fehlt.length > 0) {
    const bySuit = new Map<Suit, CardInstance[]>();
    for (const c of fehlt) {
      const list = bySuit.get(c.suit) ?? [];
      list.push(c);
      bySuit.set(c.suit, list);
    }
    const bestSuit = [...bySuit.entries()].sort((a, b) => {
      if (a[1].length !== b[1].length) return a[1].length - b[1].length;
      const topA = Math.max(...a[1].map((c) => cardPower(order, c)));
      const topB = Math.max(...b[1].map((c) => cardPower(order, c)));
      return topB - topA; // bei gleicher Kuerze: Farbe mit der staerksten Karte
    })[0]![0];
    const suitCards = bySuit.get(bestSuit as Suit)!;
    return suitCards.sort((a, b) => cardPower(order, b) - cardPower(order, a))[0]!;
  }

  // Nur noch Trümpfe: bei Laenge Auszug von oben, sonst den niedrigsten.
  return trumps.length >= 3 ? highestTrump(view, trumps) : lowestCard(view, options);
}

export function advancedCardScore(view: AiView, card: CardInstance): number {
  const { order } = view;
  let score = 0;
  const isTrump = order.isTrump(card);
  const currentEyes = view.currentTrick.reduce((sum, pc) => sum + cardEyes(pc.card), 0);
  const candidateTrick = view.currentTrick.length === 0
    ? [{ playerIdx: view.playerIdx, card }]
    : [...view.currentTrick, { playerIdx: view.playerIdx, card }];
  const winner = leadingCard(order, candidateTrick)?.playerIdx ?? view.playerIdx;
  const wins = winner === view.playerIdx;

  if (view.currentTrick.length > 0) {
    score += currentEyes * (wins ? 1.4 : 0.1);
    const currentWinner = leadingCard(order, view.currentTrick)?.playerIdx;
    const currentParty = currentWinner === undefined ? null : view.publicParties[currentWinner] ?? null;
    if (currentParty === view.party && currentWinner !== view.playerIdx && wins) score -= currentEyes + 22;
    if (currentParty !== null && currentParty !== view.party && wins) score += 18;
    if (currentEyes >= 15 && wins) score += 16;
    if (!wins && currentEyes >= 20) score -= 8;
  } else {
    if (card.rank === 'ass' && !isTrump) score += 13;
    if (card.rank === 'neun' || card.rank === 'bube') score += 7;
    if (isTrump) score -= 8;
  }

  if (isTrump) {
    const trumpRank = order.trumpKey(card)!;
    // Hohe Truempe sollen fuer spaetere sichere Stiche erhalten bleiben.
    score -= Math.max(0, 10 - trumpRank) * 1.8;
  }
  if (isFox(card) && isTrump) {
    const playersAfter = 4 - view.currentTrick.length - 1;
    const ledCard = view.currentTrick.length > 0 ? view.currentTrick[0]!.card : null;
    const risk = overRuffProbability(view, card, ledCard);
    if (!wins && playersAfter > 0) score -= 8 + 12 * risk; // Fuchs leicht fangbar
    if (wins && playersAfter > 0) score -= 25 * risk; // Fuchs riskiert überstochen zu werden
    if (wins && view.currentTrick.length === 0) score -= 15 * risk; // Fuchs-Risiko beim Führen
  }
  if (wins && view.currentTrick.length > 0) score += cardEyes(card) * 0.8;
  if (view.currentTrick.length === 0 && view.party !== null) {
    const knownCards = 48 - [...view.tricks.flat(), ...view.currentTrick].length - view.hand.length;
    score += knownCards * 0.01;
  }
  return score;
}

function chooseLead(view: AiView, options: CardInstance[], trumpsLeft: number): CardInstance {
  const { order, party } = view;
  const trumpOptions = options.filter((c) => order.isTrump(c));
  const fehlOptions = options.filter((c) => !order.isTrump(c));

  // Erster Stich: Re-Partei führt die Kreuz Dame, um den Partner zu finden.
  const kreuzDame = options.find((c) => c.suit === 'kreuz' && c.rank === 'dame');
  if (kreuzDame && view.tricks.length === 0 && party === 're') return kreuzDame;

  // Fuchs (Karo-Ass) führen, solange genug eigene Trümpfe zum Schutz da sind
  const fox = options.find((c) => c.suit === 'karo' && c.rank === 'ass' && order.isTrump(c));
  if (fox && trumpOptions.length >= 5 && !betterTrumpsOutstanding(view, fox)) return fox;

  // Hohe Fehlkarte (Ass) führen, wenn vermutlich niemand mehr stechen kann (nur noch wenige Trümpfe draußen)
  const aces = fehlOptions.filter((c) => c.rank === 'ass');
  if (aces.length > 0) {
    const anyTrumpsSeen = [...view.tricks.flat(), ...view.currentTrick].filter((pc) => view.order.isTrump(pc.card)).length;
    const trumpSlots = 26 * 2 - 2 * trumpsLeft; // grobe Annahme
    void trumpSlots;
    if (anyTrumpsSeen >= 40) return aces.sort((a, b) => order.fehlKey(b) - order.fehlKey(a))[0]!;
  }

  // Trumpf führen, wenn stark in Trumpf
  if (trumpOptions.length >= 5 && trumpsLeft >= 4) {
    return highestTrump(view, trumpOptions);
  }

  // Sonst: niedrige Karte abwerfen
  return lowestCard(view, options);
}

function chooseFollow(view: AiView, options: CardInstance[]): CardInstance {
  const { order } = view;
  const winning = options.filter((c) => wouldWin(view, c));
  const playersAfter = 4 - view.currentTrick.length - 1;
  const eyes = view.currentTrick.reduce((sum, pc) => sum + cardEyes(pc.card), 0);
  // Verschwendungsschutz: Fuchs/Hochtrümpfe nur ohne Gefahr dahinter einsetzen
  const safeWinning = playersAfter > 0
    ? winning.filter((c) => !isWastefulTrump(view, c, playersAfter, eyes, view.currentTrick[0]!.card))
    : winning;
  const cheapWin = safeWinning.length > 0 ? lowestCard(view, safeWinning) : null;
  const led = view.currentTrick[0]!.card;

  // Bekannter Partner im Stich: nicht übernehmen, niedrigste Karte geben.
  const currentWinner = leadingCard(view.order, view.currentTrick)!.playerIdx;
  const currentWinnerParty = currentWinner === view.playerIdx ? view.party : (view.publicParties[currentWinner] ?? null);
  if (currentWinnerParty !== null && currentWinnerParty === view.party) {
    return lowestCard(view, options);
  }

  // Wenn wir nicht gewinnen können: niedrigste Karte geben
  if (!cheapWin) return lowestCard(view, options);

  // Eigener Stich mit viel Augen wäre gut; Fuchs nicht riskieren:
  // Karo-Ass im Stich mit Gegnern hinter uns → nur fangen, wenn wir sicher machen
  const playersAfter2 = 4 - view.currentTrick.length - 1;
  const foxInTrick = view.currentTrick.some((pc) => pc.card.suit === 'karo' && pc.card.rank === 'ass' && view.order.isTrump(pc.card));
  if (foxInTrick && playersAfter2 > 0) {
    // Sicherer Fang nur mit starkem Trumpf
    const strongWin = winning.filter((c) => !order.isTrump(c) || order.trumpKey(c)! <= 6);
    if (strongWin.length > 0) return lowestCard(view, strongWin);
    return lowestCard(view, options);
  }

  // Letzter Spieler: mit der günstigsten Gewinnkarte nehmen
  if (playersAfter === 0) return cheapWin;

  // Hohe Augen im Stich → nehmen; sonst nur mit sicherem Gewinn
  if (eyes >= 15) return cheapWin;

  const trumpLed = view.order.isTrump(led);
  if (trumpLed) {
    // Trumpf gefordert: Mit dem schwächsten ausreichenden Trumpf nehmen statt schenken.
    if (cheapWin) return cheapWin;
    return lowestCard(view, options);
  }
  return cheapWin;
}

function highestTrump(view: AiView, options: CardInstance[]): CardInstance {
  return options.filter((c) => view.order.isTrump(c)).sort((a, b) => view.order.trumpKey(a)! - view.order.trumpKey(b)!)[0]!;
}

function lowestCard(view: AiView, options: CardInstance[]): CardInstance {
  return [...options].sort((a, b) => {
    const ta = view.order.isTrump(a) ? 1 : 0;
    const tb = view.order.isTrump(b) ? 1 : 0;
    if (ta !== tb) return ta - tb; // Fehl zuerst abwerfen
    return cardPower(view.order, a) - cardPower(view.order, b);
  })[0]!;
}

// ---------- Ansagen ----------

export interface AiAnnouncementChoice {
  level: 're' | 'kontra' | 'tuck' | 'keine90' | 'keine60' | 'keine30' | 'schwarz';
}

export function chooseAnnouncement(allowed: string[], hand: CardInstance[], order: CardOrder, opponentEyes: number | null, ownPartyEyes: number | null, level: AiLevel = 'einfach'): AiAnnouncementChoice | null {
  const trumps = hand.filter((c) => order.isTrump(c)).length;
  const aces = hand.filter((c) => !order.isTrump(c) && c.rank === 'ass').length;
  const allowedSet = new Set(allowed);
  const pick = (l: AiAnnouncementChoice['level']) => (allowedSet.has(l) ? { level: l } : null);

  const highTrumps = hand.filter((c) => order.isTrump(c) && order.trumpKey(c)! <= 5).length;
  const strong = level !== 'einfach'
    ? highTrumps >= 2 && (trumps >= 5 || aces >= 2)
    : trumps >= 6 || (trumps >= 5 && aces >= 2);
  // Sottrum: Tuck nur bei sehr starkem Blatt (gewünscht: selten, abgewogen)
  const veryStrong = highTrumps >= 3 && trumps >= 6 && aces >= 1;
  if (allowedSet.has('tuck') && level !== 'einfach' && veryStrong) return pick('tuck');
  // Re nur mit Substanz (es verdoppelt erneut)
  if (allowedSet.has('re') && strong) return pick('re');
  if (allowedSet.has('kontra') && strong) return pick('kontra');

  if (ownPartyEyes !== null && opponentEyes !== null) {
    const margin = level !== 'einfach' ? 10 : 0;
    if (allowedSet.has('keine90') && opponentEyes < 30 - margin && ownPartyEyes > 100 + margin) return pick('keine90');
    if (allowedSet.has('keine60') && opponentEyes < 15 - margin / 2 && ownPartyEyes > 130 + margin) return pick('keine60');
    if (allowedSet.has('keine30') && opponentEyes < 10 && ownPartyEyes > 160 + margin) return pick('keine30');
  }
  return null;
}

// ---------- Vorbehalte ----------

export function chooseVorbehalt(hand: CardInstance[], order: CardOrder, opts: { pflichtsoloPossible: boolean; lustsoloPossible: boolean; forcedPflichtsolo: boolean }, level: AiLevel = 'einfach'): 'gesund' | 'pflichtsolo' | 'lustsolo' | 'hochzeit' {
  const kreuzDamen = hand.filter((c) => c.suit === 'kreuz' && c.rank === 'dame').length;
  const trumps = hand.filter((c) => order.isTrump(c)).length;
  const fehltAces = hand.filter((c) => !order.isTrump(c) && c.rank === 'ass').length;
  // Hochtrümpfe: Herz 10 + Damen + ♦D – sie sichern Stiche und Trumpfkontrolle
  const topTrumps = hand.filter((c) => order.isTrump(c) && order.trumpKey(c)! <= 4).length;
  if (opts.forcedPflichtsolo) return 'pflichtsolo';
  if (kreuzDamen === 2) return 'hochzeit';
  if (level === 'einfach') {
    if (opts.pflichtsoloPossible && trumps >= 9 && fehltAces >= 1) return 'pflichtsolo';
    if (opts.lustsoloPossible && trumps >= 10) return 'lustsolo';
    return 'gesund';
  }
  // Solos nur mit echtem Material ansagen – sonst "gesund" und ggf. später vorgeführt.
  const soloWorthy = trumps >= 11 || (trumps >= 9 && topTrumps >= 3) || (trumps >= 9 && fehltAces >= 2);
  if (opts.pflichtsoloPossible && soloWorthy) return 'pflichtsolo';
  const lustWorthy = trumps >= 12 || (trumps >= 10 && topTrumps >= 3);
  if (opts.lustsoloPossible && lustWorthy) return 'lustsolo';
  return 'gesund';
}

/** Bewertet, wie viele sichere Stiche eine Soloart verspricht. */
function soloQuality(hand: CardInstance[], kind: 'farbsolo' | 'damensolo' | 'bubensolo' | 'fleischlos' | 'grand', suit?: 'kreuz' | 'pik' | 'herz' | 'karo'): number {
  const damen = hand.filter((c) => c.rank === 'dame').length;
  const buben = hand.filter((c) => c.rank === 'bube').length;
  const fehltAces = hand.filter((c) => c.rank === 'ass' && !(kind === 'farbsolo' && c.suit === suit)).length;
  switch (kind) {
    case 'damensolo':
      return damen * 2.2 + fehltAces * 1.5; // jede Dame = Trumpfstich-Chance
    case 'bubensolo':
      return buben * 2.2 + fehltAces * 1.5;
    case 'grand': {
      // Nur Damen+Buben sind Trumpf: ohne Ehren aussichtslos, viele Ehren stark
      const ehren = damen + buben;
      if (ehren < 2) return -10;
      return ehren * 2.8 + fehltAces * 1.5;
    }
    case 'fleischlos': {
      const aces = hand.filter((c) => c.rank === 'ass').length;
      return aces >= 4 ? aces * 3 : -10; // Fleischloser braucht Asse
    }
    case 'farbsolo': {
      const s = suit ?? 'karo';
      const baseTrumps = hand.filter((c) => c.rank === 'dame' || c.rank === 'bube' || (c.suit === 'herz' && c.rank === 'zehn')).length;
      const suitCards = hand.filter((c) => c.suit === s).length;
      const suitHigh = hand.filter((c) => c.suit === s && (c.rank === 'ass' || c.rank === 'zehn')).length;
      const suitTop = hand.filter((c) => c.suit === s && (c.rank === 'dame' || c.rank === 'bube')).length;
      return damen * 1.2 + buben * 1.2 + suitCards * 1 + suitHigh * 1.5 + suitTop * 1.5 + fehltAces * 1.5;
    }
  }
}

export function chooseTaufen(hand: CardInstance[], hasHochzeit: boolean, level: AiLevel = 'einfach', soloKinds: readonly ('farbsolo' | 'damensolo' | 'bubensolo' | 'fleischlos' | 'grand')[] = ['farbsolo', 'damensolo', 'bubensolo', 'fleischlos']): { type: 'hochzeit' } | { type: 'solo'; solo: 'farbsolo' | 'damensolo' | 'bubensolo' | 'fleischlos' | 'grand'; suit?: 'kreuz' | 'pik' | 'herz' | 'karo' } {
  if (hasHochzeit) return { type: 'hochzeit' };
  const damen = hand.filter((c) => c.rank === 'dame').length;
  const buben = hand.filter((c) => c.rank === 'bube').length;
  if (level === 'einfach') {
    if (damen >= 6) return { type: 'solo', solo: 'damensolo' };
    if (buben >= 6) return { type: 'solo', solo: 'bubensolo' };
    return { type: 'solo', solo: 'farbsolo', suit: 'karo' };
  }
  // Soloart nach sicherem Material wählen (TSR 4.1.4: Taufen der Soloart).
  const suits: Array<'kreuz' | 'pik' | 'herz' | 'karo'> = ['kreuz', 'pik', 'herz', 'karo'];
  const candidates: { kind: 'farbsolo' | 'damensolo' | 'bubensolo' | 'fleischlos' | 'grand'; suit?: 'kreuz' | 'pik' | 'herz' | 'karo'; q: number }[] = [
    ...(soloKinds.includes('farbsolo') ? suits.map((s) => ({ kind: 'farbsolo' as const, suit: s, q: soloQuality(hand, 'farbsolo', s) })) : []),
    ...(soloKinds.includes('damensolo') ? [{ kind: 'damensolo' as const, q: soloQuality(hand, 'damensolo') }] : []),
    ...(soloKinds.includes('bubensolo') ? [{ kind: 'bubensolo' as const, q: soloQuality(hand, 'bubensolo') }] : []),
    ...(soloKinds.includes('fleischlos') ? [{ kind: 'fleischlos' as const, q: soloQuality(hand, 'fleischlos') }] : []),
    ...(soloKinds.includes('grand') ? [{ kind: 'grand' as const, q: soloQuality(hand, 'grand') }] : []),
  ];
  const best = candidates.sort((a, b) => b.q - a.q)[0]!;
  return { type: 'solo', solo: best.kind, suit: best.kind === 'farbsolo' ? best.suit : undefined };
}

export { cardId };
