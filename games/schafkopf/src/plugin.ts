/**
 * Schafkopf-GamePlugin: verbindet die Schafkopf-Engine mit der GamePlugin-
 * Schnittstelle des Multi-Game-Servers.
 */
import type {
  AfterGameOpts, AiLevel, CreateGameOpts, GamePlugin, GameResultView, PlayerInfo,
} from '@spiel/shared';
import { SchafkopfGame } from './game';
import { chooseAction } from './ai';
import { SCHAFKOPF_PROFILE, normalizeSchafkopfProfile, type SchafkopfAction, type SchafkopfProfile } from './types';

export function createSchafkopfPlugin(): GamePlugin {
  return {
    gameId: 'schafkopf',
    gameName: 'Schafkopf',
    seats: 4,
    gameConfig: SCHAFKOPF_PROFILE,
    gamesPerRound: 16,

    normalizeGameConfig(config: unknown): unknown {
      return normalizeSchafkopfProfile(config);
    },

    defaultRoundState(): unknown {
      return {};
    },

    createGame(opts: CreateGameOpts): unknown {
      return new SchafkopfGame({
        gameId: opts.gameId,
        players: opts.players as PlayerInfo[],
        dealer: opts.dealer % 4,
        roundGameNo: opts.roundGameNo,
        gamesLeftInRound: opts.gamesLeftInRound,
        totalScores: [...opts.totalScores],
        roundState: opts.roundState,
        gameConfig: opts.gameConfig,
        rng: opts.rng,
      });
    },

    turnSeat(state: unknown): number | null {
      return (state as SchafkopfGame).activePlayer;
    },

    isFinished(state: unknown): boolean {
      return (state as SchafkopfGame).phase === 'beendet';
    },

    isPaused(state: unknown): boolean {
      return (state as SchafkopfGame).phase === 'pausiert';
    },

    isTrickHold(state: unknown): boolean {
      return (state as SchafkopfGame).trickResolved;
    },

    applyAction(state: unknown, seat: number, action: unknown): void {
      (state as SchafkopfGame).applyAction(seat, action as SchafkopfAction);
    },

    aiTurn(state: unknown, seat: number, level: AiLevel, rng: () => number): void {
      const game = state as SchafkopfGame;
      const act = chooseAction(game, seat, level);
      void rng;
      game.applyAction(seat, act as SchafkopfAction);
    },

    serializeFor(state: unknown, seat: number | null): unknown {
      return (state as SchafkopfGame).publicState(seat);
    },

    result(state: unknown): GameResultView | null {
      const game = state as SchafkopfGame;
      if (!game.result) return null;
      const r = game.result;
      return {
        scores: r.scores,
        details: r.details,
        breakdown: r.breakdown,
        statsDelta: [0, 1, 2, 3].map((i) => ({
          games: 1,
          wins: i === game.declarer && r.gewonnen ? 1 : 0,
        })),
        extra: {
          gameKind: r.angebot.kind,
          gewonnen: r.gewonnen,
          schneider: r.schneider,
          schwarz: r.schwarz,
          laufende: r.laufende,
          kontra: r.kontra,
          re: r.re,
          ramsch: r.ramsch,
        },
      };
    },

    afterGame(opts: AfterGameOpts): { roundState: unknown; dealer: number } {
      return { roundState: opts.roundState, dealer: (opts.dealer + 1) % 4 };
    },
  };
}

export const schafkopfPlugin = createSchafkopfPlugin();
export type { SchafkopfProfile };
