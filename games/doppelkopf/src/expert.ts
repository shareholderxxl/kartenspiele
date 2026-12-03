import type { Card, CardInstance, Suit } from '@spiel/shared';
import type { Party, SoloKind } from './types';
import { cardEyes, fullDeck, RANKS, SUITS } from './cards';
import { buildCardOrder, leadingCard, type CardOrder, type PlayedCard } from './order';
import { advancedCardScore, cardKey, cardPower, chooseCard, isFox, isWastefulTrump, overruffChoices, type AiAnnouncementChoice, type AiView } from './ai';
import { computeResult, type Claims, type GameCoreState, type TrickCore } from './scoring';

/**
 * KI-Stufe "Experte": Determinisierung + Monte-Carlo-Rollouts.
 * Die KI sieht keine echten gegnerischen Hände – sie sampelt plausible
 * Kartenverteilungen aus oeffentlich bekannten Informationen (gesehene Karten,
 * Void-Constraints durch Nichtbedienen) und bewertet jede legale Karte durch
 * simulierte Spielverlaeufe bis zum Spielende (Auswertung via computeResult).
 */

export interface ExpertClaims {
  re: Claims;
  kontra: Claims;
}

export interface ExpertInput {
  gameKind: 'normal' | 'soloLike';
  soloist: number | null;
  claims: ExpertClaims;
  /** Alle vier Parteien sind oeffentlich bekannt (z. B. Solo oder geklaerte Hochzeit). */
  partiesKnown?: boolean;
  rng?: () => number;
  samples?: number;
  budgetMs?: number;
  /** Verhaltensgewichtung der Samples (0 = aus): Ansagen/Staerkehinweise. */
  behaviorWeight?: number;
  /** Zufallsanteil in der Rollout-Politik (Robustheit gegen Menschen). */
  policyNoise?: number;
  /** Gewicht der Augen-Marge im Rollout-Score. */
  marginWeight?: number;
}

export interface SampledDeal {
  /** Index = Sitzplatz; der eigene Sitz enthaelt die echte Resthand. */
  hands: CardInstance[][];
  parties: Party[];
}

const isClubDame = (c: Card): boolean => c.suit === 'kreuz' && c.rank === 'dame';
const sameCard = (a: CardInstance, b: CardInstance): boolean =>
  a.suit === b.suit && a.rank === b.rank && a.copy === b.copy;

/** Alle Karten, die diese KI noch nicht gesehen hat (unbekannter Pool). */
export function unseenCards(view: AiView): CardInstance[] {
  const seen = new Map<string, number>();
  const bump = (c: Card) => seen.set(`${c.suit}-${c.rank}`, (seen.get(`${c.suit}-${c.rank}`) ?? 0) + 1);
  for (const c of view.hand) bump(c);
  for (const t of view.tricks) for (const pc of t) bump(pc.card);
  for (const pc of view.currentTrick) bump(pc.card);
  const pool: CardInstance[] = [];
  const ranks: readonly string[] = view.deck ? [...new Set(view.deck.map((c) => c.rank))] : RANKS;
  for (const suit of SUITS) {
    for (const rank of ranks) {
      const remainingCopies = 2 - (seen.get(`${suit}-${rank}`) ?? 0);
      for (let copy = 0; copy < remainingCopies; copy++) {
        pool.push({ suit, rank, copy: copy as 0 | 1 });
      }
    }
  }
  return pool;
}

/** Farben, die ein Spieler nachweislich nicht mehr halten kann (durch Abwurf bewiesen). */
function voidedSuites(view: AiView): Array<Set<'trump' | string>> {
  const voids: Array<Set<string>> = [0, 1, 2, 3].map(() => new Set());
  const tricks = [...view.tricks, ...(view.currentTrick.length > 0 ? [view.currentTrick] : [])];
  for (const t of tricks) {
    const led = view.order.suite(t[0]!.card);
    for (const pc of t.slice(1)) {
      const s = view.order.suite(pc.card);
      if (s !== led) voids[pc.playerIdx]!.add(led);
    }
  }
  return voids;
}

/** Verteilt den unbekannten Pool regelkonform auf die drei unbekannten Sitze. */
export function sampleDeal(view: AiView, input: ExpertInput): SampledDeal | null {
  const weight = input.behaviorWeight ?? 0;
  if (weight > 0) {
    // Verhaltensgewichtetes Rejection-Sampling: Spieler mit oeffentlicher
    // Kraeftemeldung (Re/Kontra) erhalten wahrscheinlicher trumpfstarke Blaetter.
    for (let attempt = 0; attempt < 4; attempt++) {
      const deal = sampleDealOnce(view, input);
      if (!deal) return null;
      const z = dealPlausibility(view, deal);
      const accept = 1 / (1 + Math.exp(-weight * z));
      if (attempt === 3 || (input.rng ?? Math.random)() < accept) return deal;
    }
  }
  return sampleDealOnce(view, input);
}

/** Stärke-Passung eines Deals zu den öffentlichen Stärkemeldungen. */
function dealPlausibility(view: AiView, deal: SampledDeal): number {
  let z = 0;
  for (let i = 0; i < 4; i++) {
    if (i === view.playerIdx) continue;
    const claimed = view.publicParties[i] === 're' || view.publicParties[i] === 'kontra';
    if (!claimed) continue;
    const trumps = deal.hands[i]!.filter((c) => view.order.isTrump(c)).length;
    z += (trumps - 8) * 0.5;
  }
  return z;
}

function sampleDealOnce(view: AiView, input: ExpertInput): SampledDeal | null {
  const order = view.order;
  const rng = input.rng ?? Math.random;
  let pool = unseenCards(view);
  const voids = voidedSuites(view);

  const target: number[] = [0, 1, 2, 3].map((i) => {
    const inTrick = view.currentTrick.some((pc) => pc.playerIdx === i);
    return 12 - view.tricks.length - (inTrick ? 1 : 0);
  });
  target[view.playerIdx] = 0;

  // Bekannte Parteien im Normalspiel: Die Kreuz Damen stecken in den (versteckten)
  // Haenden der Re-Spieler. In Solos sind ♣D normale Trumpfkarten und bleiben im Pool!
  if (input.partiesKnown && input.gameKind === 'normal') {
    pool = pool.filter((c) => !isClubDame(c));
  }

  const hands: CardInstance[][] = [[], [], [], []];
  // Bekannte Parteien (TSR 5.5.1) muessen im Sample respektiert werden:
  // - "kontra"-Gesagte halten KEINE Kreuz Dame (harte Constraint).
  // - "re"-Gesagte ohne gelegte Dame: eine ungesehene ♣D erzwingen.
  // - Wer eine ♣D gelegt hat, kann die zweite nur in einer Hochzeit halten
  //   (dann ist die Partie bekannt) -> zweite Dame aus dem Sample ausschliessen.
  let excludeClubDameFor: number[] = [];
  if (!input.partiesKnown && input.gameKind === 'normal') {
    for (let i = 0; i < 4; i++) {
      if (i === view.playerIdx) continue;
      const playedDame = [...view.tricks.flat(), ...view.currentTrick].some(
        (pc) => pc.playerIdx === i && isClubDame(pc.card),
      );
      if (view.publicParties[i] === 'kontra') {
        excludeClubDameFor.push(i); // Ansage beweist: keine Kreuz Dame im Blatt
        continue;
      }
      if (view.publicParties[i] !== 're') continue;
      if (playedDame) {
        // Sie halten die zweite Dame eventuell selbst -> aus deren Sample ausschliessen.
        excludeClubDameFor.push(i);
        continue;
      }
      const idx = pool.findIndex((c) => isClubDame(c));
      if (idx >= 0) {
        hands[i]!.push(pool[idx]!);
        pool.splice(idx, 1);
        target[i] = Math.max(0, target[i]! - 1);
      }
    }
  }

  const sizes = [...target];
  const remaining = [...pool];
  // Am einschränktesten Spieler zuerst befüllen, damit Void-Constraints immer erfüllbar sind.
  const constrainedFirst = [0, 1, 2, 3]
    .filter((i) => i !== view.playerIdx && sizes[i]! > 0)
    .sort((a, b) => voids[b]!.size - voids[a]!.size);
  for (const i of constrainedFirst) {
    const exclDame = excludeClubDameFor.includes(i);
    for (let k = 0; k < sizes[i]!; k++) {
      let allowed = remaining.filter(
        (c) => !voids[i]!.has(order.suite(c)) && !(exclDame && isClubDame(c)),
      );
      if (allowed.length === 0) allowed = remaining.filter((c) => !(exclDame && isClubDame(c))); // Void relaxieren, Ansage bleibt hart
      if (allowed.length === 0) return null;
      const pick = allowed[Math.floor(rng() * allowed.length)]!;
      remaining.splice(remaining.findIndex((c) => c.suit === pick.suit && c.rank === pick.rank && c.copy === pick.copy), 1);
      hands[i]!.push(pick);
    }
  }
  if (remaining.length > 0) return null;

  const parties: Party[] = [0, 1, 2, 3].map((i) => {
    if (input.gameKind === 'soloLike') return i === input.soloist ? 're' : 'kontra';
    if (i === view.playerIdx && view.party !== null) return view.party; // eigene Partei ist bekannt
    if (view.publicParties[i] !== null) return view.publicParties[i]!; // Ansagen/Gelegtes: harte Partei
    if (input.partiesKnown) return view.publicParties[i] ?? 'kontra';
    const playedDame = [...view.tricks.flat(), ...view.currentTrick].some(
      (pc) => pc.playerIdx === i && isClubDame(pc.card),
    );
    if (playedDame) return 're';
    return hands[i]!.some(isClubDame) ? 're' : 'kontra';
  });
  return { hands, parties };
}

function legalInTrick(order: CardOrder, trick: PlayedCard[], hand: CardInstance[]): CardInstance[] {
  const playable = hand.filter((c) => {
    if (trick.length === 0) return true;
    const led = order.suite(trick[0]!.card);
    const canFollow = hand.some((h) => order.suite(h) === led);
    return !canFollow || order.suite(c) === led;
  });
  return playable.length > 0 ? playable : [...hand];
}

interface RolloutOutcome {
  result: ReturnType<typeof computeResult>;
  reEyes: number;
  kontraEyes: number;
  reTricks: number;
  kontraTricks: number;
  parties: Party[];
}

/**
 * Spielt einen gesampelten Deal zu Ende. Ist `candidate` gesetzt, wird dieser Zug
 * fixiert (Kartenbewertung); sonst spielt der eigene Sitz per Politik weiter
 * (Ansage-Bewertung ohne festen Zug).
 */
function rolloutToResult(
  view: AiView,
  deal: SampledDeal,
  input: ExpertInput,
  candidate: CardInstance | null,
): RolloutOutcome | null {
  const order = view.order;
  const myHand = candidate ? view.hand.filter((c) => !sameCard(c, candidate)) : [...view.hand];
  const hands: CardInstance[][] = [0, 1, 2, 3].map((i) =>
    i === view.playerIdx ? myHand : [...deal.hands[i]!],
  );
  const parties = deal.parties;
  const tricks: PlayedCard[][] = view.tricks.map((t) => [...t]);
  let current: PlayedCard[] = candidate
    ? [...view.currentTrick, { playerIdx: view.playerIdx, card: candidate }]
    : [...view.currentTrick];
  let turn = candidate ? (view.activePlayer + 1) % 4 : view.activePlayer;
  let guard = 0;

  // P1: remaining-Map je Sitz (was der Sitz noch nicht gesehen hat). Das Fuchs-
  // und Void-Wahrscheinlichkeitsmodell braucht diese Map auch in Rollouts –
  // ohne sie waere die Fuchs-Disziplin in der Simulation deaktiviert.
  const remainingBySeat = [0, 1, 2, 3].map((i) => {
    const m = new Map<string, number>();
    for (const c of fullDeck()) {
      const k = cardKey(c);
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    const remove = (c: Card) => m.set(cardKey(c), Math.max(0, (m.get(cardKey(c)) ?? 0) - 1));
    for (const t of tricks) for (const pc of t) remove(pc.card);
    for (const pc of current) remove(pc.card);
    for (const c of hands[i]!) remove(c);
    return m;
  });
  const notePlayed = (c: Card) => {
    for (const m of remainingBySeat) m.set(cardKey(c), Math.max(0, (m.get(cardKey(c)) ?? 0) - 1));
  };

  while (tricks.length < 12 && guard++ < 300) {
    while (current.length < 4) {
      const hand = hands[turn]!;
      const playable = legalInTrick(order, current, hand);
      const simView: AiView = {
        order,
        hand: hand,
        currentTrick: current,
        tricks: tricks,
        activePlayer: turn,
        playerIdx: turn,
        party: parties[turn]!,
        remaining: remainingBySeat[turn]!,
        publicParties: parties,
        gameKind: input.gameKind,
      };
      const noise = input.policyNoise ?? 0;
      const choice = noise > 0 && (input.rng ?? Math.random)() < noise
        ? playable[Math.floor((input.rng ?? Math.random)() * playable.length)]!
        : chooseCard(simView, 'fortgeschritten');
      const idx = hand.findIndex((c) => sameCard(c, choice));
      const chosen = idx >= 0 ? hand[idx]! : playable[0]!;
      hands[turn] = hand.filter((c) => !sameCard(c, chosen));
      current.push({ playerIdx: turn, card: chosen });
      notePlayed(chosen);
      if (current.length < 4) {
        turn = (turn + 1) % 4;
      } else {
        tricks.push(current);
        current = [];
        turn = leadingCard(order, tricks[tricks.length - 1]!)!.playerIdx;
        break; // Stich abgeschlossen: aeussere Schleife entscheidet ueber Fortsetzung
      }
    }
  }
  if (tricks.length < 12) return null;

  const allTricks: TrickCore[] = tricks.map((t) => {
    const lead = leadingCard(order, t)!;
    return {
      winner: lead.playerIdx,
      eyes: t.reduce((sum, pc) => sum + cardEyes(pc.card), 0),
      winningCard: { suit: lead.card.suit, rank: lead.card.rank },
      cards: t.map((pc) => ({ playerIdx: pc.playerIdx, suit: pc.card.suit, rank: pc.card.rank })),
    };
  });
  const core: GameCoreState = {
    kind: input.gameKind,
    soloist: input.soloist,
    reEyes: allTricks.reduce((s, t) => s + (parties[t.winner] === 're' ? t.eyes : 0), 0),
    kontraEyes: allTricks.reduce((s, t) => s + (parties[t.winner] === 'kontra' ? t.eyes : 0), 0),
    tricks: allTricks,
    claims: input.claims,
    partyOf: (i: number) => parties[i]!,
  };
  const result = computeResult(core, ['', '', '', '']);
  return {
    result,
    reEyes: core.reEyes,
    kontraEyes: core.kontraEyes,
    reTricks: allTricks.filter((t) => parties[t.winner] === 're').length,
    kontraTricks: allTricks.filter((t) => parties[t.winner] === 'kontra').length,
    parties,
  };
}

function simulate(view: AiView, candidate: CardInstance, deal: SampledDeal, input: ExpertInput): number {
  const out = rolloutToResult(view, deal, input, candidate);
  if (!out) return 0;
  const myParty = out.parties[view.playerIdx]!;
  const partyPoints = out.result.scores.reduce((sum, s, i) => sum + (out.parties[i] === myParty ? (s ?? 0) : 0), 0);
  // P3: feineres Gefälle bei haeufigen Punkte-Gleichstaenden (Augen-Marge als Tiebreaker)
  const margin = myParty === 're' ? out.reEyes - out.kontraEyes : out.kontraEyes - out.reEyes;
  return partyPoints + margin * (input.marginWeight ?? 0.05);
}

export type { RolloutOutcome };

/**
 * Experten-Entscheidung: Fuer jede legale Karte werden gemeinsame Samples
 * (determinisierte Verteilungen, Common Random Numbers) simuliert.
 */
export function chooseCardExpert(view: AiView, input: ExpertInput): CardInstance {
  const options = legalInTrick(view.order, view.currentTrick, view.hand);
  if (options.length <= 1) return options[0] ?? view.hand[0]!;
  const rng = input.rng ?? Math.random;
  const maxSamples = input.samples ?? 60;
  const deadline = Date.now() + (input.budgetMs ?? 250);

  // Stichkontroll-Veto – drei Faelle:
  // - Bekannter Gegner: risiko-gerecht ueberstechen (schwaechster haltbarer
  //   Trumpf), Fuchs-Disziplin bleibt erhalten; die Simulation waehlt darunter.
  // - Bekannter Partner: Stich NICHT uebernehmen – nur schmieren/abwerfen;
  //   erst wenn das Bedienen ausschliesslich Gewinnkarten erzwingt, bleiben
  //   alle legalen Karten.
  // - Unklarer Gewinner: keine Vorgabe – die Simulation entscheidet (sie
  //   kennt pro Sample die echten Parteien, Infertion ueber Kreuz-Damen/Ansagen).
  const leadingCardNow = view.currentTrick.length > 0 ? leadingCard(view.order, view.currentTrick) : null;
  const currentWinnerParty = leadingCardNow
    ? (leadingCardNow.playerIdx === view.playerIdx ? view.party : (view.publicParties[leadingCardNow.playerIdx] ?? null))
    : null;
  const playersAfter = 4 - view.currentTrick.length - 1;
  const trickEyes = view.currentTrick.reduce((sum, pc) => sum + cardEyes(pc.card), 0);
  let candidates = options.map((card) => ({
    card,
    key: `${card.suit}-${card.rank}-${card.copy}`,
  }));
  // Nur beim FOLGEN relevant (beim Ausspielen gibt es keinen laufenden Stich)
  const following = view.currentTrick.length > 0;
  // Gewinnende Karten bestimmen (wouldWin: Gleichstaende wie Fuchs/Fuchs sind kein Gewinn)
  const winningCards = following
    ? options.filter((card) => {
        const lead = leadingCard(view.order, [...view.currentTrick, { playerIdx: view.playerIdx, card }]);
        return lead !== null && lead.card === card;
      })
    : [];
  const winningKeys = new Set(winningCards.map((card) => `${card.suit}-${card.rank}-${card.copy}`));

  // Partnerfall: Stich vom eigenen Partner nicht uebernehmen – nur schmieren/
  // abwerfen; wenn das Bedienen ausschliesslich Gewinnkarten erzwingt, bleiben
  // alle Kandidaten (Simulation waehlt die guenstigste Gewinnkarte).
  if (following && currentWinnerParty !== null && currentWinnerParty === view.party) {
    const discards = candidates.filter((c) => !winningKeys.has(c.key));
    if (discards.length > 0) candidates = discards;
  } else if (following && currentWinnerParty !== null && currentWinnerParty !== view.party) {
    // Bekannter Gegner: risiko-gerecht ueberstechen.
    const choices = overruffChoices(view, winningCards, trickEyes, playersAfter);
    if (choices.length > 0) {
      candidates = choices.map((card) => ({ card, key: `${card.suit}-${card.rank}-${card.copy}` }));
    } else if (winningCards.length > 0) {
      // Fuchs-/Risiko-Schonung: nicht stechen -> nur Abwuerfe zulassen
      const discards = candidates.filter((c) => !winningKeys.has(c.key));
      if (discards.length > 0) candidates = discards;
    }
  }
  // Unklarer Gewinner: bewusst KEIN Veto – die Simulation entscheidet zwischen
  // Mitnehmen und Abwerfen (sampleDeal zieht die echten Parteien aus den
  // öffentlichen Constraint und der Kreuz-Damen-Regel).

  // Fuchs niemals als Abwurf verschwenden, solange billigere Karten verfuegbar sind
  const withoutDiscardFox = candidates.filter((c) => !(isFox(c.card) && !winningKeys.has(c.key)));
  if (withoutDiscardFox.length > 0) candidates = withoutDiscardFox;

  // P5: Abwurf-Pruning – nicht-gewinnende Kandidaten je Farbe auf die zwei Extreme
  // (niedrigster Wert = guenstigster Abwurf, hoechste Augen = Schmieren) reduzieren.
  if (view.currentTrick.length > 0 && candidates.length > 5) {
    const winningKeys = new Set(
      candidates
        .filter((cand) => {
          const lead = leadingCard(view.order, [...view.currentTrick, { playerIdx: view.playerIdx, card: cand.card }]);
          return lead !== null && lead.card === cand.card;
        })
        .map((cand) => cand.key),
    );
    const bySuite = new Map<string, { card: CardInstance; key: string }[]>();
    for (const cand of candidates) {
      if (winningKeys.has(cand.key)) continue;
      const s = String(view.order.suite(cand.card));
      const arr = bySuite.get(s) ?? [];
      arr.push(cand);
      bySuite.set(s, arr);
    }
    const kept = candidates.filter((cand) => winningKeys.has(cand.key));
    // Der Augen-Kandidat (hochste Augen je Farbe) ist ein Schmieren-Kandidat:
    // nur sinnvoll, wenn ein Partner gewinnt oder der Gewinner unklar ist.
    // Gegen einen bekannten Gegner waere das reine Augen- und Trumpfverschwendung.
    const schmierenCase = currentWinnerParty === null || currentWinnerParty === view.party;
    for (const arr of bySuite.values()) {
      if (arr.length <= 2) {
        kept.push(...arr);
        continue;
      }
      const minPower = arr.reduce((a, b) => (cardPower(view.order, a.card) <= cardPower(view.order, b.card) ? a : b));
      const maxEyes = arr.reduce((a, b) => (cardEyes(a.card) >= cardEyes(b.card) ? a : b));
      kept.push(minPower);
      if (schmierenCase && maxEyes.key !== minPower.key) kept.push(maxEyes);
    }
    if (kept.length > 0) candidates = kept;
  }

  const scores = new Map<string, { sum: number; n: number }>();
  const rotate = <T>(arr: T[], k: number): T[] => (k === 0 ? arr : [...arr.slice(k), ...arr.slice(0, k)]);
  for (let s = 0; s < maxSamples; s++) {
    // P2: Der erste Durchgang laeuft garantiert vollstaendig (jeder Kandidat genau
    // ein Sample); danach wird rotiert gesampled, damit das Zeitbudget alle
    // Kandidaten gleichmaessig trifft.
    if (s > 0 && Date.now() > deadline) break;
    const deal = sampleDeal(view, input);
    if (!deal) continue;
    const order = rotate(candidates, s % candidates.length);
    for (const cand of order) {
      if (s > 0 && Date.now() > deadline) break;
      const value = simulate(view, cand.card, deal, input);
      const prev = scores.get(cand.key) ?? { sum: 0, n: 0 };
      prev.sum += value;
      prev.n += 1;
      scores.set(cand.key, prev);
    }
  }

  // Endauswahl: Simulation mit Heuristik-Beimischung (Epsilon). Die Simulation
  // dominiert, aber bei eng abgegebenen Kandidaten entscheidet advancedCardScore
  // (hoch = jetzt gut zu spielen: hohe Trümpfe geschont, Augen berücksichtigt).
  // Frueher war die Beimischung ein exakter Tie-Break mit ABSTEIGENDER Bedeutung –
  // der kippte genau in die Gegenrichtung und warf damit Hochtrümpfe vorzeitig
  // (Pik-Dame als Abwurf, Dame statt Bube beim Stechen etc.).
  const EPSILON = 0.05;
  const best = candidates
    .map((cand) => {
      const st = scores.get(cand.key);
      const simScore = st && st.n > 0 ? st.sum / st.n : null;
      const heuristic = advancedCardScore(view, cand.card);
      const score = simScore === null ? heuristic : simScore + EPSILON * heuristic;
      return { card: cand.card, score };
    })
    .sort((a, b) => b.score - a.score)[0]!;
  return best.card;
}



// ---------------------------------------------------------------------------
// Simulationsbasierte Ansagen (Experten-Stufe)
// ---------------------------------------------------------------------------

/** Ab welcher geschaetzten Stichproben-Siegwahrscheinlichkeit wird das Wort gesagt. */
const WORD_WIN_PROB = 0.60;
const TUCK_WIN_PROB = 0.72;
/** Maximale Ausfallwahrscheinlichkeit je Absage-Stufe. */
const ABSAGE_FAIL_PROB: Record<string, number> = { keine90: 0.30, keine60: 0.25, keine30: 0.20, schwarz: 0.12 };

/**
 * Ansage-/Absage-Entscheidung per Simulation: Es wird ein plausibler Deal gesampelt
 * und das Spiel zu Ende gespielt; daraus werden P(eigene Partei gewinnt) und
 * P(Gegner erreicht die jeweilige Absage-Stufe) geschaetzt.
 */
export function chooseAnnouncementExpert(view: AiView, input: ExpertInput, allowed: string[]): AiAnnouncementChoice | null {
  if (view.party === null || allowed.length === 0) return null;
  const allowedSet = new Set(allowed);
  const myParty = view.party;
  const samples = input.samples ?? 200;
  const deadline = Date.now() + (input.budgetMs ?? 400);
  let n = 0;
  let wins = 0;
  const fails: Record<string, number> = { keine90: 0, keine60: 0, keine30: 0, schwarz: 0 };

  for (let s = 0; s < samples; s++) {
    if (Date.now() > deadline) break;
    const deal = sampleDeal(view, input);
    if (!deal) continue;
    const out = rolloutToResult(view, deal, input, null);
    if (!out) continue;
    n++;
    if (out.result.winner === myParty) wins++;
    const oppEyes = myParty === 're' ? out.kontraEyes : out.reEyes;
    const oppTricks = myParty === 're' ? out.kontraTricks : out.reTricks;
    if (oppEyes >= 90) fails.keine90! += 1;
    if (oppEyes >= 60) fails.keine60! += 1;
    if (oppEyes >= 30) fails.keine30! += 1;
    if (oppTricks >= 1) fails.schwarz! += 1;
  }
  if (n === 0) return null;

  // Sottrum-Tuck: nur bei sehr hoher Siegwahrscheinlichkeit (gewünscht: selten)
  if (allowedSet.has('tuck') && wins / n >= TUCK_WIN_PROB) return { level: 'tuck' };
  const myWord = myParty === 're' ? 're' : 'kontra';
  // Re verdoppelt erneut – bewusst höhere Schwelle
  const schwelle = myWord === 're' ? WORD_WIN_PROB + 0.1 : WORD_WIN_PROB;
  if (allowedSet.has(myWord) && wins / n >= schwelle) return { level: myWord as 're' | 'kontra' };

  // Staerkste zutreffende Absage waehlen
  const levels: Array<'schwarz' | 'keine30' | 'keine60' | 'keine90'> = ['schwarz', 'keine30', 'keine60', 'keine90'];
  for (const level of levels) {
    if (!allowedSet.has(level)) continue;
    if (fails[level]! / n <= ABSAGE_FAIL_PROB[level]!) return { level };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Simulationsbasierte Solo-Bewertung (Vorbehalt/Taufen, Experten-Stufe)
// ---------------------------------------------------------------------------

export interface SoloEvaluation {
  winProb: number;
  ev: number;
  samples: number;
}

/** Spielt ein Solo (eigene Hand fix, 36 Restkarten gleichverteilt auf drei Gegner) durch. */
export function evaluateSolo(
  hand: CardInstance[],
  order: CardOrder,
  rng: () => number,
  samples: number,
  deadline: number,
): SoloEvaluation {
  const view: AiView = {
    order,
    hand: [...hand],
    currentTrick: [],
    tricks: [],
    activePlayer: 0,
    playerIdx: 0,
    party: 're',
    remaining: new Map(),
    publicParties: ['re', 'kontra', 'kontra', 'kontra'],
    gameKind: 'soloLike',
  };
  const input: ExpertInput = {
    gameKind: 'soloLike',
    soloist: 0,
    claims: { re: { wordSaid: false, absagen: [] }, kontra: { wordSaid: false, absagen: [] } },
    partiesKnown: true,
    rng,
  };
  let n = 0;
  let wins = 0;
  let ev = 0;
  for (let s = 0; s < samples; s++) {
    if (Date.now() > deadline) break;
    const deal = sampleDeal(view, input);
    if (!deal) continue;
    const out = rolloutToResult(view, deal, input, null);
    if (!out) continue;
    n++;
    const score = out.result.scores[0] ?? 0;
    ev += score;
    if (score > 0) wins++;
  }
  return { winProb: n > 0 ? wins / n : 0, ev: n > 0 ? ev / n : -Infinity, samples: n };
}

function soloCandidates(kinds?: readonly SoloKind[]): { kind: SoloKind; suit: Suit | null }[] {
  const suits: Suit[] = ['kreuz', 'pik', 'herz', 'karo'];
  const all: { kind: SoloKind; suit: Suit | null }[] = [
    ...suits.map((suit) => ({ kind: 'farbsolo' as SoloKind, suit })),
    { kind: 'damensolo', suit: null },
    { kind: 'bubensolo', suit: null },
    { kind: 'fleischlos', suit: null },
    { kind: 'grand', suit: null },
  ];
  return kinds ? all.filter((c) => kinds.includes(c.kind)) : all.filter((c) => c.kind !== 'grand');
}

function bestSoloEvaluation(
  hand: CardInstance[],
  rng: () => number,
  budgetMs: number,
  perVariant: number,
  kinds?: readonly SoloKind[],
): { kind: SoloKind; suit: Suit | null; res: SoloEvaluation } | null {
  const deadline = Date.now() + budgetMs;
  let best: { kind: SoloKind; suit: Suit | null; res: SoloEvaluation } | null = null;
  for (const cand of soloCandidates(kinds)) {
    if (Date.now() > deadline) break;
    const order = buildCardOrder(cand.kind, cand.suit);
    const res = evaluateSolo(hand, order, rng, perVariant, deadline);
    if (res.samples === 0) continue;
    if (!best || res.ev > best.res.ev) best = { ...cand, res };
  }
  return best;
}

/** Taufen: Soloart/Farbe mit dem hoechsten simulierten Erwartungswert. */
export function chooseTaufenExpert(
  hand: CardInstance[],
  hasHochzeit: boolean,
  opts: { rng?: () => number; budgetMs?: number; samplesPerVariant?: number; soloKinds?: readonly SoloKind[] } = {},
): { type: 'hochzeit' } | { type: 'solo'; solo: SoloKind; suit?: Suit } {
  if (hasHochzeit) return { type: 'hochzeit' };
  const best = bestSoloEvaluation(hand, opts.rng ?? Math.random, opts.budgetMs ?? 600, opts.samplesPerVariant ?? 60, opts.soloKinds);
  if (!best) return { type: 'solo', solo: 'farbsolo', suit: 'karo' };
  return { type: 'solo', solo: best.kind, suit: best.kind === 'farbsolo' ? (best.suit ?? 'karo') : undefined };
}

/** Vorbehalt: freiwilliges Pflicht-/Lustsolo nur bei positiver simulierter Aussicht. */
export function chooseVorbehaltExpert(
  hand: CardInstance[],
  opts: { pflichtsoloPossible: boolean; lustsoloPossible: boolean; forcedPflichtsolo: boolean; rng?: () => number; budgetMs?: number; samplesPerVariant?: number },
): 'gesund' | 'pflichtsolo' | 'lustsolo' | 'hochzeit' {
  if (opts.forcedPflichtsolo) return 'pflichtsolo';
  const kreuzDamen = hand.filter((c) => c.suit === 'kreuz' && c.rank === 'dame').length;
  if (kreuzDamen === 2) return 'hochzeit';
  if (!opts.pflichtsoloPossible && !opts.lustsoloPossible) return 'gesund';
  const best = bestSoloEvaluation(hand, opts.rng ?? Math.random, opts.budgetMs ?? 450, opts.samplesPerVariant ?? 45);
  if (!best) return 'gesund';
  if (opts.pflichtsoloPossible && best.res.winProb >= 0.52) return 'pflichtsolo';
  if (opts.lustsoloPossible && best.res.winProb >= 0.58) return 'lustsolo';
  return 'gesund';
}
