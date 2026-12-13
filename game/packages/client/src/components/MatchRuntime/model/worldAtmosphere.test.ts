import type { MatchView } from '@icgame/game-engine';
import { MASTER_CHARACTERS } from '@icgame/shared';
import { describe, expect, it } from 'vitest';
import { buildFixtureScenario } from '../../../match/fixtures/buildScenario';
import { atmosphereProps, worldAtmosphere } from './worldAtmosphere';

describe('牌桌氛围', () => {
  it('每位梦主有稳定且独立的主光', () => {
    const lights = MASTER_CHARACTERS.map(({ id }) => {
      const light = worldAtmosphere(id, false);
      expect(light).toEqual(worldAtmosphere(id, false));
      expect(light.key).toBe(id.slice(3));
      return light.glowRgb;
    });
    expect(new Set(lights).size).toBe(MASTER_CHARACTERS.length);
  });

  it('未就绪和未知梦主都回落到深眠暖金', () => {
    expect(worldAtmosphere('unknown', false)).toEqual(worldAtmosphere(undefined, false));
    expect(worldAtmosphere(undefined, false)).toMatchObject({
      key: 'deep-sleep',
      glowRgb: '225 185 122',
    });
  });

  it('梦魇仅翻开时保持世界光，任一层发动后才切换', () => {
    const view = buildFixtureScenario('skill-nightmare').view.G as MatchView;
    const master = view.players[view.dreamMasterID]!.characterId;
    const calm = worldAtmosphere(master, false);
    expect(view.layers[2]!.nightmareRevealed).toBe(true);
    expect(atmosphereProps(view)['data-atmosphere']).toBe(calm.key);
    const active = atmosphereProps({
      ...view,
      layers: { ...view.layers, 2: { ...view.layers[2]!, nightmareTriggered: true } },
    });
    expect(active['data-atmosphere']).toBe(worldAtmosphere(master, true).key);
    expect(active.style).toMatchObject({ '--tabletop-atmo-primary': calm.glowRgb });
  });

  it('梦魇发动后保留世界主色，反射光变红且亮度提高', () => {
    const calm = worldAtmosphere('dm_chess', false);
    const active = worldAtmosphere('dm_chess', true);
    expect(active.key).not.toBe(calm.key);
    expect(active.glowRgb).toBe(calm.glowRgb);
    expect(active.secondaryRgb).not.toBe(calm.secondaryRgb);
    expect(active.intensity).toBeGreaterThan(calm.intensity);
    expect(active.intensity).toBeLessThan(1);
  });
});
