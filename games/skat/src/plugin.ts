/**
 * Skat-GamePlugin: verbindet die Skat-Engine mit der GamePlugin-Schnittstelle
 * des Multi-Game-Servers (Lobby/Pump/Sessions).
 */
import type {
  AfterGameOpts, AiLevel, CreateGameOpts, GamePlugin, GameResultView, PlayerInfo,
} from '@spiel/shared';
import { SkatGame, type SkatSetup } from './game';
import { buildSkatOrder } from './order';
import {
  chooseAnsage, chooseDruecken, chooseKarte, chooseKontra, chooseRe, chooseReiz,
  chooseSkatOder, type AiOpt, type SkatAiView,
} from './ai';
import { maxBidForHand } from './bidding';
import type { SkatAction } from './types';

type SkatState = SkatGame;

function applySkatAction(game: SkatState, seat: number, act: SkatAction): void {
  switch (act.type) {
    case 'bieten': game.reizen(seat, 'bieten', act.wert); break;
    case 'halten': game.reizen(seat, 'halten'); break;
    case 'passe': game.reizen(seat, 'passe'); break;
    case 'uebernehmen': game.uebernehmen(seat); break;
    case 'einpassen': game.einpassen(seat); break;
    case 'skatAufnehmen': game.skatAufnehmen(seat); break;
    case 'druecken': game.druecken(seat, act.karten); break;
    case 'hand': game.handSpielen(seat); break;
    case 'ansage': game.ansagen(seat, act.announcement); break;
    case 'kontra': game.kontraAnsage(seat); break;
    case 're': game.reAnsage(seat); break;
    case 'playCard': game.playCard(seat, act.cardId); break;
    default:
      throw new Error(`Unbekannte Skat-Aktion: ${String((act as { type?: string }).type)}`);
  }
}

function aiView(game: SkatState, seat: number): SkatAiView {
  return {
    order: game.order ?? buildSkatOrder('grand', null),
    hand: game.hands[seat]!,
    // Nach Stichauflösung liegt der VORHERIGE Stich noch in currentTrick –
    // für die KI gilt er bereits als abgeschlossen.
    currentTrick: game.trickResolved ? [] : game.currentTrick,
    tricks: game.tricks,
    playerIdx: seat,
    declarer: game.declarer,
    announcement: game.announcement ?? {
      kind: 'grand', hand: true, ouvert: false, schneiderAngek: false, schwarzAngek: false,
    },
    reizwert: game.reizwert,
    dealer: game.dealer,
    skat: game.skatGenommen ? game.skat : null,
    handSizes: game.hands.map((h) => h.length),
    kontra: game.kontra,
    re: game.re,
  };
}

function aiAktion(game: SkatState, seat: number, opt: AiOpt, level: AiLevel): SkatAction {
  const hand = game.hands[seat]!;
  switch (game.phase) {
    case 'reizen': {
      if (game.reiz.vorhandUebernehmen) {
        const r = chooseReiz(hand, 'bieten', 17, opt, game.dealer, level);
        return r.action === 'passe' ? { type: 'einpassen' } : { type: 'uebernehmen' };
      }
      const r = chooseReiz(hand, game.reiz.offen ? 'halten' : 'bieten', game.reiz.wert, opt, game.dealer, level);
      return r.action === 'bieten' ? { type: 'bieten', wert: r.wert! } : { type: r.action };
    }
    case 'skataufnahme':
      if (!game.skatGenommen) {
        return chooseSkatOder(hand, game.reizwert, game.dealer, opt, level);
      }
      return { type: 'druecken', karten: chooseDruecken(hand, game.order ?? buildSkatOrder('grand', null)) };
    case 'ansagen': {
      const skat = game.skatGenommen ? game.skat : null;
      return { type: 'ansage', announcement: chooseAnsage(hand, skat, game.reizwert, game.dealer, opt, level) };
    }
    case 'spielen': {
      const view = aiView(game, seat);
      if (game.tricks.length === 0 && game.currentTrick.length === 0) {
        if (!game.kontra && seat !== game.declarer && chooseKontra(view, opt, level)) {
          return { type: 'kontra' };
        }
        if (game.kontra && !game.re && seat === game.declarer && chooseRe(view, opt, level)) {
          return { type: 're' };
        }
      }
      const card = chooseKarte(view, opt, level);
      return { type: 'playCard', cardId: `${card.suit}-${card.rank}-${card.copy}` };
    }
    default:
      throw new Error(`KI-Zug in unbekannter Phase: ${game.phase}`);
  }
}

export function createSkatPlugin(): GamePlugin {
  return {
    gameId: 'skat',
    gameName: 'Skat',
    seats: 3,
    gameConfig: { regelwerk: 'kern-skatordnung', punkteziel: 101 },
    gamesPerRound: 30,

    defaultRoundState(): unknown {
      return {};
    },

    createGame(opts: CreateGameOpts): unknown {
      const setup: SkatSetup = {
        gameId: opts.gameId,
        players: opts.players.slice(0, 3) as PlayerInfo[],
        dealer: opts.dealer % 3,
        roundGameNo: opts.roundGameNo,
        gamesLeftInRound: opts.gamesLeftInRound,
        totalScores: opts.totalScores.slice(0, 3),
        rng: opts.rng,
      };
      return new SkatGame(setup);
    },

    turnSeat(state: unknown): number | null {
      return (state as SkatState).turnSeat;
    },

    isFinished(state: unknown): boolean {
      return (state as SkatState).phase === 'beendet';
    },

    isPaused(state: unknown): boolean {
      return (state as SkatState).phase === 'pausiert';
    },

    isTrickHold(state: unknown): boolean {
      return (state as SkatState).trickResolved;
    },

    applyAction(state: unknown, seat: number, action: unknown): void {
      applySkatAction(state as SkatState, seat, action as SkatAction);
    },

    aiTurn(state: unknown, seat: number, level: AiLevel): void {
      const game = state as SkatState;
      const opt: AiOpt = {
        rng: game.rng,
        level,
        samples: level === 'experte' ? 28 : level === 'fortgeschritten' ? 16 : 8,
        budgetMs: level === 'experte' ? 160 : 80,
      };
      const act = aiAktion(game, seat, opt, level);
      applySkatAction(game, seat, act);
    },

    serializeFor(state: unknown, seat: number | null): unknown {
      return (state as SkatState).publicState(seat);
    },

    result(state: unknown): GameResultView | null {
      const game = state as SkatState;
      if (!game.result) return null;
      const r = game.result;
      return {
        scores: r.scores,
        details: r.details,
        breakdown: r.breakdown,
        statsDelta: [0, 1, 2].map((i) => ({
          games: 1,
          wins: r.scores[i]! > 0 ? 1 : 0,
        })),
        extra: {
          gameValue: r.gameValue,
          gewonnen: r.gewonnen,
          ramsch: r.ramsch,
          kontra: r.kontra,
          re: r.re,
          spitzen: r.spitzen,
        },
      };
    },

    afterGame(opts: AfterGameOpts): { roundState: unknown; dealer: number } {
      // Skat: Geber wandert weiter (keine Pflichtsolo-Buchhaltung)
      return { roundState: opts.roundState, dealer: (opts.dealer + 1) % 3 };
    },
  };
}

export const skatPlugin = createSkatPlugin();
