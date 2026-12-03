/**
 * Benchmark-Harness fuer die KI-Stufen.
 *
 *   npx tsx scripts/bench.mts --games 40 --levels experte,experte,fortgeschritten,fortgeschritten
 *
 * Misst pro Spiel: Punktdifferenz der ersten beiden Sitze gegen die letzten beiden,
 * Siegquote je Partei sowie Latenz-Perzentile der Experten-Entscheidungen.
 * Deterministische Seeds -> wiederholbare Messungen.
 */
import { DokoGame } from '../games/doppelkopf/src/game';
import { chooseCard, buildAiView } from '../games/doppelkopf/src/ai';
import { chooseCardExpert } from '../games/doppelkopf/src/expert';
import { cardId } from '../packages/shared/src/index';
import { DDOV_PROFILE } from '../games/doppelkopf/src/types';
import type { AiLevel, PlayerInfo } from '../packages/shared/src/index';

function arg(name: string, fallback: string): string {
  const idx = process.argv.indexOf(`--${name}`);
  return idx >= 0 && process.argv[idx + 1] ? process.argv[idx + 1]! : fallback;
}

const games = Number(arg('games', '40'));
const levels = arg('levels', 'experte,experte,fortgeschritten,fortgeschritten').split(',') as AiLevel[];
const seedStart = Number(arg('seed', '1'));
const expertBudgetMs = Number(arg('budget', '400'));
const expertSamples = Number(arg('samples', '200'));
const weight01 = Number(arg('weight01', '0'));
const weight23 = Number(arg('weight23', '0'));
const noise01 = Number(arg('noise01', '0'));
const noise23 = Number(arg('noise23', '0'));

const players: PlayerInfo[] = [0, 1, 2, 3].map((i) => ({ id: `p${i}`, name: `S${i}`, isAi: true, connected: true }));

interface GameOutcome {
  scores: number[];
  expertLatencies: number[];
}

function playGame(seed: number): GameOutcome {
  let s = seed * 2654435761 % 2147483647;
  const rng = () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
  const game = new DokoGame({
    gameId: 'bench',
    profile: { ...DDOV_PROFILE, pflichtsolo: false },
    players,
    dealer: seed % 4,
    pflichtsoloDone: [true, true, true, true],
    roundGameNo: 1,
    gamesLeftInRound: 20,
    rng,
  });
  while (game.expectedVorbehaltPlayer() !== null) {
    game.declareVorbehalt(game.expectedVorbehaltPlayer()!, 'gesund');
  }
  const expertLatencies: number[] = [];
  let guard = 0;
  while (game.result === null && guard++ < 1000) {
    const p = game.activePlayer;
    if (p === null) break;
    const level = levels[p] ?? 'fortgeschritten';
    const view = buildAiView(
      game.order, game.hands[p]!, game.currentTrick, game.tricks, game.activePlayer, p,
      game.partyOf(p), [null, null, null, null], game.isSolo() ? 'soloLike' : 'normal',
    );
    let card;
    if (level === 'experte') {
      const t0 = Date.now();
      const firstHalf = p === 0 || p === 1;
      card = chooseCardExpert(view, {
        gameKind: game.isSolo() ? 'soloLike' : 'normal',
        soloist: game.soloist ?? game.hochzeiter,
        claims: { re: { wordSaid: false, absagen: [] }, kontra: { wordSaid: false, absagen: [] } },
        budgetMs: expertBudgetMs,
        samples: expertSamples,
        behaviorWeight: firstHalf ? weight01 : weight23,
        policyNoise: firstHalf ? noise01 : noise23,
      });
      expertLatencies.push(Date.now() - t0);
    } else {
      card = chooseCard(view, level);
    }
    game.playCard(p, cardId(card));
  }
  return { scores: game.result ? game.result.scores : [0, 0, 0, 0], expertLatencies };
}

interface Stats { seatPoints: number[]; teamDiff: number; games: number; lat: number[] }

function run(label: string, seatSeeds: number[], stats: Stats): void {
  for (const seed of seatSeeds) {
    const { scores, expertLatencies } = playGame(seed);
    for (let i = 0; i < 4; i++) stats.seatPoints[i]! += scores[i] ?? 0;
    stats.teamDiff += (scores[0]! + scores[1]!) - (scores[2]! + scores[3]!);
    stats.lat.push(...expertLatencies);
    stats.games++;
  }
  void label;
}

const stats: Stats = { seatPoints: [0, 0, 0, 0], teamDiff: 0, games: 0, lat: [] };
const seeds = Array.from({ length: games }, (_, i) => seedStart + i);

console.log(`Benchmark: ${games} Spiele, Stufen [${levels.join(', ')}], Seeds ${seedStart}..${seedStart + games - 1}`);
run('main', seeds, stats);

stats.lat.sort((a, b) => a - b);
const pct = (q: number) => (stats.lat.length === 0 ? 0 : stats.lat[Math.min(stats.lat.length - 1, Math.ceil(stats.lat.length * q) - 1)]!);
console.log('Punkte je Sitz:   ', stats.seatPoints.map((p) => p.toFixed(1)).join('  |  '));
console.log('Team-Differenz (0,1 vs 2,3):', stats.teamDiff, ' (Ø ' + (stats.teamDiff / stats.games).toFixed(2) + '/Spiel)');
if (stats.lat.length > 0) {
  console.log(`Experten-Latenz: n=${stats.lat.length} median ${pct(0.5)}ms p95 ${pct(0.95)}ms max ${stats.lat[stats.lat.length - 1]}ms`);
}
