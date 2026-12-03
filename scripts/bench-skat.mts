/**
 * Benchmark-Harness für die Skat-KI.
 *
 *   npx tsx scripts/bench-skat.mts --games 30 --level experte
 *   npx tsx scripts/bench-skat.mts --games 30 --levels experte,fortgeschritten,fortgeschritten
 *
 * Misst je Spiel: Alleinspieler-Siegquote, Spielwert, Überreiz-/Ramsch-Anteil,
 * gebuchte Punkte je Sitz sowie Latenz-Perzentile der KI-Entscheidungen.
 * Deterministische Seeds -> wiederholbare Messungen.
 */
import { createSkatPlugin } from '../games/skat/src/plugin';
import type { SkatGame } from '../games/skat/src/game';
import type { AiLevel, PlayerInfo } from '../packages/shared/src/index';

function arg(name: string, fallback: string): string {
  const idx = process.argv.indexOf(`--${name}`);
  return idx >= 0 && process.argv[idx + 1] ? process.argv[idx + 1]! : fallback;
}

const games = Number(arg('games', '30'));
const seedStart = Number(arg('seed', '1'));
const levelsArg = arg('levels', '');
const singleLevel = arg('level', 'fortgeschritten') as AiLevel;
const levels: AiLevel[] = levelsArg
  ? (levelsArg.split(',') as AiLevel[])
  : [singleLevel, singleLevel, singleLevel];

function seededRng(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const players: PlayerInfo[] = [0, 1, 2].map((i) => ({ id: `p${i}`, name: `S${i}`, isAi: true, connected: true }));
const plugin = createSkatPlugin();

interface Spiel {
  gewonnen: boolean;
  ueberreizt: boolean;
  ramsch: boolean;
  kontra: boolean;
  gameValue: number;
  scores: number[];
  declarer: number;
  kind: string;
  latMs: number[];
  latPhase: string[];
}

function playGame(seed: number): Spiel {
  const state = plugin.createGame({
    gameId: `bench-${seed}`,
    players,
    dealer: seed % 3,
    roundGameNo: 1,
    gamesLeftInRound: 30,
    totalScores: [0, 0, 0],
    rng: seededRng(seed),
  }) as SkatGame;
  const latMs: number[] = [];
  const latPhase: string[] = [];
  for (let guard = 0; guard < 400 && !plugin.isFinished(state); guard++) {
    const seat = plugin.turnSeat(state);
    if (seat === null) break;
    const phase = state.phase;
    const t0 = performance.now();
    plugin.aiTurn(state, seat, levels[seat] ?? 'fortgeschritten', Math.random);
    latMs.push(performance.now() - t0);
    latPhase.push(phase);
  }
  const r = state.result!;
  return {
    gewonnen: r.gewonnen,
    ueberreizt: r.ueberreizt,
    ramsch: state.declarer === null,
    kontra: r.kontra,
    gameValue: r.gameValue,
    scores: r.scores,
    declarer: state.declarer ?? -1,
    kind: state.announcement
      ? state.announcement.kind + (state.announcement.suit ? `-${state.announcement.suit}` : '')
      : 'ramsch',
    latMs,
    latPhase,
  };
}

function pct(list: number[], p: number): number {
  if (list.length === 0) return 0;
  const sorted = [...list].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]!;
}

const spiele: Spiel[] = [];
const t0 = performance.now();
for (let i = 0; i < games; i++) spiele.push(playGame(seedStart + i * 7919));
const dauer = performance.now() - t0;

const gespielt = spiele.filter((s) => !s.ramsch);
const siege = gespielt.filter((s) => s.gewonnen).length;
const ueber = gespielt.filter((s) => s.ueberreizt).length;
const kontra = spiele.filter((s) => s.kontra).length;
const ramsch = spiele.filter((s) => s.ramsch).length;
const wert = gespielt.reduce((a, s) => a + s.gameValue, 0);
const punkte = [0, 0, 0];
for (const s of spiele) for (let i = 0; i < 3; i++) punkte[i]! += s.scores[i] ?? 0;

const allLat = spiele.flatMap((s) => s.latMs);
const phasen = ['reizen', 'skataufnahme', 'ansagen', 'spielen'];
const latProPhase = phasen.map((ph) => {
  const werte: number[] = [];
  for (const s of spiele) s.latPhase.forEach((p, i) => { if (p === ph) werte.push(s.latMs[i]!); });
  return { ph, n: werte.length, p50: pct(werte, 0.5), p95: pct(werte, 0.95) };
});

const arten = new Map<string, number>();
for (const s of spiele) arten.set(s.kind, (arten.get(s.kind) ?? 0) + 1);

console.log(`Skat-KI-Benchmark: ${games} Spiele, Stufen [${levels.join(', ')}], ${dauer.toFixed(0)} ms gesamt`);
console.log(`  Alleinspieler gewonnen: ${siege}/${gespielt.length} (${gespielt.length ? Math.round((100 * siege) / gespielt.length) : 0} %)`);
console.log(`  Überreizt: ${ueber} · Kontra: ${kontra} · Ramsch: ${ramsch}`);
console.log(`  Ø Spielwert: ${gespielt.length ? (wert / gespielt.length).toFixed(1) : '–'} · Punkte je Sitz: [${punkte.join(', ')}]`);
console.log(`  Spielarten: ${[...arten.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}×${v}`).join(' ')}`);
console.log(`  Latenz je Zug: p50 ${pct(allLat, 0.5).toFixed(1)} ms · p95 ${pct(allLat, 0.95).toFixed(1)} ms · max ${Math.max(0, ...allLat).toFixed(1)} ms`);
for (const { ph, n, p50, p95 } of latProPhase) {
  if (n > 0) console.log(`    ${ph.padEnd(12)} n=${String(n).padStart(4)}  p50 ${p50.toFixed(1)} ms  p95 ${p95.toFixed(1)} ms`);
}
