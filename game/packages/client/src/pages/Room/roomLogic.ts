// 房间页的纯判断：本人是否在成员里、开局后该跳去哪

import { playersShortOfMinimum } from '@icgame/shared';
import { avatarSeedOf } from '../../lib/avatarSeed';
import type { RoomPlayer, RoomState } from '../../lib/roomApi';

/** 本人是否在房间成员里 */
export function isRoomMember(room: RoomState | null, playerId: string | null | undefined): boolean {
  if (!room || !playerId) return false;
  return room.players.some((p) => p.playerId === playerId);
}

/** 本地模拟房间从地址恢复开局人数与规则；联机房规保留在服务端。 */
export function roomGamePath(room: RoomState, matchId: string, online: boolean): string {
  const params = online
    ? new URLSearchParams({ online: '1', code: room.code })
    : new URLSearchParams({ friend: '1', players: String(room.players.length), code: room.code });
  if (!online) {
    if (room.exCardsEnabled) params.set('exCardsEnabled', '1');
    if (room.expansionEnabled) params.set('expansionEnabled', '1');
  }
  return `/game/${matchId}?${params.toString()}`;
}

/** 房间已开始且本人在成员里时返回要跳转的地址，否则返回 null */
export function resolveGameRedirect(
  room: RoomState | null,
  playerId: string | null | undefined,
  mockMode: boolean,
): string | null {
  if (!room || room.status !== 'playing' || !isRoomMember(room, playerId)) return null;
  return roomGamePath(room, room.matchId ?? room.id, !mockMode);
}

/** 开始按钮的状态：人数够才可点；不够时给出还差几人 */
export function startGate(room: RoomState | null): { canStart: boolean; missing: number } {
  const missing = room ? playersShortOfMinimum(room.players.length) : 0;
  return { canStart: room !== null && missing === 0, missing };
}

/** 成员列表里的头像种子：服务端给的（公开信息）优先，没有就按座位与昵称推导 */
export function roomPlayerAvatarSeed(
  p: Pick<RoomPlayer, 'seat' | 'nickname' | 'avatarSeed'>,
): string {
  return avatarSeedOf({ seat: String(p.seat), nickname: p.nickname, avatarSeed: p.avatarSeed });
}
