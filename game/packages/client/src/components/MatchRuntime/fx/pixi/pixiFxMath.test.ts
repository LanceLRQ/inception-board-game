import { expect, it } from 'vitest';
import type { FxCue } from '../cues';
import {
  dustPose,
  flightPose,
  FX_TIER_TABLE,
  addTrauma,
  cardFlightControlPoint,
  computeTraumaShake,
  deriveCueTarget,
  ease,
  feedback,
  impactProgress,
  qualityBudget,
  sampleQuadBezier,
  spawnBurstParticles,
  stepParticles,
  stepTrauma,
} from './pixiFxMath';

const a = { x: 0, y: 10 };
const b = { x: 100, y: 10 };
const control = cardFlightControlPoint(a, b, 30);
it('弧线起止点夹紧，顶点抬升指定高度', () => {
  expect(sampleQuadBezier(a, control, b, -1)).toMatchObject(a);
  expect(sampleQuadBezier(a, control, b, 0.5)).toEqual({ x: 50, y: -20, angle: 0 });
  expect(sampleQuadBezier(a, control, b, 2)).toMatchObject(b);
  expect([ease(-1), ease(0.5), ease(2)]).toEqual([0, 0.5, 1]);
});
it('切线方向随轨迹改变，重合点无异常', () => {
  expect(sampleQuadBezier(a, control, b, 0).angle).toBeLessThan(0);
  expect(sampleQuadBezier(a, control, b, 1).angle).toBeGreaterThan(0);
  expect(sampleQuadBezier(a, a, a, 1).angle).toBe(0);
});
it('十二种反馈的分级与粒子预算', () => {
  const groups = {
    small: ['draw', 'discard', 'transfer'],
    medium: ['play', 'move', 'peek', 'bribe', 'lock'],
    large: ['died', 'vault', 'revived', 'dice'],
  };
  for (const [tier, kinds] of Object.entries(groups)) {
    expect(
      Object.keys(FX_TIER_TABLE).filter((k) => FX_TIER_TABLE[k as FxCue['kind']].tier === tier),
    ).toEqual(kinds);
  }
  for (const { tier, trauma, particles } of Object.values(FX_TIER_TABLE)) {
    if (tier === 'small') expect(trauma).toBe(0);
    const [min, max] = { small: [4, 8], medium: [8, 16], large: [20, 40] }[tier]!;
    expect(particles).toBeGreaterThanOrEqual(min!);
    expect(particles).toBeLessThanOrEqual(max!);
  }
});
it('仅破锁时轻震，重击分别设置强度', () => {
  const lock = { kind: 'lock', layer: 2, from: 2, to: 1 } as const;
  expect(feedback(lock, 1).trauma).toBe(0);
  expect(feedback({ ...lock, to: 0 }, 1).trauma).toBe(0.22);
  expect([
    FX_TIER_TABLE.died.trauma,
    FX_TIER_TABLE.vault.trauma,
    FX_TIER_TABLE.revived.trauma,
  ]).toEqual([0.55, 0.36, 0.28]);
});
it('标准画质缩减密度与分辨率，保留冲击波', () => {
  expect(qualityBudget('high')).toEqual({
    dprCap: 2,
    particleScale: 1,
    ambientDust: true,
    shockwave: true,
  });
  const budget = qualityBudget('standard');
  expect(budget).toEqual({ dprCap: 1.5, particleScale: 0.55, ambientDust: false, shockwave: true });
  expect(feedback({ kind: 'died', player: 'a', layer: 1 }, budget.particleScale).particles).toBe(
    22,
  );
});
it('连续命中累加封顶，按真实秒数衰减至精确零', () => {
  expect(addTrauma(0.2, 0.3)).toBe(0.5);
  expect(addTrauma(0.8, 0.55)).toBe(1);
  expect(stepTrauma(1, 0.25, 2)).toBe(0.5);
  expect(stepTrauma(0.2, 0.5)).toBe(0);
  expect(computeTraumaShake(0, 3, 20, 2)).toEqual({ x: 0, y: 0, rotDeg: 0 });
});
it('震幅有界、可复现并随强度平方衰减', () => {
  const full = computeTraumaShake(1, 0.23, 12, 2);
  expect(full).toEqual(computeTraumaShake(1, 0.23, 12, 2));
  expect(Math.abs(full.x)).toBeLessThanOrEqual(12);
  expect(Math.abs(full.rotDeg)).toBeLessThanOrEqual(2);
  expect(computeTraumaShake(0.5, 0.23, 12, 2)).toEqual({
    x: full.x / 4,
    y: full.y / 4,
    rotDeg: full.rotDeg / 4,
  });
});
it('命中姿势停留五十毫秒，不延长队列时长', () => {
  for (const d of [0.9, 0.45]) {
    const hit = (d - 0.05) * 0.24;
    expect(impactProgress(hit, d)).toBeCloseTo(impactProgress(hit + 0.05, d));
    expect(impactProgress(hit + 0.06, d)).toBeGreaterThan(0.24);
    expect(impactProgress(d, d)).toBe(1);
  }
});
it('粒子步进不修改输入，阻力、重力、渐隐和回收生效', () => {
  const particles = spawnBurstParticles(a, 6, 0);
  const p = stepParticles(particles, 0.1)[0]!;
  expect(particles).toEqual(spawnBurstParticles(a, 6, 0));
  expect(p.vx).toBeLessThan(particles[0]!.vx);
  expect(p.y).toBeGreaterThan(a.y);
  expect(p.alpha).toBeLessThan(1);
  expect(p.scale).toBeLessThan(particles[0]!.scale);
  expect(stepParticles(particles, 1)).toEqual([]);
});
it('步长拆分不改变轨迹', () => {
  const ps = spawnBurstParticles(b, 3, 2);
  const p = stepParticles(ps, 0.2)[1]!;
  const q = stepParticles(stepParticles(ps, 0.1), 0.1)[1]!;
  expect(p.x).toBeCloseTo(q.x);
  expect(p.y).toBeCloseTo(q.y);
  expect(p.scale).toBeCloseTo(q.scale);
});
it('汇聚星尘从外围抵达锚点', () => {
  const ps = spawnBurstParticles(b, 5, 2, { converge: true });
  for (const p of ps) {
    const end = stepParticles([p], p.life - 1e-6)[0]!;
    expect(end.x).toBeCloseTo(b.x);
    expect(end.y).toBeCloseTo(b.y);
  }
});
const play: FxCue = { kind: 'play', card: 'action_shoot', player: 'a' };
const died: FxCue = { kind: 'died', player: 'b', layer: 2 };
const dice: FxCue = { kind: 'dice', purpose: 'shoot', by: 'a', target: 'c', rolls: [] };
it('只关联攻击后紧接的死亡、移动或公开掷骰目标', () => {
  expect(deriveCueTarget(play, [play, died])).toBe('b');
  expect(deriveCueTarget(play, [play, { kind: 'move', player: 'c', from: 1, to: 2 }])).toBe('c');
  expect(deriveCueTarget(play, [play, dice, died])).toBe('c');
});
it('不跨批、跨动作、跨攻击者或向自己连线', () => {
  const support = { ...play, card: 'action_creation' };
  expect(deriveCueTarget(play, [died])).toBeNull();
  expect(deriveCueTarget(play, [play, support, died])).toBeNull();
  expect(deriveCueTarget(support, [support, died])).toBeNull();
  expect(deriveCueTarget(play, [play, { ...dice, by: 'b' }])).toBeNull();
  expect(deriveCueTarget(play, [play, { ...died, player: 'a' }])).toBeNull();
});

it('翻面压缩、落地回弹后恢复原状', () => {
  expect(flightPose(a, b, 0.4, 40).flip).toBeCloseTo(0.12);
  expect(flightPose(a, b, 0.89, 40).scale).toBeLessThan(1);
  expect(flightPose(a, b, 1, 40)).toMatchObject({ ...b, scale: 1, flip: 1, height: 0 });
});
it('环境微尘沿屏幕缓慢上浮', () => {
  expect(dustPose(2, 1).y).toBeLessThan(dustPose(2, 0).y);
  expect(dustPose(2, 1000).alpha).toBeLessThan(0.3);
});
