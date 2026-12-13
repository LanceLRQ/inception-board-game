// @vitest-environment jsdom
import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThreeDiceStage } from './ThreeDiceStage';

describe('掷骰舞台', () => {
  let root: Root;
  const fallback = vi.fn();
  const stage = (
    <StrictMode>
      <ThreeDiceStage
        values={[2, 6]}
        resultId={1}
        rollSeconds={0.85}
        settled={false}
        onFallback={fallback}
      />
    </StrictMode>
  );
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    fallback.mockClear();
    root = createRoot(document.body.appendChild(document.createElement('div')));
  });
  afterEach(() => {
    act(() => root.unmount());
    document.body.replaceChildren();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('没有 WebGL 时只通知一次，不调用 jsdom 未实现的画布方法', () => {
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext');
    act(() => root.render(stage));
    expect(context).not.toHaveBeenCalled();
    expect(fallback).toHaveBeenCalledOnce();
  });

  it('浏览器提供接口但创建上下文失败时降级', () => {
    vi.stubGlobal('WebGL2RenderingContext', class {});
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    act(() => root.render(stage));
    expect(fallback).toHaveBeenCalledOnce();
  });

  it('加载中丢失上下文时阻止默认行为，卸载后事件不再触发回调', () => {
    vi.stubGlobal('WebGL2RenderingContext', class {});
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      Object.create(WebGL2RenderingContext.prototype),
    );
    act(() => root.render(stage));
    const canvas = document.querySelector('canvas')!;
    expect(fallback).not.toHaveBeenCalled();
    const event = new Event('webglcontextlost', { cancelable: true });
    canvas.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(fallback).toHaveBeenCalledOnce();
    act(() => root.render(null));
    const after = new Event('webglcontextlost', { cancelable: true });
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    canvas.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
    expect(fallback).toHaveBeenCalledOnce();
  });
});
