import { useEffect, useLayoutEffect, useRef } from 'react';
import { useGraphicsStore } from '../../stores/useGraphicsStore';
import { pipsFor } from './pips';
import {
  computeDiceSlots,
  DICE_FACE_ORDER,
  sampleDicePreview,
  sampleDiceThrow,
} from './threeDicePhysics';

interface StageProps {
  values: readonly number[];
  resultId?: number;
  rollSeconds: number;
  settled: boolean;
  onFallback: () => void;
}

function surface() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  return canvas.getContext('2d')!;
}

function faceMaterial(THREE: typeof import('three'), value: number) {
  const color = surface();
  const depth = surface();
  const finish = surface();
  const ink = (hex: number) => new THREE.Color(hex).getStyle();
  const resin = color.createLinearGradient(0, 0, 190, 256);
  resin.addColorStop(0, ink(0x220f19));
  resin.addColorStop(0.48, ink(0x691522));
  resin.addColorStop(1, ink(0x180f18));
  color.fillStyle = resin;
  color.fillRect(0, 0, 256, 256);
  depth.fillStyle = 'white';
  depth.fillRect(0, 0, 256, 256);
  // 同一张线性数据图，绿色通道控制粗糙度，蓝色通道标识金属嵌件。
  finish.fillStyle = ink(0x006000);
  finish.fillRect(0, 0, 256, 256);
  for (const ctx of [color, finish]) {
    ctx.strokeStyle = ink(ctx === color ? 0xb98447 : 0x0045db);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(23, 23, 210, 210, 36);
    ctx.stroke();
  }

  for (const [u, v] of pipsFor(value)) {
    const x = u * 2.56;
    const y = v * 2.56;
    const r = value === 1 ? 30 : 22;
    const gold = color.createLinearGradient(x, y - r, x, y + r);
    gold.addColorStop(0, ink(0x935423));
    gold.addColorStop(0.5, ink(0xffcd6e));
    gold.addColorStop(1, ink(0xffedac));
    const pit = depth.createRadialGradient(x, y, 0, x, y, r);
    pit.addColorStop(0, 'black');
    pit.addColorStop(0.72, ink(0x444444));
    pit.addColorStop(1, 'white');
    color.fillStyle = gold;
    depth.fillStyle = pit;
    finish.fillStyle = ink(0x0042be);
    for (const ctx of [color, depth, finish]) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    color.lineWidth = 2.5;
    color.strokeStyle = ink(0xffdb8e);
    color.stroke();
  }
  const map = new THREE.CanvasTexture(color.canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const detail = new THREE.CanvasTexture(finish.canvas);
  return new THREE.MeshPhysicalMaterial({
    map,
    bumpMap: new THREE.CanvasTexture(depth.canvas),
    bumpScale: 0.045,
    roughnessMap: detail,
    roughness: 1,
    metalnessMap: detail,
    metalness: 1,
    clearcoat: 0.36,
    clearcoatRoughness: 0.21,
  });
}

export function ThreeDiceStage(props: StageProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const quality = useGraphicsStore((s) => s.quality);
  const roll = useRef({ ...props, start: 0 });
  const notified = useRef(false);
  const redraw = useRef<() => void>(undefined);

  // 预览与抛掷复用同一场景。动态加载、标签页暂停和掉帧都不能推迟揭点。
  useLayoutEffect(() => {
    const previous = roll.current;
    const changed = previous.resultId !== props.resultId;
    const start = changed || !previous.start ? performance.now() : previous.start;
    roll.current = { ...props, start };
    if (changed || previous.settled !== props.settled) redraw.current?.();
  });

  useEffect(() => {
    const canvas = canvasRef.current!;
    let disposed = false;
    let lost = false;
    const resources = new Set<{ dispose(): void }>();
    function keep<T extends { dispose(): void }>(resource: T) {
      resources.add(resource);
      return resource;
    }

    let renderer: import('three').WebGLRenderer | undefined;
    let observer: ResizeObserver | undefined;
    const fallback = () => {
      if (disposed || lost) return;
      lost = true;
      renderer?.setAnimationLoop(null);
      if (!notified.current) roll.current.onFallback();
      notified.current = true;
    };
    const onLost = (event: Event) => {
      event.preventDefault();
      fallback();
    };
    const onRestored = () => {
      lost = false;
      notified.current = false;
      redraw.current?.();
    };
    canvas.addEventListener('webglcontextlost', onLost);

    async function init() {
      const options = {
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      } as const;
      if (typeof WebGL2RenderingContext === 'undefined' || !canvas.getContext('webgl2', options)) {
        fallback();
        return;
      }
      const [THREE, { RoomEnvironment }, { RoundedBoxGeometry }] = await Promise.all([
        import('three'),
        import('three/addons/environments/RoomEnvironment.js'),
        import('three/addons/geometries/RoundedBoxGeometry.js'),
      ]);
      if (disposed || lost) return;
      const gl = new THREE.WebGLRenderer({ canvas, ...options });
      renderer = gl;
      canvas.addEventListener('webglcontextrestored', onRestored);
      gl.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality === 'high' ? 1.75 : 1.25));
      gl.toneMapping = THREE.ACESFilmicToneMapping;
      gl.toneMappingExposure = 1.15;
      gl.shadowMap.enabled = true;
      gl.shadowMap.type = THREE.PCFShadowMap;
      const scene = new THREE.Scene();
      const camera = new THREE.OrthographicCamera(-2, 2, 2, -2, 0.1, 30);
      camera.position.set(0, 8.8, 5.6);
      camera.lookAt(0, 0.24, 0);
      const pmrem = new THREE.PMREMGenerator(gl);
      const room = new RoomEnvironment();
      try {
        scene.environment = keep(pmrem.fromScene(room, 0.04, 0.1, 100, { size: 128 })).texture;
      } finally {
        room.dispose();
        pmrem.dispose();
      }
      scene.environmentIntensity = 0.65;
      const key = keep(new THREE.DirectionalLight(0xffecd5, 2.8));
      key.position.set(-3, 6, 3);
      key.castShadow = true;
      key.shadow.mapSize.set(1024, 1024);
      key.shadow.bias = -0.00035;
      key.shadow.normalBias = 0.015;
      key.shadow.radius = 3;
      const rim = new THREE.DirectionalLight(0xffdaa5, 0.75);
      rim.position.set(2, 2, -4);
      scene.add(key, rim, new THREE.HemisphereLight(0xfff6ea, 0x463234, 0.8));

      const geometry = keep(new RoundedBoxGeometry(1, 1, 1, 4, 0.14));
      const faces = DICE_FACE_ORDER.map((value) => {
        const material = keep(faceMaterial(THREE, value));
        keep(material.map!);
        keep(material.bumpMap!);
        keep(material.roughnessMap!);
        return material;
      });
      const dice: InstanceType<typeof THREE.Mesh>[] = [];
      const tray = new THREE.Group();
      tray.rotation.x = -Math.PI / 2;
      scene.add(tray);
      const disc = keep(new THREE.CircleGeometry(1, 128));
      const felt = new THREE.Mesh(
        disc,
        keep(
          new THREE.MeshPhysicalMaterial({
            color: 0x0b3028,
            roughness: 1,
            sheen: 0.45,
            sheenColor: 0x447662,
          }),
        ),
      );
      const shadow = new THREE.Mesh(disc, keep(new THREE.ShadowMaterial({ opacity: 0.62 })));
      shadow.receiveShadow = true;
      shadow.position.z = 0.002;
      const brass = keep(
        new THREE.MeshStandardMaterial({ color: 0xc49650, metalness: 0.85, roughness: 0.32 }),
      );
      const edge = new THREE.Mesh(keep(new THREE.TorusGeometry(1, 0.021, 12, 128)), brass);
      const inlay = new THREE.Mesh(keep(new THREE.RingGeometry(0.922, 0.93, 128)), brass);
      inlay.position.z = 0.003;
      const light = surface();
      const falloff = light.createRadialGradient(128, 128, 0, 128, 128, 128);
      falloff.addColorStop(0.84, 'black');
      falloff.addColorStop(0.955, 'white');
      falloff.addColorStop(1, 'black');
      light.fillStyle = falloff;
      light.fillRect(0, 0, 256, 256);
      const glow = keep(
        new THREE.MeshBasicMaterial({
          color: 0xffc46b,
          alphaMap: keep(new THREE.CanvasTexture(light.canvas)),
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      const halo = new THREE.Mesh(disc, glow);
      halo.position.z = 0.005;
      tray.add(felt, shadow, edge, inlay, halo);

      let radius = 0;
      function resize() {
        const width = Math.max(1, canvas.clientWidth);
        const height = Math.max(1, canvas.clientHeight);
        gl.setSize(width, height, false);
        const aspect = width / height;
        const top = Math.max(radius * 1.03, (radius * 1.06) / aspect, 1.7);
        Object.assign(camera, { top, bottom: -top, left: -top * aspect, right: top * aspect });
        camera.updateProjectionMatrix();
      }

      const timer = keep(new THREE.Timer());
      timer.connect(document);
      let previewTime = 0;
      function frame() {
        if (disposed || lost) return;
        timer.update();
        const dt = Math.min(Math.max(timer.getDelta(), 0), 0.1);
        const { values, resultId, start, rollSeconds, settled } = roll.current;
        const preview = resultId === undefined;
        if (preview) previewTime += dt;
        const elapsed = (performance.now() - start) / 1000;
        const progress = settled ? 1 : Math.min(1, elapsed / rollSeconds);
        let impact = 0;
        dice.forEach((mesh, slotIndex) => {
          const pose = preview
            ? sampleDicePreview(previewTime)
            : sampleDiceThrow(progress, {
                value: values[slotIndex]!,
                slotIndex,
                total: dice.length,
                seed: resultId,
              });
          impact = Math.max(impact, pose.bounceImpact);
          mesh.position.set(...pose.position);
          mesh.rotation.set(...pose.rotation);
        });
        shadow.material.opacity = 0.62 + impact * 0.16;
        const fade = Math.max(0, (elapsed - rollSeconds) / 0.38);
        halo.visible = !preview && progress === 1 && fade < 1;
        if (halo.visible) {
          halo.scale.setScalar(0.3 + 0.67 * (1 - (1 - fade) ** 2));
          glow.opacity = 0.4 * (1 - fade) ** 2;
        }
        gl.render(scene, camera);
        if (!preview && fade >= 1) gl.setAnimationLoop(null);
      }

      redraw.current = () => {
        const count = roll.current.values.length;
        if (count !== dice.length) {
          while (dice.length > count) scene.remove(dice.pop()!);
          while (dice.length < count) {
            const mesh = new THREE.Mesh(geometry, faces);
            mesh.castShadow = mesh.receiveShadow = true;
            dice.push(mesh);
            scene.add(mesh);
          }
          radius = Math.max(
            1.54,
            ...computeDiceSlots(count).map(({ x, z }) => Math.hypot(x, z) + 0.95),
          );
          tray.scale.setScalar(radius);
          const bound = radius + 0.6;
          Object.assign(key.shadow.camera, {
            left: -bound,
            right: bound,
            top: bound,
            bottom: -bound,
            near: 0.5,
            far: 14,
          });
          key.shadow.camera.updateProjectionMatrix();
          resize();
        }
        gl.setAnimationLoop(frame);
        frame();
      };
      observer = new ResizeObserver(() => {
        if (disposed || lost) return;
        resize();
        frame();
      });
      observer.observe(canvas);
      redraw.current();
    }

    void init().catch(fallback);
    return () => {
      disposed = true;
      redraw.current = undefined;
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      observer?.disconnect();
      renderer?.setAnimationLoop(null);
      for (const resource of resources) resource.dispose();
      renderer?.dispose();
    };
  }, [quality]);

  return <canvas ref={canvasRef} aria-hidden className="tabletop-dice-canvas" />;
}
