/**
 * Reizen nach Kern-Skatordnung (ISkO 3.3):
 * - Gültige Reizwerte = alle erreichbaren Spielwerte (Grundwert × Faktor)
 *   plus die Null-Festwerte 23/35/46/59; Minimum 18, Maximum 264.
 * - Ablauf: Mittelhand bietet Vorhand an (Duell 1); danach reizt Hinterhand
 *   gegen die verbliebene Person (Duell 2). Wer zuletzt bietet oder hält,
 *   wird Alleinspieler; der endgültige Spielwert muss den Reizwert erreichen.
 * - Bieten/Halten/Passen sind unwiderruflich.
 */
import type { CardInstance } from '@spiel/shared';
import { cardEyes, RANKS } from './cards';
import { buildSkatOrder, type SkatOrder } from './order';
import type { ReizState, TrumpSuit } from './types';

export const GRUNDWERTE: Record<string, number> = { karo: 9, herz: 10, pik: 11, kreuz: 12, grand: 24 };
export const NULL_WERTE = { normal: 23, hand: 35, ouvert: 46, ouvertHand: 59 } as const;
export const MIN_REIZWERT = 18;
export const MAX_REIZWERT = 264;

/** Gültige Reizwerte, aufsteigend (ISkO: an Reizwerte gebunden, nicht an Lücken). */
export const REIZWERTE: number[] = (() => {
  const set = new Set<number>();
  for (const g of [9, 10, 11, 12]) for (let f = 2; f <= 18; f++) set.add(g * f);
  for (let f = 2; f <= 11; f++) set.add(24 * f);
  for (const v of Object.values(NULL_WERTE)) set.add(v);
  return [...set].filter((v) => v >= MIN_REIZWERT && v <= MAX_REIZWERT).sort((a, b) => a - b);
})();

/** Naechsthoeherer gueltiger Reizwert (oder -1, wenn am Maximum). */
export function nextReizwert(current: number): number {
  for (const v of REIZWERTE) if (v > current) return v;
  return -1;
}

/** Vorhand = links vom Geber, Mittelhand = links davon, Hinterhand = Geber (ISkO 3.2). */
export function sitzRollen(dealer: number): { vorhand: number; mittelhand: number; hinterhand: number } {
  return {
    vorhand: (dealer + 1) % 3,
    mittelhand: (dealer + 2) % 3,
    hinterhand: dealer,
  };
}

export function startReiz(dealer: number): ReizState {
  const { vorhand, mittelhand } = sitzRollen(dealer);
  return {
    duel: 1,
    sagender: mittelhand,
    hoerender: vorhand,
    wert: 0,
    offen: false,
    aus: [],
    vorhandUebernehmen: false,
  };
}

/** Spitzen (Matadore): lueckenlose Kette von oben (mit N) bzw. Fehlstuecke (ohne N). */
export function spitzen(order: SkatOrder, hand: CardInstance[]): { anzahl: number; mit: boolean } {
  const trumps = order.trumpList;
  let have = 0;
  for (const [suit, rank] of trumps) {
    const ok = hand.some((c) => c.suit === suit && c.rank === rank);
    if (ok) { have++; continue; }
    break;
  }
  if (have > 0) return { anzahl: have, mit: true };
  let missing = 0;
  for (const [suit, rank] of trumps) {
    const ok = hand.some((c) => c.suit === suit && c.rank === rank);
    if (!ok) { missing++; continue; }
    break;
  }
  return { anzahl: Math.max(1, missing), mit: false };
}

/**
 * Höchster sicher reizbarer Wert dieser Hand (Überreiz-Schutz).
 * Für jedes denkbare Spiel: Grundwert × (Spitzen + 1 + ggf. Hand/Schneider).
 */
export function maxBidForHand(hand: CardInstance[], maxFactorExtra = 1): number {
  let best = 0;
  // Farbspiele und Grand
  for (const kind of ['farbe', 'grand'] as const) {
    const suits: Array<TrumpSuit | null> = kind === 'farbe' ? ['karo', 'herz', 'pik', 'kreuz'] : [null];
    for (const s of suits) {
      const order = buildSkatOrder(kind, s);
      const sp = spitzen(order, hand);
      const grund = kind === 'farbe' ? GRUNDWERTE[s!]! : GRUNDWERTE.grand!;
      // Grundstufe: Spitzen + Spiel; maxFactorExtra erlaubt Hand/Schneider-Zuschlag
      // nur, wenn die Hand das tragen kann (grobe Staerke: Augen + Spitzen).
      const eyes = hand.reduce((sum, c) => sum + cardEyes(c), 0);
      const stark = eyes >= 45 || sp.anzahl >= 3;
      const extra = stark ? maxFactorExtra : 0;
      best = Math.max(best, grund * (sp.anzahl + 1 + extra));
    }
  }
  // Nullspiele: Festwert nur bei passender Hand (wenig hohe Karten/Trümpfe)
  const nullOk = hand.filter((c) => buildSkatOrder('grand').isTrump(c)).length === 0
    && hand.filter((c) => c.rank === 'ass').length <= 1;
  if (nullOk) best = Math.max(best, NULL_WERTE.hand);
  return best;
}

export type ReizAktion =
  | { type: 'bieten'; wert: number }
  | { type: 'halten' }
  | { type: 'passe' };

export interface ReizErgebnis {
  fertig: boolean;
  /** Alleinspieler (oder -1, wenn noch offen / eingepasst). */
  alleinspieler: number;
  /** Endgueltiger Reizwert (0 = ohne Gebot, z.B. Vorhand-Sonderfall). */
  wert: number;
  /** Alle drei passten vor jedem Gebot -> eingepasst. */
  eingepasst: boolean;
  /** ISkO 3.3.6: beide anderen passten, Vorhand muss spielen. */
  vorhandUebernehmen: boolean;
}

/** Wendet eine Reiz-Aktion an und liefert den neuen Zustand plus Ergebnis. */
export function applyReiz(
  state: ReizState,
  dealer: number,
  seat: number,
  action: ReizAktion,
): { state: ReizState; ergebnis: ReizErgebnis } {
  const s: ReizState = { ...state, aus: [...state.aus] };
  const { vorhand, hinterhand } = sitzRollen(dealer);
  const offen = (): ReizErgebnis => ({ fertig: false, alleinspieler: -1, wert: s.wert, eingepasst: false, vorhandUebernehmen: false });

  if (action.type === 'passe') {
    if (!s.aus.includes(seat)) s.aus.push(seat);
    if (seat === s.sagender) {
      // Sagender passt beim Angebot: Hoerender gewinnt dieses Duell
      if (s.duel === 1) {
        // Duell 2: Hinterhand reizt gegen den Ueberlebenden (den Hoerenden)
        const ueberlebender = s.hoerender;
        if (ueberlebender === hinterhand) {
          // Hinterhand selbst hat Duell 1 gewonnen (unmoeglich: Hinterhand ist nicht in Duell 1)
          return { state: s, ergebnis: { fertig: true, alleinspieler: ueberlebender, wert: s.wert, eingepasst: false, vorhandUebernehmen: false } };
        }
        s.duel = 2;
        s.sagender = hinterhand;
        s.hoerender = ueberlebender;
        s.offen = false;
        return { state: s, ergebnis: offen() };
      }
      // Duell 2 beendet: Hoerender wird Alleinspieler
      const gewinner = s.hoerender;
      return { state: s, ergebnis: beendeReiz(s, gewinner, dealer) };
    }
    // Hoerender passt auf ein Angebot: Sagender gewinnt dieses Duell
    if (s.duel === 1) {
      const ueberlebender = s.sagender;
      if (ueberlebender === hinterhand) {
        return { state: s, ergebnis: { fertig: true, alleinspieler: ueberlebender, wert: s.wert, eingepasst: false, vorhandUebernehmen: false } };
      }
      s.duel = 2;
      s.sagender = hinterhand;
      s.hoerender = ueberlebender;
      s.offen = false;
      return { state: s, ergebnis: offen() };
    }
    return { state: s, ergebnis: beendeReiz(s, s.sagender, dealer) };
  }

  if (action.type === 'bieten') {
    if (seat !== s.sagender) throw new Error('Nur der Sagende darf bieten.');
    if (s.offen) throw new Error('Es steht bereits ein Angebot aus.');
    if (action.wert <= s.wert || !REIZWERTE.includes(action.wert)) {
      throw new Error(`Ungueltiger Reizwert ${action.wert}.`);
    }
    s.wert = action.wert;
    s.offen = true;
    return { state: s, ergebnis: offen() };
  }

  // halten
  if (seat !== s.hoerender) throw new Error('Nur der Hoerende darf halten.');
  if (!s.offen) throw new Error('Es steht kein Angebot aus.');
  s.offen = false;
  return { state: s, ergebnis: offen() };
}

function beendeReiz(s: ReizState, gewinner: number, dealer: number): ReizErgebnis {
  const { vorhand } = sitzRollen(dealer);
  // ISkO 3.3.6: beide anderen passten vor jedem Gebot -> Vorhand darf uebernehmen
  if (s.wert === 0 && gewinner === vorhand && s.aus.length === 2) {
    return { fertig: false, alleinspieler: -1, wert: 0, eingepasst: false, vorhandUebernehmen: true };
  }
  if (s.wert === 0) {
    // Niemand bot: eingepasst (ISkO 3.3.7)
    return { fertig: true, alleinspieler: -1, wert: 0, eingepasst: true, vorhandUebernehmen: false };
  }
  return { fertig: true, alleinspieler: gewinner, wert: s.wert, eingepasst: false, vorhandUebernehmen: false };
}

/** Wer ist im Reizen am Zug (Angebot ausstehend -> Hoerender, sonst Sagender). */
export function reizAmZug(state: ReizState): number {
  return state.offen ? state.hoerender : state.sagender;
}
