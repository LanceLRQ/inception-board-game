export function computeHandFan(count: number, activeIndex: number | null) {
  const center = (count - 1) / 2;
  const step = Math.min(3, 9 / Math.max(1, center));
  return Array.from({ length: count }, (_, index) => {
    const active = index === activeIndex;
    const offset = activeIndex === null ? 0 : index - activeIndex;
    const angleDeg = active ? 0 : (index - center) * step;
    return {
      angleDeg,
      arcY: (angleDeg / 9) ** 2 * 9,
      spreadX: offset === 0 ? 0 : Math.sign(offset) * (8 / Math.abs(offset)),
      zIndex: active ? count + 1 : count - Math.floor(Math.abs(index - center)),
    };
  });
}

export function computeCardTilt(normX: number, normY: number, maxDeg = 8) {
  const x = Math.max(-1, Math.min(1, normX));
  const y = Math.max(-1, Math.min(1, normY));
  return {
    rotateX: y === 0 ? 0 : -y * maxDeg,
    rotateY: x * maxDeg,
    glareX: (x + 1) * 50,
    glareY: (y + 1) * 50,
  };
}

/** 屏幕坐标向下为正，以松手时的位移判定。 */
export function isDragPlayCommit(deltaY: number, thresholdPx = 80): boolean {
  return deltaY <= -thresholdPx;
}
