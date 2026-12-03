import type { CardInstance } from '@spiel/shared';
import type { MauMauPublicState } from '@spiel/maumau';

export const cardKeyOf = (c: { suit: string; rank: string; copy: number }): string => `${c.suit}-${c.rank}-${c.copy}`;

/** Hand sortieren: nach Farbe (Kreuz/Pik/Herz/Karo), dann Rang absteigend. */
export function sortHandForDisplay(hand: CardInstance[]): CardInstance[] {
  const suitOrder: Record<string, number> = { kreuz: 0, pik: 1, herz: 2, karo: 3 };
  const rankOrder: Record<string, number> = { ass: 0, zehn: 1, koenig: 2, dame: 3, bube: 4, neun: 5, acht: 6, sieben: 7 };
  return [...hand].sort((a, b) => {
    if (suitOrder[a.suit] !== suitOrder[b.suit]) return suitOrder[a.suit]! - suitOrder[b.suit]!;
    return rankOrder[a.rank]! - rankOrder[b.rank]!;
  });
}

/** Aktive Hausregeln als Text für die Lobby. */
export function kindLabel(profile: MauMauPublicState['profile']): string {
  const schalter = [
    profile.neunRichtung ? '9 = Richtungswechsel' : null,
    profile.assNochmal ? 'Ass = nochmal' : null,
    profile.bubeAufBube ? 'Bube auf Bube' : null,
    profile.mauPflicht ? 'Mau-Pflicht' : 'keine Mau-Pflicht',
    `${profile.startKarten} Startkarten`,
  ].filter(Boolean);
  return schalter.join(' · ');
}

export function formatScore(n: number): string {
  return n > 0 ? `+${n}` : `${n}`;
}
