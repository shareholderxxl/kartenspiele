/**
 * Mau-Mau-KI in drei Stufen:
 * - 'einfach': legt die billigste passende Karte, behält Effektkarten
 * - 'fortgeschritten': Mau-Druck, Effekt-Management, Wunschfarbe nach Resthand
 * - 'experte': Monte-Carlo-Rollouts der Restpartie (Determinisierung)
 */
import type { AiLevel, CardInstance, Suit } from '@spiel/shared';
import { cardId, cardValue, fullDeck } from './cards';
import type { MauMauGame } from './game';
import type { MauMauAction } from './types';

export interface MauAiOpt {
  rng: () => number;
  samples?: number;
  budgetMs?: number;
}

const EFFECT = new Set(['sieben', 'acht', 'bube', 'neun', 'ass']);

function isEffect(c: CardInstance): boolean {
  return EFFECT.has(c.rank);
}

function countBySuit(hand: CardInstance[]): Record<string, number> {
  const m: Record<string, number> = {};
  for (const c of hand) if (c.rank !== 'bube') m[c.suit] = (m[c.suit] ?? 0) + 1;
  return m;
}

/** Wunschfarbe: die häufigste eigene Farbe (Buben zählen nicht). */
export function chooseWish(hand: CardInstance[]): Suit {
  const m = countBySuit(hand);
  const best = Object.entries(m).sort((a, b) => b[1] - a[1])[0];
  return (best?.[0] as Suit) ?? 'karo';
}

/** Heuristik-Politik (teilen KI-Stufen und Rollouts). */
export function policyAktion(g: MauMauGame, seat: number, rng: () => number): MauMauAction {
  const hand = g.hands[seat]!;
  const legal = g.playable(seat);

  if (g.nachZiehen) {
    // Gezogene Karte behalten ist selten sinnvoll – legen, wenn sie nicht
    // eine wertvolle Effektkarte verbrennt; sonst passen.
    const c = g.nachZiehen;
    if (c.rank === 'bube' && hand.filter((h) => h.rank === 'bube').length === 1 && hand.length > 2) {
      return { type: 'pass' };
    }
    return { type: 'play', cardId: cardId(c), ...(c.rank === 'bube' ? { wish: chooseWish(hand) } : {}), ...mauFlags(hand) };
  }

  if (g.pendingDraw > 0) {
    const sieben = legal.filter((c) => c.rank === 'sieben');
    if (sieben.length > 0) return { type: 'play', cardId: cardId(sieben[0]!), ...mauFlags(hand) };
    return { type: 'draw' };
  }

  if (legal.length === 0) return { type: 'draw' };

  // Druck: wenn ein Gegner fast fertig ist, Effektkarten sofort ausspielen
  const gegnerFertig = g.hands.some((h, i) => i !== seat && h.length <= 2);
  const nichtEffekt = legal.filter((c) => !isEffect(c));
  const pool = nichtEffekt.length > 0 && !gegnerFertig ? nichtEffekt : legal;

  // Billigste Karte (Wert + Effektstärke), Buben zuletzt
  const gewicht = (c: CardInstance): number => {
    let w = cardValue(c);
    if (c.rank === 'bube') w += 30;
    if (c.rank === 'sieben') w += 10;
    if (c.rank === 'acht') w += 8;
    return w;
  };
  const karte = [...pool].sort((a, b) => gewicht(a) - gewicht(b))[0]!;
  return {
    type: 'play',
    cardId: cardId(karte),
    ...(karte.rank === 'bube' ? { wish: chooseWish(hand) } : {}),
    ...mauFlags(hand),
  };
}

function mauFlags(hand: CardInstance[]): { mau?: boolean; mauMau?: boolean } {
  if (hand.length === 2) return { mau: true };
  if (hand.length === 1) return { mauMau: true };
  return {};
}

/** Alle wählbaren Aktionen (für Rollouts). */
export function kandidaten(g: MauMauGame, seat: number): MauMauAction[] {
  const hand = g.hands[seat]!;
  const legal = g.playable(seat);
  const out: MauMauAction[] = [];
  if (g.nachZiehen) {
    const c = g.nachZiehen;
    out.push({ type: 'play', cardId: cardId(c), ...(c.rank === 'bube' ? { wish: chooseWish(hand) } : {}), ...mauFlags(hand) });
    out.push({ type: 'pass' });
    return out;
  }
  for (const c of legal) {
    if (c.rank === 'bube') {
      for (const w of ['karo', 'herz', 'pik', 'kreuz'] as Suit[]) {
        out.push({ type: 'play', cardId: cardId(c), wish: w, ...mauFlags(hand) });
      }
    } else {
      out.push({ type: 'play', cardId: cardId(c), ...mauFlags(hand) });
    }
  }
  out.push({ type: 'draw' });
  return out;
}

/** Unbekannte Karten (Nachziehstapel + fremde Hände) für Determinisierung. */
function unseenPool(g: MauMauGame, seat: number): { pool: CardInstance[]; sizes: number[] } {
  const known = new Set<string>();
  for (const c of g.hands[seat]!) known.add(cardId(c));
  for (const c of g.discardPile) known.add(cardId(c));
  const pool: CardInstance[] = [];
  for (const c of fullDeck()) {
    if (!known.has(cardId(c))) pool.push(c);
  }
  const sizes = g.hands.map((h, i) => (i === seat ? 0 : h.length));
  return { pool, sizes };
}

/** Nutzen einer Runde aus Sicht seat: Sieg (+) bzw. Minus-Restpunkte. */
function nutzen(g: MauMauGame, seat: number): number {
  if (!g.result) return 0;
  return g.result.gewinner === seat ? 100 + g.result.scores[seat]! : g.result.scores[seat]!;
}

/** Monte-Carlo: spielt die Restpartie mit der Heuristik aus. */
function rollout(g0: MauMauGame, seat: number, action: MauMauAction, rng: () => number): number {
  const { pool, sizes } = unseenPool(g0, seat);
  // Fremde Hände sampeln, Rest wird zum Nachziehstapel
  const shuffled = [...pool];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = shuffled[i]!;
    shuffled[i] = shuffled[j]!;
    shuffled[j] = t;
  }
  const g = g0.clone();
  let at = 0;
  for (let s = 0; s < g.hands.length; s++) {
    if (s === seat) continue;
    g.hands[s] = shuffled.slice(at, at + sizes[s]!);
    at += sizes[s]!;
  }
  g.drawPile = shuffled.slice(at);
  try {
    g.apply(seat, action);
  } catch {
    return -999;
  }
  for (let guard = 0; guard < 200 && g.phase === 'spielen'; guard++) {
    const s = g.activePlayer;
    if (s === null) break;
    try {
      g.apply(s, policyAktion(g, s, rng));
    } catch {
      // Falls die Heuristik in eine Sackgasse läuft: abbrechen
      return nutzen(g, seat) * 0.3;
    }
  }
  return nutzen(g, seat);
}

export function chooseAktion(g: MauMauGame, seat: number, level: AiLevel, rng: () => number): MauMauAction {
  const legal = g.playable(seat);
  if (g.nachZiehen) {
    return policyAktion(g, seat, rng);
  }
  if (level === 'einfach' || level === 'fortgeschritten') {
    return policyAktion(g, seat, rng);
  }
  // Experte: Kandidaten per Rollout vergleichen
  const kands = kandidaten(g, seat);
  if (kands.length <= 1) return kands[0] ?? { type: 'draw' };
  const samples = 12;
  let best = kands[0]!;
  let bestVal = -Infinity;
  for (const k of kands) {
    let sum = 0;
    for (let i = 0; i < samples; i++) sum += rollout(g, seat, k, rng);
    const val = sum / samples;
    if (val > bestVal) {
      bestVal = val;
      best = k;
    }
  }
  void legal;
  return best;
}
