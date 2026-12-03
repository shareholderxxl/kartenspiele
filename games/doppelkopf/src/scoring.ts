import type { ScoreBreakdownItem } from '@spiel/shared';
import type { AbsageLevel, GameResult, Party, SpecialPoint } from './types';

export type { GameResult };

export interface Claims {
  wordSaid: boolean;
  absagen: AbsageLevel[];
}

export interface TrickCore {
  winner: number;
  eyes: number;
  winningCard: { suit: string; rank: string };
  cards: { playerIdx: number; suit: string; rank: string }[];
}

export interface GameCoreState {
  kind: 'normal' | 'soloLike';
  soloist: number | null;
  reEyes: number;
  kontraEyes: number;
  tricks: TrickCore[];
  claims: { re: Claims; kontra: Claims };
  partyOf(i: number): Party;
}

/** Eigenes Ziel, das sich eine Partei mit einer Absage setzt (TSR 7.1). */
const OWN_TARGET: Record<AbsageLevel, number> = {
  keine90: 151, keine60: 181, keine30: 211, schwarz: 241,
};
/** Augenwert, ab dem der Abgesagte gewinnt (TSR 7.1.7/7.1.8). */
const CLAIM_EYES: Record<AbsageLevel, number> = {
  keine90: 90, keine60: 60, keine30: 30, schwarz: 0,
};
/** Augen, die der Abgesagte erreichen muss für den Erreicht-Punkt (TSR 7.2.2 e/f). */
const ERREICHT_EYES: Record<AbsageLevel, number> = {
  keine90: 120, keine60: 90, keine30: 60, schwarz: 30,
};

interface Threshold {
  eyes: number;
  allTricks: boolean;
  anyTrick: boolean;
}

function thresholdFor(party: Party, core: GameCoreState): Threshold {
  const own = party === 're' ? core.claims.re : core.claims.kontra;
  const opp = party === 're' ? core.claims.kontra : core.claims.re;
  const t: Threshold = { eyes: party === 're' ? 121 : 120, allTricks: false, anyTrick: false };

  // Eigene Absagen: Verpflichtung regelt (TSR 7.1.5/7.1.6)
  for (const l of own.absagen) {
    if (l === 'schwarz') t.allTricks = true;
    else t.eyes = Math.max(t.eyes, OWN_TARGET[l]);
  }
  if (own.absagen.length > 0) return t;

  // Absagen der Gegenseite: Abgesagter gewinnt mit Erreichen der Claim-Stufe (7.1.7/7.1.8)
  if (opp.absagen.length > 0) {
    let claim = Infinity;
    for (const l of opp.absagen) {
      claim = Math.min(claim, CLAIM_EYES[l]);
      if (l === 'schwarz') t.anyTrick = true;
    }
    if (t.anyTrick) {
      t.eyes = Math.min(t.eyes, 121);
      return t;
    }
    t.eyes = Math.min(t.eyes, claim);
    return t;
  }

  // Nur Wortansagen (TSR 7.1.1-7.1.4 / 7.1.2.1-7.1.2.4)
  if (party === 're') {
    t.eyes = opp.wordSaid && !own.wordSaid ? 120 : 121;
  } else {
    t.eyes = own.wordSaid && !opp.wordSaid ? 121 : 120;
  }
  return t;
}

function partyWon(th: Threshold, eyes: number, tricks: number, total: number): boolean {
  if (th.allTricks) return tricks === total;
  if (th.anyTrick) return tricks >= 1;
  return eyes >= th.eyes;
}

export function computeResult(core: GameCoreState, names: string[]): GameResult {
  const reTricks = core.tricks.filter((t) => core.partyOf(t.winner) === 're').length;
  const kontraTricks = core.tricks.length - reTricks;
  const reTh = thresholdFor('re', core);
  const kontraTh = thresholdFor('kontra', core);
  const reWon = partyWon(reTh, core.reEyes, reTricks, core.tricks.length);
  const kontraWon = partyWon(kontraTh, core.kontraEyes, kontraTricks, core.tricks.length);
  const winner: Party | null = reWon && !kontraWon ? 're' : kontraWon && !reWon ? 'kontra' : null;
  const isSolo = core.kind !== 'normal';

  const details: string[] = [];
  const scores = [0, 0, 0, 0];

  const erreicht: { party: Party; level: AbsageLevel; against: Party }[] = [];
  for (const party of ['re', 'kontra'] as const) {
    const claims = party === 're' ? core.claims.re : core.claims.kontra;
    const oppEyes = party === 're' ? core.kontraEyes : core.reEyes;
    for (const l of claims.absagen) {
      if (oppEyes >= ERREICHT_EYES[l]) erreicht.push({ party: party === 're' ? 'kontra' : 're', level: l, against: party });
    }
  }

  const breakdown: ScoreBreakdownItem[] = [];
  const specials: SpecialPoint[] = [];

  // Sonderpunkte gibt es nur im reinen Normalspiel (TSR 7.2.3/7.2.4) –
  // im Solo werden sie als "nicht gewertet" gemeldet.
  const special = computeSpecial(core, winner);
  if (!isSolo) specials.push(...special.items);
  const uncountedSpecials: SpecialPoint[] = isSolo ? special.items : [];
  const netSpecial = special.re - special.kontra;
  // Sonderpunkte werden nettiert und aus Sicht der Siegerpartei signiert (TSR 7.2.3)
  const signedSpecial = winner === 'kontra' ? -netSpecial : netSpecial;

  const ABSAGE_LABEL: Record<AbsageLevel, string> = { keine90: 'keine 90', keine60: 'keine 60', keine30: 'keine 30', schwarz: 'schwarz' };
  const ERREICHT_LABEL: Record<AbsageLevel, string> = { keine90: '120 Augen', keine60: '90 Augen', keine30: '60 Augen', schwarz: '30 Augen' };

  let baseValue = 0;
  if (winner !== null) {
    const loserEyes = winner === 're' ? core.kontraEyes : core.reEyes;
    baseValue = 1;
    breakdown.push({ label: 'Gewonnen (Grundwert)', value: 1, kind: 'base' });
    if (loserEyes < 90) { baseValue += 1; breakdown.push({ label: 'Gegner unter 90 Augen', value: 1, kind: 'base' }); }
    if (loserEyes < 60) { baseValue += 1; breakdown.push({ label: 'Gegner unter 60 Augen', value: 1, kind: 'base' }); }
    if (loserEyes < 30) { baseValue += 1; breakdown.push({ label: 'Gegner unter 30 Augen', value: 1, kind: 'base' }); }
    if (loserEyes === 0) { baseValue += 1; breakdown.push({ label: 'Gegner schwarz gespielt', value: 1, kind: 'base' }); }
    if (core.claims.re.wordSaid) { baseValue += 2; breakdown.push({ label: '"Re" angesagt', value: 2, kind: 'base' }); }
    if (core.claims.kontra.wordSaid) { baseValue += 2; breakdown.push({ label: '"Kontra" angesagt', value: 2, kind: 'base' }); }
    for (const l of core.claims.re.absagen) { baseValue += 1; breakdown.push({ label: `"${ABSAGE_LABEL[l]}" abgesagt (Re)`, value: 1, kind: 'base' }); }
    for (const l of core.claims.kontra.absagen) { baseValue += 1; breakdown.push({ label: `"${ABSAGE_LABEL[l]}" abgesagt (Kontra)`, value: 1, kind: 'base' }); }
    for (const e of erreicht) {
      baseValue += 1;
      breakdown.push({ label: `${ERREICHT_LABEL[e.level]} gegen "${ABSAGE_LABEL[e.level]}" erreicht (${e.party === 're' ? 'Re' : 'Kontra'})`, value: 1, kind: 'base' });
    }
  }

  // Sonderpunkte als Einzel-Rows, signiert aus Sicht der Siegerpartei
  // (bei unentschieden: Partei mit Augenmehrheit, TSR 7.1.3)
  const specialSignParty: Party | null = !isSolo && specials.length > 0
    ? (winner ?? (core.reEyes >= core.kontraEyes ? 're' : 'kontra'))
    : null;
  const pushSpecialRows = () => {
    if (specialSignParty === null) return;
    for (const sp of specials) {
      const who = sp.playerIdx !== null ? ` – ${names[sp.playerIdx] ?? ''}` : '';
      breakdown.push({
        label: `${sp.label}${who}`,
        value: sp.party === specialSignParty ? 1 : -1,
        kind: 'special',
      });
    }
  };

  const gameValue = winner === null ? 0 : baseValue + (isSolo ? 0 : signedSpecial);

  if (winner !== null) {
    details.push(`${winner === 're' ? 'Re' : 'Kontra'} gewinnt (${core.reEyes}:${core.kontraEyes} Augen, Wert ${gameValue}${isSolo ? ', Solo ×3' : ''})`);
    pushSpecialRows();
    if (isSolo) {
      breakdown.push({ label: 'Solo: Spielpunkt ×3 für Solospieler', value: 2 * gameValue, kind: 'base' });
    }
  } else {
    details.push(`Keine Partei hat ihr Ziel erreicht (${core.reEyes}:${core.kontraEyes})`);
    for (const e of erreicht) {
      breakdown.push({ label: `${ERREICHT_LABEL[e.level]} gegen "${ABSAGE_LABEL[e.level]}" erreicht (${e.party === 're' ? 'Re' : 'Kontra'})`, value: 1, kind: 'base' });
    }
    pushSpecialRows();
  }
  if (specials.length > 0) {
    details.push(...specials.map((sp) => `${sp.label}${sp.party === 're' ? ' (Re)' : ' (Kontra)'}`));
  }

  if (isSolo) {
    const soloist = core.soloist!;
    const soloSign = winner === 're' ? 1 : -1;
    scores[soloist] = 3 * soloSign * gameValue;
    for (let i = 0; i < 4; i++) if (i !== soloist) scores[i] = -soloSign * gameValue;
  } else if (winner !== null) {
    for (let i = 0; i < 4; i++) {
      scores[i] = core.partyOf(i) === winner ? gameValue : -gameValue;
    }
  } else {
    // TSR 7.1.3: nur Erreicht-Punkte und Sonderpunkte
    for (const e of erreicht) {
      for (let i = 0; i < 4; i++) scores[i]! += core.partyOf(i) === e.party ? 1 : -1;
    }
    const signParty: Party = core.reEyes > 120 ? 're' : 'kontra';
    if (netSpecial !== 0) {
      for (let i = 0; i < 4; i++) scores[i]! += (core.partyOf(i) === signParty ? 1 : -1) * Math.abs(netSpecial);
    }
  }

  return { winner, gameValue, solo: isSolo, scores, details, breakdown, specials, uncountedSpecials, tucks: 0, kontra: core.claims.kontra.wordSaid, re: core.claims.re.wordSaid };
}

/** Sonderpunkte gemäß TSR 7.2.3 – nur im reinen Normalspiel. */
function computeSpecial(core: GameCoreState, winner: Party | null): { re: number; kontra: number; items: SpecialPoint[] } {
  const items: SpecialPoint[] = [];
  let re = 0;
  let kontra = 0;
  core.tricks.forEach((t, i) => {
    const wp = core.partyOf(t.winner);
    if (t.eyes >= 40) {
      if (wp === 're') re++; else kontra++;
      items.push({ label: `Doppelkopf (Stich ${i + 1}, ${t.eyes} Augen)`, party: wp, playerIdx: t.winner });
    }
    // Fuchs gefangen: Karo-Ass der Gegenpartei wurde eingezogen
    for (const c of t.cards) {
      if (c.suit === 'karo' && c.rank === 'ass' && core.partyOf(c.playerIdx) !== wp) {
        if (wp === 're') re++; else kontra++;
        items.push({ label: `Fuchs gefangen (Stich ${i + 1})`, party: wp, playerIdx: t.winner });
      }
    }
    if (i === core.tricks.length - 1) {
      if (t.winningCard.suit === 'kreuz' && t.winningCard.rank === 'bube') {
        if (wp === 're') re++; else kontra++;
        items.push({ label: 'Karlchen (Kreuz-Bube im letzten Stich)', party: wp, playerIdx: t.winner });
      }
    }
  });
  if (core.soloist === null && winner === 'kontra') {
    kontra++;
    items.push({ label: 'Gegen die Kreuz Damen gewonnen', party: 'kontra', playerIdx: null });
  }
  return { re, kontra, items };
}

/**
 * Sottrumer Wertung: Basiswert 1 + Sonderpunkte (zählen auch im Solo) + Tuck-Punkte
 * (je +1 für die Siegerpartei, egal wer sie sagte); Kontra ×2, Re ×4 auf den
 * Gesamtwert. Allein gespielte Hochzeit läuft als Solo (×3 für den Alleinspieler),
 * ohne jeden Hochzeit-Extrapunkt.
 */
export function computeSottrumResult(
  core: GameCoreState,
  names: string[],
  opts: { tucks: number; kontra: boolean; re: boolean },
): GameResult {
  const reTricks = core.tricks.filter((t) => core.partyOf(t.winner) === 're').length;
  const kontraTricks = core.tricks.length - reTricks;
  const reTh = thresholdFor('re', core);
  const kontraTh = thresholdFor('kontra', core);
  const reWon = partyWon(reTh, core.reEyes, reTricks, core.tricks.length);
  const kontraWon = partyWon(kontraTh, core.kontraEyes, kontraTricks, core.tricks.length);
  const winner: Party | null = reWon && !kontraWon ? 're' : kontraWon && !reWon ? 'kontra' : null;
  const isSolo = core.kind !== 'normal';

  // Sonderpunkte gelten auch im Solo (GdK bleibt normalspielbezogen – in computeSpecial geregelt)
  const special = computeSpecial(core, winner);
  const netSpecial = special.re - special.kontra;
  const signedSpecial = winner === 'kontra' ? -netSpecial : netSpecial;
  const tucks = Math.max(0, opts.tucks);
  const value = winner === null ? 0 : 1 + signedSpecial + tucks;
  const faktor = opts.kontra ? (opts.re ? 4 : 2) : 1;

  const scores = [0, 0, 0, 0];
  const details: string[] = [];
  const breakdown: ScoreBreakdownItem[] = [];
  breakdown.push({ label: 'Spiel', value: 1, kind: 'base' });
  if (signedSpecial !== 0) breakdown.push({ label: `Sonderpunkte (netto)`, value: signedSpecial, kind: 'special' });
  if (tucks > 0) breakdown.push({ label: `Tuck ×${tucks}`, value: tucks, kind: 'special' });
  if (opts.kontra) breakdown.push({ label: opts.re ? 'Kontra/Re ×4' : 'Kontra ×2', value: 0, kind: 'special' });

  if (winner !== null) {
    const soloist = core.soloist;
    if (isSolo && soloist !== null) {
      const sign = winner === 're' ? 1 : -1;
      scores[soloist] = 3 * sign * value * faktor;
      for (let i = 0; i < 4; i++) if (i !== soloist) scores[i] = -sign * value * faktor;
    } else {
      // Wert enthält die Sonderpunkte bereits (netto) – keine Doppelzählung
      for (let i = 0; i < 4; i++) {
        scores[i] = (core.partyOf(i) === winner ? value : -value) * faktor;
      }
    }
    details.push(`${winner === 're' ? 'Re' : 'Kontra'} gewinnt (${core.reEyes}:${core.kontraEyes} Augen, Wert ${value}${isSolo ? ', Solo ×3' : ''}${faktor > 1 ? ` ×${faktor}` : ''})`);
  } else {
    details.push(`Unentschieden (${core.reEyes}:${core.kontraEyes} Augen)`);
  }
  for (const sp of special.items) details.push(`${sp.label}${sp.party === 're' ? ' (Re)' : ' (Kontra)'}`);
  if (tucks > 0) details.push(`Tuck ×${tucks}: +${tucks} für die Siegerpartei`);

  return {
    winner,
    gameValue: value,
    solo: isSolo,
    scores,
    details,
    breakdown,
    specials: special.items,
    uncountedSpecials: [],
    tucks,
    kontra: opts.kontra,
    re: opts.re,
  };
}
