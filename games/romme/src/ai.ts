/**
 * Rommé-KI: ziehen (Ablage nur, wenn sie nützt), Meldungen auslegen,
 * anlegen, abwerfen (wertvolle Einzelkarten zuerst).
 */
import type { AiLevel, CardInstance } from '@spiel/shared';
import { cardId, cardValue, rankIndex } from './cards';
import { canLayoff, findMelds, meldValue } from './melds';
import type { RommeGame } from './game';
import type { RommeAction, RommeMeldung } from './types';

export interface RommeAiOpt {
  rng: () => number;
}

/** Hilft die Karte beim Melden (passt in eine Meldung oder ergänzt eine Lücke)? */
function hilfreich(game: RommeGame, seat: number, c: CardInstance): boolean {
  const hand = game.hands[seat]!.filter((h) => cardId(h) !== cardId(c));
  const melds = findMelds([...hand, c], game.profile);
  return melds.some((m) => m.cards.some((x) => cardId(x) === cardId(c)));
}

export function chooseAktion(game: RommeGame, seat: number, _level: AiLevel): RommeAction {
  const hand = game.hands[seat]!;
  const profile = game.profile;

  if (!game.hatGezogen) {
    // Ablage nur nehmen, wenn die Karte beim Melden hilft
    const top = game.discardPile.length > 1 || game.drawPile.length > 0 ? game.discardTop : null;
    if (top && hilfreich(game, seat, top)) {
      return { type: 'draw', from: 'discard' };
    }
    return { type: 'draw', from: 'stock' };
  }

  // 1) Anlegen an vorhandene Meldungen
  const alle = game.meldungen.flat();
  for (let i = 0; i < alle.length; i++) {
    const meld = alle[i]!;
    const anlegbar = hand.find((c) => canLayoff(c, meld, profile));
    if (anlegbar) {
      // Alle möglichen Anlagen nacheinander (vereinfacht: eine pro Zug,
      // bis auf den letzten Zug, wo alles auf einmal geht)
      const anlagen: RommeAction[] = [];
      const rest = [...hand];
      let idx = i;
      while (rest.length > 0) {
        const meld2 = game.meldungen.flat()[idx];
        if (!meld2) break;
        const c = rest.find((x) => canLayoff(x, meld2, profile));
        if (!c) break;
        anlagen.push({ type: 'layoff', cardId: cardId(c), meldIndex: idx });
        rest.splice(rest.findIndex((x) => cardId(x) === cardId(c)), 1);
      }
      void anlagen;
      return { type: 'layoff', cardId: cardId(anlegbar), meldIndex: i };
    }
  }

  // 2) Melden (inkl. Erstmeldung)
  const melds = findMelds(hand, profile);
  if (melds.length > 0) {
    const brauchtErst = game.meldungen[seat]!.length === 0;
    // Beste Meldung(en) wählen: höchster Wert, bei Erstmeldung Summe ≥ erstWert
    const gewichtet = [...melds].sort((a, b) => meldValue(b.cards, profile) - meldValue(a.cards, profile));
    const gewaehlt: RommeMeldung[] = [];
    const benutzt = new Set<string>();
    for (const m of gewichtet) {
      if (m.cards.some((c) => benutzt.has(cardId(c)))) continue;
      gewaehlt.push(m);
      for (const c of m.cards) benutzt.add(cardId(c));
      if (brauchtErst && meldValue(gewaehlt.flatMap((x) => x.cards), profile) >= profile.erstWert) break;
    }
    const wert = meldValue(gewaehlt.flatMap((x) => x.cards), profile);
    if (!brauchtErst || wert >= profile.erstWert) {
      return { type: 'meld', melds: gewaehlt.map((m) => m.cards.map(cardId)) };
    }
  }

  // 3) Abwerfen: teuerste unbrauchbare Karte
  const nutz = new Set<string>();
  for (const m of findMelds(hand, profile)) {
    for (const c of m.cards) nutz.add(cardId(c));
  }
  const abwurf = [...hand]
    .filter((c) => !nutz.has(cardId(c)))
    .sort((a, b) => cardValue(b, profile.jokerWert) - cardValue(a, profile.jokerWert))[0]
    ?? [...hand].sort((a, b) => cardValue(b, profile.jokerWert) - cardValue(a, profile.jokerWert))[0]!;
  return { type: 'discard', cardId: cardId(abwurf) };
}

/** Sortierung für die Anzeige: nach Farbe, dann Rang. */
export function sortHand(hand: CardInstance[]): CardInstance[] {
  const suitOrder: Record<string, number> = { kreuz: 0, pik: 1, herz: 2, karo: 3 };
  return [...hand].sort((a, b) => {
    if (a.rank === 'joker') return -1;
    if (b.rank === 'joker') return 1;
    if (suitOrder[a.suit] !== suitOrder[b.suit]) return suitOrder[a.suit]! - suitOrder[b.suit]!;
    return rankIndex(b.rank, true) - rankIndex(a.rank, true);
  });
}
