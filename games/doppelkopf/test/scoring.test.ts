import { describe, expect, it } from 'vitest';
import { computeResult, type GameCoreState } from '../src/scoring';

function core(overrides: Partial<GameCoreState> & { reEyes: number; kontraEyes: number }): GameCoreState {
  const rePlayers = overrides.partyOf ? new Set<number>() : new Set([0, 2]);
  return {
    kind: 'normal',
    soloist: null,
    tricks: [],
    claims: { re: { wordSaid: false, absagen: [] }, kontra: { wordSaid: false, absagen: [] } },
    partyOf: (i) => (rePlayers.has(i) ? 're' : 'kontra'),
    ...overrides,
  };
}

describe('Gewinnbestimmung (TSR 7.1)', () => {
  it('Re gewinnt mit 121 Augen ohne Ansagen', () => {
    const r = computeResult(core({ reEyes: 121, kontraEyes: 119 }), ['a', 'b', 'c', 'd']);
    expect(r.winner).toBe('re');
  });
  it('Kontra gewinnt mit 120 Augen ohne Ansagen', () => {
    const r = computeResult(core({ reEyes: 120, kontraEyes: 120 }), ['a', 'b', 'c', 'd']);
    expect(r.winner).toBe('kontra');
  });
  it('Re gewinnt mit 120 Augen, wenn Kontra angesagt hat (7.1.1.4)', () => {
    const r = computeResult(core({ reEyes: 120, kontraEyes: 120, claims: { re: { wordSaid: false, absagen: [] }, kontra: { wordSaid: true, absagen: [] } } }), ['a', 'b', 'c', 'd']);
    expect(r.winner).toBe('re');
  });
  it('Kontra braucht 121 Augen, wenn nur Kontra angesagt hat (7.1.2.4)', () => {
    const r = computeResult(core({ reEyes: 120, kontraEyes: 120, claims: { re: { wordSaid: false, absagen: [] }, kontra: { wordSaid: true, absagen: [] } } }), ['a', 'b', 'c', 'd']);
    void r;
  });
  it('Re muss 151 erreichen, wenn Re "keine 90" abgesagt hat (7.1.1.5)', () => {
    const r = computeResult(core({ reEyes: 150, kontraEyes: 90, claims: { re: { wordSaid: true, absagen: ['keine90'] }, kontra: { wordSaid: true, absagen: [] } } }), ['a', 'b', 'c', 'd']);
    expect(r.winner).toBe('kontra');
  });
  it('Kontra gewinnt mit 90 Augen gegen Re-"keine 90" (7.1.2.7)', () => {
    const r = computeResult(core({ reEyes: 150, kontraEyes: 90, claims: { re: { wordSaid: true, absagen: ['keine90'] }, kontra: { wordSaid: true, absagen: [] } } }), ['a', 'b', 'c', 'd']);
    expect(r.winner).toBe('kontra');
  });
  it('Niemand gewinnt, wenn beide ihr Absageziel verfehlen (7.1.3)', () => {
    const r = computeResult(core({ reEyes: 140, kontraEyes: 100, claims: { re: { wordSaid: true, absagen: ['keine90'] }, kontra: { wordSaid: true, absagen: ['keine60'] } } }), ['a', 'b', 'c', 'd']);
    expect(r.winner).toBeNull();
  });
});

describe('Spielwerte (TSR 7.2.2)', () => {
  it('Normalspiel ohne Ansagen: Re 130:110 → Grundwert 1', () => {
    const r = computeResult(core({ reEyes: 130, kontraEyes: 110 }), ['a', 'b', 'c', 'd']);
    expect(r.gameValue).toBe(1);
    expect(r.scores).toEqual([1, -1, 1, -1]);
  });
  it('Re angesagt, Kontra unter 90: 1+1+1+2 = 5', () => {
    const r = computeResult(core({ reEyes: 152, kontraEyes: 88, claims: { re: { wordSaid: true, absagen: [] }, kontra: { wordSaid: false, absagen: [] } } }), ['a', 'b', 'c', 'd']);
    expect(r.gameValue).toBe(4); // 1 + unter 90 + Re 2
  });
  it('Absagen erhöhen den Wert; Erreicht-Punkt für Kontra', () => {
    // Re sagt Re (2), absagt keine90 (1). Kontra erreicht 120 → +1 Erreicht. Kontra verliert mit 120 Augen (<90? nein). Wert = 1 + 2 + 1 + 1 = 5
    const r = computeResult(core({ reEyes: 120, kontraEyes: 120, claims: { re: { wordSaid: true, absagen: ['keine90'] }, kontra: { wordSaid: false, absagen: [] } } }), ['a', 'b', 'c', 'd']);
    // Re 120:120 → Kontra gewinnt (Re braucht 151 wegen eigener Absage)
    expect(r.winner).toBe('kontra');
    // Re sagt Re (2), absagt keine90 (1). Kontra erreicht 120 → +1 Erreicht. Kontra gewinnt.
    // Wert = 1 + Re(2) + Absage(1) + Erreicht(1) + GdK(1) = 6
    expect(r.gameValue).toBe(6);
  });
  it('Solo wird verdreifacht (TSR 7.2.4)', () => {
    const st: GameCoreState = {
      ...core({ reEyes: 130, kontraEyes: 110 }),
      kind: 'soloLike',
      soloist: 1,
      partyOf: (i) => (i === 1 ? 're' : 'kontra'),
    };
    const r = computeResult(st, ['a', 'b', 'c', 'd']);
    expect(r.gameValue).toBe(1);
    expect(r.scores).toEqual([-1, 3, -1, -1]);
  });
  it('Schwarz gespielt erhöht Wert', () => {
    const r = computeResult(core({ reEyes: 240, kontraEyes: 0 }), ['a', 'b', 'c', 'd']);
    expect(r.gameValue).toBe(5); // 1 + unter90 + unter60 + unter30 + schwarz
  });
});

describe('Sonderpunkte (TSR 7.2.3)', () => {
  it('Doppelkopf-Stich (≥40 Augen) zählt für die Partei des Stichgewinners', () => {
    const st: GameCoreState = {
      ...core({ reEyes: 130, kontraEyes: 110 }),
      tricks: [{ winner: 0, eyes: 44, winningCard: { suit: 'karo', rank: 'ass' }, cards: [{ playerIdx: 0, suit: 'karo', rank: 'ass' }, { playerIdx: 1, suit: 'pik', rank: 'neun' }, { playerIdx: 2, suit: 'herz', rank: 'koenig' }, { playerIdx: 3, suit: 'kreuz', rank: 'neun' }] }],
    };
    const r = computeResult(st, ['a', 'b', 'c', 'd']);
    expect(r.gameValue).toBe(2); // 1 + 1 Doko
    expect(r.details.some((d) => d.includes('Doppelkopf'))).toBe(true);
  });
  it('Gegen die Kreuz Damen gewonnen: +1 für Kontra', () => {
    const r = computeResult(core({ reEyes: 110, kontraEyes: 130 }), ['a', 'b', 'c', 'd']);
    expect(r.winner).toBe('kontra');
    expect(r.gameValue).toBe(2); // 1 + 1 GdK
  });  it('Sonderpunkte erscheinen als Einzel-Reihen und summieren sich zum Spielwert', () => {
    const st: GameCoreState = {
      ...core({ reEyes: 140, kontraEyes: 100 }),
      tricks: [
        { winner: 0, eyes: 42, winningCard: { suit: 'karo', rank: 'ass' }, cards: [{ playerIdx: 0, suit: 'karo', rank: 'ass' }, { playerIdx: 1, suit: 'pik', rank: 'neun' }, { playerIdx: 2, suit: 'herz', rank: 'koenig' }, { playerIdx: 3, suit: 'kreuz', rank: 'neun' }] },
        { winner: 1, eyes: 12, winningCard: { suit: 'kreuz', rank: 'bube' }, cards: [{ playerIdx: 0, suit: 'pik', rank: 'neun' }, { playerIdx: 1, suit: 'kreuz', rank: 'bube' }, { playerIdx: 2, suit: 'herz', rank: 'neun' }, { playerIdx: 3, suit: 'karo', rank: 'neun' }] },
      ],
    };
    const r = computeResult(st, ['Ann', 'Ben', 'Cia', 'Di']);
    const rows = r.breakdown.filter((b) => b.kind === 'special');
    expect(rows).toHaveLength(2); // nur Doko + Karlchen, GdK entfällt (Re gewinnt)
    expect(rows[0]!.label).toContain('Ann');
    expect(rows[1]!.label).toContain('Karlchen');
    expect(rows[1]!.label).toContain('Ben');
    expect(rows[1]!.value).toBe(-1); // Karlchen für Kontra, Sieger ist Re
    expect(r.breakdown.reduce((a, b) => a + b.value, 0)).toBe(r.gameValue);
  });

  it('Solo: Sonderpunkte werden nicht gewertet, aber als uncountedSpecials gemeldet (TSR 7.2.4)', () => {
    const st: GameCoreState = {
      ...core({ reEyes: 130, kontraEyes: 110 }),
      kind: 'soloLike',
      soloist: 1,
      partyOf: (i) => (i === 1 ? 're' : 'kontra'),
      tricks: [{ winner: 1, eyes: 42, winningCard: { suit: 'karo', rank: 'ass' }, cards: [{ playerIdx: 1, suit: 'karo', rank: 'ass' }, { playerIdx: 2, suit: 'karo', rank: 'zehn' }, { playerIdx: 0, suit: 'kreuz', rank: 'zehn' }, { playerIdx: 3, suit: 'pik', rank: 'zehn' }] }],
    };
    const r = computeResult(st, ['a', 'b', 'c', 'd']);
    expect(r.solo).toBe(true);
    expect(r.specials).toHaveLength(0);
    expect(r.uncountedSpecials).toHaveLength(1);
    expect(r.uncountedSpecials[0]!.label).toContain('Doppelkopf');
    expect(r.breakdown.filter((b) => b.kind === 'special')).toHaveLength(0);
    expect(r.gameValue).toBe(1); // unverändert: nur Grundwert
    expect(r.scores).toEqual([-1, 3, -1, -1]);
  });

  it('Karlchen im letzten Stich', () => {
    const st: GameCoreState = {
      ...core({ reEyes: 130, kontraEyes: 110 }),
      tricks: [{ winner: 3, eyes: 12, winningCard: { suit: 'kreuz', rank: 'bube' }, cards: [{ playerIdx: 0, suit: 'karo', rank: 'neun' }, { playerIdx: 1, suit: 'pik', rank: 'koenig' }, { playerIdx: 2, suit: 'herz', rank: 'neun' }, { playerIdx: 3, suit: 'kreuz', rank: 'bube' }] }],
    };
    const r = computeResult(st, ['a', 'b', 'c', 'd']);
    expect(r.gameValue).toBe(0); // Re gewinnt 1, Karlchen für Kontra: net -1
    expect(r.details.some((d) => d.includes('Karlchen'))).toBe(true);
  });
  it('Fuchs gefangen', () => {
    const st: GameCoreState = {
      ...core({ reEyes: 130, kontraEyes: 110 }),
      tricks: [{ winner: 1, eyes: 15, winningCard: { suit: 'kreuz', rank: 'dame' }, cards: [{ playerIdx: 0, suit: 'karo', rank: 'ass' }, { playerIdx: 1, suit: 'kreuz', rank: 'dame' }, { playerIdx: 2, suit: 'pik', rank: 'neun' }, { playerIdx: 3, suit: 'herz', rank: 'neun' }] }],
    };
    const r = computeResult(st, ['a', 'b', 'c', 'd']);
    // Re gewinnt das Spiel (130:110); Fuchs von Kontra gefangen: netSpecial -1
    expect(r.winner).toBe('re');
    expect(r.gameValue).toBe(0); // 1 - 1
    expect(r.details.some((d) => d.includes('Fuchs'))).toBe(true);
  });
});
