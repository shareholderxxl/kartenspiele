/**
 * Wertung nach Kern-Skatordnung (ISkO 2.5/5.3/5.4):
 * - Spielwert = Grundwert × (Spitzen + Gewinnstufen); Nullspiele: Festwerte.
 * - Gewinnstufen: Spiel, Hand, Schneider, Schwarz, Schneider/Schwarz angesagt
 *   (nur Hand), Ouvert (nur Hand; impliziert beide Ansagen).
 * - Schneider: Partei mit höchstens 30 Augen; Schwarz: Partei ohne Stich.
 * - Verloren: doppelt negativ; Überreizt: nächstes Grundwert-Vielfaches ≥ Reizwert.
 * - Kontra verdoppelt, Re verdoppelt erneut.
 * - Ramsch (Vereinsregel): Verlierer = meisten Augen, Wert 20 (−20 / je +10).
 */
import type { CardInstance, ScoreBreakdownItem } from '@spiel/shared';
import { cardEyes } from './cards';
import { GRUNDWERTE, NULL_WERTE, spitzen } from './bidding';
import { buildSkatOrder } from './order';
import type { SkatAnnouncement, SkatResult, TrumpSuit } from './types';

export interface TrickInfo {
  winner: number;
  eyes: number;
  cards: { playerIdx: number; card: CardInstance }[];
}

export interface WertungsInput {
  announcement: SkatAnnouncement;
  declarer: number;
  /** Handkarten + Skat des Alleinspielers (vor dem Drücken) – zählt für die Spitzen. */
  declarerCards: CardInstance[];
  /** Augen aus den Karten im Skat (werden dem Alleinspieler gutgeschrieben). */
  skatEyes: number;
  tricks: TrickInfo[];
  reizwert: number;
  kontra: boolean;
  re: boolean;
}

export function computeSkatResult(input: WertungsInput): SkatResult {
  const { announcement, declarer, declarerCards, skatEyes, tricks, reizwert, kontra, re } = input;
  const scores = [0, 0, 0];
  const breakdown: ScoreBreakdownItem[] = [];
  const details: string[] = [];

  const declarerTricks = tricks.filter((t) => t.winner === declarer);
  const declarerEyes = declarerTricks.reduce((s, t) => s + t.eyes, 0) + skatEyes;
  const opponentEyes = 120 - declarerEyes;
  const declarerTrickCount = declarerTricks.length;

  // Gewinnkriterien
  const nullSpiel = announcement.kind === 'null';
  const gewonnen = nullSpiel ? declarerTrickCount === 0 : declarerEyes >= 61;
  const schneider = Math.min(declarerEyes, opponentEyes) <= 30;
  const schwarz = declarerTrickCount === 0 || declarerTrickCount === tricks.length;

  // Spitzen (inkl. Skat-Karten des Alleinspielers)
  const order = buildSkatOrder(
    announcement.kind === 'null' ? 'null' : announcement.kind === 'ramschen' ? 'ramschen' : announcement.kind === 'grand' ? 'grand' : 'farbe',
    (announcement.suit ?? null) as TrumpSuit | null,
  );
  const sp = announcement.kind === 'null' ? { anzahl: 0, mit: true } : spitzen(order, declarerCards);

  // Gewinnstufen (Ouvert impliziert beide Ansagen)
  const schneiderAngek = announcement.schneiderAngek || announcement.ouvert;
  const schwarzAngek = announcement.schwarzAngek || announcement.ouvert;
  const hand = announcement.hand;
  const ouvert = announcement.ouvert;

  if (nullSpiel) {
    // Festwerte: Null 23 / Hand 35 / Ouvert 46 / Ouvert Hand 59
    let gameValue: number = ouvert && hand ? NULL_WERTE.ouvertHand
      : ouvert ? NULL_WERTE.ouvert
      : hand ? NULL_WERTE.hand
      : NULL_WERTE.normal;
    let ueberreizt = false;
    if (gameValue < reizwert) {
      // Überreizt (vereinfacht): Festwert wird auf den Reizwert angehoben
      ueberreizt = true;
      gameValue = Math.max(gameValue, reizwert);
      details.push(`überreizt (Reizwert ${reizwert})`);
    }
    const faktor = 1;
    breakdown.push({ label: `Null${hand ? ' Hand' : ''}${ouvert ? ' Ouvert' : ''}`, value: gameValue, kind: 'base' });
    const verloren = !gewonnen || ueberreizt;
    const value = gameValue * (verloren ? 2 : 1) * (kontra ? (re ? 4 : 2) : 1);
    scores[declarer] = verloren ? -value : value;
    details.push(`Null${hand ? ' Hand' : ''}${ouvert ? ' Ouvert' : ''}: ${gewonnen && !ueberreizt ? 'gewonnen' : 'verloren'} (${gameValue})`);
    void faktor;
    return {
      scores, details, breakdown,
      gameValue, value, gewonnen: gewonnen && !ueberreizt, ueberreizt,
      kontra, re, spitzen: sp.anzahl, spitzenMit: sp.mit, schneider, schwarz,
      ramsch: false, ramschVerlierer: -1,
    };
  }

  // Farbspiele / Grand / Ramsch-Wertung (Ramsch nutzt dieselbe Formel mit Grand)
  const grund = announcement.kind === 'grand' || announcement.kind === 'ramschen'
    ? GRUNDWERTE.grand!
    : GRUNDWERTE[announcement.suit as string]!;
  let faktor = sp.anzahl + 1; // Spitzen + Spiel
  breakdown.push({ label: `${sp.mit ? 'mit' : 'ohne'} ${sp.anzahl} Spitzen`, value: sp.anzahl, kind: 'base' });
  breakdown.push({ label: 'Spiel', value: 1, kind: 'base' });
  if (hand) { faktor += 1; breakdown.push({ label: 'Hand', value: 1, kind: 'special' }); }
  if (schneider) { faktor += 1; breakdown.push({ label: 'Schneider', value: 1, kind: 'special' }); }
  if (schwarz) { faktor += 1; breakdown.push({ label: 'Schwarz', value: 1, kind: 'special' }); }
  if (schneiderAngek) { faktor += 1; breakdown.push({ label: 'Schneider angesagt', value: 1, kind: 'special' }); }
  if (schwarzAngek) { faktor += 1; breakdown.push({ label: 'Schwarz angesagt', value: 1, kind: 'special' }); }
  if (ouvert) { faktor += 1; breakdown.push({ label: 'Ouvert', value: 1, kind: 'special' }); }

  let gameValue = grund * faktor;
  let ueberreizt = false;
  if (gameValue < reizwert) {
    // Überreizt: kleinstes Vielfaches des Grundwerts, das den Reizwert erreicht (ISkO 5.4.1)
    ueberreizt = true;
    const vielfaches = Math.ceil(reizwert / grund);
    gameValue = grund * vielfaches;
    details.push(`überreizt (Reizwert ${reizwert})`);
  }
  // Angesagte Stufe verfehlt -> verloren (ISkO 2.5.7)
  const angesagtVerfehlt =
    (schneiderAngek && !schneider) || (schwarzAngek && !schwarz);
  const verloren = !gewonnen || ueberreizt || angesagtVerfehlt;

  const kontraFaktor = kontra ? (re ? 4 : 2) : 1;
  const value = gameValue * (verloren ? 2 : 1) * kontraFaktor;
  scores[declarer] = verloren ? -value : value;

  const parts = [
    `${sp.mit ? 'mit' : 'ohne'} ${sp.anzahl}`,
    hand ? 'Hand' : null,
    schneider ? 'Schneider' : null,
    schwarz ? 'Schwarz' : null,
    schneiderAngek ? 'Schneider angesagt' : null,
    schwarzAngek ? 'Schwarz angesagt' : null,
    ouvert ? 'Ouvert' : null,
  ].filter(Boolean).join(', ');
  details.push(`${announcement.kind === 'grand' ? 'Grand' : announcement.suit} (${parts}): ${verloren ? 'verloren' : 'gewonnen'} (${gameValue}${kontra ? (re ? ' ×4' : ' ×2') : ''})`);
  if (angesagtVerfehlt) details.push('angesagte Stufe nicht erreicht');

  return {
    scores, details, breakdown,
    gameValue, value, gewonnen: !verloren, ueberreizt,
    kontra, re, spitzen: sp.anzahl, spitzenMit: sp.mit, schneider, schwarz,
    ramsch: false, ramschVerlierer: -1,
  };
}

/**
 * Ramsch-Wertung (Vereinsregel, wie vereinbart): Verlierer = meisten Augen
 * (Gleichstand: mehr Stiche, dann der letzte Stich-Sieger/Skaterhalter);
 * Verlierer −20, je +10 für die anderen.
 */
export function computeRamschResult(tricks: TrickInfo[], seats = 3): SkatResult {
  const eyes = Array.from({ length: seats }, () => 0);
  const trickCount = Array.from({ length: seats }, () => 0);
  for (const t of tricks) {
    eyes[t.winner]! += t.eyes;
    trickCount[t.winner]! += 1;
  }
  // Verlierer: meiste Augen; Gleichstand -> mehr Stiche; weiter -> spaeterer Sitz
  let verlierer = 0;
  for (let i = 1; i < seats; i++) {
    if (eyes[i]! > eyes[verlierer]!) verlierer = i;
    else if (eyes[i] === eyes[verlierer] && trickCount[i]! > trickCount[verlierer]!) verlierer = i;
    else if (eyes[i] === eyes[verlierer] && trickCount[i] === trickCount[verlierer] && i > verlierer) verlierer = i;
  }
  const scores = Array.from({ length: seats }, (_, i) => (i === verlierer ? -20 : 10));
  const breakdown: ScoreBreakdownItem[] = [
    { label: 'Ramsch (Wert 20)', value: 20, kind: 'base' },
    { label: `Verlierer: ${eyes[verlierer]} Augen`, value: -20, kind: 'special' },
  ];
  return {
    scores,
    details: [`Ramsch: ${eyes[verlierer]} Augen – Verlierer zahlt 20`],
    breakdown,
    gameValue: 20,
    value: 20,
    gewonnen: false,
    ueberreizt: false,
    kontra: false,
    re: false,
    spitzen: 0,
    spitzenMit: true,
    schneider: false,
    schwarz: false,
    ramsch: true,
    ramschVerlierer: verlierer,
  };
}

/** Augen einer Karte (Kartenwert, ISkO 2.2). */
export function eyesOf(card: CardInstance): number {
  return cardEyes(card);
}
