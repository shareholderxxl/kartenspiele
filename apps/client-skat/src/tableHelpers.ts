import type { CardInstance } from '@spiel/shared';
import { buildSkatOrder, type SkatAnnouncement, type SkatPublicState } from '@spiel/skat';

export const cardKeyOf = (c: { suit: string; rank: string; copy: number }): string => `${c.suit}-${c.rank}-${c.copy}`;

/** Trumpf-Reihenfolge einer Ansage als Karten-Keys (für Sortierung/Markierung). */
export function trumpKeysFor(ann: SkatAnnouncement | null): string[] {
  if (!ann || ann.kind === 'null') return [];
  const order = buildSkatOrder(
    ann.kind === 'farbe' ? 'farbe' : ann.kind,
    (ann.suit ?? null) as never,
  );
  return order.trumpList.map(([suit, rank]) => `${suit}-${rank}`);
}

/** Trümpfe zuerst (in Trumpf-Reihenfolge), dann Farben Kreuz -> Pik -> Herz -> Karo, je absteigend.
 *  Bei Nullspielen gilt die Rangfolge A > K > D > B > 10 > 9 > 8 > 7. */
export function sortHandForDisplay(hand: CardInstance[], trumpKeys: string[], klassisch = true): CardInstance[] {
  const trumpIdx = new Map<string, number>();
  trumpKeys.forEach((id, i) => trumpIdx.set(id, i));
  const suitOrder: Record<string, number> = { kreuz: 0, pik: 1, herz: 2, karo: 3 };
  const rankOrder: Record<string, number> = klassisch
    ? { ass: 0, zehn: 1, koenig: 2, dame: 3, bube: 4, neun: 5, acht: 6, sieben: 7 }
    : { ass: 0, koenig: 1, dame: 2, bube: 3, zehn: 4, neun: 5, acht: 6, sieben: 7 };
  return [...hand].sort((a, b) => {
    const ta = trumpIdx.get(`${a.suit}-${a.rank}`);
    const tb = trumpIdx.get(`${b.suit}-${b.rank}`);
    if (ta !== undefined && tb !== undefined) return ta - tb;
    if (ta !== undefined) return -1;
    if (tb !== undefined) return 1;
    if (suitOrder[a.suit] !== suitOrder[b.suit]) return suitOrder[a.suit]! - suitOrder[b.suit]!;
    return rankOrder[a.rank]! - rankOrder[b.rank]!;
  });
}

export function suitName(suit: string | undefined): string {
  return { kreuz: 'Kreuz', pik: 'Pik', herz: 'Herz', karo: 'Karo' }[suit ?? ''] ?? '';
}

/** Bezeichnung der Spielart (inkl. Hand/Ouvert/Ansagen). */
export function kindLabel(ann: SkatAnnouncement | null): string {
  if (!ann) return '';
  const base = ann.kind === 'farbe' ? `Farbspiel ${suitName(ann.suit)}`
    : ann.kind === 'grand' ? 'Grand'
    : ann.kind === 'null' ? 'Null'
    : 'Ramsch';
  const extras = [
    ann.hand && ann.kind !== 'ramschen' ? 'Hand' : null,
    ann.ouvert ? 'Ouvert' : null,
    ann.schneiderAngek && !ann.ouvert ? 'Schneider angesagt' : null,
    ann.schwarzAngek && !ann.ouvert ? 'Schwarz angesagt' : null,
  ].filter(Boolean).join(', ');
  return extras ? `${base} (${extras})` : base;
}

/** Status-Chips eines Sitzes (Alleinspieler, Kontra/Re, Ansage). */
export function chipsFor(state: SkatPublicState, i: number): { label: string; cls: string }[] {
  const chips: { label: string; cls: string }[] = [];
  if (state.declarer === i) {
    chips.push({ label: 'Alleinspieler', cls: 'chip-solo' });
  }
  if (state.kontra && state.declarer !== i) chips.push({ label: 'Kontra', cls: 'chip-kontra' });
  if (state.re && state.declarer === i) chips.push({ label: 'Re', cls: 'chip-re' });
  if (state.declarer === i && state.announcement) {
    chips.push({ label: kindLabel(state.announcement), cls: 'chip-absage' });
  }
  return chips;
}

/** Reizwert-Treppe für das Reiz-Panel (nur sichtbare Werte). */
export function reizStufen(von: number): number[] {
  const stufen = [18, 20, 22, 23, 24, 27, 30, 33, 35, 36, 40, 44, 45, 46, 48, 50, 54, 55, 59, 60, 63, 66, 70, 72, 77, 80, 84, 88, 90, 96, 100, 108, 120, 121, 132, 144, 168, 192, 216, 240, 264];
  return stufen.filter((v) => v >= von);
}

export function formatScore(n: number): string {
  return n > 0 ? `+${n}` : `${n}`;
}
