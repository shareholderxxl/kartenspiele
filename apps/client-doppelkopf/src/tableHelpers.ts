import type { CardInstance } from '@spiel/shared';
import type { PublicGameState } from '@spiel/doppelkopf';

export const cardKeyOf = (c: { suit: string; rank: string; copy: number }): string => `${c.suit}-${c.rank}-${c.copy}`;

/** Trumpf absteigend, dann Fehlfarben in fester Reihenfolge Kreuz -> Pik -> Herz (je absteigend, Neun zuletzt). */
export function sortHandForDisplay(hand: CardInstance[], trumpOrder: string[] | null): CardInstance[] {
  const trumpIdx = new Map<string, number>();
  (trumpOrder ?? []).forEach((id, i) => trumpIdx.set(id, i));
  const suitOrder: Record<string, number> = { kreuz: 0, pik: 1, herz: 2, karo: 3 };
  const rankOrder: Record<string, number> = { ass: 0, zehn: 1, koenig: 2, dame: 3, bube: 4, neun: 5 };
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

export function levelLabel(l: string): string {
  return { re: 'Re', kontra: 'Kontra', tuck: 'Tuck', keine90: 'keine 90', keine60: 'keine 60', keine30: 'keine 30', schwarz: 'schwarz' }[l] ?? l;
}

export function suitName(suit: string): string {
  return { kreuz: 'Kreuz', pik: 'Pik', herz: 'Herz', karo: 'Karo' }[suit] ?? '';
}

export function kindLabel(kind: string, suit: string | null): string {
  switch (kind) {
    case 'normal': return 'Normalspiel';
    case 'farbsolo': return `Farbsolo ${suitName(suit ?? '')}`;
    case 'damensolo': return 'Damensolo';
    case 'bubensolo': return 'Bubensolo';
    case 'grand': return 'Grand';
    case 'fleischloser':
    case 'fleischlos': return 'Fleischloser';
    default: return '';
  }
}

/** Ansage-/Status-Chips eines Sitzes (Solo, Hochzeit, Re/Kontra, Absagen). */
export function chipsFor(state: PublicGameState, i: number): { label: string; cls: string }[] {
  const chips: { label: string; cls: string }[] = [];
  if (state.gameKind && state.gameKind !== 'normal' && state.soloist === i) {
    chips.push({ label: 'Solist', cls: 'chip-solo' });
  }
  if (state.weddingState?.hochzeiter === i) {
    chips.push({ label: 'Hochzeit', cls: 'chip-solo' });
  }
  const reKnown = state.partyKnown[i] === 're';
  if (reKnown) {
    chips.push({ label: 'Re', cls: 'chip-re' });
  }
  for (const a of state.announcementsByPlayer ?? []) {
    if (a.playerIdx !== i) continue;
    if (a.level === 're' && reKnown) continue; // Re-Chip existiert bereits
    const cls = a.level === 're' ? 'chip-re' : a.level === 'kontra' ? 'chip-kontra' : 'chip-absage';
    chips.push({ label: levelLabel(a.level), cls });
  }
  return chips;
}
