// 房间 API 抽象层
// - 优先走真实后端（`/rooms/...`）
// - 若 VITE_USE_MOCK_API=1 或真实请求失败（网络/5xx/未部署），退化为 LocalStorage 本地实现
// - 1 人类 + N AI 好友房模式下，Mock 路径即可覆盖完整流程

import type { MatchRuleSelection } from '@/lib/matchRules';
import { api, ApiRequestError } from './api';
import { logger } from './logger';

export interface RoomPlayer {
  playerId: string;
  nickname: string;
  avatarSeed: string;
  seat: number;
  isBot: boolean;
  joinedAt: number;
}

export interface RoomState extends Partial<MatchRuleSelection> {
  id: string;
  code: string;
  ownerPlayerId: string;
  maxPlayers: number;
  ruleVariant: string;
  status: 'waiting' | 'playing' | 'finished';
  /** 服务端开始游戏后给出的权威对局编号（本地模拟房间没有） */
  matchId?: string;
  series?: {
    played: number;
    limit: number | null;
    scores: Array<{ playerId: string; nickname: string; score: number }>;
  };
  players: RoomPlayer[];
}

export interface CreateRoomResponse {
  id: string;
  code: string;
  ownerPlayerId: string;
  maxPlayers: number;
  currentPlayers: number;
  status: 'waiting' | 'playing' | 'finished';
}

export interface StartGameResult {
  matchId: string;
  /** 本次开始走通了真实后端（权威对局）；降级为本地模拟时为 false */
  online: boolean;
}

interface PublicRoomPage {
  data: { code: string; currentPlayers: number; maxPlayers: number }[];
  nextCursor: string | null;
}

export interface CreateRoomOptions extends Partial<MatchRuleSelection> {
  maxPlayers?: number;
  ruleVariant?: string;
  seriesLength?: number;
  isPublic?: boolean;
}

export interface IdentityInfo {
  playerId: string;
  nickname: string;
  avatarSeed: string;
}

const MOCK_FLAG = (import.meta.env.VITE_USE_MOCK_API ?? '').toString() === '1';
const STORAGE_ROOMS = 'icgame-mock-rooms';
const CODE_CHARS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

function randomCode(): string {
  let s = '';
  for (let i = 0; i < 6; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return s;
}

function loadMockRooms(): Record<string, RoomState> {
  try {
    const raw = localStorage.getItem(STORAGE_ROOMS);
    return raw ? (JSON.parse(raw) as Record<string, RoomState>) : {};
  } catch {
    return {};
  }
}

function saveMockRooms(rooms: Record<string, RoomState>): void {
  localStorage.setItem(STORAGE_ROOMS, JSON.stringify(rooms));
}

// ---------- Mock 实现 ----------

const mockRoomApi = {
  async createRoom(owner: IdentityInfo, opts: CreateRoomOptions = {}): Promise<CreateRoomResponse> {
    const rooms = loadMockRooms();
    let code = randomCode();
    while (rooms[code]) code = randomCode();
    const id = `mock-${Date.now()}`;
    const room: RoomState = {
      id,
      code,
      ownerPlayerId: owner.playerId,
      maxPlayers: opts.maxPlayers ?? 6,
      ruleVariant: opts.ruleVariant ?? 'classic',
      exCardsEnabled: opts.exCardsEnabled ?? false,
      expansionEnabled: opts.expansionEnabled ?? false,
      status: 'waiting',
      players: [
        {
          playerId: owner.playerId,
          nickname: owner.nickname,
          avatarSeed: owner.avatarSeed,
          seat: 0,
          isBot: false,
          joinedAt: Date.now(),
        },
      ],
    };
    rooms[code] = room;
    saveMockRooms(rooms);
    logger.flow('room', 'mock createRoom', { code, owner: owner.playerId });
    return {
      id,
      code,
      ownerPlayerId: owner.playerId,
      maxPlayers: room.maxPlayers,
      currentPlayers: 1,
      status: 'waiting',
    };
  },

  async joinRoom(code: string, me: IdentityInfo): Promise<RoomState> {
    const rooms = loadMockRooms();
    const room = rooms[code.toUpperCase()];
    if (!room) throw new ApiRequestError(404, 'NOT_FOUND', '房间不存在或已过期');
    if (room.status !== 'waiting') throw new ApiRequestError(409, 'ROOM_STARTED', '游戏已开始');
    if (!room.players.some((p) => p.playerId === me.playerId)) {
      if (room.players.length >= room.maxPlayers)
        throw new ApiRequestError(409, 'ROOM_FULL', '房间已满');
      room.players.push({
        playerId: me.playerId,
        nickname: me.nickname,
        avatarSeed: me.avatarSeed,
        seat: room.players.length,
        isBot: false,
        joinedAt: Date.now(),
      });
      rooms[room.code] = room;
      saveMockRooms(rooms);
    }
    return room;
  },

  async getRoom(code: string): Promise<RoomState> {
    const room = loadMockRooms()[code.toUpperCase()];
    if (!room) throw new ApiRequestError(404, 'NOT_FOUND', '房间不存在或已过期');
    return room;
  },

  async fillAI(code: string): Promise<RoomState> {
    const rooms = loadMockRooms();
    const room = rooms[code.toUpperCase()];
    if (!room) throw new ApiRequestError(404, 'NOT_FOUND', '房间不存在');
    const slots = room.maxPlayers - room.players.length;
    for (let i = 0; i < slots; i++) {
      room.players.push({
        playerId: `bot-${Math.random().toString(36).slice(2, 10)}`,
        nickname: `AI Lv.1-${room.players.length + 1}`,
        avatarSeed: Math.floor(Math.random() * 100000).toString(),
        seat: room.players.length,
        isBot: true,
        joinedAt: Date.now(),
      });
    }
    rooms[room.code] = room;
    saveMockRooms(rooms);
    logger.flow('room', 'mock fillAI', { code, filled: slots });
    return room;
  },

  async startGame(code: string): Promise<StartGameResult> {
    const rooms = loadMockRooms();
    const room = rooms[code.toUpperCase()];
    if (!room) throw new ApiRequestError(404, 'NOT_FOUND', '房间不存在');
    if (room.players.length < 3) throw new ApiRequestError(409, 'CONFLICT', '至少需要 3 名玩家');
    room.status = 'playing';
    saveMockRooms(rooms);
    logger.flow('room', 'mock startGame', { code, players: room.players.length });
    return { matchId: room.id, online: false };
  },

  async leaveRoom(code: string, playerId: string): Promise<void> {
    const rooms = loadMockRooms();
    const room = rooms[code.toUpperCase()];
    if (!room) return;
    const idx = room.players.findIndex((p) => p.playerId === playerId);
    if (idx >= 0) room.players.splice(idx, 1);
    if (room.players.length === 0) delete rooms[room.code];
    else rooms[room.code] = room;
    saveMockRooms(rooms);
  },
};

// ---------- 真实 API ----------

const realRoomApi = {
  async createRoom(_owner: IdentityInfo, opts: CreateRoomOptions): Promise<CreateRoomResponse> {
    return api.post<CreateRoomResponse>('/rooms', opts);
  },
  async joinRoom(code: string): Promise<RoomState> {
    const res = await api.post<{ room: RoomState }>(`/rooms/${code}/join`);
    return res.room;
  },
  async getRoom(code: string): Promise<RoomState> {
    return api.get<RoomState>(`/rooms/code/${code}`);
  },
  async fillAI(code: string): Promise<RoomState> {
    const res = await api.post<{ room: RoomState }>(`/rooms/${code}/fill-ai`);
    return res.room;
  },
  async startGame(code: string): Promise<StartGameResult> {
    const res = await api.post<{ matchId: string }>(`/rooms/${code}/start`);
    return { matchId: res.matchId, online: true };
  },
  async leaveRoom(code: string): Promise<void> {
    await api.post(`/rooms/${code}/leave`);
  },
};

// ---------- 统一导出：带后端自动退化 ----------

let fallbackToMock = MOCK_FLAG;
// 本会话里真实后端是否成功响应过；成功过之后的网络抖动只报错，不切到本地模拟
let realBackendReached = false;

function isNetworkOrServerDown(err: unknown): boolean {
  if (err instanceof ApiRequestError) {
    // 401/403/404/409 是业务错，不降级
    return err.status >= 500 || err.status === 0;
  }
  // TypeError: Failed to fetch → 网络不通，降级
  return true;
}

async function withFallback<T>(
  real: () => Promise<T>,
  mock: () => Promise<T>,
  onlineOnly = false,
): Promise<T> {
  if (fallbackToMock && !onlineOnly) return mock();
  try {
    const result = await real();
    realBackendReached = true;
    if (onlineOnly) fallbackToMock = false;
    return result;
  } catch (err) {
    if (!onlineOnly && isNetworkOrServerDown(err) && !realBackendReached) {
      // 后端不可达 → 一次性切到 mock 模式（后续调用全走 localStorage）
      logger.warn('room', 'backend unavailable, fallback to mock');
      fallbackToMock = true;
      return mock();
    }
    logger.error('room', 'api error', err);
    throw err;
  }
}

export const roomApi = {
  createRoom: (owner: IdentityInfo, opts: CreateRoomOptions = {}) =>
    withFallback(
      () => realRoomApi.createRoom(owner, opts),
      () => {
        if (opts.isPublic) {
          return Promise.reject(new ApiRequestError(503, 'UNAVAILABLE', '公开房间需要连接服务端'));
        }
        return opts.seriesLength === undefined
          ? mockRoomApi.createRoom(owner, opts)
          : Promise.reject(new ApiRequestError(503, 'UNAVAILABLE', '系列赛需要连接服务端'));
      },
    ),
  listPublicRooms: (maxPlayers: number | null, cursor: string | null, signal: AbortSignal) => {
    const params = new URLSearchParams({ limit: '10' });
    if (maxPlayers !== null) params.set('maxPlayers', String(maxPlayers));
    if (cursor !== null) params.set('cursor', cursor);
    return api.get<PublicRoomPage>(`/rooms/public?${params}`, { signal });
  },
  joinPublicRoom: (code: string) => realRoomApi.joinRoom(code),
  joinRoom: (code: string, me: IdentityInfo, { onlineOnly = false } = {}) =>
    withFallback(
      () => realRoomApi.joinRoom(code),
      () => mockRoomApi.joinRoom(code, me),
      onlineOnly,
    ),
  getRoom: (code: string, { onlineOnly = false } = {}) =>
    withFallback(
      () => realRoomApi.getRoom(code),
      () => mockRoomApi.getRoom(code),
      onlineOnly,
    ),
  fillAI: (code: string) =>
    withFallback(
      () => realRoomApi.fillAI(code),
      () => mockRoomApi.fillAI(code),
    ),
  startGame: async (code: string) => {
    const res = await withFallback(
      () => realRoomApi.startGame(code),
      () => mockRoomApi.startGame(code),
    );
    logger.flow('room', 'startGame', { code, matchId: res.matchId, online: res.online });
    return res;
  },
  leaveRoom: (code: string, playerId: string) =>
    withFallback(
      () => realRoomApi.leaveRoom(code),
      () => mockRoomApi.leaveRoom(code, playerId),
    ),
};

export function isMockMode(): boolean {
  return fallbackToMock;
}
