import { describe, expect, it } from 'vitest';
import type { CardInstance } from '@spiel/shared';
import {
  applyReiz, maxBidForHand, nextReizwert, REIZWERTE, sitzRollen, spitzen, startReiz,
} from '../src/bidding';
import { buildSkatOrder } from '../src/order';

const c = (suit: string, rank: string): CardInstance => ({ suit: suit as never, rank: rank as never, copy: 0 });

describe('Reizen', () => {
  it('Reizwerte: gültige Spielwerte 18..264, ohne künstliche Lücken (19/25/26 fehlen)', () => {
    expect(REIZWERTE[0]).toBe(18);
    expect(REIZWERTE[REIZWERTE.length - 1]).toBe(264);
    expect(REIZWERTE).toContain(20);
    expect(REIZWERTE).toContain(23); // Null
    expect(REIZWERTE).toContain(35); // Null Hand
    expect(REIZWERTE).toContain(46); // Null Ouvert
    expect(REIZWERTE).toContain(59); // Null Ouvert Hand
    expect(REIZWERTE).toContain(48); // kleinster Grand
    expect(REIZWERTE).not.toContain(19);
    expect(REIZWERTE).not.toContain(25);
    expect(REIZWERTE).not.toContain(26);
    expect(nextReizwert(18)).toBe(20);
    expect(nextReizwert(24)).toBe(27);
    expect(nextReizwert(264)).toBe(-1);
  });

  it('Spitzen: mit/ohne-Kette ab Kreuz-Bube, bei Farbspielen über die Trumpfkarten', () => {
    const grand = buildSkatOrder('grand');
    expect(spitzen(grand, [c('kreuz', 'bube'), c('pik', 'bube'), c('herz', 'zehn')])).toEqual({ anzahl: 2, mit: true });
    expect(spitzen(grand, [c('pik', 'bube'), c('herz', 'bube')])).toEqual({ anzahl: 1, mit: false });
    expect(spitzen(grand, [c('herz', 'bube'), c('karo', 'bube')])).toEqual({ anzahl: 2, mit: false });

    const karo = buildSkatOrder('farbe', 'karo');
    const mitSechs = [
      c('kreuz', 'bube'), c('pik', 'bube'), c('herz', 'bube'), c('karo', 'bube'),
      c('karo', 'ass'), c('karo', 'zehn'),
    ];
    expect(spitzen(karo, mitSechs)).toEqual({ anzahl: 6, mit: true });
    // Lücke bei der Karo-Zehn beendet die Kette
    const mitFuenf = [
      c('kreuz', 'bube'), c('pik', 'bube'), c('herz', 'bube'), c('karo', 'bube'),
      c('karo', 'ass'), c('karo', 'koenig'),
    ];
    expect(spitzen(karo, mitFuenf)).toEqual({ anzahl: 5, mit: true });
  });

  it('maxBidForHand: Matadoren-Rechnung (mit/ohne – auch Fehlstücke zählen)', () => {
    const stark = [
      c('kreuz', 'bube'), c('pik', 'bube'), c('herz', 'bube'), c('karo', 'bube'),
      c('karo', 'ass'), c('karo', 'zehn'), c('karo', 'koenig'), c('herz', 'ass'),
      c('herz', 'zehn'), c('pik', 'ass'),
    ];
    // Grand mit 4 + Spiel + Zusatzstufe = 24 × 6 = 144
    expect(maxBidForHand(stark)).toBe(144);
    // Lücke direkt nach dem Kreuz-Bube: mit 1 -> Grand 24 × 3 = 72
    const mitEinem = [
      c('kreuz', 'bube'), c('herz', 'ass'), c('herz', 'zehn'), c('herz', 'koenig'),
      c('pik', 'ass'), c('pik', 'zehn'), c('pik', 'koenig'), c('karo', 'ass'),
      c('karo', 'zehn'), c('karo', 'koenig'),
    ];
    expect(maxBidForHand(mitEinem)).toBeLessThan(maxBidForHand(stark));
    // Kein Bube oben: 'ohne 4' beim Grand -> hoher Faktor (5 + Spiel = 6 -> 144),
    // beim Karo 'ohne 9' (Buben + Karo-Spitzen lueckenlos fehlend) = 9 × 10 = 90
    const ohneBuben = [
      c('kreuz', 'sieben'), c('kreuz', 'acht'), c('kreuz', 'neun'), c('pik', 'sieben'),
      c('pik', 'acht'), c('herz', 'sieben'), c('herz', 'acht'), c('herz', 'neun'),
      c('karo', 'sieben'), c('karo', 'acht'),
    ];
    expect(maxBidForHand(ohneBuben)).toBeGreaterThanOrEqual(90);
  });

  it('Reizverlauf wie am Tisch: Mittelhand gegen Vorhand, dann Hinterhand (skat.eu-Beispiel)', () => {
    // Geber = 0 (Hinterhand), Vorhand = 1, Mittelhand = 2
    let state = startReiz(0);
    expect(sitzRollen(0)).toEqual({ vorhand: 1, mittelhand: 2, hinterhand: 0 });
    expect(state.sagender).toBe(2);
    expect(state.hoerender).toBe(1);

    let r = applyReiz(state, 0, 2, { type: 'bieten', wert: 18 });
    state = r.state;
    expect(state.offen).toBe(true);
    r = applyReiz(state, 0, 1, { type: 'halten' });
    state = r.state;
    r = applyReiz(state, 0, 2, { type: 'bieten', wert: 20 });
    state = r.state;
    r = applyReiz(state, 0, 1, { type: 'halten' });
    state = r.state;
    r = applyReiz(state, 0, 2, { type: 'bieten', wert: 22 });
    state = r.state;
    r = applyReiz(state, 0, 1, { type: 'passe' });
    state = r.state;
    // Duell 2: Hinterhand (0) gegen Mittelhand (2)
    expect(r.ergebnis.fertig).toBe(false);
    expect(state.duel).toBe(2);
    expect(state.sagender).toBe(0);
    expect(state.hoerender).toBe(2);
    r = applyReiz(state, 0, 0, { type: 'bieten', wert: 23 });
    state = r.state;
    r = applyReiz(state, 0, 2, { type: 'halten' });
    state = r.state;
    r = applyReiz(state, 0, 0, { type: 'bieten', wert: 24 });
    state = r.state;
    r = applyReiz(state, 0, 2, { type: 'passe' });
    expect(r.ergebnis.fertig).toBe(true);
    expect(r.ergebnis.alleinspieler).toBe(0); // Hinterhand
    expect(r.ergebnis.wert).toBe(24); // mindestens 24
  });

  it('Passen ohne Gebot: Vorhand-Sonderfall (ISkO 3.3.6) und Eingepasst', () => {
    // Mittelhand passt sofort -> Duell 2 Hinterhand gegen Vorhand
    let state = startReiz(0);
    let r = applyReiz(state, 0, 2, { type: 'passe' });
    state = r.state;
    expect(state.duel).toBe(2);
    expect(state.sagender).toBe(0);
    expect(state.hoerender).toBe(1);
    // Hinterhand passt auch -> Vorhand darf übernehmen
    r = applyReiz(state, 0, 0, { type: 'passe' });
    expect(r.ergebnis.vorhandUebernehmen).toBe(true);
    expect(r.ergebnis.fertig).toBe(false);
  });

  it('Ungültige Reizaktionen werden abgewiesen', () => {
    const state = startReiz(0);
    expect(() => applyReiz(state, 0, 1, { type: 'bieten', wert: 18 })).toThrow(); // nur der Sagende
    expect(() => applyReiz(state, 0, 2, { type: 'bieten', wert: 19 })).toThrow(); // kein gültiger Wert
    expect(() => applyReiz(state, 0, 2, { type: 'bieten', wert: 17 })).toThrow(); // unter 18
    expect(() => applyReiz(state, 0, 1, { type: 'halten' })).toThrow(); // kein offenes Angebot
  });
});
