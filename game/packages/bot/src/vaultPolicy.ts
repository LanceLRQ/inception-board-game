// 金币金库打开后，梦主按本人可见的梦魇和盘面权衡发动、派贿赂或弃掉。
import { PLAYER_COUNT_CONFIGS, type MatchView } from '@icgame/game-engine';
import type { PlannedPlay } from './actionPolicy.js';

export function vaultDecisionPlan(view: MatchView): PlannedPlay[] {
  const pending = view.pendingVaultDecision;
  if (!pending) return [];
  const { layer, openerID } = pending;
  const canBribe =
    openerID !== view.dreamMasterID && view.bribePool.some((b) => b.status === 'inPool');
  const nightmare = view.layers[layer]?.nightmareId;
  const alive = Object.values(view.players).filter((p) => p.isAlive);
  const onLayer = alive.filter((p) => p.currentLayer === layer);
  const enemies = onLayer.filter((p) => p.faction === 'thief' && p.id !== view.dreamMasterID);
  const allies = onLayer.filter((p) => !enemies.includes(p));
  // 有收益时胜过弃掉；效果足以重创敌方或保护关键金库时，优先于一张贿赂。
  let gain = 0;
  let params: Record<string, unknown> | undefined;
  switch (nightmare) {
    case 'nightmare_despair_storm': {
      const discard = 10 + 5 * view.vaults.filter((v) => v.isOpened && v.layer !== layer).length;
      gain = view.deck.cardCount <= discard || discard >= 15 ? 2 : 1;
      break;
    }
    case 'nightmare_vortex': {
      // 同层进迷失，异层弃光手牌；按阵营比较这两种损失。
      const loss = (p: (typeof alive)[number]) => (p.currentLayer === layer ? 4 : p.handCount);
      const net = alive.reduce((sum, p) => sum + (p.faction === 'thief' ? loss(p) : -loss(p)), 0);
      gain = net >= 4 ? 2 : Number(net > 0);
      break;
    }
    case 'nightmare_space_fall':
      gain = enemies.length - allies.filter((p) => p.id !== view.dreamMasterID).length;
      break;
    case 'nightmare_hunger_bite': {
      const loss = (p: (typeof alive)[number]) => (p.handCount < 3 ? 4 : 3);
      const net =
        enemies.reduce((sum, p) => sum + loss(p), 0) - allies.reduce((sum, p) => sum + loss(p), 0);
      gain = net >= 4 ? 2 : Number(net > 0);
      break;
    }
    case 'nightmare_echo': {
      // 梦主能看全部金库。秘密优先，其余未开库取锁最少的。
      const target = view.vaults
        .filter((v) => !v.isOpened)
        .sort(
          (a, b) =>
            Number(b.contentType === 'secret') - Number(a.contentType === 'secret') ||
            view.layers[a.layer]!.heartLockValue - view.layers[b.layer]!.heartLockValue,
        )[0];
      if (!target) break;
      const lock = view.layers[target.layer]!.heartLockValue;
      const original =
        PLAYER_COUNT_CONFIGS[view.playerOrder.length]?.heartLocks[target.layer - 1] ?? lock;
      params = { targetLayer: target.layer, action: original > lock + 1 ? 'restore' : 'add' };
      gain = target.contentType === 'secret' && lock <= 2 ? 2 : 1;
      break;
    }
    case 'nightmare_plague':
      gain = enemies.filter(
        (p) => !p.bribeReceived && !view.bribePool.some((b) => b.heldBy === p.id),
      ).length;
      params = { bribedTargets: [] }; // 未持贿赂的人入迷失层，不用点名保护敌人。
      break;
  }
  const out: PlannedPlay[] = [];
  if (gain > 0 && (!canBribe || gain >= 2)) {
    out.push({
      move: 'masterVaultDecision',
      args: params ? ['nightmare', params] : ['nightmare'],
      why: '发动该层梦魇',
    });
  }
  if (canBribe) out.push({ move: 'masterVaultDecision', args: ['bribe'], why: '向开库者派贿赂牌' });
  out.push({ move: 'masterVaultDecision', args: ['discard'], why: '弃掉该层梦魇' });
  return out;
}
