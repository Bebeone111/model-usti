import * as THREE from 'three';

function hash(x, y) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

function noise(x, y) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash(x0, y0);
  const b = hash(x0 + 1, y0);
  const c = hash(x0, y0 + 1);
  const d = hash(x0 + 1, y0 + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function fbm(x, y) {
  return noise(x, y) * 0.52 + noise(x * 2.07, y * 2.11) * 0.3 + noise(x * 4.3, y * 4.17) * 0.18;
}

function canvasTexture(size, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(size, size);
  const data = image.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [r, g, b] = paint(x, y, size);
      const i = (y * size + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

function clampByte(value) {
  return Math.max(0, Math.min(255, Math.round(value)));
}

let cached = null;

export function makeSceneTextures() {
  if (cached) return cached;
  if (typeof document === 'undefined') return null;
  const plaster = canvasTexture(256, (x, y) => {
    const n = fbm(x / 9.5, y / 9.2);
    const speck = hash(x, y);
    const stain = fbm(x / 28, y / 22);
    const trowel = fbm(x / 18, y / 16);
    const base = 198 + n * 18 + speck * 6 + trowel * 8 - stain * 12;
    return [clampByte(base + 6), clampByte(base - 2), clampByte(base - 16)];
  });
  const roof = canvasTexture(256, (x, y) => {
    const row = Math.floor(y / 12);
    const shift = (row % 2) * 13;
    const col = Math.floor((x + shift) / 24);
    const lx = (x + shift) % 24;
    const ly = y % 12;
    const edge = lx < 1.8 || ly < 1.8 || lx > 22;
    const tone = 0.7 + hash(col, row) * 0.42;
    const shade = edge ? 0.42 : 0.84 + (ly / 12) * 0.28;
    const grit = hash(x, y) * 18;
    const r = 198 * tone * shade + grit;
    return [clampByte(r), clampByte(r * 0.46), clampByte(r * 0.3)];
  });
  const grass = canvasTexture(256, (x, y) => {
    const clump = fbm(x / 5.2, y / 5.2);
    const patch = fbm(x / 16, y / 14);
    const blade = hash(Math.floor(x * 0.85), Math.floor(y * 1.4));
    const dry = fbm(x / 22, y / 19);
    const tuft = Math.abs(Math.sin(x * 0.72 + fbm(x / 4.4, y / 8) * 3.6));
    const dark = clump < 0.34 ? 28 : 0;
    const g = 52 + clump * 48 + patch * 18 + blade * 12 + tuft * 8 - dry * 16 - dark * 0.4;
    const r = 46 + clump * 22 + dry * 36 + patch * 10;
    const b = 28 + clump * 14 + patch * 8;
    return [clampByte(r), clampByte(g), clampByte(b)];
  });
  const plaza = canvasTexture(512, (x, y) => {
    const cell = 46;
    const cx = Math.floor(x / cell);
    const cy = Math.floor(y / cell);
    const jx = (hash(cx, cy) - 0.5) * 6;
    const jy = (hash(cx + 4, cy + 2) - 0.5) * 5;
    const lx = x - cx * cell - jx;
    const ly = y - cy * cell - jy;
    const inset = 2.4 + hash(cx, cy + 9) * 1.2;
    const grout = lx < inset || ly < inset || lx > cell - inset || ly > cell - inset;
    const tone = hash(cx, cy);
    const warm = hash(cx + 3, cy + 5);
    const wear = fbm(x / 22, y / 22);
    const pit = hash(x * 1.3, y * 1.7);
    if (grout) {
      const g = 148 + wear * 10;
      return [clampByte(g + 8), clampByte(g * 0.94), clampByte(g * 0.82)];
    }
    const bevel = lx < inset + 3 || ly < inset + 3 ? 8 : lx > cell - inset - 3 || ly > cell - inset - 3 ? -6 : 0;
    const v = 196 + tone * 22 + warm * 10 + wear * 12 - pit * 6 + bevel;
    return [clampByte(v + 10 + warm * 6), clampByte(v * 0.96), clampByte(v * 0.84)];
  });
  const paving = canvasTexture(256, (x, y) => {
    const row = Math.floor(y / 16);
    const shift = (row % 2) * 14;
    const col = Math.floor((x + shift) / 30);
    const lx = (x + shift) % 30;
    const ly = y % 16;
    const mortar = lx < 2.2 || ly < 2.2;
    if (mortar) return [108, 98, 86];
    const tone = 0.78 + hash(col, row) * 0.32;
    const wear = fbm(x / 12, y / 12) * 20;
    const v = 186 * tone + wear;
    const bevel = lx < 4.4 || ly < 4.2 ? 12 : lx > 27 || ly > 13.5 ? -8 : 0;
    return [clampByte(v + bevel + 6), clampByte(v * 0.92 + bevel), clampByte(v * 0.76)];
  });
  const asphalt = canvasTexture(256, (x, y) => {
    const grain = hash(x, y);
    const stone = hash(Math.floor(x * 0.35), Math.floor(y * 0.35));
    const patch = fbm(x / 28, y / 24);
    const crack = Math.abs(fbm(x / 11, y / 36) - 0.5) < 0.012;
    let v = crack ? 62 : 86 + grain * 8 + stone * 5 + patch * 10;
    if (stone > 0.96) v += 8;
    return [clampByte(v), clampByte(v + 2), clampByte(v + 5)];
  });
  const bark = canvasTexture(128, (x, y) => {
    const ridge = Math.abs(Math.sin(x * 0.7 + fbm(x / 6, y / 14) * 5.2));
    const furrow = Math.abs(fbm(x / 5, y / 18) - 0.5) < 0.08 ? 22 : 0;
    const v = 42 + ridge * 78 + hash(x, y) * 26 - furrow;
    return [clampByte(v * 0.78), clampByte(v * 0.52), clampByte(v * 0.3)];
  });
  const leaf = canvasTexture(128, (x, y) => {
    const clump = fbm(x / 4.2, y / 4.2);
    const hole = hash(x, y) > 0.93;
    if (hole) return [36, 68, 28];
    const sun = fbm(x / 9, y / 8);
    const g = 72 + clump * 130 + sun * 36;
    return [clampByte(34 + clump * 48 + sun * 20), clampByte(g), clampByte(22 + clump * 28)];
  });
  const water = canvasTexture(256, (x, y) => {
    const a = fbm(x / 10, y / 9);
    const b = fbm(x / 5.4 + 5, y / 7.2);
    const c = fbm(x / 2.8, y / 3.6 + 3);
    const ripple = 0.5 + 0.5 * Math.sin((x * 0.22 + y * 0.13) + a * 8.4);
    const chop = 0.5 + 0.5 * Math.sin((x * 0.11 - y * 0.27) + b * 7.2);
    const crest = Math.pow(Math.max(ripple, chop), 2.4);
    const v = 40 + a * 90 + ripple * 70 + c * 40 + crest * 50;
    return [clampByte(v), clampByte(70 + b * 90 + chop * 55 + crest * 40), clampByte(96 + a * 70 + c * 30)];
  });
  cached = { plaster, roof, grass, plaza, paving, asphalt, bark, leaf, water };
  return cached;
}

export function plasterMaterial(color, map) {
  const material = new THREE.MeshStandardMaterial({
    color,
    map: map || null,
    roughness: 0.82,
    metalness: 0.03,
    side: THREE.DoubleSide,
  });
  material.shadowSide = THREE.DoubleSide;
  return material;
}
