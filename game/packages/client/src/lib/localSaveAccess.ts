// 界面线程访问本地存档的入口：只读摘要，不碰引擎状态
//
// 引擎的完整状态只在 Worker 里读写（见 workers/localMatchPersistence）；
// 这里读到的摘要只有人数、回合数与保存时间，没有任何对局内容。

import { CURRENT_SCHEMA_VERSION } from '@icgame/game-engine';
import { openLocalMatchSaves, type LocalSaveMeta } from './localMatchSave';

/** 读存档摘要；没有、版本不匹配或不可用时返回 null */
export async function readLocalSaveMeta(): Promise<LocalSaveMeta | null> {
  const saves = await openLocalMatchSaves({ engineSchema: CURRENT_SCHEMA_VERSION });
  return saves.readMeta();
}
