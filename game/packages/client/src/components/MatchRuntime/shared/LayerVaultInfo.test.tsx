import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import type { MatchView } from '@icgame/game-engine';
import '../../../i18n';
import { buildFixtureScenario } from '../../../match/fixtures/buildScenario';
import { LayerVaultInfo } from './LayerVaultInfo';

it('解封响应区分本人历史、公开和梦主已知内容，窥视选择只显示本人的查看历史', () => {
  const { layers, vaults } = buildFixtureScenario('tabletop-normal').view.G as MatchView;
  const layer = 3;
  const vault = vaults.find((item) => item.layer === layer)!;
  const info = (knownVaults: MatchView['knownVaults'], contents = vault, peek = false) =>
    renderToStaticMarkup(
      <LayerVaultInfo
        view={{ layers, vaults: [contents], knownVaults }}
        layer={layer}
        peek={peek}
      />,
    );
  expect(info({})).toContain('剩余心锁 3');
  expect(info({ 2: 'secret' })).toContain('金库未查看');
  expect(info({ 3: 'coin' })).toContain('你曾窥视：金币');
  expect(info({ 3: 'coin' }, { ...vault, isOpened: true, contentType: 'secret' })).toContain(
    '已公开：秘密',
  );
  expect(info({}, { ...vault, contentType: 'secret' })).toContain('金库内容：秘密');
  expect(info({}, vault, true)).toContain('未查看');
  expect(info({ 3: 'secret' }, vault, true)).toContain('已看：秘密');
});
