import type { AiLevel, ChatEntry, GamePlugin, PlayerInfo, PlayerStanding, ServerMessage, SessionSummary, LobbyView } from '@spiel/shared';
import { SessionStore, type SessionData, type SeatData } from './sessions.js';
import { nanoid } from 'nanoid';

/** Tempo für KI-Züge: Konfigurierbar über Umgebungsvariablen. */
export const AI_MOVE_DELAY_MS = Number(process.env.AI_MOVE_DELAY_MS ?? 1200);
export const TRICK_HOLD_MS = Number(process.env.TRICK_HOLD_MS ?? 3000);

interface Seat {
  playerId: string;
  name: string;
  isAi: boolean;
  /** Menschlicher Sitz im Fortsetzen-Modus bereits beansprucht? */
  claimed: boolean;
  aiSubstitute: boolean;
  connected: boolean;
  send: ((msg: ServerMessage) => void) | null;
  disconnectTimer: ReturnType<typeof setTimeout> | null;
}

/**
 * Spiel-agnostische Lobby: verwaltet Sitzplätze, Chat, Runden und Session-Persistenz
 * und treibt das registrierte GamePlugin (Zuglogik, KI, Wertung) an.
 */
export class Lobby {
  readonly id: string;
  readonly plugin: GamePlugin;
  seats: (Seat | null)[];
  hostSeat = 0;
  /** Aktueller Spielzustand (Typ und Logik beim Plugin). */
  game: unknown | null = null;
  dealer: number;
  /** Spiel-spezifischer Rundenzustand (z.B. Pflichtsolo-Fortschritt). */
  roundState: unknown;
  roundGameNo = 0;
  gamesLeftInRound: number;
  totalScores: number[];
  /** Zusatzstatistiken je Sitz (Spielspezifisch, z.B. solos/soloWins). */
  stats: Record<string, number>[];
  /** Aktive Tischgröße (Sitzplätze) – vom Gastgeber vor Spielstart änderbar. */
  seatCount: number;
  /** Aktives Regelprofil der Lobby (vom Plugin validiert). */
  gameConfig: unknown;
  chatLog: ChatEntry[] = [];
  private chatSaveTimer: ReturnType<typeof setTimeout> | null = null;
  manager: LobbyManager;
  aiLevel: AiLevel = 'einfach';
  createdAt = Date.now();
  status: 'open' | 'resume' = 'open';
  private pumpActive = false;
  /** Gespeicherte Runde: wartet auf Sitzwahl aller Menschen. */
  pendingClaims = new Map<string, (msg: ServerMessage) => void>();

  constructor(id: string, manager: LobbyManager, plugin: GamePlugin) {
    this.id = id;
    this.manager = manager;
    this.plugin = plugin;
    this.seatCount = plugin.seats;
    this.seats = Array.from({ length: plugin.seats }, () => null);
    this.dealer = plugin.seats - 1;
    this.roundState = plugin.defaultRoundState();
    this.gamesLeftInRound = plugin.gamesPerRound;
    this.gameConfig = plugin.gameConfig;
    this.totalScores = Array.from({ length: plugin.seats }, () => 0);
    this.stats = Array.from({ length: plugin.seats }, () => ({ games: 0, wins: 0 }));
  }

  /** Tischgröße ändern (nur Gastgeber, nur vor Spielstart, nur freigegebene Größen). */
  setSeats(n: number): void {
    if (this.game) throw new Error('Die Tischgröße kann nur vor Spielbeginn geändert werden.');
    const options = this.plugin.seatOptions;
    if (!options || !options.includes(n)) throw new Error('Diese Tischgröße ist nicht vorgesehen.');
    const belegt = this.seats.filter((s) => s !== null).length;
    if (n < belegt) throw new Error(`Zu wenige Plätze – ${belegt} Sitze sind bereits belegt.`);
    const neu: (Seat | null)[] = Array.from({ length: n }, (_, i) => this.seats[i] ?? null);
    this.seats = neu;
    this.seatCount = n;
    if (this.dealer >= n) this.dealer = n - 1;
    if (this.hostSeat >= n) this.hostSeat = 0;
    this.totalScores = Array.from({ length: n }, (_, i) => this.totalScores[i] ?? 0);
    this.stats = Array.from({ length: n }, (_, i) => this.stats[i] ?? { games: 0, wins: 0 });
    this.broadcastLobby();
    this.save();
  }

  /** Regelprofil ändern (nur Gastgeber, nur vor Spielstart, Plugin validiert). */
  setGameConfig(config: unknown): void {
    if (this.game) throw new Error('Die Regeln können nur vor Spielbeginn geändert werden.');
    this.gameConfig = this.plugin.normalizeGameConfig ? this.plugin.normalizeGameConfig(config) : config;
    this.broadcastLobby();
    this.save();
  }

  join(playerId: string, name: string, send: (msg: ServerMessage) => void): number | null {
    const existing = this.seats.findIndex((s) => s && s.playerId === playerId);
    if (existing >= 0) {
      const seat = this.seats[existing]!;
      seat.connected = true;
      seat.aiSubstitute = false;
      seat.name = name || seat.name;
      seat.send = send;
      if (seat.disconnectTimer) {
        clearTimeout(seat.disconnectTimer);
        seat.disconnectTimer = null;
      }
      this.manager.onSeatReconnected(this, existing);
      send({ type: 'chatLog', entries: this.chatLog.slice(-30) });
      return existing;
    }
    // Gespeicherte Runde: Sitz muss explizit beansprucht werden (nicht automatisch belegen).
    if (this.status === 'resume') {
      this.pendingClaims.set(playerId, send);
      send({ type: 'chatLog', entries: this.chatLog.slice(-30) });
      return null;
    }
    const free = this.seats.findIndex((s) => s === null);
    if (free < 0) throw new Error('Lobby ist voll.');
    this.seats[free] = {
      playerId,
      name: name || `Spieler ${free + 1}`,
      isAi: false,
      claimed: true,
      aiSubstitute: false,
      connected: true,
      send,
      disconnectTimer: null,
    };
    if (this.seats.slice(0, free).every((s) => s === null)) this.hostSeat = free;
    this.broadcastLobby();
    send({ type: 'chatLog', entries: this.chatLog.slice(-30) });
    return free;
  }

  playerInfos(asKi: boolean = this.game !== null): PlayerInfo[] {
    return this.seats.map((s, i) => ({
      id: s ? s.playerId : `ki-${i}`,
      name: s ? s.name : asKi ? `KI ${i + 1}` : 'Frei',
      isAi: asKi ? !s || s.isAi || s.aiSubstitute : Boolean(s && (s.isAi || s.aiSubstitute)),
      connected: s ? s.connected : !asKi,
      claimed: s ? s.claimed : true,
    }));
  }

  isSeatControlledByAi(seatIdx: number): boolean {
    const s = this.seats[seatIdx];
    return !s || s.isAi || s.aiSubstitute;
  }

  /** Menschen, die ihren Sitz noch beanspruchen muessen. */
  openHumanSeats(): number[] {
    return this.seats.map((_, i) => i).filter((i) => {
      const seat = this.seats[i];
      return seat != null && !seat.isAi && !seat.claimed;
    });
  }

  /** Persistiert den Runden-Zustand (nur zwischen Spielen; kein laufendes Spiel). */
  save(): void {
    if (this.roundGameNo <= 0) return; // nur gestartete Runden speichern
    this.manager.store.save({
      version: 1,
      id: this.id,
      gameType: this.plugin.gameId,
      gameConfig: this.gameConfig,
      seatCount: this.seatCount,
      roundState: this.roundState,
      createdAt: this.createdAt,
      updatedAt: Date.now(),
      aiLevel: this.aiLevel,
      hostSeat: this.hostSeat,
      seats: this.seats.map((s) => (s ? { playerId: s.playerId, name: s.name, isAi: s.isAi } : null)),
      dealer: this.dealer,
      roundGameNo: this.roundGameNo,
      gamesLeftInRound: this.gamesLeftInRound,
      totalScores: [...this.totalScores],
      stats: this.stats.map((s) => ({ ...s })),
      chatLog: this.chatLog.slice(-50),
    });
  }

  /** Rekonstruiert eine gespeicherte Runde (ohne laufendes Spiel -> Status 'resume'). */
  static fromData(data: SessionData, manager: LobbyManager): Lobby {
    const plugin = manager.pluginFor(data.gameType ?? 'doppelkopf');
    const lobby = new Lobby(data.id, manager, plugin);
    lobby.createdAt = data.createdAt;
    lobby.aiLevel = data.aiLevel;
    lobby.hostSeat = data.hostSeat;
    lobby.dealer = data.dealer;
    // Altbestand (Doppelkopf ohne gameType): pflichtsoloDone = roundState.
    lobby.roundState = data.roundState ?? data.pflichtsoloDone ?? plugin.defaultRoundState();
    lobby.roundGameNo = data.roundGameNo;
    lobby.gamesLeftInRound = data.gamesLeftInRound;
    lobby.totalScores = [...data.totalScores];
    lobby.stats = data.stats.map((s) => ({ ...s }));
    if (data.seatCount && (!plugin.seatOptions || plugin.seatOptions.includes(data.seatCount))) {
      lobby.seatCount = data.seatCount;
    }
    if (data.gameConfig !== undefined) {
      lobby.gameConfig = plugin.normalizeGameConfig ? plugin.normalizeGameConfig(data.gameConfig) : data.gameConfig;
    }
    lobby.chatLog = data.chatLog.slice(-50);
    lobby.status = 'resume';
    if (lobby.seatCount !== lobby.seats.length) {
      lobby.seats = Array.from({ length: lobby.seatCount }, (_, i) => lobby.seats[i] ?? null);
    }
    lobby.seats = lobby.seats.map((s: Seat | null) =>
      s
        ? { playerId: s.playerId, name: s.name, isAi: s.isAi, claimed: s.isAi, aiSubstitute: false, connected: s.isAi, send: null, disconnectTimer: null }
        : null,
    );
    return lobby;
  }

  /** Beansprucht einen menschlichen Sitz (Fortsetzen-Modus). */
  claimSeat(playerId: string, name: string, seatIdx: number, send: (msg: ServerMessage) => void): number | null {
    if (this.status !== 'resume') return null;
    const seat = this.seats[seatIdx];
    if (!seat || seat.isAi || seat.claimed) return null;
    if (seat.playerId !== playerId && this.seats.some((s) => s && s.playerId === playerId && s.claimed)) return null;
    seat.playerId = playerId; // der beanspruchende Browser uebernimmt den Sitz
    seat.claimed = true;
    seat.connected = true;
    seat.send = send;
    if (name) seat.name = name;
    this.pendingClaims.delete(playerId);
    this.broadcastLobby();
    this.save();
    return seatIdx;
  }

  /** Nach dem Beitritt (nach dem Senden von "joined"): Auto-Anspruch des eigenen Sitzes. */
  afterJoin(playerId: string): void {
    if (this.status !== 'resume') return;
    const idx = this.seats.findIndex((s) => s && !s.isAi && s.playerId === playerId && !s.claimed);
    if (idx >= 0) this.claimSeat(playerId, this.seats[idx]!.name, idx, this.seats[idx]!.send!);
  }

  /** Startet die Fortsetzung, sobald alle menschlichen Sitze beansprucht sind. */
  maybeStartAfterClaims(): void {
    if (this.status !== 'resume' || this.openHumanSeats().length > 0) return;
    this.status = 'open';
    this.broadcastLobby();
    this.startGame();
  }

  /** Name eines (eigenen) Sitzes aendern. */
  setName(playerId: string, name: string): void {
    const seat = this.seats.find((s) => s && s.playerId === playerId);
    if (!seat || seat.isAi || !name.trim()) return;
    seat.name = name.trim().slice(0, 24);
    this.broadcastLobby();
    this.save();
  }

  /** Laufender Punktestand ueber alle Spiele dieser Lobby (inkl. gerade beendetem Spiel). */
  standings(): PlayerStanding[] {
    const view = this.game && this.plugin.isFinished(this.game) ? this.plugin.result(this.game) : null;
    return this.seats.map((_, i) => {
      const st = this.stats[i] ?? {};
      const delta = view ? (view.statsDelta[i] ?? {}) : {};
      const extra: Record<string, number> = {};
      for (const [k, v] of Object.entries(st)) {
        if (k !== 'games' && k !== 'wins') extra[k] = v;
      }
      for (const [k, v] of Object.entries(delta)) {
        if (k !== 'games' && k !== 'wins') extra[k] = (extra[k] ?? 0) + v;
      }
      return {
        seat: i,
        name: this.seats[i]?.name ?? `KI ${i + 1}`,
        games: (st.games ?? 0) + (delta.games ?? 0),
        wins: (st.wins ?? 0) + (delta.wins ?? 0),
        points: this.totalScores[i]! + (view ? (view.scores[i] ?? 0) : 0),
        extra,
      };
    });
  }

  broadcastLobby(): void {
    const lobbyMsg: LobbyView = {
      gameId: this.id,
      gameType: this.plugin.gameId,
      gameName: this.plugin.gameName,
      gameConfig: this.gameConfig,
      seatCount: this.seatCount,
      seatOptions: this.plugin.seatOptions ? [...this.plugin.seatOptions] : undefined,
      hostName: this.seats[this.hostSeat]?.name ?? '',
      hostSeat: this.hostSeat,
      players: this.playerInfos(),
      aiLevel: this.aiLevel,
      standings: this.standings(),
      status: this.status,
    };
    for (const s of this.seats) {
      if (s && s.connected && s.send) s.send({ type: 'lobby', lobby: lobbyMsg });
    }
  }

  /** Sicht eines Sitzes inkl. Standings (wird vom Client als State erwartet). */
  serializeFor(seat: number): unknown {
    return { ...(this.plugin.serializeFor(this.game, seat) as object), standings: this.standings() };
  }

  broadcastState(): void {
    if (!this.game) return;
    for (let i = 0; i < this.seatCount; i++) {
      const s = this.seats[i];
      if (s && s.connected && s.send) s.send({ type: 'gameState', state: this.serializeFor(i) });
    }
  }

  broadcastChat(from: string, text: string): void {
    this.chatLog.push({ from, text, ts: Date.now() });
    for (const s of this.seats) {
      if (s && s.connected && s.send) s.send({ type: 'chat', from, text });
    }
    // Chatverlauf gedebounced speichern
    if (this.chatSaveTimer) clearTimeout(this.chatSaveTimer);
    this.chatSaveTimer = setTimeout(() => this.save(), 800);
  }

  startGame(): void {
    if (this.game && !this.plugin.isFinished(this.game) && !this.plugin.isPaused(this.game)) return;
    for (let i = 0; i < this.seatCount; i++) {
      if (!this.seats[i]) {
        this.seats[i] = {
          playerId: `ki-${this.id}-${i}`,
          name: `KI ${i + 1}`,
          isAi: true,
          claimed: true,
          aiSubstitute: false,
          connected: true,
          send: null,
          disconnectTimer: null,
        };
      }
    }
    this.nextRoundIfNeeded();
    this.createGame();
    this.broadcastLobby();
    this.save();
  }

  private nextRoundIfNeeded(): void {
    if (this.gamesLeftInRound <= 0) {
      this.roundState = this.plugin.defaultRoundState();
      this.gamesLeftInRound = this.plugin.gamesPerRound;
      this.chatLog.push({ from: 'System', text: 'Neue Spielrunde beginnt.', ts: Date.now() });
    }
  }

  createGame(): void {
    this.nextGameInner();
  }

  private nextGameInner(): void {
    this.roundGameNo++;
    this.gamesLeftInRound--;
    this.game = this.plugin.createGame({
      gameId: this.id,
      players: this.playerInfos(),
      dealer: this.dealer,
      rng: Math.random,
      roundGameNo: this.roundGameNo,
      gamesLeftInRound: this.gamesLeftInRound,
      totalScores: [...this.totalScores],
      roundState: this.roundState,
      gameConfig: this.gameConfig,
    });
    this.broadcastState();
    this.pump();
  }

  advanceNextGame(): void {
    if (!this.game || !this.plugin.isFinished(this.game)) return;
    const res = this.plugin.result(this.game);
    if (res) {
      for (let i = 0; i < this.seatCount; i++) {
        this.totalScores[i]! += res.scores[i] ?? 0;
        const st = this.stats[i]!;
        for (const [k, v] of Object.entries(res.statsDelta[i] ?? {})) {
          st[k] = (st[k] ?? 0) + v;
        }
      }
    }
    const next = this.plugin.afterGame({ state: this.game, roundState: this.roundState, dealer: this.dealer });
    this.roundState = next.roundState;
    this.dealer = next.dealer;
    this.game = null;
    this.save();
    this.nextGameInner();
  }

  handle(seatIdx: number, msg: { type: string; [k: string]: unknown }): void {
    switch (msg.type) {
      case 'setAiLevel': {
        if (seatIdx !== this.hostSeat) throw new Error('Nur der Gastgeber kann die KI-Stufe ändern.');
        if (this.game) throw new Error('Die KI-Stufe kann nur vor Spielbeginn geändert werden.');
        this.aiLevel = msg.level as AiLevel;
        this.broadcastLobby();
        break;
      }
      case 'setSeats': {
        if (seatIdx !== this.hostSeat) throw new Error('Nur der Gastgeber kann die Tischgröße ändern.');
        this.setSeats(Number(msg.seats));
        break;
      }
      case 'setGameConfig': {
        if (seatIdx !== this.hostSeat) throw new Error('Nur der Gastgeber kann die Regeln ändern.');
        this.setGameConfig(msg.config);
        break;
      }
      case 'startGame': {
        if (seatIdx !== this.hostSeat) throw new Error('Nur der Gastgeber kann starten.');
        this.startGame();
        break;
      }
      case 'gameAction': {
        if (!this.game) return;
        this.plugin.applyAction(this.game, seatIdx, msg.action);
        this.afterAction();
        break;
      }
      case 'nextGame': {
        this.advanceNextGame();
        break;
      }
      case 'chat': {
        const name = this.seats[seatIdx]?.name ?? `KI ${seatIdx + 1}`;
        this.broadcastChat(name, String(msg.text).slice(0, 500));
        break;
      }
      default:
        // Kompatibilität: alte Clients senden Spielaktionen direkt (z.B. playCard);
        // das Plugin validiert und verwirft Unbekanntes.
        if (this.game && typeof msg.type === 'string') {
          this.plugin.applyAction(this.game, seatIdx, msg);
          this.afterAction();
        }
        break;
    }
  }

  private afterAction(): void {
    this.broadcastState();
    this.pump();
  }

  /** Treibt KI-Züge und -Ansagen an, bis ein Mensch wieder am Zug ist (idempotent). */
  pump(): void {
    const game = this.game;
    if (!game) return;
    if (this.pumpActive) return; // nur eine Kette gleichzeitig (sonst doppelte Ansagen/Absturz)
    this.pumpActive = true;

    const finish = () => { this.pumpActive = false; };

    const step = () => {
      if (game !== this.game || this.plugin.isPaused(game)) { finish(); return; }
      if (this.plugin.isFinished(game)) { this.broadcastState(); finish(); return; }
      const seat = this.plugin.turnSeat(game);
      if (seat === null || !this.isSeatControlledByAi(seat)) { finish(); return; }
      const delay = this.plugin.isTrickHold(game) ? (this.plugin.holdDelayMs ?? TRICK_HOLD_MS) : AI_MOVE_DELAY_MS;
      setTimeout(() => {
        if (game !== this.game || this.plugin.isPaused(game)) { finish(); return; }
        try {
          this.plugin.aiTurn(game, seat, this.aiLevel, Math.random);
        } catch (err) {
          console.error('[pump] KI-Zug fehlgeschlagen:', err instanceof Error ? err.message : err);
        }
        this.broadcastState();
        step();
      }, delay);
    };
    step();
  }

  disconnectSeat(playerId: string): void {
    const idx = this.seats.findIndex((s) => s && s.playerId === playerId);
    if (idx < 0) return;
    const seat = this.seats[idx]!;
    seat.connected = false;
    seat.send = null;
    if (this.game && !this.plugin.isFinished(this.game)) {
      seat.disconnectTimer = setTimeout(() => {
        seat.aiSubstitute = true;
        this.broadcastLobby();
        this.broadcastState();
        this.chatLog.push({ from: 'System', text: `${seat.name} wurde temporär von der KI übernommen.`, ts: Date.now() });
        this.pump();
      }, 30_000);
    }
    this.broadcastLobby();
  }

  serialize(): LobbyView {
    return {
      gameId: this.id,
      gameType: this.plugin.gameId,
      gameName: this.plugin.gameName,
      gameConfig: this.gameConfig,
      seatCount: this.seatCount,
      seatOptions: this.plugin.seatOptions ? [...this.plugin.seatOptions] : undefined,
      hostName: this.seats[this.hostSeat]?.name ?? '',
      hostSeat: this.hostSeat,
      players: this.playerInfos(),
      aiLevel: this.aiLevel,
      standings: this.standings(),
      status: this.status,
    };
  }
}

export class LobbyManager {
  lobbies = new Map<string, Lobby>();
  store: SessionStore;
  plugins = new Map<string, GamePlugin>();

  constructor(dataDir?: string, plugins: GamePlugin[] = []) {
    this.store = new SessionStore(dataDir ?? process.env.DATA_DIR ?? './data');
    for (const p of plugins) this.plugins.set(p.gameId, p);
  }

  pluginFor(gameType: string): GamePlugin {
    const p = this.plugins.get(gameType);
    if (!p) throw new Error(`Unbekannter Spieltyp: ${gameType}`);
    return p;
  }

  /** Beim Serverstart gespeicherte Runden laden (Status 'resume'). */
  loadSessions(): number {
    const sessions = this.store.loadAll();
    for (const data of sessions) {
      const gameType = data.gameType ?? 'doppelkopf';
      if (!this.plugins.has(gameType)) continue; // Spieltyp nicht registriert: ueberspringen
      this.lobbies.set(data.id, Lobby.fromData(data, this));
    }
    return this.lobbies.size;
  }

  listSessions(gameType?: string): SessionSummary[] {
    return this.store
      .loadAll()
      .filter((d) => (d.gameType ?? 'doppelkopf') === gameType || gameType === undefined)
      .map((d) => this.store.summarize(d));
  }

  deleteSession(id: string): boolean {
    const lobby = this.lobbies.get(id);
    if (lobby) {
      for (const seat of lobby.seats) {
        if (seat && seat.connected && seat.send) seat.send({ type: 'kicked', reason: 'Diese Spielrunde wurde gelöscht.' });
      }
    }
    this.lobbies.delete(id);
    return this.store.delete(id);
  }

  createLobby(gameType: string): Lobby {
    const plugin = this.pluginFor(gameType);
    const id = nanoid(8);
    const lobby = new Lobby(id, this, plugin);
    this.lobbies.set(id, lobby);
    return lobby;
  }

  get(id: string): Lobby | undefined {
    return this.lobbies.get(id);
  }

  onSeatReconnected(lobby: Lobby, seatIdx: number): void {
    void seatIdx;
    lobby.broadcastLobby();
    lobby.broadcastState();
    lobby.pump();
  }

  /** RTC-Signal weiterleiten (Voice-Chat Signaling). */
  relayRtc(lobby: Lobby, fromSeat: number, toSeat: number, payload: unknown): void {
    const target = lobby.seats[toSeat];
    if (target && target.connected && target.send) {
      target.send({ type: 'rtc', from: fromSeat, payload });
    }
  }
}
