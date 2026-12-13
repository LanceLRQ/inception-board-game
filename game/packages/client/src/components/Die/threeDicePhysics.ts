// 圆角盒的材质组顺序为 +X、-X、+Y、-Y、+Z、-Z。
export const DICE_FACE_ORDER = [3, 4, 1, 6, 2, 5] as const;

type Triple = [number, number, number];
const normals: Triple[] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

export function localFaceNormal(value: number): Triple {
  const index = DICE_FACE_ORDER.findIndex((face) => face === value);
  return [...normals[index < 0 ? 2 : index]!];
}

export function targetEulerForFace(value: number) {
  const [x, y, z] = localFaceNormal(value);
  return { x: y === -1 ? Math.PI : (-z * Math.PI) / 2, y: 0, z: (x * Math.PI) / 2 };
}

function diceSlot(index: number, count: number, spacing = 1.56) {
  // 五颗时中央留一颗，其余四颗沿对角线展开。
  if (count === 5) {
    const d = spacing / Math.SQRT2;
    return { x: [-d, d, 0, -d, d][index]!, z: [-d, -d, 0, d, d][index]! };
  }
  const columns = count === 3 ? 3 : Math.ceil(Math.sqrt(count));
  const row = Math.floor(index / columns);
  const width = Math.min(columns, count - row * columns);
  return {
    x: ((index % columns) - (width - 1) / 2) * spacing,
    z: (row - (Math.ceil(count / columns) - 1) / 2) * spacing,
  };
}

export function computeDiceSlots(count: number, spacing?: number) {
  return Array.from({ length: count }, (_, i) => diceSlot(i, count, spacing));
}

interface DicePose {
  position: Triple;
  rotation: Triple;
  bounceImpact: number;
}

export function sampleDiceThrow(
  progress: number,
  {
    value,
    slotIndex,
    total,
    seed,
  }: { value: number; slotIndex: number; total: number; seed: number },
): DicePose {
  const t = Math.max(0, Math.min(1, progress));
  const slot = diceSlot(slotIndex, total);
  const variation = Math.sin(seed * 12.9898 + slotIndex * 2.4);
  const yaw = 0.32 * variation;
  const target = targetEulerForFace(value);
  // XYZ 先作用局部 Z。朝上的 ±Z 面绕自身偏航，翻到底面的骰子反向偏航。
  if (Math.abs(target.x) === Math.PI / 2) target.z -= Math.sign(target.x) * yaw;
  else target.y = target.x === Math.PI ? -yaw : yaw;
  const remaining = 1 - t;
  const slide = remaining ** 2;
  const spin = slide * (1 + 0.12 * variation);
  const x = target.x + spin * Math.PI * 3.5;
  const y = target.y + spin * Math.PI * variation;
  const z = target.z + spin * Math.PI * (slotIndex % 2 ? -2 : 2);

  // 三段等加速度飞行，触地后垂直速度依次衰减，最后一小段沿盘面滑停。
  const start = t < 0.5 ? 0 : t < 0.78 ? 0.5 : 0.78;
  const end = t < 0.5 ? 0.5 : t < 0.78 ? 0.78 : 0.94;
  const height = Math.max(0, (end - t) * (15 * (t - start) + (start === 0 ? 1.1 : 0)));
  // 用旋转矩阵的 Y 行计算圆角盒支撑高度，避免倾斜的角穿过盘面。
  const a = Math.sin(x) * Math.sin(y);
  const b = Math.cos(x);
  const extent =
    Math.abs(a * Math.cos(z) + b * Math.sin(z)) +
    Math.abs(b * Math.cos(z) - a * Math.sin(z)) +
    Math.abs(Math.sin(x) * Math.cos(y));
  return {
    position: [
      slot.x - slide * (0.85 + variation * 0.18),
      t === 1 ? 0.5 : 0.14 + 0.36 * extent + height,
      slot.z + slide * 0.82,
    ],
    rotation: [x, y, z],
    bounceImpact: Math.max(
      0,
      1 - Math.abs(t - 0.5) * 24,
      0.52 - Math.abs(t - 0.78) * 14,
      0.23 - Math.abs(t - 0.94) * 8,
    ),
  };
}

export function sampleDicePreview(elapsedSec: number): DicePose {
  return {
    position: [0, 0.94 + 0.07 * Math.sin(elapsedSec * 2.2), 0],
    rotation: [0.18, elapsedSec * 0.55 + 0.35, 0.12 * Math.cos(elapsedSec)],
    bounceImpact: 0,
  };
}
