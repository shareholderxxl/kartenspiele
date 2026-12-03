/**
 * Schafkopf-Wertung nach dem Turniertarif der Schafkopfschule:
 * - Ziel: Spielerpartei 61 Augen (von 120), Gegenseite reichen 60.
 * - Schneider: Verlierer ≤ 30 Augen; Schwarz: eine Partei ohne Stich.
 * - Rufspiel ±1/±2/±3, Solo/Wenz ±6/±9/±12, Tout ±18, Sie ±24 (je Sitz).
 * - Kontra verdoppelt, Re verdoppelt erneut. Laufende werden angezeigt, aber
 *   im Punktespiel nicht zusätzlich gezahlt.
 */
import type { CardInstance, ScoreBreakdownItem } from '@spiel/shared';
import { cardEyes } from './cards';
import { buildSchafkopfOrder, trickWinner, type PlayedCard, type SchafkopfOrder } from './order';
import type { SchafkopfAngebot, SchafkopfGameKind, SchafkopfResult } from './types';

export interface TrickInfo {
  winner: number;
  eyes: number;
  cards: PlayedCard[];
}

type Stufe = 'normal' | 'schneider' | 'schwarz';

function tarif(kind: SchafkopfGameKind, tout: boolean, stufe: Stufe): number {
  if (tout) return 18;
  if (kind === 'rufspiel') return stufe === 'normal' ? 1 : stufe === 'schneider' ? 2 : 3;
  return stufe === 'normal' ? 6 : stufe === 'schneider' ? 9 : 12;
}

export function computeSchafkopfResult(input: {
  order: SchafkopfOrder;
  angebot: SchafkopfAngebot;
  declarer: number;
  /** Partner im Rufspiel (Halter der gerufenen Sau), sonst -1. */
  partner: number;
  declarerCards: CardInstance[];
  tricks: TrickInfo[];
  kontra: boolean;
  re: boolean;
}): SchafkopfResult {
  const { order, angebot, declarer, partner, declarerCards, tricks, kontra, re } = input;
  const spielerPartei = (seat: number): boolean =>
    seat === declarer || (angebot.kind === 'rufspiel' && seat === partner);

  const eyes = [0, 0, 0];
  const taken = [0, 0, 0];
  for (const t of tricks) {
    taken[t.winner] = (taken[t.winner] ?? 0) + 1;
    eyes[t.winner] = (eyes[t.winner] ?? 0) + t.eyes;
  }
  const spielerAugen = [0, 1, 2, 3].filter(spielerPartei).reduce((s, i) => s + (eyes[i] ?? 0), 0);
  const gegnerAugen = 120 - spielerAugen;
  const spielerStiche = [0, 1, 2, 3].filter(spielerPartei).reduce((s, i) => s + (taken[i] ?? 0), 0);

  const gewonnen = spielerAugen >= 61;
  const schneider = Math.min(spielerAugen, gegnerAugen) <= 30;
  const schwarz = spielerStiche === 0 || spielerStiche === tricks.length;
  const stufe: Stufe = schwarz ? 'schwarz' : schneider ? 'schneider' : 'normal';
  const toutVerloren = angebot.tout && tricks.some((t) => !spielerPartei(t.winner));
  const wert = toutVerloren ? 18 : tarif(angebot.kind, false, stufe);
  const faktor = (kontra ? 2 : 1) * (re ? 2 : 1);
  const laufende = countLaufende(order, declarerCards);

  // Turniertarif: Rufspiel je ±Wert (2 gegen 2), Solo/Wenz Alleinspieler ±Wert,
  // Gegner je ±Wert/3 (Summe 0). Tout-Verlust zählt vollen Tout-Wert.
  const scores = [0, 0, 0, 0];
  for (let i = 0; i < 4; i++) {
    const aufSiegerSeite = spielerPartei(i) === gewonnen;
    const betrag = angebot.kind === 'rufspiel' ? wert : (i === declarer ? wert : Math.round(wert / 3));
    scores[i] = (aufSiegerSeite ? betrag : -betrag) * faktor;
  }

  const breakdown: ScoreBreakdownItem[] = [
    { label: `Spiel (${angebot.kind}${angebot.tout ? ' Tout' : ''})`, value: wert, kind: 'base' },
  ];
  if (schneider) breakdown.push({ label: 'Schneider', value: 1, kind: 'special' });
  if (schwarz) breakdown.push({ label: 'Schwarz', value: 1, kind: 'special' });
  if (laufende > 0) breakdown.push({ label: `Laufende: ${laufende}`, value: 0, kind: 'special' });
  if (kontra) breakdown.push({ label: 'Kontra ×2', value: 0, kind: 'special' });
  if (re) breakdown.push({ label: 'Re ×2', value: 0, kind: 'special' });

  const details = [
    `${angebot.kind}${angebot.tout ? ' Tout' : ''}: ${gewonnen ? 'gewonnen' : 'verloren'} (${spielerAugen}:${gegnerAugen} Augen)`,
    schneider ? 'Schneider' : null,
    schwarz ? 'Schwarz' : null,
    laufende > 0 ? `${laufende} Laufende` : null,
    kontra ? 'Kontra' : null,
    re ? 'Re' : null,
  ].filter(Boolean) as string[];

  return {
    scores,
    details,
    breakdown,
    spielerAugen,
    gegnerAugen,
    gewonnen,
    schneider,
    schwarz,
    laufende,
    punkte: scores,
    declarer,
    angebot,
    partner,
    kontra,
    re,
    sie: false,
    ramsch: false,
    ramschVerlierer: -1,
  };
}

/** Laufende: lückenlose Trumpffolge ab dem höchsten Trumpf in der Hand. */
function countLaufende(order: SchafkopfOrder, declarerCards: CardInstance[]): number {
  const held = new Set(declarerCards.map((c) => `${c.suit}-${c.rank}`));
  let n = 0;
  for (const [s, r] of order.trumpList) {
    if (held.has(`${s}-${r}`)) n++;
    else break;
  }
  return n;
}

/** Ramsch: meisten Augen verliert (−30, je +10 – nullsummenkonform). */
export function computeSchafkopfRamsch(tricks: TrickInfo[]): SchafkopfResult {
  const eyes = [0, 0, 0];
  for (const t of tricks) eyes[t.winner] = (eyes[t.winner] ?? 0) + t.eyes;
  const verlierer = eyes.indexOf(Math.max(...eyes));
  const scores = [0, 1, 2, 3].map((i) => (i === verlierer ? -30 : 10));
  return {
    scores,
    details: [`Ramsch: Platz ${verlierer + 1} verliert mit ${eyes[verlierer]} Augen`],
    breakdown: [{ label: 'Ramsch', value: -30, kind: 'base' }],
    spielerAugen: 0,
    gegnerAugen: 0,
    gewonnen: false,
    schneider: false,
    schwarz: false,
    laufende: 0,
    punkte: scores,
    declarer: -1,
    angebot: { kind: 'rufspiel', tout: false },
    partner: -1,
    kontra: false,
    re: false,
    sie: false,
    ramsch: true,
    ramschVerlierer: verlierer,
  };
}

/** Sie: vier Ober + vier Unter – gewinnt ohne Ausspiel (24 Punkte). */
export function computeSchafkopfSie(declarer: number): SchafkopfResult {
  const scores = [0, 1, 2, 3].map((i) => (i === declarer ? 24 : -8));
  return {
    scores,
    details: [`Sie! Platz ${declarer + 1} legt auf (${scores[declarer]} Punkte)`],
    breakdown: [{ label: 'Sie', value: 24, kind: 'base' }],
    spielerAugen: 120,
    gegnerAugen: 0,
    gewonnen: true,
    schneider: true,
    schwarz: true,
    laufende: 8,
    punkte: scores,
    declarer,
    angebot: { kind: 'farbsolo', suit: 'herz', tout: false },
    partner: -1,
    kontra: false,
    re: false,
    sie: true,
    ramsch: false,
    ramschVerlierer: -1,
  };
}

export function orderFor(angebot: SchafkopfAngebot): SchafkopfOrder {
  return buildSchafkopfOrder(angebot.kind, angebot.suit ?? null);
}

export { cardEyes, trickWinner };
export type { PlayedCard };
