// Coastwise: the WebGL2 renderer. It reads the simulation state and never changes it.
(function (root) {
'use strict';
const Sim = root.Sim;
const { N, NC } = Sim;
// the terrain is drawn at S points per tile edge, rounded between the simulation's corner heights
const S = 2, MW = N * S + 1;
// The tide is drawn: the sea rises from low water (y = 0, where depths are charted) to VIS_TIDE at spring high water
// on the open coast, less at neap tides, and more up a long inlet, by the tile's tide factor (1 to 2.3, kept in the
// depth texture's alpha channel as (factor - 1) / 1.5). The simulation's tide is 0.8; the drawing uses a smaller
// range, so high water covers the beaches' lower half and the tidal flats but not the low islands and shores that
// towns stand on. Houses and trees stand above the drawn high-water mark where they are.
const VIS_TIDE = 0.3, AMP_SCALE = 1.5;
const WL = 0;
const PX = N > 100 ? 12 : 16;  // texture pixels per tile (smaller on the large map)

// ---------------------------------------------------------------- math
const M4 = {
  persp(fovy, asp, near, far) {
    const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far), o = new Float32Array(16);
    o[0] = f / asp; o[5] = f; o[10] = (far + near) * nf; o[11] = -1; o[14] = 2 * far * near * nf; return o;
  },
  lookAt(e, t, u) {
    let zx = e[0] - t[0], zy = e[1] - t[1], zz = e[2] - t[2]; let l = Math.hypot(zx, zy, zz); zx /= l; zy /= l; zz /= l;
    let xx = u[1] * zz - u[2] * zy, xy = u[2] * zx - u[0] * zz, xz = u[0] * zy - u[1] * zx; l = Math.hypot(xx, xy, xz); xx /= l; xy /= l; xz /= l;
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    return new Float32Array([xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0,
      -(xx * e[0] + xy * e[1] + xz * e[2]), -(yx * e[0] + yy * e[1] + yz * e[2]), -(zx * e[0] + zy * e[1] + zz * e[2]), 1]);
  },
  mul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      let v = 0; for (let k = 0; k < 4; k++) v += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = v;
    }
    return o;
  },
  inv(m) {
    const o = new Float32Array(16), a = m;
    const b00 = a[0] * a[5] - a[1] * a[4], b01 = a[0] * a[6] - a[2] * a[4], b02 = a[0] * a[7] - a[3] * a[4],
      b03 = a[1] * a[6] - a[2] * a[5], b04 = a[1] * a[7] - a[3] * a[5], b05 = a[2] * a[7] - a[3] * a[6],
      b06 = a[8] * a[13] - a[9] * a[12], b07 = a[8] * a[14] - a[10] * a[12], b08 = a[8] * a[15] - a[11] * a[12],
      b09 = a[9] * a[14] - a[10] * a[13], b10 = a[9] * a[15] - a[11] * a[13], b11 = a[10] * a[15] - a[11] * a[14];
    let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06; if (!det) return o; det = 1 / det;
    o[0] = (a[5] * b11 - a[6] * b10 + a[7] * b09) * det; o[1] = (a[2] * b10 - a[1] * b11 - a[3] * b09) * det;
    o[2] = (a[13] * b05 - a[14] * b04 + a[15] * b03) * det; o[3] = (a[10] * b04 - a[9] * b05 - a[11] * b03) * det;
    o[4] = (a[6] * b08 - a[4] * b11 - a[7] * b07) * det; o[5] = (a[0] * b11 - a[2] * b08 + a[3] * b07) * det;
    o[6] = (a[14] * b02 - a[12] * b05 - a[15] * b01) * det; o[7] = (a[8] * b05 - a[10] * b02 + a[11] * b01) * det;
    o[8] = (a[4] * b10 - a[5] * b08 + a[7] * b06) * det; o[9] = (a[1] * b08 - a[0] * b10 - a[3] * b06) * det;
    o[10] = (a[12] * b04 - a[13] * b02 + a[15] * b00) * det; o[11] = (a[9] * b02 - a[8] * b04 - a[11] * b00) * det;
    o[12] = (a[5] * b07 - a[4] * b09 - a[6] * b06) * det; o[13] = (a[0] * b09 - a[1] * b07 + a[2] * b06) * det;
    o[14] = (a[13] * b01 - a[12] * b03 - a[14] * b00) * det; o[15] = (a[8] * b03 - a[9] * b01 + a[10] * b00) * det;
    return o;
  },
  xf(m, v) {
    const x = v[0], y = v[1], z = v[2], w = v[3];
    return [m[0] * x + m[4] * y + m[8] * z + m[12] * w, m[1] * x + m[5] * y + m[9] * z + m[13] * w,
      m[2] * x + m[6] * y + m[10] * z + m[14] * w, m[3] * x + m[7] * y + m[11] * z + m[15] * w];
  },
};
function hex(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; }
function h01(a, b) { let h = Math.imul(a, 2654435761) ^ Math.imul(b + 1013904223, 1597334677); h = Math.imul(h ^ (h >>> 15), 2246822519); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; }

// ---------------------------------------------------------------- geometry
function boxGeo() {
  const P = [], Nn = [], I = [];
  const faces = [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 1, 0], [0, 0, -1]], [[0, 1, 0], [0, 0, 1], [1, 0, 0]],
    [[0, -1, 0], [0, 0, -1], [1, 0, 0]], [[0, 0, 1], [0, 1, 0], [-1, 0, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]]];
  for (const [n, u, v] of faces) {
    const b = P.length / 3;
    for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      P.push(n[0] * 0.5 + u[0] * su * 0.5 + v[0] * sv * 0.5, 0.5 + n[1] * 0.5 + u[1] * su * 0.5 + v[1] * sv * 0.5, n[2] * 0.5 + u[2] * su * 0.5 + v[2] * sv * 0.5);
      Nn.push(...n);
    }
    // winding: make faces CCW from outside
    const c = cross3(u, v), sgn = c[0] * n[0] + c[1] * n[1] + c[2] * n[2];
    if (sgn > 0) I.push(b, b + 1, b + 2, b, b + 2, b + 3); else I.push(b, b + 2, b + 1, b, b + 3, b + 2);
  }
  return { P, N: Nn, I };
}
function blobGeo() {
  // a low-poly sphere sitting on y = 0, for tree crowns
  const P = [], Nn = [], I = [], R = 6, Q = 4;
  for (let j = 0; j <= Q; j++) for (let i = 0; i <= R; i++) {
    const v = j / Q, u = i / R, th = v * Math.PI, ph = u * Math.PI * 2, x = Math.sin(th) * Math.cos(ph), y = Math.cos(th), z = Math.sin(th) * Math.sin(ph);
    P.push(x * 0.5, 0.5 - y * 0.5, z * 0.5); Nn.push(x, -y, z);
  }
  for (let j = 0; j < Q; j++) for (let i = 0; i < R; i++) { const a = j * (R + 1) + i, b = a + 1, c = a + R + 1, d = c + 1; I.push(a, b, c, b, d, c); }
  return { P, N: Nn, I };
}
// Tiling value noise, computed once: r, g and b are broad, medium and fine variation for the ground, a is
// a wave height field, and the second texture holds that field's normals for the water's ripples.
function noiseTexture(W) {
  const layer = (cells, seed, oct) => {
    const out = new Float32Array(W * W); let amp = 1, tot = 0;
    for (let o = 0; o < oct; o++, cells *= 2, amp *= 0.5) {
      const L = (x, y) => h01(((x % cells) + cells) % cells + seed * 977 + o * 31, ((y % cells) + cells) % cells + seed * 131);
      for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
        const gx = x / W * cells, gy = y / W * cells, ix = Math.floor(gx), iy = Math.floor(gy), fx = gx - ix, fy = gy - iy, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
        const a = L(ix, iy), b = L(ix + 1, iy), c = L(ix, iy + 1), d = L(ix + 1, iy + 1);
        out[y * W + x] += amp * (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v);
      }
      tot += amp;
    }
    let lo = Infinity, hi = -Infinity; for (let k = 0; k < out.length; k++) { out[k] /= tot; lo = Math.min(lo, out[k]); hi = Math.max(hi, out[k]); }
    for (let k = 0; k < out.length; k++) out[k] = (out[k] - lo) / (hi - lo);   // stretched to the full range
    return out;
  };
  const r = layer(8, 1, 3), g = layer(16, 2, 3), b = layer(64, 3, 2), a = layer(8, 4, 4);
  const noise = new Uint8Array(W * W * 4), waves = new Uint8Array(W * W * 4);
  for (let k = 0; k < W * W; k++) { noise[k * 4] = r[k] * 255; noise[k * 4 + 1] = g[k] * 255; noise[k * 4 + 2] = b[k] * 255; noise[k * 4 + 3] = a[k] * 255; }
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const at = (X, Y) => a[((Y + W) % W) * W + ((X + W) % W)], dx = (at(x + 1, y) - at(x - 1, y)) * 6, dy = (at(x, y + 1) - at(x, y - 1)) * 6, k = (y * W + x) * 4;
    waves[k] = Math.max(0, Math.min(255, 128 - dx * 127)); waves[k + 1] = Math.max(0, Math.min(255, 128 - dy * 127)); waves[k + 2] = 255; waves[k + 3] = 255;
  }
  return { noise, waves };
}
function cross3(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function pyramidGeo() {
  const P = [], Nn = [], I = [];
  const base = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]];
  for (let k = 0; k < 4; k++) {
    const a = base[k], b = base[(k + 1) % 4];
    const p0 = [a[0], 0, a[1]], p1 = [b[0], 0, b[1]], p2 = [0, 1, 0];
    let n = cross3([p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]], [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]]);
    const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
    if (n[0] * mx + n[2] * mz < 0) n = n.map(v => -v);
    const l = Math.hypot(...n); n = n.map(v => v / l);
    const s = P.length / 3; P.push(...p0, ...p1, ...p2); Nn.push(...n, ...n, ...n);
    const c = cross3([p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]]);
    if (c[0] * n[0] + c[1] * n[1] + c[2] * n[2] > 0) I.push(s, s + 1, s + 2); else I.push(s, s + 2, s + 1);
  }
  return { P, N: Nn, I };
}
function prismGeo() {
  // ridge along local X at y = 1, eaves at z = ±0.5
  const P = [], Nn = [], I = [];
  const quad = (a, b, c, d, n) => { const k = P.length / 3; P.push(...a, ...b, ...c, ...d); for (let q = 0; q < 4; q++) Nn.push(...n); I.push(k, k + 1, k + 2, k, k + 2, k + 3); };
  const l = Math.hypot(1, 0.5);
  quad([-0.5, 0, 0.5], [0.5, 0, 0.5], [0.5, 1, 0], [-0.5, 1, 0], [0, 0.5 / l, 1 / l]);
  quad([0.5, 0, -0.5], [-0.5, 0, -0.5], [-0.5, 1, 0], [0.5, 1, 0], [0, 0.5 / l, -1 / l]);
  for (const sx of [-0.5, 0.5]) { const k = P.length / 3; P.push(sx, 0, -0.5, sx, 0, 0.5, sx, 1, 0); for (let q = 0; q < 3; q++) Nn.push(Math.sign(sx), 0, 0); I.push(k, k + 1, k + 2); }
  return { P, N: Nn, I };
}
function cylGeo(sides, topR) {
  const P = [], Nn = [], I = [];
  for (let k = 0; k < sides; k++) {
    const a0 = k / sides * Math.PI * 2, a1 = (k + 1) / sides * Math.PI * 2, am = (a0 + a1) / 2;
    const s = P.length / 3, n = [Math.cos(am), 0.2 * (1 - topR), Math.sin(am)];
    P.push(Math.cos(a0) * 0.5, 0, Math.sin(a0) * 0.5, Math.cos(a1) * 0.5, 0, Math.sin(a1) * 0.5,
      Math.cos(a1) * 0.5 * topR, 1, Math.sin(a1) * 0.5 * topR, Math.cos(a0) * 0.5 * topR, 1, Math.sin(a0) * 0.5 * topR);
    for (let q = 0; q < 4; q++) Nn.push(...n);
    I.push(s, s + 2, s + 1, s, s + 3, s + 2);
    if (topR > 0) { const t = P.length / 3; P.push(0, 1, 0, Math.cos(a1) * 0.5 * topR, 1, Math.sin(a1) * 0.5 * topR, Math.cos(a0) * 0.5 * topR, 1, Math.sin(a0) * 0.5 * topR); Nn.push(0, 1, 0, 0, 1, 0, 0, 1, 0); I.push(t, t + 1, t + 2); }
  }
  return { P, N: Nn, I };
}

// ---------------------------------------------------------------- shaders
// Value noise and the ground's colour, shared by the terrain, the shore past the map's edge and the water. The
// ground is coloured per pixel from its real height and slope, so beaches, rock and snow follow the land's shape
// rather than the tile grid; only things that belong to a tile (fields, overlays, regions) come from a texture.
// The noise is precomputed into a tiling texture (see noiseTexture) and read with a few lookups a pixel.
const GLSL_NOISE = `
uniform sampler2D uNoise;   // r: broad patches, g: medium, b: fine grain, a: wave height
float nBig(vec2 p){ return texture(uNoise, p/150.0).r; }
float nMid(vec2 p){ return texture(uNoise, p/34.0+0.37).g; }
float nFine(vec2 p){ return texture(uNoise, p/9.0+0.61).b; }`;
const GLSL_GROUND = GLSL_NOISE + `
uniform float uLevel;   // the open coast's water height now, between 0 (low water) and the high-water mark
uniform sampler2D uDepth;   // a: the tide factor
vec3 ground(vec3 w, vec3 n, float cover, float season){
  float h=w.y; vec2 p=w.xz;
  float big=nBig(p), mid=nMid(p), fine=nFine(p);
  vec3 sand=vec3(0.87,0.81,0.63), wet=vec3(0.69,0.63,0.47), silt=vec3(0.29,0.32,0.29);
  float am=1.0+texture(uDepth, clamp(p, vec2(0.0), vec2(${N}.0))/${N}.0).a*${AMP_SCALE.toFixed(1)}, lv=uLevel*am;   // the tide here
  if(h<0.0) return mix(mix(wet,sand,0.4), silt, smoothstep(0.0,8.0,-h))*(0.93+0.1*fine);
  vec3 grassA=vec3(0.47,0.64,0.32), grassB=vec3(0.35,0.54,0.26), meadow=vec3(0.6,0.66,0.37), upland=vec3(0.4,0.48,0.3);
  vec3 rock=vec3(0.53,0.5,0.45), forest=vec3(0.22,0.35,0.19), snow=vec3(0.93,0.95,0.97);
  vec3 g=mix(grassA, grassB, smoothstep(0.3,0.72,big));
  g=mix(g, meadow, smoothstep(0.55,0.85,mid)*0.55);
  g=mix(g, upland, smoothstep(2.0,7.0,h+(big-0.5)*2.5));
  if(season>2.5) g=mix(g, vec3(0.66,0.56,0.3), 0.32);
  g=mix(g, forest, cover*0.8);
  float beach=smoothstep(0.6,0.22,h+(mid-0.5)*0.45);
  vec3 c=mix(g, mix(wet,sand,smoothstep(0.02,0.2,h)), beach);
  float steep=smoothstep(0.84,0.66,n.y+(fine-0.5)*0.1);
  c=mix(c, rock*(0.88+0.24*mid), steep);
  if(season<0.5){
    float sn=smoothstep(2.8,3.5,h+(mid-0.5)*0.9)*(1.0-steep*0.55);
    c=mix(c*vec3(0.86,0.88,0.92)+vec3(0.07,0.07,0.08), snow, sn);
  }
  // between the tide marks the shore is wet sand and mud, darkest just above the water as the tide goes out
  float inter=smoothstep(${VIS_TIDE}*am+0.1, ${VIS_TIDE}*am-0.06, h+(fine-0.5)*0.05);
  float fresh=smoothstep(lv+0.25, lv, h);
  c=mix(c, mix(vec3(0.74,0.68,0.52), vec3(0.6,0.55,0.42), fresh)*(0.92+0.16*mid), inter*0.7);
  return c*(0.92+0.14*fine);
}
vec3 light(vec3 c, vec3 n, vec3 sun){
  float d=max(dot(n,sun),0.0); float amb=mix(0.4,0.64,n.y*0.5+0.5);
  return c*(amb*vec3(0.97,1.0,1.04)+0.64*d*vec3(1.03,1.0,0.94));
}`;
const VS_TERRAIN = `#version 300 es
in vec3 aPos; in vec3 aNor; in vec2 aUv;
uniform mat4 uVP;
out vec3 vNor; out vec2 vUv; out vec3 vW;
void main(){ vNor=aNor; vUv=aUv; vW=aPos; gl_Position=uVP*vec4(aPos,1.0); }`;
const FS_TERRAIN = `#version 300 es
precision highp float;
in vec3 vNor; in vec2 vUv; in vec3 vW;
uniform sampler2D uTex; uniform sampler2D uCover; uniform vec3 uSun; uniform vec3 uEye; uniform vec3 uFog; uniform float uFogD; uniform float uSeason;
out vec4 o;
${GLSL_GROUND}
void main(){
  vec3 n=normalize(vNor);
  vec3 c=ground(vW, n, texture(uCover, vW.xz/${N}.0).r, uSeason);
  vec4 ov=texture(uTex,vUv);          // fields, overlays and regions, premultiplied
  c=c*(1.0-ov.a)+ov.rgb;
  vec3 col=light(c,n,uSun);
  float dist=length(vW-uEye); float f=1.0-exp(-pow(dist*uFogD,2.0));
  o=vec4(mix(col,uFog,f),1.0);
}`;
const FS_APRON = `#version 300 es
precision highp float;
in vec3 vNor; in vec2 vUv; in vec3 vW;
uniform vec3 uSun; uniform vec3 uEye; uniform vec3 uFog; uniform float uFogD; uniform float uSeason;
out vec4 o;
${GLSL_GROUND}
void main(){
  vec3 n=normalize(vNor);
  vec3 col=light(ground(vW, n, 0.0, uSeason), n, uSun);
  float dist=length(vW-uEye); float f=1.0-exp(-pow(dist*uFogD,2.0));
  o=vec4(mix(col,uFog,f),1.0);
}`;
const VS_INST = `#version 300 es
in vec3 aPos; in vec3 aNor; in vec3 iOff; in vec3 iX; in vec3 iY; in vec3 iZ; in vec4 iCol;
uniform mat4 uVP;
out vec3 vNor; out vec4 vCol; out vec3 vW; out float vLy;
void main(){ mat3 M=mat3(iX,iY,iZ); vec3 w=iOff+M*aPos; vNor=normalize(M*aNor); vCol=iCol; vW=w; vLy=aPos.y; gl_Position=uVP*vec4(w,1.0); }`;
const FS_INST = `#version 300 es
precision highp float;
in vec3 vNor; in vec4 vCol; in vec3 vW; in float vLy;
uniform vec3 uSun; uniform vec3 uEye; uniform vec3 uFog; uniform float uFogD; uniform float uAlpha; uniform float uFlat;
out vec4 o;
void main(){
  vec3 n=normalize(vNor); vec3 c=vCol.rgb;
  if(vCol.a>0.01 && abs(n.y)<0.5 && vLy>0.06 && vLy<0.97){
    float s=fract(vW.y/0.26); float along=abs(n.x)>0.5? vW.z : vW.x;
    float m=fract(along*5.0);
    float win=step(0.34,s)*step(s,0.82)*step(0.18,m)*step(m,0.86);
    c=mix(c, vec3(0.16,0.22,0.3)+0.08*fract(sin(dot(floor(vec2(along*5.0,vW.y/0.26)),vec2(12.9,78.2)))*43758.5), win*vCol.a);
  }
  float d=max(dot(n,uSun),0.0); float amb=mix(0.45,0.66,n.y*0.5+0.5);
  vec3 col=mix(c*(amb+0.6*d), c, uFlat);
  float dist=length(vW-uEye); float f=1.0-exp(-pow(dist*uFogD,2.0));
  o=vec4(mix(col,uFog,f),uAlpha);
}`;
const VS_WATER = `#version 300 es
in vec3 aPos; uniform mat4 uVP; uniform float uLevel; uniform sampler2D uDepth; out vec3 vW; out float vLv;
void main(){
  vec2 q=clamp(aPos.xz, vec2(0.0), vec2(${N}.0));
  float a=1.0+textureLod(uDepth, q/${N}.0, 0.0).a*${AMP_SCALE.toFixed(1)};
  a=mix(a, 1.0, smoothstep(0.0, 8.0, length(aPos.xz-q)));   // the open sea past the map's edge has the open coast's tide
  vLv=uLevel*a; vec3 p=aPos+vec3(0.0,vLv,0.0); vW=p; gl_Position=uVP*vec4(p,1.0); }`;
const FS_WATER = `#version 300 es
precision highp float;
in vec3 vW; in float vLv; uniform vec3 uEye; uniform vec3 uSun; uniform float uT; uniform sampler2D uDepth; uniform sampler2D uH; uniform float uLevel; uniform vec3 uFog; uniform float uFogD; uniform float uClasses; uniform float uOwn[25]; uniform float uCuts[6]; uniform int uGW; uniform float uRegions;
out vec4 o;
${GLSL_NOISE}
uniform sampler2D uWaves;   // a tiling normal map of ripples, two layers drifting different ways
void main(){
  vec2 p=vW.xz;
  vec2 a1=texture(uWaves, p/15.0+vec2(uT*0.011,uT*0.005)).xy*2.0-1.0, a2=texture(uWaves, p/6.5-vec2(uT*0.009,-uT*0.014)+0.5).xy*2.0-1.0;
  float amp=0.55*mix(1.0, 0.3, smoothstep(25.0, 150.0, length(vW-uEye)));   // calmer far off, where ripples would only shimmer
  vec3 n=normalize(vec3((a1*0.65+a2*0.35)*amp, 1.0).xzy);
  vec3 v=normalize(uEye-vW); vec3 h=normalize(v+uSun);
  float spec=pow(max(dot(n,h),0.0),140.0);
  float fr=pow(1.0-max(dot(n,v),0.0),3.0);
  vec2 q=clamp(p,vec2(0.0),vec2(${N}.0)); float out_=length(p-q);
  vec4 dt=texture(uDepth, q/${N}.0);
  float dc=dt.r*12.0;               // the simulation's depth, for the depth overlay; g: winter ice, b: reef
  float d=max(0.0, vLv-texture(uH, (q*${S}.0+0.5)/${MW}.0).r);  // depth of water over the drawn ground at this tide
  if (out_>0.0) d=mix(d, 9.0, smoothstep(0.0, 56.0, out_));
  vec3 shallow=vec3(0.36,0.78,0.74), open=vec3(0.13,0.47,0.66), deep=vec3(0.04,0.17,0.36);
  vec3 base=d<2.0? mix(shallow,open,smoothstep(0.3,2.0,d)) : mix(open,deep,smoothstep(2.0,6.5,d));
  if (uClasses>0.5) { float d=dc; base = d<0.6? vec3(0.85,0.55,0.35) : d<2.0? vec3(0.45,0.85,0.78) : d<5.0? vec3(0.2,0.55,0.85) : vec3(0.08,0.2,0.5); }
  float foam=smoothstep(0.32,0.04,d)*smoothstep(0.4,0.72,texture(uNoise, p/14.0+vec2(uT*0.012,-uT*0.008)).a);
  vec3 col=mix(base, vec3(0.78,0.88,0.93), fr*0.5)+spec*0.45+foam*0.35;
  float a=mix(0.22,0.94,smoothstep(0.0,3.2,d));   // thin water at the shore lets the sand show through
  float reef=smoothstep(0.35,0.75,dt.b), ice=smoothstep(0.35,0.75,dt.g);
  if (reef>0.0) {   // coral at the surface, broken by surf
    float k=texture(uNoise, p/2.5+vec2(uT*0.004,0.0)).b;
    col=mix(col, mix(vec3(0.83,0.62,0.48), vec3(0.97,0.95,0.88), smoothstep(0.55,0.8,k)), reef*0.85); a=max(a, reef*0.9);
  }
  if (ice>0.0) {    // winter ice: white sheets with a blue tinge and a little shine
    float k=texture(uNoise, p/5.0).g, c=texture(uNoise, p/1.3).b;
    vec3 ic=mix(vec3(0.82,0.89,0.94), vec3(0.96,0.98,1.0), k)-smoothstep(0.78,0.84,c)*vec3(0.18,0.12,0.06);
    col=mix(col, ic+spec*0.2, ice); a=max(a, ice*0.97);
  }
  if (uRegions>0.5 && out_==0.0) {
    int cx=0, cy=0;   // the region this point is in: the grid's cut lines, 3 × 3 or 5 × 5
    for (int k=1; k<5; k++) { if (k>=uGW) break; if (p.x>=uCuts[k]) cx=k; if (p.y>=uCuts[k]) cy=k; }
    if (uOwn[cy*5+cx]<0.5) col=mix(col, vec3(0.16,0.2,0.25), 0.32);
  }
  float dist=length(vW-uEye); float f=1.0-exp(-pow(dist*uFogD,2.0));
  o=vec4(mix(col,uFog,f), mix(a,1.0,f));
}`;
const VS_LINE = `#version 300 es
in vec3 aPos; uniform mat4 uVP; void main(){ gl_Position=uVP*vec4(aPos,1.0); }`;
const FS_LINE = `#version 300 es
precision highp float; uniform vec4 uCol; out vec4 o; void main(){ o=uCol; }`;

const cH = (s, x, y) => s.hc[y * NC + x];
const maxC = (s, x, y) => Math.max(cH(s, x, y), cH(s, x + 1, y), cH(s, x, y + 1), cH(s, x + 1, y + 1));
const SHIP_LOOK = {
  riverferry: { L: 0.46, W: 0.18, hull: '#f1f3f5', deck: 1, cab: '#ffffff', fun: true },
  barge:      { L: 0.62, W: 0.22, hull: '#5c4a3a', deck: 0, cab: '#e9ecef', fun: false, hold: true },
  coastferry: { L: 0.78, W: 0.25, hull: '#1d3557', deck: 2, cab: '#ffffff', fun: true },
  coaster:    { L: 0.88, W: 0.26, hull: '#8f2d2a', deck: 1, cab: '#f8f9fa', fun: true, hold: true },
  tanker:     { L: 1.45, W: 0.36, hull: '#2b2d42', deck: 1, cab: '#f8f9fa', fun: true, tank: true },
  liner:      { L: 1.55, W: 0.32, hull: '#0b1f33', deck: 3, cab: '#ffffff', fun: true },
  container:  { L: 1.5, W: 0.36, hull: '#264653', deck: 1, cab: '#f8f9fa', fun: true, boxes: true },
  hydrofoil:  { L: 0.72, W: 0.2, hull: '#e9ecef', deck: 1, cab: '#d0ebff', fun: false },
  ctanker:    { L: 0.95, W: 0.27, hull: '#3d405b', deck: 1, cab: '#f8f9fa', fun: true, tank: true },
  pusher:     { L: 1.05, W: 0.3, hull: '#6b5b45', deck: 1, cab: '#ffe8cc', fun: false, hold: true },
  reefer:     { L: 0.9, W: 0.25, hull: '#e3fafc', deck: 1, cab: '#0b7285', fun: true, hold: true },
  nightferry: { L: 1.1, W: 0.3, hull: '#3b2f63', deck: 3, cab: '#ffffff', fun: true },
  bulk:       { L: 1.75, W: 0.42, hull: '#7f4f24', deck: 1, cab: '#f8f9fa', fun: true, hold: true },
  ultra:      { L: 2.15, W: 0.48, hull: '#0b3954', deck: 1, cab: '#f8f9fa', fun: true, boxes: true },
  icebarge:   { L: 0.6, W: 0.23, hull: '#a61e1e', deck: 0, cab: '#e9ecef', fun: false, hold: true },
  hovercraft: { L: 0.52, W: 0.3, hull: '#343a40', deck: 1, cab: '#f1f3f5', fun: false },
};

const GUARD_LOOK = { tender: { L: 0.5, W: 0.18 }, cutter: { L: 0.8, W: 0.22 }, patrol: { L: 1.2, W: 0.3 }, icebreaker: { L: 0.85, W: 0.3, hull: '#c92a2a' } };

// ---------------------------------------------------------------- renderer
class Renderer {
  constructor(canvas) {
    this.cv = canvas;
    // the drawing buffer is kept only under test automation, for screenshots; on a phone or tablet keeping it costs a
    // full copy of the screen every frame
    const keep = typeof navigator !== 'undefined' && (navigator.webdriver || /[?&]shots\b/.test(location.search));
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, preserveDrawingBuffer: !!keep });
    if (!gl) throw new Error('WebGL2 is not available in this browser.');
    // the browser can take the graphics context away (a phone asleep, a switch to another app, a GPU reset): drawing
    // stops until it is given back, then onRestored (set by the interface) saves and reloads
    this.lost = false; this.onRestored = null;
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => { if (this.onRestored) this.onRestored(); });
    this.gl = gl;
    this.cam = { x: 40, z: 50, yaw: -0.6, pitch: 0.9, dist: 60, ty: 0 };
    this.sun = (() => { const v = [0.4, 0.78, 0.45], l = Math.hypot(...v); return v.map(x => x / l); })();
    this.fog = hex('#c9dde6');
    this.overlay = null; this.gridOn = false; this.depthClasses = false;
    this.preview = []; this.rings = []; this.sel = null; this.selRoute = null;
    this.time = 0; this.showLines = false; this.lineSig = ''; this.linePaths = []; this.draftLine = null; this.wakes = new Map();
    this.progs = { terrain: this.prog(VS_TERRAIN, FS_TERRAIN), inst: this.prog(VS_INST, FS_INST), water: this.prog(VS_WATER, FS_WATER), apron: this.prog(VS_TERRAIN, FS_APRON), line: this.prog(VS_LINE, FS_LINE) };
    this.geos = { box: this.geo(boxGeo()), pyr: this.geo(pyramidGeo()), cyl: this.geo(cylGeo(10, 1)), cone: this.geo(cylGeo(7, 0)), prism: this.geo(prismGeo()), blob: this.geo(blobGeo()), stem: this.geo(cylGeo(5, 1)) };
    this.batches = {};
    const geoOf = { roof: 'pyr', cyl: 'cyl', tree: 'cone', crown: 'blob', trunk: 'stem', gable: 'prism', shipCyl: 'cyl', bow: 'prism' };
    this.extraLines = null;
    for (const k of ['bld', 'roof', 'cyl', 'tree', 'crown', 'trunk', 'gable', 'ship', 'shipCyl', 'bow', 'wake', 'prev', 'skirt', 'flare', 'foam'])
      this.batches[k] = this.batch(geoOf[k] || 'box', 8);
    this.tex2d = document.createElement('canvas'); this.tex2d.width = this.tex2d.height = N * PX;
    this.ctx = this.tex2d.getContext('2d', { willReadFrequently: true });
    this.tex = gl.createTexture();
    this.depthTex = gl.createTexture(); this.depthData = new Uint8Array(N * N * 4);   // r: depth, g: ice, b: reef
    gl.bindTexture(gl.TEXTURE_2D, this.depthTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.depthData);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const tex1 = (w, h, ifmt, fmt, type, data) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, fmt, type, data);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t; };
    const nz = noiseTexture(256), mk = (data, w) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, w, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT); gl.generateMipmap(gl.TEXTURE_2D); return t; };
    this.noiseTex = mk(nz.noise, 256); this.waveTex = mk(nz.waves, 256);
    this.hs = new Float32Array(MW * MW);
    this.hTex = tex1(MW, MW, gl.R16F, gl.RED, gl.FLOAT, this.hs);
    this.coverData = new Uint8Array(N * N); this.coverTex = tex1(N, N, gl.R8, gl.RED, gl.UNSIGNED_BYTE, this.coverData);
    this.ext = gl.getExtension('EXT_texture_filter_anisotropic');
    this.lineBuf = gl.createBuffer(); this.lineVao = gl.createVertexArray();
    gl.bindVertexArray(this.lineVao); gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuf);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null);
    // the sea runs past the map edge to the horizon
    // a grid every two tiles over the map, so the water can stand higher up an inlet, and one band out to the horizon
    const E = 220, xs = [-E]; for (let k = 0; k <= N; k += 2) xs.push(k); xs.push(N + E);
    const G = xs.length, wv = new Float32Array(G * G * 3), wix = new Uint16Array((G - 1) * (G - 1) * 6);
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) { const k = (j * G + i) * 3; wv[k] = xs[i]; wv[k + 1] = WL; wv[k + 2] = xs[j]; }
    let wq = 0; for (let j = 0; j < G - 1; j++) for (let i = 0; i < G - 1; i++) { const a = j * G + i, b = a + 1, c = a + G, d = c + 1; wix[wq++] = a; wix[wq++] = c; wix[wq++] = b; wix[wq++] = b; wix[wq++] = c; wix[wq++] = d; }
    this.waterCount = wq;
    this.waterVao = gl.createVertexArray(); gl.bindVertexArray(this.waterVao);
    const wb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, wb); gl.bufferData(gl.ARRAY_BUFFER, wv, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    const wi = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, wi); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, wix, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
  }
  prog(vs, fs) {
    const gl = this.gl, p = gl.createProgram();
    for (const [t, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const sh = gl.createShader(t); gl.shaderSource(sh, src); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
      gl.attachShader(p, sh);
    }
    ['aPos', 'aNor', 'aUv', 'iOff', 'iX', 'iY', 'iZ', 'iCol'].forEach((n, k) => gl.bindAttribLocation(p, k, n));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    p.u = {}; const nu = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let k = 0; k < nu; k++) { const info = gl.getActiveUniform(p, k); p.u[info.name] = gl.getUniformLocation(p, info.name); }
    return p;
  }
  geo(g) {
    const gl = this.gl;
    const pb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, pb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(g.P), gl.STATIC_DRAW);
    const nb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, nb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(g.N), gl.STATIC_DRAW);
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(g.I), gl.STATIC_DRAW);
    return { pb, nb, ib, count: g.I.length };
  }
  batch(geoName, cap) {
    const gl = this.gl, g = this.geos[geoName];
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, g.pb); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, g.nb); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.ib);
    const ibuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, ibuf);
    for (const [loc, size, off] of [[3, 3, 0], [4, 3, 12], [5, 3, 24], [6, 3, 36], [7, 4, 48]]) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 64, off); gl.vertexAttribDivisor(loc, 1); }
    gl.bindVertexArray(null);
    return { vao, ibuf, g, data: new Float32Array(cap * 16), n: 0, cap, gpuCap: 0 };
  }
  push(b, x, y, z, sx, sy, sz, yaw, col, win) {
    if (b.n >= b.cap) { const nd = new Float32Array(b.cap * 2 * 16); nd.set(b.data); b.data = nd; b.cap *= 2; }
    const c = Math.cos(yaw || 0), s = Math.sin(yaw || 0), d = b.data, o = b.n * 16;
    d[o] = x; d[o + 1] = y; d[o + 2] = z;
    d[o + 3] = c * sx; d[o + 4] = 0; d[o + 5] = -s * sx;
    d[o + 6] = 0; d[o + 7] = sy; d[o + 8] = 0;
    d[o + 9] = s * sz; d[o + 10] = 0; d[o + 11] = c * sz;
    d[o + 12] = col[0]; d[o + 13] = col[1]; d[o + 14] = col[2]; d[o + 15] = win || 0;
    b.n++;
  }
  upload(b) {
    const gl = this.gl; gl.bindBuffer(gl.ARRAY_BUFFER, b.ibuf);
    if (b.gpuCap < b.cap) { gl.bufferData(gl.ARRAY_BUFFER, b.data.byteLength, gl.DYNAMIC_DRAW); b.gpuCap = b.cap; }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, b.data, 0, b.n * 16);
  }

  // ---------------- terrain
  buildTerrain(s) {
    const gl = this.gl, Q = MW - 1;
    this.tPos = new Float32Array(MW * MW * 3); this.tNor = new Float32Array(MW * MW * 3); const uv = new Float32Array(MW * MW * 2);
    for (let j = 0; j < MW; j++) for (let i = 0; i < MW; i++) { const k = j * MW + i; uv[k * 2] = i / S / N; uv[k * 2 + 1] = j / S / N; }
    // diagonals alternate in a checkerboard, so slopes have no grain running one way
    const ix = new Uint32Array(Q * Q * 6); let q = 0;
    for (let j = 0; j < Q; j++) for (let i = 0; i < Q; i++) {
      const a = j * MW + i, b = a + 1, c = a + MW, d = c + 1;
      if ((i + j) & 1) { ix[q++] = a; ix[q++] = c; ix[q++] = d; ix[q++] = a; ix[q++] = d; ix[q++] = b; }
      else { ix[q++] = a; ix[q++] = c; ix[q++] = b; ix[q++] = b; ix[q++] = c; ix[q++] = d; }
    }
    this.tCount = q;
    this.tVao = gl.createVertexArray(); gl.bindVertexArray(this.tVao);
    this.tPb = gl.createBuffer(); this.tNb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.tPb); gl.bufferData(gl.ARRAY_BUFFER, this.tPos.byteLength, gl.DYNAMIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.tNb); gl.bufferData(gl.ARRAY_BUFFER, this.tNor.byteLength, gl.DYNAMIC_DRAW); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
    const ub = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, ub); gl.bufferData(gl.ARRAY_BUFFER, uv, gl.STATIC_DRAW); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, 0);
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    this.updateTerrainMesh(s); this.buildSkirt(s); this.buildApron(s);
  }
  // Land and sea floor past the edge of the world, so from far out the coast runs on and slopes into the sea
  // instead of stopping at a cliff. It continues the edge heights, then falls away over about 56 tiles with
  // some noise for an uneven shore. Nothing out there can be built on or sailed to.
  buildApron(s) {
    const gl = this.gl, E = 64, W = N + 2 * E, VW = W + 1;
    const vn = (x, y) => { const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
      const a = h01(ix + 999, iy), b = h01(ix + 1000, iy), c = h01(ix + 999, iy + 1), d = h01(ix + 1000, iy + 1); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; };
    const fbm = (x, y) => vn(x, y) * 0.55 + vn(x * 2.1, y * 2.1) * 0.3 + vn(x * 4.3, y * 4.3) * 0.15;
    const H = new Float32Array(VW * VW);
    for (let j = 0; j < VW; j++) for (let i = 0; i < VW; i++) {
      const x = i - E, z = j - E, cx = Math.max(0, Math.min(N, x)), cz = Math.max(0, Math.min(N, z)), out = Math.hypot(x - cx, z - cz);
      const e = cH(s, cx, cz), t = Math.min(1, out / 56), fall = t * t * (3 - 2 * t);
      H[j * VW + i] = out === 0 ? e : e * (1 - fall) - 7 * fall + (fbm(x / 15, z / 15) - 0.5) * 7 * Math.min(1, out / 10) * (1 - fall * 0.6);
    }
    const P = [], Nn = [], ix = [], vid = new Int32Array(VW * VW).fill(-1);
    const vert = (i, j) => {
      const k = j * VW + i; if (vid[k] >= 0) return vid[k];
      const hl = H[j * VW + Math.max(0, i - 1)], hr = H[j * VW + Math.min(W, i + 1)], hd = H[Math.max(0, j - 1) * VW + i], hu = H[Math.min(W, j + 1) * VW + i];
      const nx = hl - hr, ny = 2, nz = hd - hu, l = Math.hypot(nx, ny, nz);
      P.push(i - E, H[k], j - E); Nn.push(nx / l, ny / l, nz / l); return (vid[k] = P.length / 3 - 1);
    };
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
      const x = i - E, z = j - E; if (x >= 0 && z >= 0 && x < N && z < N) continue;
      const a = vert(i, j), b = vert(i + 1, j), c = vert(i, j + 1), d = vert(i + 1, j + 1);
      ix.push(a, c, b, b, c, d);
    }
    if (!this.aVao) { this.aVao = gl.createVertexArray(); this.aPb = gl.createBuffer(); this.aNb = gl.createBuffer(); this.aUb = gl.createBuffer(); this.aIb = gl.createBuffer(); }
    gl.bindVertexArray(this.aVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.aPb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(P), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.aNb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(Nn), gl.STATIC_DRAW); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.aUb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(P.length / 3 * 2), gl.STATIC_DRAW); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.aIb); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(ix), gl.STATIC_DRAW);
    gl.bindVertexArray(null); this.aN = ix.length;
  }
  // The simulation keeps one height per tile corner. Between corners the drawn ground follows a Catmull-Rom curve
  // through the neighbouring corners, clamped to the range of the tile's own four, so hills are rounded and
  // shores curve without the drawn land ever rising above or dipping below what the tile allows.
  // Only the points in [i0, i1] × [j0, j1] when given (the whole grid otherwise). The arithmetic is the same either
  // way, so a part worked out again matches the whole grid worked out at once, bit for bit.
  smoothHeights(s, i0 = 0, j0 = 0, i1 = MW - 1, j1 = MW - 1) {
    const h = s.hc, out = this.hs, C = (x, y) => h[Math.max(0, Math.min(N, y)) * NC + Math.max(0, Math.min(N, x))];
    const cr = (a, b, c, d, t) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      if (i % S === 0 && j % S === 0) { out[j * MW + i] = h[(j / S) * NC + i / S]; continue; }
      const u = i / S, v = j / S, cx = Math.min(N - 1, Math.floor(u)), cy = Math.min(N - 1, Math.floor(v)), fx = u - cx, fy = v - cy;
      const r0 = cr(C(cx - 1, cy - 1), C(cx, cy - 1), C(cx + 1, cy - 1), C(cx + 2, cy - 1), fx), r1 = cr(C(cx - 1, cy), C(cx, cy), C(cx + 1, cy), C(cx + 2, cy), fx);
      const r2 = cr(C(cx - 1, cy + 1), C(cx, cy + 1), C(cx + 1, cy + 1), C(cx + 2, cy + 1), fx), r3 = cr(C(cx - 1, cy + 2), C(cx, cy + 2), C(cx + 1, cy + 2), C(cx + 2, cy + 2), fx);
      const a = C(cx, cy), b = C(cx + 1, cy), c = C(cx, cy + 1), d = C(cx + 1, cy + 1);
      out[j * MW + i] = Math.max(Math.min(a, b, c, d), Math.min(Math.max(a, b, c, d), cr(r0, r1, r2, r3, fy)));
    }
  }
  // height of the drawn ground at a point, for setting things on it
  hAt(x, z) {
    const gx = Math.max(0, Math.min(MW - 1.001, x * S)), gz = Math.max(0, Math.min(MW - 1.001, z * S)), i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j, h = this.hs;
    const a = h[j * MW + i], b = h[j * MW + i + 1], c = h[(j + 1) * MW + i], d = h[(j + 1) * MW + i + 1];
    return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
  }
  // The ground around the changed corners (all of it when none are given): a point's height depends on the corners up
  // to two tiles away, and its normal on the points beside it, so the area worked out again reaches that far, and
  // only its rows are sent to the graphics card.
  // Changed corners far apart (silt in channels dug at both ends of the map) are taken a group at a time, each
  // group being the corners in one 16 × 16 block, so the ground between them is left alone. Each group's points
  // reach one point past its heights, so where two groups meet the later one finishes the normals between them.
  updateTerrainMesh(s, corners) {
    if (!corners || !corners.size) { this.terrainRegion(s, 0, 0, MW - 1, MW - 1); return; }
    const groups = new Map();
    for (const c of corners) {
      const x = c % NC, y = (c / NC) | 0, k = (y >> 4) * 64 + (x >> 4), g = groups.get(k);
      if (!g) groups.set(k, [x, y, x, y]); else { if (x < g[0]) g[0] = x; if (y < g[1]) g[1] = y; if (x > g[2]) g[2] = x; if (y > g[3]) g[3] = y; }
    }
    for (const [cx0, cy0, cx1, cy1] of groups.values())
      this.terrainRegion(s, Math.max(0, (cx0 - 3) * S), Math.max(0, (cy0 - 3) * S), Math.min(MW - 1, (cx1 + 3) * S), Math.min(MW - 1, (cy1 + 3) * S));
  }
  terrainRegion(s, i0, j0, i1, j1) {
    const gl = this.gl, P = this.tPos, Nn = this.tNor, h = this.hs;
    this.smoothHeights(s, i0, j0, i1, j1);
    const a0 = Math.max(0, i0 - 1), b0 = Math.max(0, j0 - 1), a1 = Math.min(MW - 1, i1 + 1), b1 = Math.min(MW - 1, j1 + 1);
    for (let j = b0; j <= b1; j++) for (let i = a0; i <= a1; i++) {
      const k = j * MW + i; P[k * 3] = i / S; P[k * 3 + 1] = h[k]; P[k * 3 + 2] = j / S;
      const hl = h[j * MW + Math.max(0, i - 1)], hr = h[j * MW + Math.min(MW - 1, i + 1)], hd = h[Math.max(0, j - 1) * MW + i], hu = h[Math.min(MW - 1, j + 1) * MW + i];
      const nx = (hl - hr) * S, ny = 2, nz = (hd - hu) * S, l = Math.hypot(nx, ny, nz);
      Nn[k * 3] = nx / l; Nn[k * 3 + 1] = ny / l; Nn[k * 3 + 2] = nz / l;
    }
    const r0 = b0 * MW * 3, r1 = (b1 + 1) * MW * 3;   // whole rows, so each upload is one block
    gl.bindBuffer(gl.ARRAY_BUFFER, this.tPb); gl.bufferSubData(gl.ARRAY_BUFFER, r0 * 4, P.subarray(r0, r1));
    gl.bindBuffer(gl.ARRAY_BUFFER, this.tNb); gl.bufferSubData(gl.ARRAY_BUFFER, r0 * 4, Nn.subarray(r0, r1));
    gl.bindTexture(gl.TEXTURE_2D, this.hTex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, b0, MW, b1 - b0 + 1, gl.RED, gl.FLOAT, h.subarray(b0 * MW, (b1 + 1) * MW));
  }
  uploadCover(s) {
    for (let i = 0; i < N * N; i++) this.coverData[i] = s.trees[i] ? 150 + s.trees[i] * 35 : 0;
    const gl = this.gl; gl.bindTexture(gl.TEXTURE_2D, this.coverTex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, N, N, gl.RED, gl.UNSIGNED_BYTE, this.coverData);
  }
  buildSkirt(s) {
    const b = this.batches.skirt; b.n = 0;
    const col = hex('#5b5246'), bottom = -16;
    for (let k = 0; k < N; k++) {
      const edges = [[k + 0.5, 0, 0, Math.min(cH(s, k, 0), cH(s, k + 1, 0))], [k + 0.5, N, 0, Math.min(cH(s, k, N), cH(s, k + 1, N))],
        [0, k + 0.5, Math.PI / 2, Math.min(cH(s, 0, k), cH(s, 0, k + 1))], [N, k + 0.5, Math.PI / 2, Math.min(cH(s, N, k), cH(s, N, k + 1))]];
      for (const [x, z, yaw, top] of edges) if (top > -0.3) this.push(b, x, bottom, z, 1.02, Math.max(0.1, top - bottom), 0.06, yaw, col, 0);
    }
    this.upload(b);
  }
  paintTile(s, i) {
    const c = this.ctx, x = i % N, y = (i / N) | 0, X = x * PX, Y = y * PX;
    c.clearRect(X, Y, PX, PX);   // the ground itself is coloured in the shader
    if (s.depth[i] > 0.2 && s.rapid && s.rapid[i] === 1) { c.fillStyle = 'rgba(226,232,230,0.85)'; c.fillRect(X, Y, PX, PX); }   // rapids: white water over rock
    else if (s.depth[i] > 0.2 && s.dredged[i]) { c.fillStyle = 'rgba(235,225,190,0.18)'; c.fillRect(X, Y, PX, PX); }        // fresh-dredged sand
    const o = this.fieldsAt && this.fieldsAt.get(i);
    if (o) { c.fillStyle = o; c.globalAlpha = 0.7; for (let k = 0; k < 4; k++) c.fillRect(X, Y + k * 4 + 1, PX, 2); c.globalAlpha = 1; }
    if (this.overlayPaint) { const v = this.overlayPaint.get(i); if (v) { c.fillStyle = v; c.fillRect(X, Y, PX, PX); } }
    if (s.regions) {
      const mine = Sim.owns(s, x, y);
      if (!mine) { c.fillStyle = 'rgba(52,58,66,0.42)'; c.fillRect(X, Y, PX, PX); }
      else {   // an amber line along the edge of the land you own
        c.fillStyle = 'rgba(244,162,38,0.95)'; const w = Math.max(2, PX >> 3);
        if (x > 0 && !Sim.owns(s, x - 1, y)) c.fillRect(X, Y, w, PX);
        if (x < N - 1 && !Sim.owns(s, x + 1, y)) c.fillRect(X + PX - w, Y, w, PX);
        if (y > 0 && !Sim.owns(s, x, y - 1)) c.fillRect(X, Y, PX, w);
        if (y < N - 1 && !Sim.owns(s, x, y + 1)) c.fillRect(X, Y + PX - w, PX, w);
      }
    }
    if (this.gridOn && s.depth[i] > 0.2) { c.strokeStyle = 'rgba(255,255,255,0.12)'; c.lineWidth = 1; c.strokeRect(X + 0.5, Y + 0.5, PX - 1, PX - 1); }
  }
  repaintAll(s) { for (let i = 0; i < N * N; i++) this.paintTile(s, i); this.uploadTex(true); }
  uploadTex(full, rect) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);   // the shader blends it premultiplied, so edges stay clean
    if (full || !this.texInit) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.tex2d);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (this.ext) gl.texParameterf(gl.TEXTURE_2D, this.ext.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(this.ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
      this.texInit = true;
    } else {
      const [x0, y0, x1, y1] = rect, w = (x1 - x0 + 1) * PX, h = (y1 - y0 + 1) * PX;
      gl.texSubImage2D(gl.TEXTURE_2D, 0, x0 * PX, y0 * PX, gl.RGBA, gl.UNSIGNED_BYTE, this.ctx.getImageData(x0 * PX, y0 * PX, w, h));
    }
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
  }
  uploadDepth(s) {
    const D = this.depthData, ice = s.ice, reef = s.reef, A = s.tideAmp, amp = this.amp || (this.amp = new Float32Array(N * N));
    for (let i = 0; i < N * N; i++) {
      D[i * 4] = Math.max(0, Math.min(255, (s.depth[i] / 12) * 255));
      D[i * 4 + 1] = ice && ice[i] && s.depth[i] > 0.2 ? 255 : 0; D[i * 4 + 2] = reef && reef[i] && s.depth[i] > 0.2 ? 255 : 0;
      let a = A ? A[i] : 0;
      if (A && s.depth[i] <= 0.2) { const x = i % N, y = (i / N) | 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < N && Y < N) a = Math.max(a, A[Y * N + X]); } }
      D[i * 4 + 3] = Math.min(255, Math.round(a / 100 / AMP_SCALE * 255)); amp[i] = 1 + a / 100;
    }
    const gl = this.gl; gl.bindTexture(gl.TEXTURE_2D, this.depthTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, N, N, gl.RGBA, gl.UNSIGNED_BYTE, D);
  }
  // overlays are painted into the ground texture: a map from tile to colour
  // The same overlay again with new colours (the monthly refresh) repaints only the tiles whose colour changed; a new
  // overlay repaints the whole ground.
  setOverlay(s, name, paint) {
    const old = this.overlayPaint, same = name === this.overlay && old && paint;
    this.overlay = name; this.overlayPaint = paint; this.depthClasses = name === 'depth';
    if (!same) { this.repaintAll(s); return; }
    let x0 = N, y0 = N, x1 = -1, y1 = -1;
    const mark = i => { this.paintTile(s, i); const x = i % N, y = (i / N) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; };
    for (const [i, v] of paint) if (old.get(i) !== v) mark(i);
    for (const i of old.keys()) if (!paint.has(i)) mark(i);
    if (x1 >= 0) this.uploadTex(false, [x0, y0, x1, y1]);
  }

  // ---------------- sync
  sync(s, force) {
    const d = s.dirty;
    const sn = Sim.season(s);
    if (this.season !== sn) { const first = this.season == null; this.season = sn; if (!first && !force && !d.all) this.rebuildObjects(s); }
    const storm = s.storm > 0;
    this.fog = storm ? hex('#9aa8b0') : hex('#c9dde6'); this.fogMul = storm ? 1.8 : 1;
    if (force || d.all) {
      this.fieldsAt = this.computeFields(s);
      this.buildTerrain(s); this.repaintAll(s); this.uploadDepth(s); this.uploadCover(s); this.rebuildObjects(s);
      d.all = false; d.tiles.clear(); d.corners.clear(); d.objects = false; d.ice = false; return;
    }
    if (d.corners.size) { this.updateTerrainMesh(s, d.corners); this.uploadDepth(s); d.corners.clear(); d.objects = true; d.ice = false; }
    if (d.ice) { this.uploadDepth(s); d.ice = false; }   // ice and reef live in the small depth texture, not the ground texture
    if (d.tiles.size) {
      let x0 = N, y0 = N, x1 = -1, y1 = -1;
      for (const i of d.tiles) { this.paintTile(s, i); const x = i % N, y = (i / N) | 0; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      d.tiles.clear();
      this.uploadTex(false, [x0, y0, x1, y1]);
    }
    if (d.objects) { this.fieldsAt = this.computeFields(s); this.uploadCover(s); this.rebuildObjects(s); d.objects = false; }
  }
  computeFields(s) {
    const m = new Map();
    for (const o of s.inds) if (o.type === 'farm') for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const x = o.x + dx, y = o.y + dy; if (!Sim.inMap(x, y)) continue; const i = y * N + x;
      if (s.depth[i] < -0.3 && !s.occ[i]) m.set(i, (dx + dy) & 1 ? 'rgba(214,190,90,0.55)' : 'rgba(140,170,60,0.5)');
    }
    return m;
  }

  // ---------------- static objects: towns, industries, terminals, trees
  rebuildObjects(s) {
    const B = this.batches;
    for (const k of ['bld', 'roof', 'cyl', 'tree', 'crown', 'trunk', 'gable', 'flare']) B[k].n = 0;
    const taken = new Set(s.terms.map(t => t.y * N + t.x));
    for (const o of s.inds) taken.add(o.y * N + o.x);
    // trees: conifers on high ground and in about half of the lowland woods, broadleaf trees in the rest
    const H = (x, z) => this.hAt(x, z), sn = this.season;
    const pine = ['#2f5b37', '#36633c', '#2a5232', '#3d6a40'].map(hex), snowy = hex('#e6ebef');
    const leaf = (sn === 3 ? ['#c8611d', '#d9952b', '#a63d1c', '#b9832a', '#7f8f3a'] : sn === 1 ? ['#6f9a45', '#7fa84c', '#5e8c3e', '#8db35a'] : ['#4f7f3c', '#5a8a42', '#46733a', '#62904a']).map(hex);
    const bark = hex('#5a4431'), bare = hex('#8b7d6c');
    for (let i = 0; i < N * N; i++) {
      const n = s.trees[i]; if (!n || taken.has(i)) continue;
      const x = i % N, y = (i / N) | 0, hgt = -s.depth[i], conif = hgt > 2.6 || h01(i, 99) < 0.45;
      for (let k = 0; k <= n; k++) {
        const fx = x + 0.12 + h01(i, k * 3) * 0.76, fz = y + 0.12 + h01(i, k * 3 + 1) * 0.76, sz = 0.55 + h01(i, k * 3 + 2) * 0.55;
        const g = H(fx, fz); if (g < this.hiAt(fx, fz) + 0.05) continue;
        const yaw = h01(k, i) * 6.28, tint = 0.9 + h01(i + 7, k) * 0.2;
        if (conif) {
          const c = pine[(i + k) % pine.length].map(v => v * tint), top = sn === 0 && g > 2.4 ? snowy : c;
          this.push(B.tree, fx, g - 0.02, fz, 0.42 * sz, 0.62 * sz, 0.42 * sz, yaw, c, 0);
          this.push(B.tree, fx, g + 0.42 * sz, fz, 0.3 * sz, 0.6 * sz, 0.3 * sz, yaw + 1, top, 0);
        } else {
          const c = (sn === 0 ? bare : leaf[(i * 3 + k) % leaf.length]).map(v => v * tint), w = (sn === 0 ? 0.36 : 0.5) * sz;
          this.push(B.trunk, fx, g - 0.05, fz, 0.08 * sz, 0.38 * sz, 0.08 * sz, 0, bark, 0);
          this.push(B.crown, fx, g + 0.26 * sz, fz, w, w * 0.92, w * 0.96, yaw, c, 0);
        }
      }
    }
    // towns: whitewashed houses spiralling out from the harbour square, a spire at the centre
    const walls = ['#f4f1ea', '#e9e3d5', '#dfe7ea', '#f2e3d3', '#e4e9df'].map(hex), roofs = ['#b5452e', '#7a4a36', '#3d5a80', '#5c677d', '#9c3d2e'].map(hex);
    for (const t of s.towns) {
      const n = Math.max(4, Math.min(160, Math.round(t.pop / 70))), R = Sim.townRadius(t) + 1;
      let placed = 0;
      for (let k = 0; k < n * 4 && placed < n; k++) {
        const a = k * 2.399, rr = Math.sqrt(k / (n * 4)) * R * 1.15;
        const fx = t.x + 0.5 + Math.cos(a) * rr, fz = t.y + 0.5 + Math.sin(a) * rr;
        const tx = Math.floor(fx), tz = Math.floor(fz); if (!Sim.inMap(tx, tz)) continue;
        const ti = tz * N + tx; if (s.depth[ti] > -0.25 || taken.has(ti) || this.hAt(fx, fz) < this.hiAt(fx, fz) + 0.08) continue;   // never a house below high water
        const centre = rr < R * 0.35 && t.pop > 2500;
        const w = 0.22 + h01(t.id, k) * 0.12, hh = centre ? 0.5 + h01(k, t.id) * 0.9 : 0.18 + h01(k, t.id) * 0.14;
        const y0 = this.hAt(fx, fz) - 0.1, yaw = Math.floor(h01(k, 7) * 4) * Math.PI / 2;
        this.push(B.bld, fx, y0, fz, w, hh + 0.1, w * 0.85, yaw, walls[k % walls.length], centre ? 0.7 : 0);
        if (!centre) this.push(B.gable, fx, y0 + hh + 0.1, fz, w * 1.1, 0.14, w * 0.95, yaw, roofs[(k * 7) % roofs.length], 0);
        placed++;
      }
      const y0 = this.plinth(t.x + 0.5, t.y + 0.5, 0.3);
      this.push(B.bld, t.x + 0.5, y0 - 0.1, t.y + 0.5, 0.2, 0.75, 0.2, 0, hex('#e9e4d8'), 0);
      this.push(B.roof, t.x + 0.5, y0 + 0.65, t.y + 0.5, 0.22, 0.45, 0.22, 0, hex('#4a5a6a'), 0);
    }
    for (const o of s.inds) this.industry(s, o);
    for (const t of s.terms) if (!t.builtin) this.terminal(s, t);
    if (s.stack) for (let i = 0; i < N * N; i++) if (s.stack[i]) this.stack(i);
    for (const d of s.defences || []) this.defence(s, d);
    // rapids: flecks of foam; locks: stone walls along the banks and a gate at each end
    B.foam.n = 0;
    if (s.rapid) for (let i = 0; i < N * N; i++) {
      const r = s.rapid[i]; if (!r) continue;
      const x = i % N, y = (i / N) | 0;
      if (r === 1) for (let k = 0; k < 5; k++) this.push(B.foam, x + 0.15 + h01(i, k) * 0.7, WL + 0.02, y + 0.15 + h01(k, i) * 0.7, 0.18 + h01(i, k + 9) * 0.2, 0.02, 0.1 + h01(k + 9, i) * 0.12, h01(i, k + 3) * 3, [1, 1, 1], 0);
      else {
        const ew = Sim.inMap(x - 1, y) && s.depth[i - 1] >= 0.6, yaw = ew ? Math.PI / 2 : 0, cx = x + 0.5, cz = y + 0.5;
        for (const sg of [-1, 1]) this.push(B.bld, cx + (ew ? 0 : sg * 0.42), -0.6, cz + (ew ? sg * 0.42 : 0), 0.14, 0.95, 1.0, yaw, hex('#8d8f8a'), 0);
        for (const sg of [-1, 1]) this.push(B.bld, cx + (ew ? sg * 0.45 : 0), WL - 0.3, cz + (ew ? 0 : sg * 0.45), 0.8, 0.55, 0.06, yaw, hex('#5b3d26'), 0);
        this.push(B.bld, cx + (ew ? 0 : 0.6), Math.max(0, this.hAt(cx + (ew ? 0 : 0.6), cz + (ew ? 0.6 : 0))) - 0.05, cz + (ew ? 0.6 : 0), 0.22, 0.3, 0.22, 0, hex('#e9e4d8'), 0);
      }
    }
    for (const k of ['bld', 'roof', 'cyl', 'tree', 'crown', 'trunk', 'gable', 'flare', 'foam']) this.upload(B[k]);
  }
  // the drawn spring high-water mark at (x, z): higher up an inlet that magnifies the tide
  hiAt(x, z) { const X = Math.max(0, Math.min(N - 1, Math.floor(x))), Z = Math.max(0, Math.min(N - 1, Math.floor(z))); return VIS_TIDE * (this.amp ? this.amp[Z * N + X] : 1); }
  // sea stacks: columns of rock standing out of the sea, with a little grass on top
  stack(i) {
    const B = this.batches, x = i % N + 0.5, z = ((i / N) | 0) + 0.5, yaw = h01(i, 5) * 6.28, k = 0.85 + h01(i, 6) * 0.35;
    const rock = ['#8a8278', '#958d82', '#7e776e'].map(hex);
    this.push(B.bld, x, -2.2, z, 0.6 * k, 2.2 + 0.9 * k, 0.55 * k, yaw, rock[0], 0);
    this.push(B.bld, x + 0.05, 0.85 * k, z - 0.04, 0.46 * k, 0.55 * k, 0.42 * k, yaw + 0.4, rock[1], 0);
    this.push(B.roof, x + 0.04, 1.38 * k, z - 0.03, 0.4 * k, 0.22 * k, 0.37 * k, yaw + 0.4, rock[2], 0);
    this.push(B.bld, x + 0.04, 1.36 * k, z - 0.03, 0.3 * k, 0.04, 0.27 * k, yaw + 0.4, hex('#6f8f4a'), 0);
  }
  // sea defences: a seawall along the water's edge, a groin running out into the sea, a breakwater of piled rock
  defence(s, d) {
    const B = this.batches, cx = d.x + 0.5, cz = d.y + 0.5, g = Math.max(0.05, this.hAt(cx, cz));
    if (d.type === 'seawall') {
      for (const [dx, dy] of d.faces && d.faces.length ? d.faces : [[1, 0]]) {
        const yaw = dx ? 0 : Math.PI / 2, ex = cx + dx * 0.44, ez = cz + dy * 0.44;
        this.push(B.bld, ex, -0.45, ez, 0.16, g + 0.6, 1.02, yaw, hex('#8d8a83'), 0);
        this.push(B.bld, ex - dx * 0.02, g + 0.13, ez - dy * 0.02, 0.22, 0.05, 1.04, yaw, hex('#b0aca3'), 0);
      }
    } else if (d.type === 'groin') {
      const [dx, dy] = d.faces && d.faces.length ? d.faces[0] : [1, 0], yaw = dx ? Math.PI / 2 : 0;
      this.push(B.bld, cx + dx * 0.75, -0.55, cz + dy * 0.75, 0.12, 1.0, 1.7, yaw, hex('#6b4f35'), 0);
      for (let k = 0; k < 5; k++) { const f = 0.1 + k * 0.33; this.push(B.bld, cx + dx * f, -0.5, cz + dy * f, 0.07, 1.08, 0.07, 0, hex('#4d3826'), 0); }
    } else {
      const rocks = ['#7c7f82', '#8e9194', '#6b6e71', '#999b9d'].map(hex);
      for (let k = 0; k < 9; k++) {
        const a = k * 2.39 + d.id, r = 0.18 + h01(d.id, k) * 0.26, w = 0.2 + h01(k, d.id) * 0.16;
        this.push(B.bld, cx + Math.cos(a) * r, g - 0.25, cz + Math.sin(a) * r, w, 0.3 + h01(d.id + k, 3) * 0.22, w * 0.9, a, rocks[k % 4], 0);
      }
      this.push(B.cyl, cx, g, cz, 0.12, 0.55, 0.12, 0, hex('#f1f3f5'), 0);
      this.push(B.cyl, cx, g + 0.55, cz, 0.13, 0.1, 0.13, 0, hex('#c92a2a'), 0);
    }
  }
  // a stone base lifting something built on low ground clear of high water; returns the height to build on
  plinth(x, z, w) {
    const g = this.hAt(x, z), top = this.hiAt(x, z) + 0.12;
    if (g >= top) return g;
    this.push(this.batches.bld, x, g - 0.3, z, w, top - g + 0.3, w, 0, hex('#9a958a'), 0);
    return top;
  }
  industry(s, o) {
    const B = this.batches, x = o.x + 0.5, z = o.y + 0.5, y0 = this.plinth(x, z, 0.95) - 0.1;
    const P = (b, dx, y, dz, sx, sy, sz, col, yaw) => this.push(b, x + dx, y, z + dz, sx, sy, sz, yaw || 0, hex(col), 0);
    switch (o.type) {
      case 'mine':
        P(B.roof, -0.15, y0, 0.12, 0.7, 0.45, 0.6, '#5b4b3a');
        P(B.bld, 0.22, y0, -0.2, 0.06, 0.9, 0.06, '#3b3b3b'); P(B.bld, 0.38, y0, -0.2, 0.06, 0.9, 0.06, '#3b3b3b');
        P(B.bld, 0.3, y0 + 0.88, -0.2, 0.26, 0.06, 0.1, '#3b3b3b'); P(B.bld, 0.3, y0, 0.2, 0.3, 0.3, 0.25, '#a58f6c');
        break;
      case 'forest':
        for (let k = 0; k < 7; k++) { const fx = x - 0.4 + h01(o.id, k) * 0.8, fz = z - 0.4 + h01(k, o.id) * 0.8; this.push(B.tree, fx, this.hAt(fx, fz) - 0.05, fz, 0.32, 1.05, 0.32, 0, hex('#2f5d34'), 0); }
        P(B.bld, 0.25, y0, 0.25, 0.35, 0.22, 0.22, '#8a6a46'); P(B.gable, 0.25, y0 + 0.22, 0.25, 0.38, 0.12, 0.26, '#5a4632');
        break;
      case 'farm':
        P(B.bld, 0, y0, 0, 0.4, 0.3, 0.28, '#a8322d'); P(B.gable, 0, y0 + 0.3, 0, 0.44, 0.2, 0.32, '#5a3a2a');
        P(B.cyl, 0.32, y0, 0.18, 0.16, 0.55, 0.16, '#d8d4c8'); P(B.roof, 0.32, y0 + 0.55, 0.18, 0.17, 0.1, 0.17, '#9aa0a6');
        break;
      case 'oilrig': {
        for (const [dx, dz] of [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]]) P(B.cyl, dx, -2.5, dz, 0.1, 3.2, 0.1, '#6c757d');
        P(B.bld, 0, 0.7, 0, 0.85, 0.12, 0.85, '#adb5bd'); P(B.bld, -0.2, 0.82, -0.2, 0.32, 0.25, 0.3, '#e8590c');
        P(B.roof, 0.18, 0.82, 0.12, 0.26, 1.1, 0.26, '#495057');
        this.push(B.flare, x + 0.42, 1.1, z - 0.36, 0.06, 0.18, 0.06, 0, [1, 0.55, 0.1], 0);
        break;
      }
      case 'steelmill':  // a blast furnace glowing at the top, a casting hall and two stacks
        P(B.bld, -0.14, y0, 0.14, 0.6, 0.36, 0.5, '#7c6f64'); P(B.gable, -0.14, y0 + 0.36, 0.14, 0.64, 0.14, 0.54, '#4e463f');
        P(B.cyl, 0.24, y0, -0.18, 0.28, 0.85, 0.28, '#5f5a55'); P(B.roof, 0.24, y0 + 0.85, -0.18, 0.22, 0.16, 0.22, '#3f3b37');
        P(B.bld, 0.02, y0 + 0.5, -0.18, 0.4, 0.05, 0.05, '#3f3b37');
        P(B.cyl, -0.32, y0, -0.3, 0.08, 1.3, 0.08, '#8b4a3b'); P(B.cyl, -0.14, y0, -0.32, 0.08, 1.12, 0.08, '#8b4a3b');
        this.push(B.flare, x + 0.24, y0 + 1.0, z - 0.18, 0.08, 0.1, 0.08, 0, [1, 0.45, 0.1], 0);
        break;
      case 'factory':
        P(B.bld, -0.1, y0, 0, 0.62, 0.42, 0.7, '#9a8f80'); P(B.gable, -0.1, y0 + 0.42, -0.15, 0.62, 0.14, 0.35, '#6d655a'); P(B.gable, -0.1, y0 + 0.42, 0.2, 0.62, 0.14, 0.35, '#6d655a');
        P(B.cyl, 0.3, y0, -0.25, 0.13, 1.3, 0.13, '#8b4a3b'); P(B.cyl, 0.32, y0, 0.15, 0.11, 1.05, 0.11, '#8b4a3b');
        break;
      case 'quarry':   // stepped grey pit with a crusher shed and a spoil heap
        P(B.bld, -0.1, y0 - 0.05, -0.05, 0.75, 0.12, 0.7, '#8e8e86'); P(B.bld, -0.1, y0 + 0.07, -0.05, 0.5, 0.12, 0.45, '#a3a39a');
        P(B.bld, 0.3, y0, 0.28, 0.28, 0.34, 0.24, '#6f6a60'); P(B.gable, 0.3, y0 + 0.34, 0.28, 0.3, 0.12, 0.26, '#4a463f');
        P(B.roof, -0.3, y0, 0.3, 0.3, 0.3, 0.3, '#b5b1a5');
        break;
      case 'fishery':  // drying racks, a smokehouse and two small boats drawn up on the shore
        P(B.bld, 0, y0, -0.1, 0.38, 0.24, 0.26, '#5c7c8a'); P(B.gable, 0, y0 + 0.24, -0.1, 0.42, 0.14, 0.3, '#33434b');
        for (const dx of [-0.3, -0.1, 0.1]) P(B.bld, dx, y0, 0.28, 0.03, 0.26, 0.2, '#8a6a46');
        P(B.bld, -0.1, y0 + 0.24, 0.28, 0.44, 0.02, 0.2, '#c0a27a');
        P(B.cyl, 0.32, y0, -0.24, 0.06, 0.5, 0.06, '#6d6d6d');
        break;
      case 'cementworks':  // silos, a long kiln and a stack
        for (const dx of [-0.3, -0.12]) P(B.cyl, dx, y0, -0.22, 0.16, 0.8, 0.16, '#ced4da');
        P(B.bld, 0.08, y0, 0.18, 0.7, 0.16, 0.16, '#adb5bd', 0.4);
        P(B.bld, 0.2, y0, -0.18, 0.3, 0.34, 0.3, '#868e96');
        P(B.cyl, 0.34, y0, -0.3, 0.07, 1.2, 0.07, '#7a7e83');
        break;
      case 'cannery':  // a long low hall with a tin roof and a chimney
        P(B.bld, 0, y0, 0, 0.76, 0.3, 0.4, '#e7dcc8'); P(B.gable, 0, y0 + 0.3, 0, 0.8, 0.14, 0.44, '#7b8a92');
        P(B.cyl, 0.3, y0, -0.24, 0.07, 0.8, 0.07, '#8b4a3b');
        break;
      case 'sawmill':  // a shed with a saw roof and stacked logs
        P(B.bld, -0.08, y0, -0.05, 0.56, 0.3, 0.42, '#8a6a46'); P(B.gable, -0.08, y0 + 0.3, -0.05, 0.6, 0.14, 0.46, '#5a4632');
        for (let k = 0; k < 3; k++) P(B.bld, 0.3, y0 + k * 0.07, 0.2, 0.36 - k * 0.06, 0.07, 0.24, k % 2 ? '#b07d45' : '#94632f');
        break;
      case 'refinery':
        for (const [dx, dz] of [[-0.25, -0.22], [0.05, -0.22], [-0.25, 0.15]]) P(B.cyl, dx, y0, dz, 0.28, 0.32, 0.28, '#d9d6cf');
        P(B.cyl, 0.28, y0, 0.22, 0.09, 1.25, 0.09, '#9aa0a6');
        this.push(B.flare, x + 0.28, y0 + 1.25, z + 0.22, 0.07, 0.2, 0.07, 0, [1, 0.55, 0.1], 0);
        break;
    }
  }
  terminal(s, t) {
    const B = this.batches, x = t.x + 0.5, z = t.y + 0.5, y0 = Math.max(0.05, this.hAt(x, z)) - 0.1;
    const bx = t.berth % N + 0.5, bz = ((t.berth / N) | 0) + 0.5;
    const yaw = Math.atan2(bx - x, bz - z), len = Math.hypot(bx - x, bz - z);
    // the pier runs from the quay to the berth; extra berths are extra fingers
    for (let k = 0; k < t.berths; k++) {
      const off = (k - (t.berths - 1) / 2) * 0.28;
      const cx = (x + bx) / 2 + Math.cos(yaw) * off, cz = (z + bz) / 2 - Math.sin(yaw) * off;
      this.push(B.bld, cx, -0.25, cz, 0.13, 0.37, len + 0.2, yaw, hex(t.deep ? '#5c5f66' : '#a08c70'), 0);
    }
    if (t.type === 'paxterm') {
      this.push(B.bld, x, y0, z, 0.62, 0.42, 0.5, yaw, hex('#f8f9fa'), 0.5);
      this.push(B.gable, x, y0 + 0.42, z, 0.66, 0.18, 0.54, yaw, hex('#1971c2'), 0);
      this.push(B.cyl, x + 0.28 * Math.sin(yaw + 1.6), y0, z + 0.28 * Math.cos(yaw + 1.6), 0.06, 0.95, 0.06, 0, hex('#d6336c'), 0);
    } else if (t.type === 'cargoterm') {
      const rv = t.owner && (s.rivals || []).find(r => r.id === t.owner);   // a rival's terminal wears its colours
      this.push(B.bld, x, y0, z, 0.66, 0.36, 0.6, yaw, hex(rv ? rv.color : '#c9a46a'), 0);
      this.push(B.bld, x, y0 + 0.36, z, 0.7, 0.05, 0.64, yaw, hex('#6d5a3e'), 0);
      for (let k = 0; k < t.berths; k++) {   // a crane per berth, its jib over the water
        const off = (k - (t.berths - 1) / 2) * 0.28, px = x + Math.sin(yaw) * 0.45 + Math.cos(yaw) * off, pz = z + Math.cos(yaw) * 0.45 - Math.sin(yaw) * off;
        this.push(B.bld, px, y0, pz, 0.07, 1.0, 0.07, yaw, hex('#e8590c'), 0);
        this.push(B.bld, px + Math.sin(yaw) * 0.25, y0 + 0.95, pz + Math.cos(yaw) * 0.25, 0.06, 0.06, 0.6, yaw, hex('#e8590c'), 0);
      }
    } else {
      this.push(B.bld, x, y0, z, 0.5, 0.35, 0.72, yaw, hex('#7d8b99'), 0);
      this.push(B.gable, x, y0 + 0.35, z, 0.54, 0.22, 0.76, yaw + Math.PI / 2, hex('#495867'), 0);
    }
  }

  // ---------------- ships and wakes
  updateShips(s, alpha) {
    const B = this.batches; B.ship.n = 0; B.shipCyl.n = 0; B.bow.n = 0; B.wake.n = 0;
    const fun = hex('#e8590c'), foam = [0.9, 0.95, 0.97];
    const alive = new Set();
    const rivalCol = new Map((s.rivals || []).map(r => [r.id, hex(r.color)]));
    for (const sh of s.rivalShips && s.rivalShips.length ? s.ships.concat(s.rivalShips) : s.ships) {
      alive.add(sh.id);
      const L0 = SHIP_LOOK[sh.type], L = sh.owner ? { ...L0, hull: null } : L0;
      const px = sh.px != null ? sh.px + (sh.x - sh.px) * alpha : sh.x, pz = sh.py != null ? sh.py + (sh.y - sh.py) * alpha : sh.y;
      const yaw = sh.hd || 0, bob = Math.sin(this.time * 1.6 + sh.id) * 0.015, y = (this.wl || 0) + 0.02 + bob;
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      // hull with a raked bow
      const hull = sh.owner ? rivalCol.get(sh.owner) || hex('#495057') : hex(L.hull);
      this.push(B.ship, px - fx * 0.06 * L.L, y - 0.08, pz - fz * 0.06 * L.L, L.W, 0.16, L.L * 0.8, yaw, hull, 0);
      this.push(B.ship, px + fx * L.L * 0.34, y - 0.08, pz + fz * L.L * 0.34, L.W * 0.707, 0.16, L.W * 0.707, yaw + Math.PI / 4, hull, 0);
      if (L.hold) { const load = Sim.cargoOnBoard(sh) / Sim.SHIPS[sh.type].cap; if (load > 0.05) this.push(B.ship, px + fx * 0.08 * L.L, y + 0.08, pz + fz * 0.08 * L.L, L.W * 0.7, 0.04 + 0.06 * load, L.L * 0.45, yaw, hex('#8a6a4a'), 0); }
      if (L.boxes) { const load = Sim.cargoOnBoard(sh) / Sim.SHIPS[sh.type].cap; const cols = ['#e03131', '#1971c2', '#2f9e44', '#f08c00'].map(hex); for (let k = 0; k < 4; k++) if (load > k * 0.22) this.push(B.ship, px + fx * (0.38 - k * 0.2) * L.L, y + 0.08, pz + fz * (0.38 - k * 0.2) * L.L, L.W * 0.8, 0.08 + (k % 2) * 0.04, L.L * 0.16, yaw, cols[k], 0); }
      if (L.tank) this.push(B.shipCyl, px + fx * 0.15 * L.L, y + 0.08, pz + fz * 0.15 * L.L, 0.05, 0.05, 0.05, 0, hex('#868e96'), 0);
      // superstructure toward the stern, decks for passenger ships
      const sx = px - fx * 0.28 * L.L, sz = pz - fz * 0.28 * L.L;
      for (let k = 0; k < Math.max(1, L.deck); k++) this.push(B.ship, L.deck > 1 ? px - fx * 0.05 * L.L : sx, y + 0.08 + k * 0.07, L.deck > 1 ? pz - fz * 0.05 * L.L : sz, L.W * (0.8 - k * 0.08), 0.07, L.L * (L.deck > 1 ? 0.6 - k * 0.1 : 0.22), yaw, hex(L.cab), L.deck > 1 ? 0.4 : 0.2);
      if (L.fun) this.push(B.shipCyl, sx - fx * 0.02, y + 0.07 + Math.max(1, L.deck) * 0.07, sz - fz * 0.02, 0.07, 0.12, 0.07, 0, fun, 0);   // standing on the top deck
      // wake: a fading trail of foam behind the stern
      let tr = this.wakes.get(sh.id);
      if (!tr) { tr = []; this.wakes.set(sh.id, tr); }
      const last = tr[tr.length - 1];
      if (!last || Math.hypot(last[0] - px, last[1] - pz) > 0.08) { tr.push([px - fx * L.L * 0.5, pz - fz * L.L * 0.5, yaw]); if (tr.length > 22) tr.shift(); }
      if (sh.state === 'sail') for (let k = 0; k < tr.length; k++) { const a = (k + 1) / tr.length; this.push(B.wake, tr[k][0], (this.wl || 0) + 0.01, tr[k][1], L.W * (0.5 + (1 - a) * 1.6), 0.01, 0.16, tr[k][2], foam, 0); }
      else tr.length = 0;
    }
    // coast guard ships: white with a stripe in the owner's colour (yours orange); pirate boats: black with a dark sail
    const boat = (o, L, W, hull, extra) => {
      alive.add(o.id);
      const px = o.px != null ? o.px + (o.x - o.px) * alpha : o.x, pz = o.py != null ? o.py + (o.y - o.py) * alpha : o.y;
      const yaw = o.hd || 0, y = (this.wl || 0) + 0.02 + Math.sin(this.time * 1.9 + o.id) * 0.018, fx = Math.sin(yaw), fz = Math.cos(yaw);
      this.push(B.ship, px - fx * 0.06 * L, y - 0.08, pz - fz * 0.06 * L, W, 0.16, L * 0.8, yaw, hull, 0);
      this.push(B.ship, px + fx * L * 0.34, y - 0.08, pz + fz * L * 0.34, W * 0.707, 0.16, W * 0.707, yaw + Math.PI / 4, hull, 0);
      extra(px, pz, y, fx, fz, yaw);
      let tr = this.wakes.get(o.id); if (!tr) { tr = []; this.wakes.set(o.id, tr); }
      const last = tr[tr.length - 1], moving = o.px != null && (o.px !== o.x || o.py !== o.y);
      if (!last || Math.hypot(last[0] - px, last[1] - pz) > 0.08) { tr.push([px - fx * L * 0.5, pz - fz * L * 0.5, yaw]); if (tr.length > 16) tr.shift(); }
      if (moving) for (let k = 0; k < tr.length; k++) { const a = (k + 1) / tr.length; this.push(B.wake, tr[k][0], (this.wl || 0) + 0.01, tr[k][1], W * (0.5 + (1 - a) * 1.6), 0.01, 0.16, tr[k][2], foam, 0); }
      else tr.length = 0;
    };
    const mine = hex('#e8590c'), gwhite = hex('#f8f9fa'), pwood = hex('#3d2b1f'), mast = hex('#2a1d14'), sail = hex('#141414'), flag = hex('#c92a2a');
    for (const g of s.guards || []) {
      const G = GUARD_LOOK[g.type] || GUARD_LOOK.cutter, stripe = g.owner ? rivalCol.get(g.owner) || hex('#495057') : mine;
      boat(g, G.L, G.W, G.hull ? hex(G.hull) : gwhite, (px, pz, y, fx, fz, yaw) => {
        this.push(B.ship, px + fx * 0.05 * G.L, y - 0.035, pz + fz * 0.05 * G.L, G.W * 1.04, 0.05, G.L * 0.3, yaw, stripe, 0);   // a band along both sides
        this.push(B.ship, px - fx * 0.12 * G.L, y + 0.08, pz - fz * 0.12 * G.L, G.W * 0.7, 0.09, G.L * 0.32, yaw, gwhite, 0);
        this.push(B.shipCyl, px - fx * 0.12 * G.L, y + 0.16, pz - fz * 0.12 * G.L, 0.012, 0.2, 0.012, 0, gwhite, 0);   // a mast from the cabin roof
      });
    }
    for (const p of s.pirates || []) boat(p, 0.55, 0.17, pwood, (px, pz, y, fx, fz, yaw) => {
      this.push(B.shipCyl, px + fx * 0.05, y + 0.07, pz + fz * 0.05, 0.012, 0.61, 0.012, 0, mast, 0);   // the mast stands on the deck
      this.push(B.ship, px - fx * 0.06, y + 0.22, pz - fz * 0.06, 0.012, 0.4, 0.3, yaw, sail, 0);
      this.push(B.ship, px + fx * 0.05 + Math.cos(yaw) * 0.035, y + 0.62, pz + fz * 0.05 - Math.sin(yaw) * 0.035, 0.008, 0.05, 0.07, yaw + Math.PI / 2, flag, 0);   // at the masthead
    });
    for (const id of [...this.wakes.keys()]) if (!alive.has(id)) this.wakes.delete(id);
    for (const k of ['ship', 'shipCyl', 'bow', 'wake']) this.upload(B[k]);
  }

  // ---------------- route lines
  linePathsFor(s, colorOf) {
    const sig = s.routes.map(r => r.id + ':' + r.stops.join(',') + ':' + (colorOf ? colorOf(r).join(',') : r.color)).join('|') + '#' + s.pathCache.size;
    if (sig === this.lineSig) return this.linePaths;
    this.lineSig = sig; this.linePaths = [];
    for (const r of s.routes) {
      const pts = [], d = Sim.SHIPS[r.shipType].draft;
      for (let k = 0; k < r.stops.length; k++) {
        const a = Sim.termById(s, r.stops[k]), b = Sim.termById(s, r.stops[(k + 1) % r.stops.length]);
        if (!a || !b) continue;
        const p = Sim.findPath(s, a.berth, b.berth, d); if (!p) continue;
        for (const t of p) pts.push(t % N + 0.5, 0.06, ((t / N) | 0) + 0.5);
      }
      this.linePaths.push({ id: r.id, pts: new Float32Array(pts), col: colorOf ? colorOf(r) : [...hex(r.color), 0.95] });
    }
    return this.linePaths;
  }

  // ---------------- camera and picking
  matrices() {
    const c = this.cam, cv = this.cv;
    const eye = [c.x + c.dist * Math.cos(c.pitch) * Math.sin(c.yaw), c.ty + c.dist * Math.sin(c.pitch), c.z + c.dist * Math.cos(c.pitch) * Math.cos(c.yaw)];
    const view = M4.lookAt(eye, [c.x, c.ty, c.z], [0, 1, 0]);
    const proj = M4.persp(0.78, cv.width / cv.height, 0.3, 900);
    this.eye = eye; this.vp = M4.mul(proj, view); this.ivp = M4.inv(this.vp);
    return this.vp;
  }
  project(x, y, z) {
    if (!this.vp) return null;
    const v = M4.xf(this.vp, [x, y, z, 1]); if (v[3] <= 0) return null;
    // the canvas's place on the page, read once a frame in draw: reading it here, between the label moves, would
    // make the browser lay the page out again for every label
    const r = this.cvRect || this.cv.getBoundingClientRect();
    return { x: r.left + (v[0] / v[3] * 0.5 + 0.5) * r.width, y: r.top + (1 - (v[1] / v[3] * 0.5 + 0.5)) * r.height, d: v[3] };
  }
  pick(s, mx, my) {
    if (!this.ivp) return null;
    const r = this.cv.getBoundingClientRect();
    const nx = ((mx - r.left) / r.width) * 2 - 1, ny = -(((my - r.top) / r.height) * 2 - 1);
    const a = M4.xf(this.ivp, [nx, ny, -1, 1]), b = M4.xf(this.ivp, [nx, ny, 1, 1]);
    const o = [a[0] / a[3], a[1] / a[3], a[2] / a[3]], e = [b[0] / b[3], b[1] / b[3], b[2] / b[3]];
    let d = [e[0] - o[0], e[1] - o[1], e[2] - o[2]]; const L = Math.hypot(...d); d = d.map(v => v / L);
    let prev = 0;
    for (let t = 0; t < 700; t += 0.25) {
      const x = o[0] + d[0] * t, y = o[1] + d[1] * t, z = o[2] + d[2] * t;
      if (x < 0 || z < 0 || x >= N || z >= N) { prev = t; continue; }
      if (y <= Math.max(this.hAt(x, z), (this.wl || 0))) {
        let lo = prev, hi = t;
        for (let k = 0; k < 10; k++) { const m = (lo + hi) / 2; if (o[1] + d[1] * m <= Math.max(this.hAt(o[0] + d[0] * m, o[2] + d[2] * m), (this.wl || 0))) hi = m; else lo = m; }
        const X = o[0] + d[0] * hi, Z = o[2] + d[2] * hi;
        return { x: Math.floor(X), y: Math.floor(Z), fx: X, fz: Z };
      }
      prev = t;
    }
    return null;
  }

  // ---------------- draw
  // the drawn water level now: the simulation's tide, scaled to the drawn range and smoothed between ticks
  level(s, alpha) {
    // the state on screen is between the last tick and the one before it (alpha 1 is the latest, as when paused)
    const P = Sim.TIDE_PERIOD, at = s.tick - 1 + (alpha || 0), t = ((at % P + P) % P) / P;
    return VIS_TIDE * Sim.springNeap({ tick: Math.max(0, at) }) * (0.5 - 0.5 * Math.cos(2 * Math.PI * t));
  }
  draw(s, dt, alpha, routeColor) {
    this.cvRect = this.cv.getBoundingClientRect();
    this.state = s; this.wl = this.level(s, alpha);
    const gl = this.gl, cv = this.cv;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.floor(cv.clientWidth * dpr), H = Math.floor(cv.clientHeight * dpr);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    this.time += dt;
    const c = this.cam;
    // the camera looks at the ground, or over water at mid-tide: never at the moving water itself, which would carry
    // the whole view (land included) up and down with the tide
    c.ty += (Math.max(VIS_TIDE * 0.5, this.hAt(c.x, c.z)) * 0.5 - c.ty) * Math.min(1, dt * 4);
    const vp = this.matrices();
    this.updateShips(s, alpha);
    // flares flicker
    const fb = this.batches.flare; for (let k = 0; k < fb.n; k++) { const f = 0.5 + 0.5 * Math.sin(this.time * 11 + k * 3); fb.data[k * 16 + 13] = 0.4 + 0.3 * f; }
    if (fb.n) this.upload(fb);
    gl.viewport(0, 0, W, H);
    gl.clearColor(this.fog[0], this.fog[1], this.fog[2], 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.disable(gl.BLEND); gl.depthMask(true);
    const fogD = (1 / (190 + c.dist * 1.8)) * (this.fogMul || 1);
    let p = this.progs.terrain; gl.useProgram(p);
    gl.uniformMatrix4fv(p.u.uVP, false, vp); gl.uniform3fv(p.u.uSun, this.sun); gl.uniform3fv(p.u.uEye, this.eye); gl.uniform3fv(p.u.uFog, this.fog); gl.uniform1f(p.u.uFogD, fogD);
    gl.uniform1f(p.u.uSeason, this.season || 0); gl.uniform1f(p.u.uLevel, this.wl);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.uniform1i(p.u.uTex, 0);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.coverTex); gl.uniform1i(p.u.uCover, 2);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.depthTex); gl.uniform1i(p.u.uDepth, 1);
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, this.noiseTex); gl.uniform1i(p.u.uNoise, 4);
    gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, this.waveTex); gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(this.tVao); gl.drawElements(gl.TRIANGLES, this.tCount, gl.UNSIGNED_INT, 0);
    if (this.aN) {
      p = this.progs.apron; gl.useProgram(p);
      gl.uniformMatrix4fv(p.u.uVP, false, vp); gl.uniform3fv(p.u.uSun, this.sun); gl.uniform3fv(p.u.uEye, this.eye); gl.uniform3fv(p.u.uFog, this.fog); gl.uniform1f(p.u.uFogD, fogD);
      gl.uniform1f(p.u.uSeason, this.season || 0); gl.uniform1i(p.u.uNoise, 4); gl.uniform1f(p.u.uLevel, this.wl); gl.uniform1i(p.u.uDepth, 1);
      gl.bindVertexArray(this.aVao); gl.drawElements(gl.TRIANGLES, this.aN, gl.UNSIGNED_INT, 0);
    }
    p = this.progs.inst; gl.useProgram(p);
    gl.uniformMatrix4fv(p.u.uVP, false, vp); gl.uniform3fv(p.u.uSun, this.sun); gl.uniform3fv(p.u.uEye, this.eye); gl.uniform3fv(p.u.uFog, this.fog);
    gl.uniform1f(p.u.uFogD, fogD); gl.uniform1f(p.u.uAlpha, 1); gl.uniform1f(p.u.uFlat, 0);
    gl.disable(gl.CULL_FACE);
    for (const k of ['skirt', 'trunk', 'tree', 'crown', 'bld', 'roof', 'gable', 'cyl', 'ship', 'shipCyl', 'bow']) this.drawBatch(this.batches[k]);
    gl.uniform1f(p.u.uFlat, 1); this.drawBatch(this.batches.flare); gl.uniform1f(p.u.uFlat, 0);
    // water
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    p = this.progs.water; gl.useProgram(p);
    gl.uniformMatrix4fv(p.u.uVP, false, vp); gl.uniform3fv(p.u.uEye, this.eye); gl.uniform3fv(p.u.uSun, this.sun); gl.uniform1f(p.u.uT, this.time);
    gl.uniform3fv(p.u.uFog, this.fog); gl.uniform1f(p.u.uFogD, fogD); gl.uniform1f(p.u.uClasses, this.depthClasses ? 1 : 0);
    const st = this.state, own = new Float32Array(25), G = Sim.GRID, gw = G ? G.cuts.length - 1 : 1;
    if (st && st.regions && G) for (let cy = 0; cy < gw; cy++) for (let cx = 0; cx < gw; cx++) own[cy * 5 + cx] = st.regions.owned.includes(Sim.REGION_GRID[cy * gw + cx]) ? 1 : 0;
    const cuts = new Float32Array(6); if (G) G.cuts.forEach((c, k) => { cuts[k] = c; });
    gl.uniform1f(p.u.uRegions, st && st.regions && G ? 1 : 0); gl.uniform1fv(p.u['uOwn[0]'], own); gl.uniform1fv(p.u['uCuts[0]'], cuts); gl.uniform1i(p.u.uGW, gw);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.depthTex); gl.uniform1i(p.u.uDepth, 1);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.hTex); gl.uniform1i(p.u.uH, 3); gl.uniform1f(p.u.uLevel, this.wl); gl.uniform1i(p.u.uNoise, 4); gl.uniform1i(p.u.uWaves, 5); gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(this.waterVao); gl.drawElements(gl.TRIANGLES, this.waterCount, gl.UNSIGNED_SHORT, 0);
    // foam on top of the water
    p = this.progs.inst; gl.useProgram(p); gl.uniform1f(p.u.uAlpha, 0.55); gl.uniform1f(p.u.uFlat, 1);
    this.drawBatch(this.batches.wake);
    { const fb = this.batches.foam; for (let k = 0; k < fb.n; k++) fb.data[k * 16 + 1] = this.wl + 0.02; if (fb.n) this.upload(fb); }   // rapids foam rides the tide
    gl.uniform1f(p.u.uAlpha, 0.5 + 0.15 * Math.sin(this.time * 3)); this.drawBatch(this.batches.foam);
    if (this.preview.length) {
      const b = this.batches.prev; b.n = 0;
      for (const t of this.preview) this.push(b, t.x + 0.5, Math.max((this.wl || 0), maxC(s, t.x, t.y)) + 0.03, t.y + 0.5, 0.96, 0.05, 0.96, 0, t.col, 0);
      this.upload(b); gl.uniform1f(p.u.uAlpha, 0.6); this.drawBatch(b);
    }
    gl.uniform1f(p.u.uAlpha, 1); gl.uniform1f(p.u.uFlat, 0);
    // routes and rings
    p = this.progs.line; gl.useProgram(p); gl.uniformMatrix4fv(p.u.uVP, false, vp); gl.bindVertexArray(this.lineVao);
    const strips = this.showLines ? this.linePathsFor(s, routeColor).filter(L => !this.selRoute || L.id === this.selRoute) : [];
    if (this.draftLine && this.draftLine.length) strips.push({ pts: new Float32Array(this.draftLine), col: [1, 1, 1, 1] });
    if (this.extraLines) for (const L of this.extraLines) strips.push(L);
    for (const L of strips) { if (L.pts.length < 6) continue; gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuf); gl.bufferData(gl.ARRAY_BUFFER, L.pts, gl.DYNAMIC_DRAW); gl.uniform4fv(p.u.uCol, L.col); gl.drawArrays(gl.LINE_STRIP, 0, L.pts.length / 3); }
    gl.disable(gl.DEPTH_TEST);
    const loops = this.rings.map(r => this.ringPts(s, r.x, r.y, r.r, r.col || [0.91, 0.35, 0.05, 0.95]));
    if (this.sel) loops.push(this.ringPts(s, this.sel.x, this.sel.y, 0, [1, 1, 1, 0.95]));
    for (const L of loops) { gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuf); gl.bufferData(gl.ARRAY_BUFFER, L.pts, gl.DYNAMIC_DRAW); gl.uniform4fv(p.u.uCol, L.col); gl.drawArrays(gl.LINE_LOOP, 0, L.pts.length / 3); }
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND); gl.bindVertexArray(null);
  }
  drawBatch(b) { if (!b.n) return; const gl = this.gl; gl.bindVertexArray(b.vao); gl.drawElementsInstanced(gl.TRIANGLES, b.g.count, gl.UNSIGNED_SHORT, 0, b.n); }
  ringPts(s, x, y, r, col) {
    const pts = [];
    if (r > 0) {   // catchment is a square in tiles
      const y0 = (px, pz) => Math.max((this.wl || 0), this.hAt(px, pz)) + 0.12;
      const a = x - r, b = x + r + 1, c = y - r, d = y + r + 1;
      for (const [px, pz] of [[a, c], [b, c], [b, d], [a, d]]) pts.push(px, y0(Math.min(N - 0.01, Math.max(0, px)), Math.min(N - 0.01, Math.max(0, pz))), pz);
    } else {
      const h = Math.max((this.wl || 0), maxC(s, x, y)) + 0.08;
      pts.push(x, h, y, x + 1, h, y, x + 1, h, y + 1, x, h, y + 1);
    }
    return { pts: new Float32Array(pts), col };
  }
}
root.WakelineRenderer = Renderer;
root.WakelineHex = hex;
})(window);
