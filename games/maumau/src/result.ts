/**
 * Mau-Mau-Rundenwertung: Restkarten als Minuspunkte, der Ausleger erhält
 * +Summe der fremden Restpunkte (nullsummen-konform, passt zum Punkteziel).
 */
import type { CardInstance, ScoreBreakdownItem } from '@spiel/shared';
import { cardValue } from './cards';

export interface TricklessResult {
  scores: number[];
  details: string[];
  breakdown: ScoreBreakdownItem[];
  restPunkte: number[];
  gewinner: number;
}

export function computeMauMauResult(hands: CardInstance[][], gewinner: number): TricklessResult {
  const restPunkte = hands.map((h) => h.reduce((s, c) => s + cardValue(c), 0));
  const summeFremd = restPunkte.reduce((s, v, i) => (i === gewinner ? s : s + v), 0);
  const scores = restPunkte.map((v, i) => (i === gewinner ? summeFremd : -v));
  const breakdown: ScoreBreakdownItem[] = hands.map((_, i) => ({
    label: i === gewinner ? 'Auslager (bekommt Fremdsumme)' : `Restkarten (Platz ${i + 1})`,
    value: scores[i]!,
    kind: 'base' as const,
  }));
  const details = [
    `Gewinner: Platz ${gewinner + 1} (+${summeFremd})`,
    ...hands.map((h, i) => (i === gewinner ? null : `Platz ${i + 1}: ${restPunkte[i]} Restpunkte`)).filter(Boolean) as string[],
  ];
  return { scores, details, breakdown, restPunkte, gewinner };
}
