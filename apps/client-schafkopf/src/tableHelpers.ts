import type { CardInstance } from '@spiel/shared';
import { buildSchafkopfOrder, type SchafkopfAngebot, type SchafkopfPublicState } from '@spiel/schafkopf';

export const cardKeyOf = (c: { suit: string; rank: string; copy: number }): string => `${c.suit}-${c.rank}-${c.copy}`;

export function trumpKeysFor(angebot: SchafkopfAngebot | null): string[] {
  if (!angebot) return [];
  const order = buildSchafkopfOrder(angebot.kind, angebot.suit ?? null);
  return order.trumpList.map(([suit, rank]) => `${suit}-${rank}`);
}

/** Trümpfe zuerst, dann Fehl nach Eichel/Gras/Herz/Schellen, je absteigend. */
export function sortHandForDisplay(hand: CardInstance[], trumpKeys: string[]): CardInstance[] {
  const trumpIdx = new Map<string, number>();
  trumpKeys.forEach((id, i) => trumpIdx.set(id, i));
  const suitOrder: Record<string, number> = { kreuz: 0, pik: 1, herz: 2, karo: 3 };
  const rankOrder: Record<string, number> = { ass: 0, zehn: 1, koenig: 2, dame: 3, bube: 4, neun: 5, acht: 6, sieben: 7 };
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
  return { kreuz: 'Eichel', pik: 'Gras', herz: 'Herz', karo: 'Schellen' }[suit ?? ''] ?? '';
}

export function kindLabel(angebot: SchafkopfAngebot | null): string {
  if (!angebot) return '';
  const base = angebot.kind === 'rufspiel' ? `Rufspiel (${suitName(angebot.suit)})`
    : angebot.kind === 'farbsolo' ? `Farbsolo ${suitName(angebot.suit)}`
    : angebot.kind === 'farbwenz' ? `Farbwenz ${suitName(angebot.suit)}`
    : 'Wenz';
  return angebot.tout ? `${base} Tout` : base;
}

export function chipsFor(state: SchafkopfPublicState, i: number): { label: string; cls: string }[] {
  const chips: { label: string; cls: string }[] = [];
  if (state.declarer === i) chips.push({ label: 'Alleinspieler', cls: 'chip-solo' });
  if (state.partner !== null && state.partner === i && state.declarer !== i) chips.push({ label: 'Partner', cls: 'chip-re' });
  if (state.gerufen && state.angebot?.kind === 'rufspiel' && state.declarer !== i) {
    chips.push({ label: 'Gegenseite', cls: 'chip-kontra' });
  }
  if (state.kontra && state.declarer !== i && state.partner !== i) chips.push({ label: 'Kontra', cls: 'chip-kontra' });
  if (state.re && (state.declarer === i || state.partner === i)) chips.push({ label: 'Re', cls: 'chip-re' });
  return chips;
}

export function formatScore(n: number): string {
  return n > 0 ? `+${n}` : `${n}`;
}
