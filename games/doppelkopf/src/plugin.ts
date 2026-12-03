/**
 * Doppelkopf-GamePlugin: kapselt Spielanlage, Züge, KI-Logik und Runden-Buchhaltung
 * (TSR 4.2.3/4.2.5 Vorführen, Geber-Wechsel) hinter der GamePlugin-Schnittstelle.
 */
import type { AfterGameOpts, AiLevel, CreateGameOpts, GamePlugin, GameResultView, PlayerInfo } from '@spiel/shared';
import { DokoGame, type GameSetup } from './game';
import type { CardInstance } from '@spiel/shared';
import type { DokoAction, RulesProfile, VorbehaltKind } from './types';
import { DDOV_PROFILE, SOTTRUM_PROFILE } from './types';
import {
  buildAiView,
  chooseAnnouncement,
  chooseCard,
  chooseTaufen,
  chooseVorbehalt,
} from './ai';
import {
  chooseAnnouncementExpert,
  chooseCardExpert,
  chooseTaufenExpert,
  chooseVorbehaltExpert,
} from './expert';

/**
 * Konfiguration der Experten-KI (Simulation). Wird vom Host gesetzt (Server liest
 * ENV, Bench/tests setzen eigene Werte) – dieses Modul bleibt umgebungsunabhaengig.
 */
export interface ExpertConfig {
  budgetMs: number;
  samples: number;
  /** Verhaltensgewichtetes Sampling (Default 0 = aus) und Policy-Noise (Default 0 = aus). */
  behaviorWeight: number;
  policyNoise: number;
  marginWeight: number;
}

export const DEFAULT_EXPERT_CONFIG: ExpertConfig = {
  budgetMs: 400,
  samples: 200,
  behaviorWeight: 0,
  policyNoise: 0,
  marginWeight: 0.05,
};

type DokoState = DokoGame;
type PflichtsoloDone = boolean[];

function expertInput(state: DokoState, cfg: ExpertConfig) {
  return {
    gameKind: state.isSolo() ? ('soloLike' as const) : ('normal' as const),
    soloist: state.soloist ?? state.hochzeiter,
    claims: {
      re: { wordSaid: state.claims.re.wordSaid, absagen: [...state.claims.re.absagen] },
      kontra: { wordSaid: state.claims.kontra.wordSaid, absagen: [...state.claims.kontra.absagen] },
    },
    partiesKnown: state.allPartiesPublic(),
    budgetMs: cfg.budgetMs,
    samples: cfg.samples,
    behaviorWeight: cfg.behaviorWeight,
    policyNoise: cfg.policyNoise,
    marginWeight: cfg.marginWeight,
  };
}

/** TSR 4.2.3: Pflichtsolo-Vorführen, wenn zu wenige Spiele für ausstehende Pflichtsolos bleiben. */
function checkVorfuehrung(profile: RulesProfile, done: PflichtsoloDone, gamesLeftInRound: number, dealer: number): { seat: number; forced: boolean } {
  if (!profile.pflichtsolo) return { seat: -1, forced: false };
  const outstanding = [0, 1, 2, 3].filter((i) => !done[i]);
  if (outstanding.length > 0 && outstanding.length >= gamesLeftInRound) {
    for (let k = 1; k <= 4; k++) {
      const seat = (dealer + k) % 4;
      if (!done[seat]) return { seat, forced: true };
    }
  }
  return { seat: -1, forced: false };
}

export function createDoppelkopfPlugin(expert: Partial<ExpertConfig> = {}): GamePlugin {
  const cfg: ExpertConfig = { ...DEFAULT_EXPERT_CONFIG, ...expert };
  return {
  gameId: 'doppelkopf',
  gameName: 'Doppelkopf',
  seats: 4,
  gameConfig: DDOV_PROFILE,
  gamesPerRound: DDOV_PROFILE.gamesPerRound,

  /** Regelwerk der Lobby: 'ddov' (Standard) oder 'sottrum'. */
  normalizeGameConfig(config: unknown): unknown {
    const c = (config ?? {}) as { variant?: string; id?: string };
    const variant = c.variant ?? (c.id === 'sottrum' ? 'sottrum' : 'ddov');
    return variant === 'sottrum' ? SOTTRUM_PROFILE : DDOV_PROFILE;
  },

  defaultRoundState(): unknown {
    return [false, false, false, false];
  },

  createGame(opts: CreateGameOpts): unknown {
    const profile = (opts.gameConfig as RulesProfile | undefined)?.variant
      ? (opts.gameConfig as RulesProfile)
      : DDOV_PROFILE;
    const pflichtsoloDone = [...((opts.roundState as PflichtsoloDone | undefined) ?? [false, false, false, false])];
    const { seat: vfSeat, forced } = checkVorfuehrung(profile, pflichtsoloDone, opts.gamesLeftInRound, opts.dealer);
    const setup: GameSetup = {
      gameId: opts.gameId,
      profile,
      players: opts.players,
      dealer: opts.dealer,
      pflichtsoloDone,
      roundGameNo: opts.roundGameNo,
      gamesLeftInRound: opts.gamesLeftInRound,
      totalScores: [...opts.totalScores],
      vorgefuehrt: forced,
      vorgefuehrtSeat: forced ? vfSeat : undefined,
      rng: opts.rng,
    };
    return new DokoGame(setup);
  },

  turnSeat(state: unknown): number | null {
    const game = state as DokoState;
    if (game.phase === 'vorbehaltsabfrage') return game.expectedVorbehaltPlayer();
    if (game.phase === 'taufen') return game.taufPlayer();
    if (game.phase === 'spielen') return game.activePlayer;
    return null;
  },

  isFinished(state: unknown): boolean {
    return (state as DokoState).phase === 'beendet';
  },

  isPaused(state: unknown): boolean {
    return (state as DokoState).phase === 'pausiert';
  },

  isTrickHold(state: unknown): boolean {
    return (state as DokoState).trickResolved;
  },

  applyAction(state: unknown, seat: number, action: unknown): void {
    const game = state as DokoState;
    const act = action as DokoAction;
    switch (act.type) {
      case 'vorbehalt':
        game.declareVorbehalt(seat, act.choice as 'gesund' | VorbehaltKind);
        break;
      case 'taufen':
        game.taufen(seat, act.choice as never);
        break;
      case 'ansage':
        game.announce(seat, act.level);
        break;
      case 'playCard':
        game.playCard(seat, act.cardId);
        break;
      default:
        throw new Error(`Unbekannte Aktion: ${String((act as { type?: string }).type)}`);
    }
  },

  aiTurn(state: unknown, seat: number, level: AiLevel): void {
    const game = state as DokoState;
    if (game.phase === 'vorbehaltsabfrage') {
      const opts = {
        pflichtsoloPossible: game.setup.profile.pflichtsolo === true && !game.vorgefuehrt && !game.setup.pflichtsoloDone[seat],
        lustsoloPossible: game.setup.profile.allowLustsolo === true && (!game.setup.profile.pflichtsolo || game.setup.pflichtsoloDone[seat] === true),
        forcedPflichtsolo: game.vorgefuehrt,
      };
      const choice = level === 'experte'
        ? chooseVorbehaltExpert(game.hands[seat]!, opts)
        : chooseVorbehalt(game.hands[seat]!, game.order, opts, level);
      game.declareVorbehalt(seat, choice);
      return;
    }
    if (game.phase === 'taufen') {
      const opts = game.taufOptions();
      const choice = level === 'experte'
        ? chooseTaufenExpert(game.hands[seat]!, opts.hochzeit, { budgetMs: 600, soloKinds: game.setup.profile.soloKinds })
        : chooseTaufen(game.hands[seat]!, opts.hochzeit, level, game.setup.profile.soloKinds);
      game.taufen(seat, choice as never);
      return;
    }
    if (game.phase !== 'spielen') return;

    const publicParties = [0, 1, 2, 3].map((i) => (i === seat ? game.partyOf(i) : game.publicPartyOf(i)));
    const currentTrick = game.trickResolved ? [] : game.currentTrick;
    const startHandSize = game.setup.profile.variant === 'sottrum' ? 10 : 12;
    const view = buildAiView(game.order, game.hands[seat]!, currentTrick, game.tricks, game.activePlayer, seat, game.partyOf(seat), publicParties, game.isSolo() ? 'soloLike' : 'normal', startHandSize);
    const weddingUnclear = game.gameKind === 'normal' && game.hochzeiter !== null && !game.weddingClarified;

    // Ansagen/Absagen (Engine prueft die Fenster).
    const allowed = game.allowedAnnouncements(seat);
    if (allowed.length > 0 && !weddingUnclear) {
      let choice;
      if (level === 'experte' && game.gameKind !== null) {
        choice = chooseAnnouncementExpert(view, expertInput(game, cfg), allowed);
      } else {
        const publicEyes = game.allPartiesPublic();
        const party = game.partyOf(seat);
        const own = publicEyes ? game.partyEyes(party) : null;
        const opp = publicEyes ? game.partyEyes(party === 're' ? 'kontra' : 're') : null;
        choice = chooseAnnouncement(allowed, game.hands[seat]!, game.order, opp, own, level);
      }
      if (choice) game.announce(seat, choice.level);
    }

    let card: CardInstance;
    if (level === 'experte' && game.gameKind !== null && !weddingUnclear) {
      card = chooseCardExpert(view, expertInput(game, cfg));
    } else {
      card = chooseCard(view, level === 'experte' ? 'fortgeschritten' : level);
    }
    game.playCard(seat, `${card.suit}-${card.rank}-${card.copy}`);
  },

  serializeFor(state: unknown, seat: number | null): unknown {
    return (state as DokoState).publicState(seat);
  },

  result(state: unknown): GameResultView | null {
    const game = state as DokoState;
    if (!game.result) return null;
    const soloist = game.isSolo() ? game.soloist : null;
    return {
      scores: game.result.scores,
      details: game.result.details,
      breakdown: game.result.breakdown,
      statsDelta: [0, 1, 2, 3].map((i) => ({
        games: 1,
        wins: (game.result!.scores[i] ?? 0) > 0 ? 1 : 0,
        solos: soloist === i ? 1 : 0,
        soloWins: soloist === i && (game.result!.scores[i] ?? 0) > 0 ? 1 : 0,
      })),
      extra: { gameValue: game.result.gameValue, solo: game.result.solo },
    };
  },

  afterGame(opts: AfterGameOpts): { roundState: unknown; dealer: number } {
    const game = opts.state as DokoState;
    const done = [...((opts.roundState as PflichtsoloDone | undefined) ?? [false, false, false, false])];
    let dealer = opts.dealer;
    // TSR 4.2.5: nach Pflichtsolo gibt derselbe Geber noch einmal; Vorführen zählt als Pflichtsolo.
    const soloVorbehalt = game.soloVorbehaltKind;
    if (game.gameKind !== 'normal') {
      if (soloVorbehalt === 'pflichtsolo' && !game.vorgefuehrt) {
        if (game.soloist !== null) done[game.soloist] = true;
      } else {
        if (game.vorgefuehrt && game.soloist !== null) done[game.soloist] = true;
        dealer = (dealer + 1) % 4;
      }
    } else {
      dealer = (dealer + 1) % 4;
    }
    return { roundState: done, dealer };
    },
  };
}

/** Plugin mit Standardeinstellungen (Experte: 200 Samples / 400 ms). */
export const doppelkopfPlugin = createDoppelkopfPlugin();

export type { PlayerInfo };
