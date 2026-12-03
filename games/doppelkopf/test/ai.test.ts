import { describe, expect, it } from 'vitest';
import type { CardInstance } from '@spiel/shared';
import { buildAiView, chooseCard, chooseAnnouncement, chooseTaufen, chooseVorbehalt } from '../src/ai';
import { buildCardOrder, isLegalPlay } from '../src/order';

const c = (suit: string, rank: string, copy: 0 | 1 = 0): CardInstance => ({
  suit: suit as never,
  rank: rank as never,
  copy,
});

describe('Solo-Spielweise', () => {
  const order = buildCardOrder('normal');

  function soloView(hand: CardInstance[], tricks: any[] = [], active = 0, me = 0, currentTrick: any[] = []) {
    return buildAiView(order, hand, currentTrick, tricks, me, me, 're', ['re', null, null, null], 'soloLike');
  }

  it('Solospieler führt das Fehl-Ass statt der Kreuz Dame im Freistich', () => {
    const hand = [c('herz', 'ass'), c('kreuz', 'dame'), c('pik', 'dame'), c('karo', 'zehn'), c('karo', 'neun'), c('pik', 'zehn'), c('pik', 'koenig')];
    const view = soloView(hand);
    const selected = chooseCard(view, 'fortgeschritten');
    expect(selected.suit).toBe('herz');
    expect(selected.rank).toBe('ass');
  });

  it('Solospieler ohne stehende Asse zieht bei genug Trümpfen von oben', () => {
    const hand = [
      c('herz', 'zehn'), c('kreuz', 'dame'), c('pik', 'dame'), c('karo', 'dame'),
      c('karo', 'zehn'), c('karo', 'koenig'), c('kreuz', 'neun'), c('pik', 'neun'),
    ];
    const view = buildAiView(order, hand, [], [], 0, 0, 're', ['re', null, null, null], 'soloLike');
    const selected = chooseCard(view, 'fortgeschritten');
    expect(selected.rank).toBe('zehn'); // ♥10 – Auszug von oben
  });

  it('Schwacher Solospieler (vorgeführt) spielt Asse zuerst statt Trumpf zu ziehen', () => {
    // 4 Trümpfe + 2 Asse: Trumpf-Auszug lohnt nicht, Asse zuerst
    const hand = [c('karo', 'zehn'), c('karo', 'neun'), c('kreuz', 'ass'), c('pik', 'ass'), c('herz', 'neun'), c('herz', 'koenig')];
    const view = buildAiView(order, hand, [], [], 0, 0, 're', ['re', null, null, null], 'soloLike');
    const selected = chooseCard(view, 'fortgeschritten');
    expect(selected.rank).toBe('ass');
  });

  it('Schwache Hand meldet kein Pflichtsolo an (wartet auf Vorführen)', () => {
    // 8 Trümpfe, 0 Hochtrümpfe (♥10/Damen/♦D), 1 Fehl-Ass – zu schwach
    const hand = [
      c('karo', 'ass'), c('karo', 'zehn'), c('karo', 'koenig'), c('karo', 'neun'), c('karo', 'zehn', 1),
      c('kreuz', 'ass'), c('kreuz', 'zehn'), c('kreuz', 'koenig'), c('kreuz', 'neun'),
    ];
    const choice = chooseVorbehalt(hand, order, { pflichtsoloPossible: true, lustsoloPossible: true, forcedPflichtsolo: false }, 'fortgeschritten');
    expect(choice).toBe('gesund');
  });

  it('Starkes Hand meldet Pflichtsolo (Hochtrümpfe + Trümpfe)', () => {
    const hand = [
      c('herz', 'zehn'), c('kreuz', 'dame'), c('pik', 'dame'), c('karo', 'dame'),
      c('kreuz', 'bube'), c('pik', 'bube'), c('karo', 'zehn'), c('karo', 'neun'), c('herz', 'bube'),
    ];
    const choice = chooseVorbehalt(hand, order, { pflichtsoloPossible: true, lustsoloPossible: true, forcedPflichtsolo: false }, 'fortgeschritten');
    expect(choice).toBe('pflichtsolo');
  });

  it('Taufen wählt Damensolo bei vielen Damen, Fleischloser bei vier Assen', () => {
    const damenHand = [c('kreuz', 'dame'), c('pik', 'dame'), c('herz', 'dame'), c('karo', 'dame'), c('kreuz', 'dame', 1), c('pik', 'dame', 1), c('kreuz', 'ass'), c('pik', 'ass')];
    expect(chooseTaufen(damenHand, false, 'fortgeschritten')).toEqual({ type: 'solo', solo: 'damensolo' });
    const acesHand = [c('kreuz', 'ass'), c('kreuz', 'ass', 1), c('pik', 'ass'), c('pik', 'ass', 1), c('herz', 'ass'), c('karo', 'ass'), c('pik', 'zehn'), c('pik', 'koenig')];
    expect(chooseTaufen(acesHand, false, 'fortgeschritten')).toEqual({ type: 'solo', solo: 'fleischlos' });
  });

  it('Fuchs sticht bei Erstführung der Farbe (Void-Modell: Gegner halten die Farbe noch)', () => {
    // Zweiter Stich: erstmalig Kreuz geführt (nur ♣A draußen), wir haben Fuchs + Fehl
    const hand = [c('karo', 'ass'), c('pik', 'neun')];
    const prior = [[
      { playerIdx: 1, card: c('pik', 'koenig') },
      { playerIdx: 2, card: c('pik', 'zehn') },
      { playerIdx: 3, card: c('pik', 'neun') },
      { playerIdx: 0, card: c('herz', 'ass') },
    ]];
    const trick = [{ playerIdx: 0, card: c('kreuz', 'ass') }];
    const view = buildAiView(order, hand, trick, prior, 1, 1, 'kontra', [null, 'kontra', null, null], 'normal');
    const selected = chooseCard(view, 'fortgeschritten');
    expect(selected.suit).toBe('karo');
    expect(selected.rank).toBe('ass');
  });
});

describe('KI-Stufen', () => {
  it('Einfach und Fortgeschritten wählen immer eine Karte aus der Hand', () => {
    const order = buildCardOrder('normal');
    const hand = [c('karo', 'ass'), c('herz', 'neun'), c('kreuz', 'ass')];
    const trick = [{ playerIdx: 0, card: c('herz', 'koenig') }];
    const view = buildAiView(order, hand, trick, [], 1, 1, 're', [null, 're', null, null]);

    for (const level of ['einfach', 'fortgeschritten'] as const) {
      const selected = chooseCard(view, level);
      expect(hand).toContainEqual(selected);
      expect(isLegalPlay(order, trick, hand, selected)).toBe(true);
    }
  });

  it('Fortgeschritten nimmt als Hinterhand den Fehlstich mit dem Fuchs', () => {
    const order = buildCardOrder('normal');
    const hand = [c('karo', 'ass'), c('pik', 'neun')];
    // Hinterhand: ♥A geführt, zwei Spieler folgten, wir sind letzter
    const trick = [
      { playerIdx: 0, card: c('herz', 'ass') },
      { playerIdx: 1, card: c('kreuz', 'neun') },
      { playerIdx: 2, card: c('pik', 'koenig') },
    ];
    const view = buildAiView(order, hand, trick, [], 3, 3, 'kontra', ['re', null, null, 'kontra']);
    const selected = chooseCard(view, 'fortgeschritten');
    expect(selected.suit).toBe('karo');
    expect(selected.rank).toBe('ass');
  });

  it('Fuchs wird nicht zum Überstechen eines niedrigen Trümpfs verschwendet (Mittehand, beide Stufen)', () => {
    const order = buildCardOrder('normal');
    // ♦9 (niedrigster Trumpf) geführt, wir sind Mittehand – der Fuchs ließe sich leicht überstechen;
    // der ♦10 gewinnt genauso und schont den Fuchs.
    const hand = [c('karo', 'ass'), c('karo', 'zehn'), c('pik', 'neun')];
    const trick = [{ playerIdx: 0, card: c('karo', 'neun') }];
    for (const level of ['einfach', 'fortgeschritten'] as const) {
      const view = buildAiView(order, hand, trick, [], 1, 1, 'kontra', [null, 'kontra', null, null]);
      const selected = chooseCard(view, level);
      expect(selected.rank).toBe('zehn'); // ♦10 statt Fuchs
    }
  });

  it('Bekannter Partner wird nicht überstochen – stattdessen wird geschmiert (10 statt Neun)', () => {
    const order = buildCardOrder('normal');
    // Partner (Platz 0) hat ♥A geführt und gewinnt; wir sind Hinterhand und können nicht bedienen.
    const hand = [c('kreuz', 'zehn'), c('pik', 'neun'), c('karo', 'neun')];
    const trick = [
      { playerIdx: 0, card: c('herz', 'ass') },
      { playerIdx: 1, card: c('pik', 'neun') },
      { playerIdx: 2, card: c('herz', 'koenig') },
    ];
    const view = buildAiView(order, hand, trick, [], 3, 3, 're', ['re', null, null, 're']);
    const selected = chooseCard(view, 'fortgeschritten');
    // ♣10 schmiert 10 Augen in den sicheren Partnerstich statt einer Neun
    expect(selected.suit).toBe('kreuz');
    expect(selected.rank).toBe('zehn');
  });

  it('Experten-Fall: Dame wird beim Schmieren geschont, Fehl-Neun stattdessen abgeworfen', () => {
    const order = buildCardOrder('normal');
    // Partner (Platz 1) hat mit ♥D überstochen und gewinnt sicher; wir sind Hinterhand,
    // können die geführte Kreuz nicht bedienen und halten Dame + Neune.
    const hand = [c('karo', 'dame'), c('herz', 'neun'), c('pik', 'neun')];
    const trick = [
      { playerIdx: 0, card: c('kreuz', 'ass') },
      { playerIdx: 1, card: c('herz', 'dame') },
      { playerIdx: 2, card: c('kreuz', 'zehn') },
    ];
    const view = buildAiView(order, hand, trick, [], 3, 3, 're', ['re', 're', null, 're']);
    const selected = chooseCard(view, 'fortgeschritten');
    expect(selected.rank).toBe('neun'); // Neun statt Dame
  });

  it('Schmieren bevorzugt Ass/10 der Fehlfarbe, nicht Trumpf', () => {
    const order = buildCardOrder('normal');
    // Partner gewinnt sicher mit ♥D; Hinterhand; wir haben Ass + Neun (Fehl) und ♦10 (Trumpf)
    const hand = [c('kreuz', 'ass'), c('kreuz', 'neun'), c('karo', 'zehn'), c('herz', 'neun')];
    const trick = [
      { playerIdx: 0, card: c('pik', 'ass') },
      { playerIdx: 1, card: c('herz', 'dame') },
      { playerIdx: 2, card: c('pik', 'zehn') },
    ];
    const view = buildAiView(order, hand, trick, [], 3, 3, 're', ['re', 're', null, 're']);
    const selected = chooseCard(view, 'fortgeschritten');
    expect(selected.suit).toBe('kreuz');
    expect(selected.rank).toBe('ass'); // 11 Augen in den sicheren Partnerstich
  });

  it('Gegner hält den Trumpfstich – wir nehmen mit dem schwächsten ausreichenden Trumpf', () => {
    const order = buildCardOrder('normal');
    // Gegner (Platz 0) führt ♦9 (0 Augen); wir müssen Trumpf bedienen, halten ♥D.
    const hand = [c('herz', 'dame'), c('kreuz', 'neun')];
    const trick = [{ playerIdx: 0, card: c('karo', 'neun') }];
    const view = buildAiView(order, hand, trick, [], 1, 1, 'kontra', [null, 'kontra', null, null]);
    const selected = chooseCard(view, 'fortgeschritten');
    expect(selected.suit).toBe('herz');
    expect(selected.rank).toBe('dame');
  });

  it('Unklarer Gewinner beim Trumpfstich: mitnehmen statt schenken', () => {
    const order = buildCardOrder('normal');
    const hand = [c('karo', 'koenig'), c('kreuz', 'neun')];
    const trick = [{ playerIdx: 0, card: c('karo', 'neun') }];
    const view = buildAiView(order, hand, trick, [], 1, 1, 'kontra', [null, 'kontra', null, null]);
    const selected = chooseCard(view, 'fortgeschritten');
    expect(selected.suit).toBe('karo');
    expect(selected.rank).toBe('koenig');
  });

  it('Trumpfstarker Spieler führt vom höchsten Trumpf abwärts statt ♦9', () => {
    const order = buildCardOrder('normal');
    const hand = [
      c('herz', 'zehn'), c('kreuz', 'dame'), c('pik', 'dame'), c('karo', 'dame'), c('karo', 'neun'), c('kreuz', 'neun'),
    ];
    // nicht Freistich: ein fertiger Stich liegt bereits
    const prior = [[
      { playerIdx: 1, card: c('herz', 'koenig') },
      { playerIdx: 2, card: c('kreuz', 'neun') },
      { playerIdx: 3, card: c('herz', 'neun') },
      { playerIdx: 0, card: c('herz', 'ass') },
    ]];
    const view = buildAiView(order, hand, [], prior, 0, 0, 're', ['re', null, null, null]);
    const selected = chooseCard(view, 'fortgeschritten');
    expect(selected.suit).toBe('herz');
    expect(selected.rank).toBe('zehn');
  });

  it('Überstechen generell: schwacher Trumpf genügt, wenn kein besseres Überstechen droht', () => {
    const order = buildCardOrder('normal');
    // Gesehene (bessere) Truempe: Herz10, KreuzD, PikD, HerzD, KaroD sind bereits gespielt
    const prior = [
      [{ playerIdx: 0, card: c('herz', 'zehn') }, { playerIdx: 1, card: c('kreuz', 'dame') }, { playerIdx: 2, card: c('pik', 'dame') }, { playerIdx: 3, card: c('herz', 'dame') }],
      [{ playerIdx: 0, card: c('karo', 'dame') }, { playerIdx: 1, card: c('pik', 'neun') }, { playerIdx: 2, card: c('herz', 'neun') }, { playerIdx: 3, card: c('kreuz', 'neun') }],
    ];
    // Herz-Ass geführt, Gegner sticht mit ♦B – wir halten ♥D (stark) und ♣B (schwächer), beide gewinnen
    const trick = [{ playerIdx: 0, card: c('herz', 'ass') }, { playerIdx: 1, card: c('karo', 'bube') }];
    const hand = [c('herz', 'dame', 1), c('kreuz', 'bube'), c('pik', 'koenig')];
    const view = buildAiView(order, hand, trick, prior, 2, 2, 're', ['re', 'kontra', 're', null]);
    const selected = chooseCard(view, 'fortgeschritten');
    // kein besseres Überstechen mehr möglich -> der schwächere Trumpf (♣B) genügt
    expect(selected.suit).toBe('kreuz');
    expect(selected.rank).toBe('bube');
  });

  it('Überstechen generell: hohes Überstech-Risiko -> es wird höher gestochen', () => {
    const order = buildCardOrder('normal');
    // Pik ist fast leer (7 Karten gespielt) -> der Spieler dahinter ist sicher void und hält
    // wahrscheinlich einen besseren Trumpf -> hohes Risiko trotz starker eigener Karten.
    const prior = [
      [{ playerIdx: 0, card: c('pik', 'ass', 0) }, { playerIdx: 1, card: c('pik', 'ass', 1) }, { playerIdx: 2, card: c('pik', 'zehn', 0) }, { playerIdx: 3, card: c('pik', 'zehn', 1) }],
      [{ playerIdx: 0, card: c('pik', 'koenig', 0) }, { playerIdx: 1, card: c('pik', 'koenig', 1) }, { playerIdx: 2, card: c('pik', 'neun', 0) }, { playerIdx: 3, card: c('herz', 'neun') }],
    ];
    const trick = [{ playerIdx: 0, card: c('pik', 'neun', 1) }, { playerIdx: 1, card: c('karo', 'bube') }];
    const hand = [c('herz', 'dame'), c('kreuz', 'bube'), c('kreuz', 'neun')];
    const view = buildAiView(order, hand, trick, prior, 2, 2, 're', ['re', 'kontra', 're', null]);
    const selected = chooseCard(view, 'fortgeschritten');
    // hohes Risiko -> stärkster verfügbarer Trumpf (♥D) statt des schwachen ♣B
    expect(selected.suit).toBe('herz');
    expect(selected.rank).toBe('dame');
  });

  it('Fuchs-gegen-Fuchs: eigener Fuchs wird nicht gespielt, wenn die Partei unklar ist', () => {
    const order = buildCardOrder('normal');
    // Kreuz geführt, unbekannter Spieler sticht mit dem Fuchs – unser Fuchs kann ihn nicht überstechen
    const trick = [{ playerIdx: 0, card: c('kreuz', 'koenig') }, { playerIdx: 1, card: c('karo', 'ass') }];
    const hand = [c('karo', 'ass', 1), c('herz', 'neun'), c('herz', 'koenig')];
    const view = buildAiView(order, hand, trick, [], 2, 2, 're', ['re', null, 're', null]);
    const selected = chooseCard(view, 'fortgeschritten');
    expect(selected.suit).not.toBe('karo'); // kein Fuchs-Abwurf
    expect(selected.suit).toBe('herz');
  });

  it('Bekannter Gegner-Fuchs: es wird mit einem stärkeren Trumpf gefangen (nicht mit dem Fuchs)', () => {
    const order = buildCardOrder('normal');
    const trick = [{ playerIdx: 0, card: c('kreuz', 'koenig') }, { playerIdx: 1, card: c('karo', 'ass') }];
    const hand = [c('herz', 'dame'), c('karo', 'ass', 1), c('herz', 'neun')];
    const view = buildAiView(order, hand, trick, [], 2, 2, 're', ['re', 'kontra', 're', null]);
    const selected = chooseCard(view, 'fortgeschritten');
    expect(selected.suit).toBe('herz'); // ♥D sticht den Gegner-Fuchs
    expect(selected.rank).toBe('dame');
  });

  it('Überstechen bei unklarer Partei: es wird genommen statt abgeworfen', () => {
    const order = buildCardOrder('normal');
    const trick = [{ playerIdx: 0, card: c('kreuz', 'zehn') }, { playerIdx: 1, card: c('karo', 'bube') }];
    const hand = [c('herz', 'dame'), c('herz', 'ass'), c('pik', 'neun')];
    const view = buildAiView(order, hand, trick, [], 2, 2, 're', [null, null, 're', null]);
    const selected = chooseCard(view, 'fortgeschritten');
    expect(selected.suit).toBe('herz'); // übersticht den Gegner-/Unklar-Stich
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
    const selected = chooseCard(view, 'fortgeschritten');
    expect(selected.suit).toBe('kreuz');
    expect(selected.rank).toBe('bube');
  });

  it('Zweite Pik-Dame wird nicht gespielt, wenn die erste den Stich hält', () => {
    const order = buildCardOrder('normal');
    const trick = [
      { playerIdx: 0, card: c('pik', 'neun') },
      { playerIdx: 1, card: c('pik', 'dame') }, // Gleichstand -> der vordere gewinnt
      { playerIdx: 2, card: c('kreuz', 'neun') },
    ];
    const hand = [c('pik', 'dame', 1), c('herz', 'neun'), c('kreuz', 'ass')];
    const view = buildAiView(order, hand, trick, [], 3, 3, 're', ['re', 'kontra', 'kontra', 're'], 'normal');
    const selected = chooseCard(view, 'fortgeschritten');
    expect(selected.suit).toBe('herz');
    expect(selected.rank).toBe('neun');
  });

  it('Fortgeschritten übernimmt den Stich nicht vom eigenen Partner (kein Herz-Zehn-Overstich)', () => {
    const order = buildCardOrder('normal');
    // Fehl geführt, Platz 1 (eigener Partner) sticht mit der Kreuz-Dame nach.
    const trick = [
      { playerIdx: 0, card: c('kreuz', 'ass') },
      { playerIdx: 1, card: c('kreuz', 'dame') },
      { playerIdx: 2, card: c('pik', 'neun') },
    ];
    const hand = [c('herz', 'zehn'), c('herz', 'koenig'), c('pik', 'koenig')];
    const view = buildAiView(order, hand, trick, [], 3, 3, 're', ['kontra', 're', 'kontra', 're'], 'normal');
    const selected = chooseCard(view, 'fortgeschritten');
    expect(selected.rank).toBe('koenig'); // schmieren statt den Partnerstich nehmen
  });

  it('Fortgeschritten wirft die Dame nicht ab, wenn der Stich nicht mehr zu gewinnen ist', () => {
    const order = buildCardOrder('normal');
    const trick = [
      { playerIdx: 0, card: c('herz', 'zehn') }, // Gegner hält mit höchstem Trumpf
      { playerIdx: 1, card: c('kreuz', 'neun') },
      { playerIdx: 2, card: c('pik', 'neun') },
    ];
    const hand = [c('pik', 'dame'), c('kreuz', 'bube')];
    const view = buildAiView(order, hand, trick, [], 3, 3, 're', ['kontra', 'kontra', 'kontra', 're'], 'normal');
    const selected = chooseCard(view, 'fortgeschritten');
    expect(selected.rank).toBe('bube'); // schwächster Trumpf geht raus, Dame bleibt erhalten
  });

  it('Kontra-Solo-Verteidigung: führt die nachweisliche Void-Farbe des Solisten an', () => {
    const order = buildCardOrder('farbsolo', 'karo'); // Pik ist hier Fehlfarbe
    // Solist (Platz 0) hat Pik abgeworfen -> void in Pik
    const prior = [[
      { playerIdx: 1, card: c('pik', 'ass') },
      { playerIdx: 0, card: c('herz', 'neun') },
      { playerIdx: 2, card: c('pik', 'zehn') },
      { playerIdx: 3, card: c('pik', 'koenig') },
    ]];
    const hand = [c('pik', 'neun'), c('kreuz', 'ass'), c('herz', 'koenig'), c('pik', 'zehn', 1)];
    const view = buildAiView(order, hand, [], prior, 1, 1, 'kontra', ['re', 'kontra', 'kontra', 'kontra'], 'soloLike');
    const selected = chooseCard(view, 'fortgeschritten');
    expect(selected.suit).toBe('pik');
  });

  it('Lone low trump wird nicht geführt, solange Fehlfarben vorhanden sind', () => {
    const order = buildCardOrder('normal');
    const hand = [c('karo', 'neun'), c('pik', 'zehn'), c('kreuz', 'neun'), c('herz', 'neun')];
    const view = buildAiView(order, hand, [], [], 0, 0, 'kontra', [null, 'kontra', null, null]);
    const selected = chooseCard(view, 'fortgeschritten');
    expect(selected.suit).not.toBe('karo');
  });

  it('Fortgeschrittene Ansage verlangt stärkere Trumpfkontrolle', () => {
    const order = buildCardOrder('normal');
    const hand = [
      c('karo', 'ass'), c('karo', 'zehn'), c('karo', 'koenig'), c('karo', 'neun'), c('karo', 'dame'),
      c('kreuz', 'ass'), c('pik', 'ass'),
    ];
    const allowed = ['re'];
    expect(chooseAnnouncement(allowed, hand, order, 80, 100, 'einfach')).toEqual({ level: 're' });
    expect(chooseAnnouncement(allowed, hand, order, 80, 100, 'fortgeschritten')).toBeNull();
  });

  it('Fortgeschrittenes Taufen wählt die stärkste Farbverteilung statt immer Karo', () => {
    const hand = [
      c('herz', 'ass'), c('herz', 'zehn'), c('herz', 'koenig'), c('herz', 'neun'),
      c('herz', 'dame'), c('kreuz', 'ass'),
    ];
    expect(chooseTaufen(hand, false, 'fortgeschritten')).toEqual({ type: 'solo', solo: 'farbsolo', suit: 'herz' });
  });
});
