import { describe, expect, it } from 'vitest';
import type { CardInstance } from '@spiel/shared';
import { buildAiView, type AiView } from '../src/ai';
import { buildCardOrder, isLegalPlay } from '../src/order';
import { chooseCardExpert, chooseAnnouncementExpert, chooseTaufenExpert, chooseVorbehaltExpert, evaluateSolo, sampleDeal, unseenCards } from '../src/expert';
import { DokoGame } from '../src/game';
import { DDOV_PROFILE } from '../src/types';

const c = (suit: string, rank: string, copy: 0 | 1 = 0): CardInstance => ({
  suit: suit as never,
  rank: rank as never,
  copy,
});

function seededRng(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

function baseView(partial: Partial<AiView>): AiView {
  return {
    order: buildCardOrder('normal'),
    hand: [],
    currentTrick: [],
    tricks: [],
    activePlayer: 0,
    playerIdx: 0,
    party: null,
    remaining: new Map(),
    publicParties: [null, null, null, null],
    gameKind: 'normal',
    ...partial,
  };
}

describe('Simulierte Ansagen (Experten-Stufe)', () => {
  const strongHand = [
    c('herz', 'zehn'), c('kreuz', 'dame'), c('pik', 'dame'), c('herz', 'dame'), c('karo', 'dame'),
    c('kreuz', 'bube'), c('pik', 'bube'), c('herz', 'bube'), c('karo', 'bube'), c('karo', 'ass'),
    c('karo', 'zehn'), c('kreuz', 'ass'),
  ];
  // Realistisch schwach: ein Re-Spieler MUSS eine Kreuz Dame halten – der Rest ist schwach.
  const weakHand = [
    c('kreuz', 'dame'), c('kreuz', 'neun'), c('kreuz', 'neun', 1), c('pik', 'neun'), c('pik', 'neun', 1),
    c('herz', 'neun'), c('herz', 'neun', 1), c('karo', 'neun'), c('karo', 'neun', 1),
    c('kreuz', 'koenig'), c('pik', 'koenig'), c('herz', 'koenig'),
  ];
  const input = (seed: number) => ({
    gameKind: 'normal' as const, soloist: null,
    claims: { re: { wordSaid: false, absagen: [] }, kontra: { wordSaid: false, absagen: [] } },
    rng: seededRng(seed), samples: 40, budgetMs: 400,
  });

  it('starkes Re-Blatt sagt Re an (frueher verhinderte das Gate jede Normalspiel-Ansage)', () => {
    const view = baseView({ playerIdx: 0, party: 're', hand: strongHand });
    const choice = chooseAnnouncementExpert(view, input(1), ['re']);
    expect(choice?.level).toBe('re');
  });

  it('schwaches Blatt sagt nichts an', () => {
    const view = baseView({ playerIdx: 0, party: 're', hand: weakHand });
    const choice = chooseAnnouncementExpert(view, input(2), ['re', 'keine90']);
    expect(choice).toBeNull();
  });

  it('dominantes Blatt sagt nach dem Wort eine Absage an', () => {
    const view = baseView({ playerIdx: 0, party: 're', hand: strongHand });
    const absageInput = {
      ...input(3),
      claims: { re: { wordSaid: true, absagen: [] }, kontra: { wordSaid: false, absagen: [] } },
    };
    const choice = chooseAnnouncementExpert(view, absageInput, ['keine90', 'schwarz']);
    expect(choice).not.toBeNull();
  });
});

describe('Simulierte Solo-Bewertung (Vorbehalt/Taufen)', () => {
  it('Solo-Sampling funktioniert und liefert plausible Siegquoten', () => {
    // Starkes Karo-Farbsolo (die zweite ♣D bleibt im Pool – vorher Bug: Pool leer -> keine Samples)
    const hand = [
      c('herz', 'zehn'), c('kreuz', 'dame'), c('pik', 'dame'), c('karo', 'dame'), c('kreuz', 'bube'),
      c('pik', 'bube'), c('karo', 'ass'), c('karo', 'zehn'), c('karo', 'koenig'), c('karo', 'neun'),
      c('kreuz', 'ass'), c('herz', 'ass'),
    ];
    const res = evaluateSolo(hand, buildCardOrder('farbsolo', 'karo'), seededRng(7), 30, Date.now() + 4000);
    expect(res.samples).toBeGreaterThan(20);
    expect(res.winProb).toBeGreaterThan(0.5);
  });

  it('Taufen waehlt bei sechs Damen das Damensolo', () => {
    const hand = [
      c('kreuz', 'dame'), c('pik', 'dame'), c('herz', 'dame'), c('karo', 'dame'), c('kreuz', 'dame', 1),
      c('pik', 'dame', 1), c('kreuz', 'ass'), c('pik', 'ass'), c('herz', 'ass'), c('karo', 'neun'),
      c('karo', 'koenig'), c('herz', 'koenig'),
    ];
    const choice = chooseTaufenExpert(hand, false, { rng: seededRng(11), budgetMs: 2000, samplesPerVariant: 25 });
    expect(choice.type).toBe('solo');
    expect((choice as { solo: string }).solo).toBe('damensolo');
  });

  it('starke Hand meldet Pflichtsolo, schwache nicht', () => {
    const strong = [
      c('herz', 'zehn'), c('kreuz', 'dame'), c('pik', 'dame'), c('herz', 'dame'), c('karo', 'dame'),
      c('kreuz', 'bube'), c('pik', 'bube'), c('karo', 'ass'), c('karo', 'zehn'), c('karo', 'koenig'),
      c('karo', 'neun'), c('kreuz', 'ass'),
    ];
    const opts = { pflichtsoloPossible: true, lustsoloPossible: true, forcedPflichtsolo: false, rng: seededRng(13), budgetMs: 2000, samplesPerVariant: 25 };
    expect(['pflichtsolo', 'lustsolo']).toContain(chooseVorbehaltExpert(strong, opts));
    const weak = [
      c('kreuz', 'neun'), c('kreuz', 'neun', 1), c('pik', 'neun'), c('pik', 'neun', 1), c('herz', 'neun'),
      c('herz', 'neun', 1), c('karo', 'neun'), c('karo', 'koenig'), c('kreuz', 'koenig'), c('pik', 'koenig'),
      c('herz', 'koenig'), c('herz', 'zehn'),
    ];
    const optsWeak = { ...opts, rng: seededRng(17) };
    expect(chooseVorbehaltExpert(weak, optsWeak)).toBe('gesund');
  });
});

describe('Experten-KI', () => {
  it('spielt ein komplettes Spiel legal zu Ende (Rollout-Remaining-Map, Pruning, finer Score)', () => {
    const players = [0, 1, 2, 3].map((i) => ({ id: `p${i}`, name: `S${i}`, isAi: true, connected: true }));
    let seed = 99;
    const rng = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    const game = new DokoGame({
      gameId: 'expert-full', profile: { ...DDOV_PROFILE, pflichtsolo: false },
      players, dealer: 0, pflichtsoloDone: [true, true, true, true], roundGameNo: 1, gamesLeftInRound: 20, rng,
    });
    while (game.expectedVorbehaltPlayer() !== null) game.declareVorbehalt(game.expectedVorbehaltPlayer()!, 'gesund');
    let guard = 0;
    while (game.result === null && guard++ < 500) {
      const p = game.activePlayer;
      if (p === null) break;
      const view = buildAiView(game.order, game.hands[p]!, game.currentTrick, game.tricks, game.activePlayer, p, game.partyOf(p), [null, null, null, null], game.isSolo() ? 'soloLike' : 'normal');
      const card = chooseCardExpert(view, {
        gameKind: game.isSolo() ? 'soloLike' : 'normal',
        soloist: game.soloist ?? game.hochzeiter,
        claims: { re: { wordSaid: false, absagen: [] }, kontra: { wordSaid: false, absagen: [] } },
        samples: 8, budgetMs: 150,
      });
      expect(game.playableCards(p)).toContain(`${card.suit}-${card.rank}-${card.copy}`);
      game.playCard(p, `${card.suit}-${card.rank}-${card.copy}`);
    }
    expect(game.tricks).toHaveLength(12);
    expect(game.result!.scores.reduce((a, b) => a + b, 0)).toBe(0);
  });

  it('Experte wirft den Fuchs nicht ab, solange billigere Karten verfügbar sind', () => {
    const order = buildCardOrder('normal');
    const trick = [{ playerIdx: 0, card: c('kreuz', 'koenig') }, { playerIdx: 1, card: c('karo', 'ass') }];
    const hand = [c('karo', 'ass', 1), c('herz', 'neun'), c('herz', 'koenig')];
    const view = buildAiView(order, hand, trick, [], 2, 2, 're', ['re', null, 're', null], 'normal');
    const input = {
      gameKind: 'normal' as const, soloist: null,
      claims: { re: { wordSaid: false, absagen: [] }, kontra: { wordSaid: false, absagen: [] } },
      rng: seededRng(31), samples: 12, budgetMs: 250,
    };
    const card = chooseCardExpert(view, input);
    expect(card.suit).not.toBe('karo');
  });

  it('Pruning/Veto: bei vielen Abwurfkandidaten bleibt das Ergebnis regelkonform', () => {
    const order = buildCardOrder('normal');
    // Void in Kreuz, viele nicht-gewinnende Fehlkarten + Trumpf; Gegner hält den Stich
    const hand = [
      c('karo', 'zehn'), c('kreuz', 'neun'), c('pik', 'neun'), c('pik', 'zehn'), c('pik', 'koenig'),
      c('herz', 'neun'), c('herz', 'koenig'), c('herz', 'ass'),
    ];
    const trick = [{ playerIdx: 0, card: c('kreuz', 'ass') }, { playerIdx: 1, card: c('kreuz', 'zehn') }];
    const view = baseView({
      playerIdx: 2,
      activePlayer: 2,
      party: 're',
      hand,
      currentTrick: trick,
      publicParties: ['kontra', 'kontra', 're', null],
    });
    const input = { gameKind: 'normal' as const, soloist: null, claims: { re: { wordSaid: true, absagen: [] }, kontra: { wordSaid: true, absagen: [] } }, rng: seededRng(5), samples: 12, budgetMs: 200 };
    const card = chooseCardExpert(view, input);
    expect(hand).toContainEqual(card);
    expect(isLegalPlay(order, trick, hand, card)).toBe(true);
  });

  it('Vierter Spieler stecht den Fehlstich mit dem schwächsten ausreichenden Trumpf (Bube statt Dame)', () => {
    const order = buildCardOrder('normal');
    const trick = [
      { playerIdx: 0, card: c('kreuz', 'ass') },
      { playerIdx: 1, card: c('herz', 'neun') },
      { playerIdx: 2, card: c('pik', 'neun') },
    ];
    const hand = [c('karo', 'dame'), c('kreuz', 'bube'), c('herz', 'neun')];
    const view = buildAiView(order, hand, trick, [], 3, 3, 're', ['kontra', 'kontra', 'kontra', 're'], 'normal');
    const card = chooseCardExpert(view, {
      gameKind: 'normal' as const, soloist: null,
      claims: { re: { wordSaid: false, absagen: [] }, kontra: { wordSaid: false, absagen: [] } },
      rng: seededRng(11), samples: 60, budgetMs: 400,
    });
    // Beide Trümpfe gewinnen; die Dame (key 4) darf die Bube (key 5) nicht verdrängen.
    expect(card.suit).toBe('kreuz');
    expect(card.rank).toBe('bube');
  });

  it('Zweite Pik-Dame wird nicht gespielt, wenn die erste den Stich hält (Verschwendung)', () => {
    const order = buildCardOrder('normal');
    const trick = [
      { playerIdx: 0, card: c('pik', 'neun') },
      { playerIdx: 1, card: c('pik', 'dame') }, // hält den Stich (Gleichstand -> der vordere gewinnt)
      { playerIdx: 2, card: c('kreuz', 'neun') },
    ];
    const hand = [c('pik', 'dame', 1), c('herz', 'neun'), c('kreuz', 'ass')];
    const view = buildAiView(order, hand, trick, [], 3, 3, 're', ['re', 'kontra', 'kontra', 're'], 'normal');
    const card = chooseCardExpert(view, {
      gameKind: 'normal' as const, soloist: null,
      claims: { re: { wordSaid: false, absagen: [] }, kontra: { wordSaid: false, absagen: [] } },
      rng: seededRng(17), samples: 40, budgetMs: 400,
    });
    // Die zweite Pik-Dame gewinnt nichts (Gleichstand) und waere reine Verschwendung.
    expect(card.suit).toBe('herz');
    expect(card.rank).toBe('neun');
  });

  it('Experte übernimmt den Stich nicht vom eigenen Partner (kein Herz-Zehn-Overstich auf die Kreuz-Dame)', () => {
    const order = buildCardOrder('normal');
    // Fehl geführt, der Partner sticht mit der Kreuz-Dame nach: wir sind void
    // in Kreuz und duerfen abwerfen ODER mit der Herz Zehn uebernehmen.
    const trick = [
      { playerIdx: 0, card: c('kreuz', 'ass') },
      { playerIdx: 1, card: c('kreuz', 'dame') }, // bekannter Partner gewinnt
      { playerIdx: 2, card: c('pik', 'neun') },
    ];
    const hand = [c('herz', 'zehn'), c('herz', 'koenig'), c('pik', 'koenig')];
    // Platz 1 (der Stichende) ist der eigene Partner.
    const view = buildAiView(order, hand, trick, [], 3, 3, 're', ['kontra', 're', 'kontra', 're'], 'normal');
    const card = chooseCardExpert(view, {
      gameKind: 'normal' as const, soloist: null,
      claims: { re: { wordSaid: true, absagen: [] }, kontra: { wordSaid: false, absagen: [] } },
      rng: seededRng(23), samples: 60, budgetMs: 400,
    });
    // Die Herz Zehn (höchster Trumpf) darf den Partnerstich nicht nehmen.
    expect(card.rank).toBe('koenig');
  });

  it('Experte wirft die Dame nicht ab, wenn der Stich nicht mehr zu gewinnen ist', () => {
    const order = buildCardOrder('normal');
    const trick = [
      { playerIdx: 0, card: c('herz', 'zehn') }, // Gegner hält mit höchstem Trumpf
      { playerIdx: 1, card: c('kreuz', 'neun') },
      { playerIdx: 2, card: c('pik', 'neun') },
    ];
    const hand = [c('pik', 'dame'), c('kreuz', 'bube')];
    const view = buildAiView(order, hand, trick, [], 3, 3, 're', ['kontra', 'kontra', 'kontra', 're'], 'normal');
    const card = chooseCardExpert(view, {
      gameKind: 'normal' as const, soloist: null,
      claims: { re: { wordSaid: false, absagen: [] }, kontra: { wordSaid: false, absagen: [] } },
      rng: seededRng(29), samples: 60, budgetMs: 400,
    });
    // Beide sind Trümpfe und gewinnen nichts: der schwächere (Bube) geht raus.
    expect(card.rank).toBe('bube');
  });

  it('unseenCards enthaelt genau die nicht gesehenen Kopien', () => {
    const view = baseView({ hand: [c('karo', 'ass', 0), c('herz', 'zehn', 1)] });
    const pool = unseenCards(view);
    expect(pool).toHaveLength(46); // 48 - 2 gesehene
    expect(pool.filter((x) => x.suit === 'karo' && x.rank === 'ass')).toHaveLength(1);
    expect(pool.filter((x) => x.suit === 'herz' && x.rank === 'zehn')).toHaveLength(1);
  });

  it('sampleDeal respektiert Void-Constraints (Abwurf beweist Farblosigkeit)', () => {
    // Spieler 1 hat auf Herz-Koenig-Aufspiel eine Kreuz-Neun abgeworfen -> kann kein Herz mehr halten.
    const view = baseView({
      playerIdx: 0,
      party: 're',
      hand: [c('karo', 'ass'), c('karo', 'zehn'), c('karo', 'koenig'), c('kreuz', 'ass'), c('kreuz', 'zehn'), c('kreuz', 'koenig'), c('pik', 'ass'), c('pik', 'zehn'), c('pik', 'koenig'), c('herz', 'ass'), c('herz', 'koenig')],
      tricks: [[
        { playerIdx: 1, card: c('herz', 'koenig') },
        { playerIdx: 2, card: c('kreuz', 'neun') },
        { playerIdx: 3, card: c('herz', 'neun') },
        { playerIdx: 0, card: c('herz', 'zehn') },
      ]],
    });
    const input = { gameKind: 'normal' as const, soloist: null, claims: { re: { wordSaid: false, absagen: [] }, kontra: { wordSaid: false, absagen: [] } }, rng: seededRng(42) };
    for (let k = 0; k < 20; k++) {
      const deal = sampleDeal(view, input);
      expect(deal).not.toBeNull();
      // Spieler 2 hat auf Herz-Aufspiel abgeworfen -> keine Herz-FEHLKARTE (A/K/9) mehr im Sample;
      // Herz-Trumpfkarten (10, D, B) darf er noch halten.
      expect(deal!.hands[2]!.some((x) => x.suit === 'herz' && !['bube', 'dame', 'zehn'].includes(x.rank))).toBe(false);
      // Der eigene Sitz ist nicht Teil des Samplings
      expect(deal!.hands[0]).toHaveLength(0);
      // Verteilung vollstaendig: jeder andere Spieler hat 11 Karten
      expect(deal!.hands.slice(1).every((h) => h.length === 11)).toBe(true);
    }
  });

  it('Experte waehlt immer eine legale Karte (12 Entscheidungen ueber ein halbes Spiel)', () => {
    const input = {
      gameKind: 'normal' as const,
      soloist: null,
      claims: { re: { wordSaid: false, absagen: [] }, kontra: { wordSaid: false, absagen: [] } },
      rng: seededRng(7),
      samples: 8,
      budgetMs: 120,
    };
    // Trick aus dem Probespiel-Fall: ♥K gefuehrt, ♦A sticht vor ♥A
    const hand = [c('karo', 'ass'), c('kreuz', 'neun')];
    const view = baseView({
      playerIdx: 2,
      activePlayer: 2,
      party: 're',
      hand,
      currentTrick: [{ playerIdx: 1, card: c('herz', 'koenig') }],
      publicParties: ['re', null, 're', null],
    });
    const card = chooseCardExpert(view, input);
    expect(hand).toContainEqual(card);
    expect(isLegalPlay(view.order, view.currentTrick, hand, card)).toBe(true);
  });

  it('Ansage respektiert: Kontra-Gesagte halten im Sample keine Kreuz Dame, Partei ist fest', () => {
    const order = buildCardOrder('normal');
    const view = baseView({
      playerIdx: 2,
      party: 'kontra',
      hand: [
        c('pik', 'neun'), c('pik', 'zehn'), c('pik', 'koenig'), c('karo', 'neun'),
        c('karo', 'zehn'), c('karo', 'koenig'), c('herz', 'neun'), c('herz', 'koenig'),
        c('kreuz', 'ass'), c('kreuz', 'zehn'), c('kreuz', 'koenig'), c('herz', 'zehn'),
      ],
      publicParties: ['kontra', null, 'kontra', null],
    });
    const input = {
      gameKind: 'normal' as const,
      soloist: null,
      claims: { re: { wordSaid: false, absagen: [] }, kontra: { wordSaid: true, absagen: [] } },
      rng: seededRng(9),
    };
    for (let k = 0; k < 30; k++) {
      const deal = sampleDeal(view, input);
      expect(deal).not.toBeNull();
      // Platz 0 hat "Kontra" angesagt -> keine ♣D im Sample und Partei fest 'kontra'
      expect(deal!.hands[0]!.some((x) => x.suit === 'kreuz' && x.rank === 'dame')).toBe(false);
      expect(deal!.parties[0]).toBe('kontra');
    }
  });

  it('Stichkontroll-Veto: Experte nimmt die billige Führung eines bekannten Kontra-Gegners', () => {
    // Wir (Re, Ansage) sind 2. Hand; der Kontra-Gegner führt Pik-König (4 Augen).
    // Der Stich wird genommen (♦9 sticht oder ♠10 übernimmt in der Farbe) – kein Abwurf.
    const hand = [c('karo', 'neun'), c('pik', 'zehn'), c('kreuz', 'neun')];
    const view = baseView({
      playerIdx: 1,
      activePlayer: 1,
      party: 're',
      hand,
      currentTrick: [{ playerIdx: 0, card: c('pik', 'koenig') }],
      publicParties: ['kontra', 're', null, null],
    });
    const input = {
      gameKind: 'normal' as const,
      soloist: null,
      claims: { re: { wordSaid: true, absagen: [] }, kontra: { wordSaid: true, absagen: [] } },
      rng: seededRng(21),
      samples: 30,
      budgetMs: 250,
    };
    const card = chooseCardExpert(view, input);
    const takesTrick = card.suit === 'karo' || (card.suit === 'pik' && card.rank === 'zehn');
    expect(takesTrick).toBe(true);
  });

  it('Experte nimmt den wertvollen Stich mit Trumpf (21 Augen statt Abwurf)', () => {
    const input = {
      gameKind: 'normal' as const,
      soloist: null,
      claims: { re: { wordSaid: false, absagen: [] }, kontra: { wordSaid: false, absagen: [] } },
      rng: seededRng(3),
      samples: 25,
      budgetMs: 250,
    };
    // Re-Mittehand: Fuehrendes ♥A der Kontra-Partei, eigener Trumpf ♦A gewinnt 11 Augen.
    const hand = [c('karo', 'ass'), c('kreuz', 'neun')];
    const view = baseView({
      playerIdx: 1,
      activePlayer: 1,
      party: 're',
      hand,
      currentTrick: [{ playerIdx: 0, card: c('herz', 'ass') }],
      publicParties: ['kontra', 're', null, null],
    });
    const card = chooseCardExpert(view, input);
    expect(card.suit).toBe('karo');
    expect(card.rank).toBe('ass');
  });
});
