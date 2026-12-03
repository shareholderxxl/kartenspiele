/**
 * Meldungslogik: Sequenzen (3+ gleiche Farbe, aufeinanderfolgend) und
 * Drillinge/Vierlinge (3+ gleicher Rang, verschiedene Farben). Joker sind
 * Ersatzkarten; Ass kann unten (A-2-3) oder oben (D-K-A) liegen.
 */
import type { CardInstance } from '@spiel/shared';
import { cardValue, rankIndex } from './cards';
import type { RommeMeldung, RommeProfile } from './types';

const isJoker = (c: CardInstance): boolean => c.rank === 'joker';

/** Ist diese Kartenkombination eine gültige Meldung? */
export function isValidMeld(cards: CardInstance[], profile: RommeProfile): RommeMeldung['kind'] | null {
  if (cards.length < 3) return null;
  const jokers = cards.filter(isJoker);
  const naturals = cards.filter((c) => !isJoker(c));
  if (naturals.length === 0) return null;

  // Reihe: gleicher Rang, verschiedene Farben
  const ranks = new Set(naturals.map((c) => c.rank));
  const suits = new Set(naturals.map((c) => c.suit));
  if (ranks.size === 1 && suits.size === naturals.length && naturals.length + jokers.length === cards.length) {
    return 'reihe';
  }

  // Folge: gleiche Farbe, aufeinanderfolgend
  const farben = new Set(naturals.map((c) => c.suit));
  if (farben.size !== 1) return null;
  const indices = naturals.map((c) => rankIndex(c.rank, true)).sort((a, b) => a - b);
  const eindeutig = new Set(indices).size === indices.length;
  if (!eindeutig) return null;
  const spanne = indices[indices.length - 1]! - indices[0]! + 1;
  if (spanne <= cards.length && spanne - naturals.length <= jokers.length) return 'folge';
  if (profile.assBeidseitig) {
    const alt = naturals.map((c) => rankIndex(c.rank, false)).sort((a, b) => a - b);
    const spanne2 = alt[alt.length - 1]! - alt[0]! + 1;
    if (new Set(alt).size === alt.length && spanne2 <= cards.length && spanne2 - naturals.length <= jokers.length) return 'folge';
  }
  return null;
}

/** Punktwert einer Meldung. */
export function meldValue(cards: CardInstance[], profile: RommeProfile): number {
  return cards.reduce((s, c) => s + cardValue(c, profile.jokerWert), 0);
}

/** Darf `card` an diese Meldung angelegt werden? */
export function canLayoff(card: CardInstance, meld: RommeMeldung, profile: RommeProfile): boolean {
  return isValidMeld([...meld.cards, card], profile) !== null;
}

/** Alle Meldungskandidaten einer Hand (für die KI). */
export function findMelds(hand: CardInstance[], profile: RommeProfile): RommeMeldung[] {
  const out: RommeMeldung[] = [];
  const jokers = hand.filter(isJoker);
  const naturals = hand.filter((c) => !isJoker(c));

  // Reihen (gleicher Rang, verschiedene Farben)
  const byRank = new Map<string, CardInstance[]>();
  for (const c of naturals) {
    const list = byRank.get(c.rank) ?? [];
    list.push(c);
    byRank.set(c.rank, list);
  }
  for (const [rank, list] of byRank) {
    void rank;
    const uniqueSuits = new Map<string, CardInstance>();
    for (const c of list) if (!uniqueSuits.has(c.suit)) uniqueSuits.set(c.suit, c);
    const pool = [...uniqueSuits.values()];
    for (let take = Math.min(pool.length, 4); take >= 3; take--) {
      for (let j = 0; j <= jokers.length; j++) {
        const total = take + j;
        if (total < 3 || total > 4) continue;
        const cards = [...pool.slice(0, take), ...jokers.slice(0, j)];
        if (isValidMeld(cards, profile) === 'reihe') {
          out.push({ kind: 'reihe', cards });
          break;
        }
      }
    }
  }

  // Folgen je Farbe (mit Joker als Lückenfüller)
  const bySuit = new Map<string, CardInstance[]>();
  for (const c of naturals) {
    const list = bySuit.get(c.suit) ?? [];
    list.push(c);
    bySuit.set(c.suit, list);
  }
  for (const [suit, list] of bySuit) {
    void suit;
    const sorted = [...list].sort((a, b) => rankIndex(b.rank, true) - rankIndex(a.rank, true));
    // Fenster über die Rangskala (1..14)
    const present = new Set(sorted.map((c) => rankIndex(c.rank, true)));
    for (let low = 1; low <= 12; low++) {
      for (let len = 3; low + len - 1 <= 14; len++) {
        const window: CardInstance[] = [];
        let gaps = 0;
        for (let r = low; r < low + len; r++) {
          const card = sorted.find((c) => rankIndex(c.rank, true) === r) ?? sorted.find((c) => rankIndex(c.rank, false) === r);
          if (card) window.push(card);
          else gaps++;
        }
        if (gaps === 0 && window.length === len) {
          if (isValidMeld(window, profile) === 'folge' && window.length >= 3) {
            out.push({ kind: 'folge', cards: window });
          }
        } else if (gaps > 0 && gaps <= jokers.length && window.length + gaps === len && len >= 3) {
          const cards = [...window, ...jokers.slice(0, gaps)];
          if (isValidMeld(cards, profile) === 'folge') {
            out.push({ kind: 'folge', cards });
          }
        }
      }
    }
  }

  // Duplikate/Teilmengen aussortieren (nur maximale Kandidaten behalten)
  const seen = new Set<string>();
  return out.filter((m) => {
    const key = m.cards.map((c) => `${c.suit}-${c.rank}-${c.copy}`).sort().join('|');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Punktsumme einer Erstmeldung muss den Schwellwert erreichen. */
export function erstmeldungOk(melds: RommeMeldung[], profile: RommeProfile): boolean {
  const total = melds.reduce((s, m) => s + meldValue(m.cards, profile), 0);
  return total >= profile.erstWert;
}
