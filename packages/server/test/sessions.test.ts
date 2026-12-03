import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SessionStore, type SessionData } from '../src/sessions';

const dirs: string[] = [];
function makeStore(): SessionStore {
  const dir = mkdtempSync(path.join(tmpdir(), 'doko-store-'));
  dirs.push(dir);
  return new SessionStore(dir);
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function sample(id: string, overrides: Partial<SessionData> = {}): SessionData {
  return {
    version: 1,
    id,
    createdAt: 1000,
    updatedAt: 2000,
    profile: { id: 'p', name: 'P', pflichtsolo: true, gamesPerRound: 24, allowLustsolo: true, soloKinds: ['farbsolo'] },
    aiLevel: 'experte',
    hostSeat: 0,
    seats: [{ playerId: 'h1', name: 'Anna', isAi: false }, null, { playerId: 'ki-2', name: 'KI 3', isAi: true }, null],
    dealer: 3,
    pflichtsoloDone: [false, false, false, false],
    roundGameNo: 3,
    gamesLeftInRound: 21,
    totalScores: [4, -4, 4, -4],
    stats: [{ games: 3, wins: 2, solos: 1, soloWins: 1 }, { games: 3, wins: 1, solos: 0, soloWins: 0 }, { games: 3, wins: 2, solos: 1, soloWins: 0 }, { games: 3, wins: 1, solos: 0, soloWins: 0 }],
    chatLog: [{ from: 'Anna', text: 'hi', ts: 1 }],
    ...overrides,
  };
}

describe('SessionStore', () => {
  it('speichert und lädt Runden (neueste zuerst)', () => {
    const store = makeStore();
    store.save(sample('a', { updatedAt: 100 }));
    store.save(sample('b', { updatedAt: 500 }));
    const all = store.loadAll();
    expect(all.map((s) => s.id)).toEqual(['b', 'a']);
    expect(all[0]!.totalScores).toEqual([4, -4, 4, -4]);
  });

  it('löscht Runden', () => {
    const store = makeStore();
    store.save(sample('a'));
    expect(store.delete('a')).toBe(true);
    expect(store.loadAll()).toHaveLength(0);
  });

  it('ignoriert defekte Dateien statt zu scheitern', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'doko-store-'));
    dirs.push(dir);
    const store = new SessionStore(dir);
    store.save(sample('ok'));
    writeFileSync(path.join(dir, 'kaputt.json'), '{nicht json', 'utf8');
    const all = store.loadAll();
    expect(all.map((s) => s.id)).toEqual(['ok']);
  });

  it('erzeugt eine Zusammenfassung mit den menschlichen Sitzen', () => {
    const store = makeStore();
    const summary = store.summarize(sample('a'));
    expect(summary.humanSeats).toEqual([{ seat: 0, name: 'Anna' }]);
    expect(summary.gameNo).toBe(3);
  });
});
