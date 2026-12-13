import { defaultFilterVert, Filter } from 'pixi.js';

// Pixi 的滤镜输入可能来自更大的纹理池，局部坐标需按实际输出区域换算。
const HEADER = `precision highp float;
in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
vec2 localUV() { return vTextureCoord * uInputSize.xy / uOutputFrame.zw; }
`;

export const SHOCKWAVE_FRAGMENT =
  HEADER +
  `
uniform vec4 uInputClamp;
uniform vec2 uCenter;
uniform float uProgress;
uniform vec3 uTint;
void main() {
  vec4 src = texture(uTexture, vTextureCoord);
  if (uProgress <= 0.0 || uProgress >= 1.0) {
    finalColor = src;
    return;
  }
  vec2 delta = (localUV() - uCenter) * uOutputFrame.zw;
  float d = length(delta);
  float radius = min(280.0, min(uOutputFrame.z, uOutputFrame.w) * 0.48);
  float edge = d - radius * (1.0 - pow(1.0-uProgress, 2.0));
  float fade = smoothstep(0.0,0.09,uProgress) * (1.0 - smoothstep(0.18,1.0,uProgress));
  float wave = exp(-edge*edge*0.0035) * fade;
  vec2 shift = delta / max(d,1.0) * uInputSize.zw * wave;
  vec2 uv = vTextureCoord + shift * (edge * 0.56);
  vec4 refracted = texture(uTexture, clamp(uv, uInputClamp.xy, uInputClamp.zw));
  vec4 red = texture(uTexture, clamp(uv+shift*2.4, uInputClamp.xy,uInputClamp.zw));
  vec4 blue = texture(uTexture, clamp(uv-shift*2.4, uInputClamp.xy,uInputClamp.zw));
  refracted.rb = vec2(red.r,blue.b);
  refracted.a = max(refracted.a,max(red.a,blue.a));
  float rim = wave * (0.14 + 0.57 * exp(-edge*edge*0.25));
  vec3 fire = mix(uTint,vec3(1.0,0.78,0.39),smoothstep(-5.0,5.0,edge));
  finalColor = refracted * (1.0-rim) + vec4(fire,1.0)*rim;
}`;

export const CARD_FOIL_FRAGMENT =
  HEADER +
  `
uniform float uProgress;
uniform float uDissolve;
uniform vec3 uTint;
float hash(vec2 p) {
  vec3 h = fract(p.xyx * vec3(0.1031,0.1030,0.0973));
  h += dot(h,h.yzx + 33.33);
  return fract((h.x+h.y)*h.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
             mix(hash(i+vec2(0,1)),hash(i+vec2(1)),f.x),f.y);
}
void main() {
  vec2 uv = localUV();
  vec4 src = texture(uTexture, vTextureCoord);
  float sweep = uv.x + uv.y*0.53 - mix(-0.4,1.93,uProgress);
  float shine = exp(-sweep*sweep*34.0);
  vec3 spectrum = 0.5 + 0.5*cos(sweep*17.0 + uv.y*3.0 + vec3(0.0,2.1,4.2));
  vec2 border = min(uv,1.0-uv);
  float rim = 1.0-smoothstep(0.0,0.032,min(border.x,border.y));
  vec3 foil = mix(uTint,spectrum,0.38)*shine*0.44 + vec3(0.25)*exp(-sweep*sweep*720.0);
  src.rgb += (src.a-src.rgb)*(foil + rim*uTint*0.56);
  if (uDissolve > 0.0) {
    float field = noise(uv*vec2(8,12))*0.32 + noise(uv*vec2(24,36))*0.12 + (1.0-uv.y)*0.56;
    float edge = field - (uDissolve*1.1-0.10);
    float keep = smoothstep(0.0,0.05,edge);
    src.rgb = mix(uTint*src.a,src.rgb,smoothstep(0.02,0.1,edge));
    src *= keep;
  }
  finalColor = src;
}`;

export const DREAM_AMBIENT_FRAGMENT =
  HEADER +
  `
uniform vec3 uPrimary;
uniform vec3 uSecondary;
uniform float uTime;
void main() {
  vec2 uv = localUV();
  float flow = sin(uv.x*5.0+uTime)*0.10 + sin(uv.x*9.0-uTime*2.0)*0.038;
  float ridge = uv.y-0.32-flow;
  float veil = exp(-ridge*ridge*19.0) * (0.72+0.21*sin(uTime*3.0+uv.x*4.0));
  float reflection = exp(-pow(abs(uv.y-0.76+flow),2.0)*28.0);
  float weight = smoothstep(0.05,0.8,uv.x);
  vec3 light = mix(uPrimary,uSecondary,weight) * veil + uSecondary * reflection * 0.55;
  float alpha = (veil+reflection*0.55)*0.064;
  finalColor = vec4(light*0.064,alpha);
}`;

// 版本指令由工厂添加，让 Pixi 同步选择 ES 3.00 顶点和片段程序。
function filter(
  source: string,
  uniforms: Record<string, { value: number | Float32Array; type: string }>,
) {
  const fragment = '#version 300 es\n' + source;
  return Filter.from({ gl: { vertex: defaultFilterVert, fragment }, resources: { fx: uniforms } });
}

const scalar = () => ({ value: 0, type: 'f32' });
const color = () => ({ value: new Float32Array([1, 0.76, 0.36]), type: 'vec3<f32>' });

export function createShockwaveFilter() {
  return filter(SHOCKWAVE_FRAGMENT, {
    uCenter: { value: new Float32Array([0.5, 0.5]), type: 'vec2<f32>' },
    uProgress: scalar(),
    uTint: color(),
  });
}
export function createCardFoilFilter() {
  const foil = filter(CARD_FOIL_FRAGMENT, {
    uProgress: scalar(),
    uDissolve: scalar(),
    uTint: color(),
  });
  foil.resolution = 'inherit';
  return foil;
}
export function createDreamAmbientFilter() {
  const ambient = filter(DREAM_AMBIENT_FRAGMENT, {
    uTime: scalar(),
    uPrimary: color(),
    uSecondary: color(),
  });
  ambient.resolution = 0.5;
  return ambient;
}
