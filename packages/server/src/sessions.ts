import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { AiLevel, ChatEntry, PlayerStanding, SessionSummary } from '@spiel/shared';

/** Ein Sitz einer gespeicherten Runde (nur die Identitaet, kein Spielzustand). */
export interface SeatData {
  playerId: string;
  name: string;
  isAi: boolean;
}

/**
 * Persistierter Runden-Zustand (Spiele/Liste). Ein laufendes Spiel wird NICHT gespeichert.
 * Altbestaende (version 1 ohne gameType) gelten als Doppelkopf; profile/pflichtsoloDone
 * werden beim Laden auf gameConfig/roundState abgebildet.
 */
export interface SessionData {
  version: 1;
  id: string;
  gameType?: string;
  gameConfig?: unknown;
  roundState?: unknown;
  createdAt: number;
  updatedAt: number;
  aiLevel: AiLevel;
  hostSeat: number;
  /** Tischgröße (Altbestand: aus seats.length). */
  seatCount?: number;
  seats: (SeatData | null)[];
  dealer: number;
  roundGameNo: number;
  gamesLeftInRound: number;
  totalScores: number[];
  stats: Record<string, number>[];
  chatLog: ChatEntry[];
  /** Altbestand (Doppelkopf < Plattform-Umbau). */
  profile?: unknown;
  pflichtsoloDone?: boolean[];
}

/**
 * Speichert Spielrunden als je eine JSON-Datei unter `dir` (atomar: temp + rename).
 * Defekte Dateien werden ignoriert, damit ein einzelner Schaden den Start nicht verhindert.
 */
export class SessionStore {
  constructor(private readonly dir: string) {
    mkdirSync(dir, { recursive: true });
  }

  private fileFor(id: string): string {
    return path.join(this.dir, `${id}.json`);
  }

  save(data: SessionData): void {
    const file = this.fileFor(data.id);
    const tmp = `${file}.tmp`;
    writeFileSync(tmp, JSON.stringify(data), 'utf8');
    renameSync(tmp, file);
  }

  delete(id: string): boolean {
    rmSync(this.fileFor(id), { force: true });
    rmSync(`${this.fileFor(id)}.tmp`, { force: true });
    return true;
  }

  loadAll(): SessionData[] {
    if (!existsSync(this.dir)) return [];
    const out: SessionData[] = [];
    for (const name of readdirSync(this.dir)) {
      if (!name.endsWith('.json')) continue;
      try {
        const raw = JSON.parse(readFileSync(path.join(this.dir, name), 'utf8')) as SessionData;
        if (raw && raw.version === 1 && typeof raw.id === 'string' && Array.isArray(raw.seats)) out.push(raw);
      } catch {
        // defekte Datei ignorieren
      }
    }
    return out.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  summarize(data: SessionData): SessionSummary {
    return {
      id: data.id,
      gameType: data.gameType ?? 'doppelkopf',
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
      gameNo: data.roundGameNo,
      gamesLeft: data.gamesLeftInRound,
      humanSeats: data.seats
        .map((s, i) => (s && !s.isAi ? { seat: i, name: s.name } : null))
        .filter((x): x is { seat: number; name: string } => x !== null),
      scores: data.totalScores,
    };
  }

  standingsOf(data: SessionData): PlayerStanding[] {
    return data.seats.map((s, i) => {
      const st = data.stats[i] ?? {};
      const extra: Record<string, number> = {};
      for (const [k, v] of Object.entries(st)) {
        if (k !== 'games' && k !== 'wins') extra[k] = v;
      }
      return {
        seat: i,
        name: s?.name ?? `KI ${i + 1}`,
        games: st.games ?? 0,
        wins: st.wins ?? 0,
        points: data.totalScores[i] ?? 0,
        extra,
      };
    });
  }
}
