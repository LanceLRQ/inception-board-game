import type { MatchView } from '@icgame/game-engine';
import type { CSSProperties } from 'react';

// 主光与桌沿反射光采用空格分隔的 RGB 通道，透明度由桌面材质决定。
const palettes = new Map<string, [string, string]>([
  ['dm_harbor', ['112 191 195', '224 169 108']],
  ['dm_imperial_city', ['242 183 95', '188 88 57']],
  ['dm_chess', ['185 187 215', '151 119 189']],
  ['dm_black_hole', ['148 126 210', '90 113 197']],
  ['dm_midsummer', ['203 204 127', '81 173 129']],
  ['dm_fortress', ['159 190 201', '198 148 91']],
  ['dm_saturn_territory', ['223 189 144', '171 122 89']],
  ['dm_uranus_firmament', ['143 196 229', '100 144 196']],
  ['dm_mercury_route', ['147 205 194', '123 154 192']],
  ['dm_jupiter_peak', ['224 173 138', '175 111 83']],
  ['dm_pluto_hell', ['193 121 163', '142 65 105']],
  ['dm_secret_passage', ['145 183 152', '167 141 94']],
  ['dm_mars_battlefield', ['229 134 99', '197 71 52']],
  ['dm_neptune_ocean', ['96 184 207', '62 126 177']],
  ['dm_venus_mirror', ['227 168 182', '148 138 206']],
]);

export function worldAtmosphere(masterId: string | null | undefined, nightmareTriggered: boolean) {
  const palette = palettes.get(masterId ?? '');
  const key = palette && masterId ? masterId.slice(3) : 'deep-sleep';
  const [glowRgb, secondaryRgb] = palette ?? ['225 185 122', '161 120 74'];
  return nightmareTriggered
    ? { key: `${key}-nightmare`, glowRgb, secondaryRgb: '199 66 80', intensity: 0.34 }
    : { key, glowRgb, secondaryRgb, intensity: 0.24 };
}

export function atmosphereForView(view: MatchView | undefined) {
  return worldAtmosphere(
    view?.players[view.dreamMasterID]?.characterId,
    Object.values(view?.layers ?? {}).some((layer) => layer.nightmareTriggered),
  );
}

export function atmosphereProps(view: MatchView | undefined) {
  const atmosphere = atmosphereForView(view);
  return {
    'data-atmosphere': atmosphere.key,
    style: {
      '--tabletop-atmo-primary': atmosphere.glowRgb,
      '--tabletop-atmo-secondary': atmosphere.secondaryRgb,
      '--tabletop-atmo-intensity': atmosphere.intensity,
    } as CSSProperties,
  };
}
