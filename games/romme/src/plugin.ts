/**
 * Rommé-GamePlugin: verbindet die Rommé-Engine mit der GamePlugin-
 * Schnittstelle des Multi-Game-Servers.
 */
import type {
  AfterGameOpts, AiLevel, CreateGameOpts, GamePlugin, GameResultView, PlayerInfo,
} from '@spiel/shared';
import { RommeGame } from './game';
import { chooseAktion } from './ai';
import { ROMME_PROFILE, normalizeRommeProfile, type RommeAction, type RommeProfile } from './types';

export function createRommePlugin(): GamePlugin {
  return {
    gameId: 'romme',
    gameName: 'Rommé',
    seats: 4,
    seatOptions: [2, 3, 4, 5, 6],
    gameConfig: ROMME_PROFILE,
    gamesPerRound: 10,

    normalizeGameConfig(config: unknown): unknown {
      return normalizeRommeProfile(config);
    },

    defaultRoundState(): unknown {
      return {};
    },

    createGame(opts: CreateGameOpts): unknown {
      return new RommeGame({
        gameId: opts.gameId,
        players: opts.players as PlayerInfo[],
        dealer: opts.dealer % opts.players.length,
        roundGameNo: opts.roundGameNo,
        gamesLeftInRound: opts.gamesLeftInRound,
        totalScores: [...opts.totalScores],
        roundState: opts.roundState,
        gameConfig: opts.gameConfig,
        rng: opts.rng,
      });
    },

    turnSeat(state: unknown): number | null {
      return (state as RommeGame).activePlayer;
    },

    isFinished(state: unknown): boolean {
      return (state as RommeGame).phase === 'beendet';
    },

    isPaused(state: unknown): boolean {
      return (state as RommeGame).phase === 'pausiert';
    },

    isTrickHold(_state: unknown): boolean {
      return false;
    },

    applyAction(state: unknown, seat: number, action: unknown): void {
      (state as RommeGame).applyAction(seat, action as RommeAction);
    },

    aiTurn(state: unknown, seat: number, level: AiLevel, rng: () => number): void {
      const game = state as RommeGame;
      void rng;
      const act = chooseAktion(game, seat, level);
      game.applyAction(seat, act);
    },

    serializeFor(state: unknown, seat: number | null): unknown {
      return (state as RommeGame).publicState(seat);
    },

    result(state: unknown): GameResultView | null {
      const game = state as RommeGame;
      if (!game.result) return null;
      const r = game.result;
      return {
        scores: r.scores,
        details: r.details,
        breakdown: r.breakdown,
        statsDelta: game.hands.map((_, i) => ({ games: 1, wins: i === r.gewinner ? 1 : 0 })),
        extra: { gewinner: r.gewinner, rumme: r.rumme, restPunkte: r.restPunkte },
      };
    },

    afterGame(opts: AfterGameOpts): { roundState: unknown; dealer: number } {
      const n = ((opts.state as RommeGame)?.hands.length) ?? 4;
      return { roundState: opts.roundState, dealer: (opts.dealer + 1) % n };
    },
  };
}

export const rommePlugin = createRommePlugin();
export type { RommeProfile };
