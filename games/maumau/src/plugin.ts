/**
 * Mau-Mau-GamePlugin: verbindet die Mau-Mau-Engine mit der GamePlugin-
 * Schnittstelle des Multi-Game-Servers (Lobby/Pump/Sessions).
 */
import type {
  AfterGameOpts, AiLevel, CreateGameOpts, GamePlugin, GameResultView, PlayerInfo,
} from '@spiel/shared';
import { MauMauGame } from './game';
import { chooseAktion } from './ai';
import { cardId } from './cards';
import { MAUMAU_PROFILE, normalizeMauMauProfile, type MauMauAction, type MauMauProfile } from './types';

function applyMauMauAction(game: MauMauGame, seat: number, act: MauMauAction): void {
  game.apply(seat, act);
}

export function createMauMauPlugin(): GamePlugin {
  return {
    gameId: 'maumau',
    gameName: 'Mau Mau',
    seats: 4,
    seatOptions: [2, 3, 4],
    gameConfig: MAUMAU_PROFILE,
    gamesPerRound: 12,
    /** Nach jedem Wurf 1,5 s anhalten, damit Menschen den Verlauf sehen. */
    holdDelayMs: 1500,

    normalizeGameConfig(config: unknown): unknown {
      return normalizeMauMauProfile(config);
    },

    defaultRoundState(): unknown {
      return {};
    },

    createGame(opts: CreateGameOpts): unknown {
      return new MauMauGame({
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
      return (state as MauMauGame).activePlayer;
    },

    isFinished(state: unknown): boolean {
      return (state as MauMauGame).phase === 'beendet';
    },

    isPaused(state: unknown): boolean {
      return (state as MauMauGame).phase === 'pausiert';
    },

    isTrickHold(state: unknown): boolean {
      return (state as MauMauGame).zuletztGeworfen;
    },

    applyAction(state: unknown, seat: number, action: unknown): void {
      applyMauMauAction(state as MauMauGame, seat, action as MauMauAction);
    },

    aiTurn(state: unknown, seat: number, level: AiLevel, rng: () => number): void {
      const game = state as MauMauGame;
      const act = chooseAktion(game, seat, level, rng ?? Math.random);
      applyMauMauAction(game, seat, act);
    },

    serializeFor(state: unknown, seat: number | null): unknown {
      return (state as MauMauGame).publicState(seat);
    },

    result(state: unknown): GameResultView | null {
      const game = state as MauMauGame;
      if (!game.result) return null;
      const r = game.result;
      return {
        scores: r.scores,
        details: r.details,
        breakdown: r.breakdown,
        statsDelta: [0, 1, 2, 3].slice(0, game.hands.length).map(() => ({ games: 1, wins: 0 })),
        extra: { gewinner: r.gewinner, restPunkte: r.restPunkte },
      };
    },

    afterGame(opts: AfterGameOpts): { roundState: unknown; dealer: number } {
      const n = ((opts.state as MauMauGame)?.hands.length) ?? 4;
      return { roundState: opts.roundState, dealer: (opts.dealer + 1) % n };
    },
  };
}

export const maumauPlugin = createMauMauPlugin();
export { cardId };
export type { MauMauProfile };
