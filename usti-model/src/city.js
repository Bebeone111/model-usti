import * as THREE from 'three';
import { Earcut } from 'three/src/extras/Earcut.js';
import {
  buildingBase,
  buildingHeight,
  cleanRing,
  clipPolygon,
  clipPolyline,
  distPointSeg,
  eachPolygon,
  pointInRing,
  signedArea,
  startPreference,
  windowRows,
} from './geom.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildRoadGeometry, makeLineIndex } from './roads.js';
import { onDeck } from './bridges.js';
import { plasterMaterial } from './surfaces.js';

// Central-European street palette from the square: cream, ochre, dusty rose, sage, grey plaster.
const WALLS = [0xf0d2a4, 0xe4b888, 0xf6ead4, 0xc9846a, 0xd7c08a, 0xb56a58, 0xe8d2b0, 0x8eaa96, 0xf3e4cc, 0xc4a06e, 0xe7c8b0, 0xa8b4be, 0xd9a090, 0xc9c2b4, 0x9aaf9c, 0xefd09a, 0xc9a07e, 0xf4ead8];
const ROOFS = [0xc45a38, 0xb04830, 0xd06040, 0xa0402c, 0xbc5234, 0x984030, 0x7a463c, 0x5c646c, 0x4a6a62, 0x8a4a38];
const LANDMARKS = {
  95522479: 'pavel',
  43529959: 'vojtech',
  52106385: 'cathedral',
  52107614: 'forum',
  63469970: 'zdar',
  63470030: 'magistrat',
  188090766: 'nadrazi',
  55855582: 'vetruse',
  79413889: 'divadlo',
};
const HERO_DETAIL = new Set(['pavel', 'vojtech', 'cathedral', 'forum', 'nadrazi', 'vetruse', 'divadlo', 'zdar', 'magistrat']);
const FACADE = {
  pavel: { color: 0x8c3a32, roof: 0x4a3030, glass: [0.14, 0.16, 0.18], trim: [0.86, 0.78, 0.66], cell: 2.15, mode: 1, glow: 0.35, tower: null },
  vojtech: { color: 0xdccbb0, roof: 0x7a4332, glass: [0.16, 0.24, 0.28], trim: [0.94, 0.9, 0.84], cell: 2.55, mode: 1, glow: 0.4, tower: null },
  cathedral: { color: 0xe6d4a8, roof: 0x3f5c52, glass: [0.1, 0.14, 0.16], trim: [0.9, 0.84, 0.74], cell: 3.4, mode: 4, glow: 0.18, tower: null },
  zdar: { color: 0xeef1f3, roof: 0xd8d6d0, glass: [0.12, 0.18, 0.24], trim: [0.9, 0.92, 0.94], cell: 4.6, mode: 3, glow: 0.62, tower: null },
  forum: { color: 0xd8d2c6, roof: 0x8a8680, glass: [0.18, 0.28, 0.34], trim: [0.86, 0.84, 0.78], cell: 6.4, mode: 2, glow: 0.9, tower: null },
  magistrat: { color: 0x8a4a3a, roof: 0x5a4038, glass: [0.22, 0.32, 0.38], trim: [0.78, 0.82, 0.84], cell: 3.4, mode: 0, glow: 0.5, tower: null },
  nadrazi: { color: 0xe8d9c4, roof: 0x5a4036, glass: [0.16, 0.24, 0.3], trim: [0.9, 0.84, 0.74], cell: 2.8, mode: 0, glow: 0.45, tower: null },
  divadlo: { color: 0xe6d3b4, roof: 0x5c4036, glass: [0.15, 0.22, 0.28], trim: [0.95, 0.91, 0.84], cell: 2.7, mode: 1, glow: 0.4, tower: null },
  vetruse: { color: 0xf3ead8, roof: 0x8a3a2c, glass: [0.2, 0.3, 0.36], trim: [0.94, 0.9, 0.82], cell: 2.5, mode: 0, glow: 0.5, tower: null },
};
const PARKISH = new Set(['park', 'forest', 'recreation_ground', 'grass', 'village_green', 'meadow', 'garden', 'cemetery']);

function hashId(value) {
  const text = String(value ?? '');
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

const NAMED_COLORS = {
  red: 0x8c3a32,
  brick: 0x8c3a32,
  brown: 0x6e4a32,
  yellow: 0xe2c36a,
  white: 0xf2ece2,
  grey: 0x8a9096,
  gray: 0x8a9096,
  black: 0x3a3c40,
  beige: 0xe8d7b8,
  cream: 0xf0e6d2,
  sand: 0xe2d0ae,
  orange: 0xc46a32,
};

function parseColor(value) {
  if (!value) return null;
  const text = String(value).trim().toLowerCase();
  if (NAMED_COLORS[text] != null) return NAMED_COLORS[text];
  const hex = text.match(/^#?([0-9a-f]{6})$/);
  if (hex) return Number.parseInt(hex[1], 16);
  return null;
}

function wallColorFor(tags, fallback) {
  if (tags['building:material'] === 'brick' && !tags['building:colour']) return 0x8c3a32;
  return parseColor(tags['building:colour']) || fallback;
}

function roofColorFor(tags, fallback) {
  return parseColor(tags['roof:colour']) || fallback;
}

function simplifyRing(ring, tolerance) {
  if (!ring || ring.length < 6) return ring;
  const pts = ring.concat([ring[0]]);
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop();
    let best = 0;
    let idx = -1;
    for (let k = i + 1; k < j; k++) {
      const d = distPointSeg(pts[k][0], pts[k][1], pts[i][0], pts[i][1], pts[j][0], pts[j][1]);
      if (d > best) {
        best = d;
        idx = k;
      }
    }
    if (idx > 0 && best > tolerance) {
      keep[idx] = 1;
      stack.push([i, idx], [idx, j]);
    }
  }
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) if (keep[i]) out.push(pts[i]);
  return out.length >= 3 ? out : ring;
}

function orient(ring, ccw) {
  if (!ring) return null;
  const open = cleanRing(ring);
  if (open.length < 3) return null;
  const positive = signedArea(open) > 0;
  if (positive !== ccw) open.reverse();
  return open;
}

function triangulate(outer, holes, y, normalY) {
  if (!outer || outer.length < 3) return null;
  const vertices = [];
  for (const p of outer) vertices.push(p[0], p[1]);
  const holeIndices = [];
  for (const hole of holes || []) {
    if (!hole || hole.length < 3) continue;
    holeIndices.push(vertices.length / 2);
    for (const p of hole) vertices.push(p[0], p[1]);
  }
  let idx;
  try {
    idx = Earcut.triangulate(vertices, holeIndices, 2);
  } catch {
    return null;
  }
  if (!idx?.length) return null;
  const positions = new Array(idx.length * 3);
  const normals = new Array(idx.length * 3);
  for (let i = 0; i < idx.length; i++) {
    const v = idx[i] * 2;
    const o = i * 3;
    positions[o] = vertices[v];
    positions[o + 1] = y;
    positions[o + 2] = vertices[v + 1];
    normals[o] = 0;
    normals[o + 1] = normalY;
    normals[o + 2] = 0;
  }
  return { positions, normals };
}

function wallStrip(ring, groundAt, base, top, floors = 3, seed = 0.37) {
  const positions = [];
  const normals = [];
  const uvs = [];
  const seeds = [];
  const span = Math.max(2.4, top - base);
  const rows = Math.max(1, floors);
  let acc = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 0.05) continue;
    const nx = dz / len;
    const nz = -dx / len;
    const pieces = Math.max(1, Math.ceil(len / 22));
    for (let s = 0; s < pieces; s++) {
      const t0 = s / pieces;
      const t1 = (s + 1) / pieces;
      const ax = a[0] + dx * t0;
      const az = a[1] + dz * t0;
      const bx = a[0] + dx * t1;
      const bz = a[1] + dz * t1;
      const seg = len / pieces;
      const y0 = groundAt(ax, az) + base;
      const y1 = groundAt(bx, bz) + base;
      const y0s = y0 - 2.6;
      const y1s = y1 - 2.6;
      positions.push(ax, y0, az, bx, y1, bz, bx, y1 + span, bz, ax, y0, az, bx, y1 + span, bz, ax, y0 + span, az);
      positions.push(ax, y0s, az, bx, y1s, bz, bx, y1, bz, ax, y0s, az, bx, y1, bz, ax, y0, az);
      for (let k = 0; k < 12; k++) {
        normals.push(nx, 0, nz);
        seeds.push(seed);
      }
      uvs.push(acc, 0, acc + seg, 0, acc + seg, rows, acc, 0, acc + seg, rows, acc, rows);
      uvs.push(acc, 0, acc + seg, 0, acc + seg, 0.04, acc, 0, acc + seg, 0.04, acc, 0.04);
      acc += seg;
    }
  }
  return positions.length ? { positions, normals, uvs, seeds } : null;
}

function corniceStrip(ring, groundAt, base, top) {
  const positions = [];
  const normals = [];
  const span = Math.max(2.4, top - base);
  const out = 0.46;
  const thick = 0.32;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 0.4) continue;
    const nx = dz / len;
    const nz = -dx / len;
    const y0 = groundAt(a[0], a[1]) + base + span;
    const y1 = groundAt(b[0], b[1]) + base + span;
    const ax = a[0];
    const az = a[1];
    const bx = b[0];
    const bz = b[1];
    const aox = ax + nx * out;
    const aoz = az + nz * out;
    const box = bx + nx * out;
    const boz = bz + nz * out;
    // Top shelf
    positions.push(ax, y0 + thick, az, bx, y1 + thick, bz, box, y1 + thick, boz, ax, y0 + thick, az, box, y1 + thick, boz, aox, y0 + thick, aoz);
    for (let k = 0; k < 6; k++) normals.push(0, 1, 0);
    // Outer face
    positions.push(aox, y0, aoz, box, y1, boz, box, y1 + thick, boz, aox, y0, aoz, box, y1 + thick, boz, aox, y0 + thick, aoz);
    for (let k = 0; k < 6; k++) normals.push(nx, 0, nz);
    // Underside
    positions.push(aox, y0, aoz, ax, y0, az, bx, y1, bz, aox, y0, aoz, bx, y1, bz, box, y1, boz);
    for (let k = 0; k < 6; k++) normals.push(0, -1, 0);
  }
  return positions.length ? { positions, normals } : null;
}

function plinthStrip(ring, groundAt, base) {
  const positions = [];
  const normals = [];
  const out = 0.1;
  const height = 0.62;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 0.35) continue;
    const nx = dz / len;
    const nz = -dx / len;
    const y0 = groundAt(a[0], a[1]) + base;
    const y1 = groundAt(b[0], b[1]) + base;
    const ax = a[0] + nx * out;
    const az = a[1] + nz * out;
    const bx = b[0] + nx * out;
    const bz = b[1] + nz * out;
    positions.push(ax, y0 - 0.08, az, bx, y1 - 0.08, bz, bx, y1 + height, bz, ax, y0 - 0.08, az, bx, y1 + height, bz, ax, y0 + height, az);
    for (let k = 0; k < 6; k++) normals.push(nx, 0, nz);
    positions.push(a[0], y0 + height, a[1], b[0], y1 + height, b[1], bx, y1 + height, bz, a[0], y0 + height, a[1], bx, y1 + height, bz, ax, y0 + height, az);
    for (let k = 0; k < 6; k++) normals.push(0, 1, 0);
  }
  return positions.length ? { positions, normals } : null;
}

function doorStrip(ring, groundAt, base, top, edgeIndex = null) {
  let best = null;
  const consider = (i) => {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (!best || len > best.len) best = { a, b, dx, dz, len };
  };
  if (Number.isInteger(edgeIndex)) consider(edgeIndex);
  else for (let i = 0; i < ring.length; i++) consider(i);
  if (!best || best.len < 2.2) return null;
  const low = top - base < 4.4;
  const doorW = Math.min(low ? 2.6 : 1.45, best.len * (low ? 0.72 : 0.5));
  if (doorW < 0.7) return null;
  const doorH = Math.min(low ? 2.45 : 2.35, top - base - 0.2);
  if (doorH < 1.45) return null;
  const mx = (best.a[0] + best.b[0]) / 2;
  const mz = (best.a[1] + best.b[1]) / 2;
  const yb = groundAt(mx, mz) + base;
  const inv = best.len;
  const tx = best.dx / inv;
  const tz = best.dz / inv;
  const nx = best.dz / inv;
  const nz = -best.dx / inv;
  const hw = doorW / 2;
  const x0 = mx - tx * hw + nx * 0.1;
  const z0 = mz - tz * hw + nz * 0.1;
  const x1 = mx + tx * hw + nx * 0.1;
  const z1 = mz + tz * hw + nz * 0.1;
  const yt = yb + doorH;
  const positions = [x0, yb, z0, x1, yb, z1, x1, yt, z1, x0, yb, z0, x1, yt, z1, x0, yt, z0];
  const normals = [];
  for (let k = 0; k < 6; k++) normals.push(nx, 0, nz);
  // Light frame + lintel for walk-height entry read.
  const out = 0.07;
  const thick = 0.11;
  const fx0 = mx - tx * (hw + thick) + nx * (0.1 + out);
  const fz0 = mz - tz * (hw + thick) + nz * (0.1 + out);
  const fx1 = mx + tx * (hw + thick) + nx * (0.1 + out);
  const fz1 = mz + tz * (hw + thick) + nz * (0.1 + out);
  const ly0 = yt;
  const ly1 = yt + 0.22;
  positions.push(fx0, ly0, fz0, fx1, ly0, fz1, fx1, ly1, fz1, fx0, ly0, fz0, fx1, ly1, fz1, fx0, ly1, fz0);
  for (let k = 0; k < 6; k++) normals.push(nx, 0, nz);
  return { positions, normals };
}

function geometryFromParts(parts) {
  let count = 0;
  for (const part of parts) count += part.positions.length;
  if (!count) return null;
  const positions = new Float32Array(count);
  const normals = new Float32Array(count);
  const hasUv = parts.every((part) => part.uvs && part.uvs.length === (part.positions.length / 3) * 2);
  const hasSeed = parts.every((part) => part.seeds && part.seeds.length === part.positions.length / 3);
  const uvs = hasUv ? new Float32Array((count / 3) * 2) : null;
  const seeds = hasSeed ? new Float32Array(count / 3) : null;
  let offset = 0;
  let uvOffset = 0;
  let seedOffset = 0;
  for (const part of parts) {
    positions.set(part.positions, offset);
    normals.set(part.normals, offset);
    if (uvs) {
      uvs.set(part.uvs, uvOffset);
      uvOffset += part.uvs.length;
    }
    if (seeds) {
      seeds.set(part.seeds, seedOffset);
      seedOffset += part.seeds.length;
    }
    offset += part.positions.length;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  if (uvs) geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  if (seeds) geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
  return geometry;
}

function mergeList(list) {
  return geometryFromParts((list || []).filter(Boolean));
}

function polygonBounds(rings) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const ring of rings) {
    for (const p of ring) {
      minX = Math.min(minX, p[0]);
      maxX = Math.max(maxX, p[0]);
      minZ = Math.min(minZ, p[1]);
      maxZ = Math.max(maxZ, p[1]);
    }
  }
  return { minX, maxX, minZ, maxZ };
}

function projectRing(coords, projector) {
  return coords.map(([lon, lat]) => projector.toLocal(lon, lat));
}

function ringCentroid(ring) {
  let x = 0;
  let z = 0;
  for (const p of ring) {
    x += p[0];
    z += p[1];
  }
  return [x / ring.length, z / ring.length];
}

function conformSurface(flat, sample, lift) {
  const src = flat.positions;
  const tris = [];
  for (let i = 0; i < src.length; i += 9) {
    const tri = [];
    for (let k = 0; k < 3; k++) {
      const o = i + k * 3;
      const x = src[o];
      const z = src[o + 2];
      tri.push([x, sample(x, z) + lift, z]);
    }
    tri.depth = 0;
    tris.push(tri);
  }
  const cap = Math.min(tris.length * 14, tris.length + 120000);
  for (let t = 0; t < tris.length && tris.length < cap; t++) {
    const tri = tris[t];
    if (tri.depth >= 6) continue;
    let worst = 0;
    let edge = 0;
    let mid = null;
    for (let e = 0; e < 3; e++) {
      const a = tri[e];
      const b = tri[(e + 1) % 3];
      const span = Math.hypot(a[0] - b[0], a[2] - b[2]);
      if (span < 1.6) continue;
      const mx = (a[0] + b[0]) * 0.5;
      const mz = (a[2] + b[2]) * 0.5;
      const gap = Math.abs((a[1] + b[1]) * 0.5 - (sample(mx, mz) + lift));
      if (gap > worst) {
        worst = gap;
        edge = e;
        mid = [mx, sample(mx, mz) + lift, mz];
      }
    }
    if (!(worst > 0.4 && mid)) continue;
    const a = tri[edge];
    const b = tri[(edge + 1) % 3];
    const c = tri[(edge + 2) % 3];
    const left = [a, mid, c];
    left.depth = tri.depth + 1;
    const right = [mid, b, c];
    right.depth = tri.depth + 1;
    tris[t] = left;
    tris.push(right);
    t -= 1;
  }
  const positions = [];
  const normals = [];
  for (const tri of tris) {
    let a = tri[0];
    let b = tri[1];
    let c = tri[2];
    const abx = b[0] - a[0];
    const abz = b[2] - a[2];
    const acx = c[0] - a[0];
    const acz = c[2] - a[2];
    if (abz * acx - abx * acz < 0) {
      const swap = b;
      b = c;
      c = swap;
    }
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    for (let k = 0; k < 3; k++) normals.push(nx, ny, nz);
  }
  return { positions, normals };
}

function densify(points, step) {
  if (!points || points.length < 2) return points;
  const out = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const pieces = Math.max(1, Math.ceil(len / step));
    for (let k = 1; k <= pieces; k++) {
      const t = k / pieces;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

function midpointOf(part) {
  let len = 0;
  for (let i = 1; i < part.length; i++) {
    len += Math.hypot(part[i][0] - part[i - 1][0], part[i][1] - part[i - 1][1]);
  }
  if (len < 8) return null;
  let acc = 0;
  const target = len / 2;
  for (let i = 1; i < part.length; i++) {
    const seg = Math.hypot(part[i][0] - part[i - 1][0], part[i][1] - part[i - 1][1]);
    if (acc + seg >= target) {
      const t = seg ? (target - acc) / seg : 0;
      return {
        len,
        x: part[i - 1][0] + (part[i][0] - part[i - 1][0]) * t,
        z: part[i - 1][1] + (part[i][1] - part[i - 1][1]) * t,
      };
    }
    acc += seg;
  }
  return { len, x: part[0][0], z: part[0][1] };
}

function niceName(text) {
  return String(text || '')
    .trim()
    .replace('Městský čast', 'Městský část')
    .replace('C´UP', "C'UP");
}

function rememberLine(store, name, part, sample, lift) {
  const text = niceName(name);
  if (!text || text === 'Elbe') return;
  const mid = midpointOf(part);
  if (!mid) return;
  const prev = store.get(text);
  if (prev && prev.len >= mid.len) return;
  store.set(text, { len: mid.len, x: mid.x, z: mid.z, y: sample(mid.x, mid.z) + lift });
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function labelTexture(text) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const family = 'system-ui, sans-serif';
  let px = 54;
  ctx.font = `700 ${px}px ${family}`;
  let width = Math.ceil(ctx.measureText(text).width + 48);
  if (width > 920) {
    px = 40;
    ctx.font = `700 ${px}px ${family}`;
    width = Math.ceil(ctx.measureText(text).width + 40);
  }
  const height = px + 34;
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d');
  roundRect(g, 2, 2, width - 4, height - 4, 14);
  g.fillStyle = 'rgba(16, 20, 24, 0.84)';
  g.fill();
  g.font = `700 ${px}px ${family}`;
  g.fillStyle = '#f6f3ec';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, width / 2, height / 2 + 1);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.userData = { aspect: width / height };
  return texture;
}

export function makeNameSprite(text) {
  const map = labelTexture(niceName(text));
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, depthTest: false, fog: false }),
  );
  sprite.center.set(0.5, 0);
  sprite.renderOrder = 12;
  sprite.userData.aspect = map.userData.aspect;
  sprite.userData.text = niceName(text);
  sprite.scale.set(map.userData.aspect * 4, 4, 1);
  return sprite;
}

export const nightGlow = { value: 0 };

function facadeOnBeforeCompile(shader) {
  shader.uniforms.nightGlow = nightGlow;
  shader.uniforms.plasterMap = { value: facadeMaps.plaster };
  shader.uniforms.uRelief = { value: reliefFacades ? 1 : 0 };
  shader.vertexShader = shader.vertexShader
    .replace('#include <uv_pars_vertex>', '#include <uv_pars_vertex>\nattribute float aSeed;\nvarying vec2 vFacadeUv;\nvarying float vSeed;')
    .replace('#include <uv_vertex>', '#include <uv_vertex>\nvFacadeUv = uv;\nvSeed = aSeed;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <uv_pars_fragment>', '#include <uv_pars_fragment>\nvarying vec2 vFacadeUv;\nvarying float vSeed;\nuniform float nightGlow;\nuniform float uRelief;\nuniform sampler2D plasterMap;')
    .replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      float style = floor(fract(vSeed * 9.17) * 5.0);
      float cell = mix(2.35, 3.35, fract(vSeed * 13.7));
      if (style > 1.5 && style < 2.5) cell = 2.15;
      if (style > 2.5 && style < 3.5) cell = 3.55;
      if (style > 3.5) cell = 2.55;
      float shift = fract(vSeed * 5.3) * cell;
      float fx = mod(vFacadeUv.x + shift, cell);
      float fy = fract(vFacadeUv.y);
      float nx = fx / cell;
      float ground = 1.0 - step(1.0, vFacadeUv.y);
      float gfy = clamp(vFacadeUv.y, 0.0, 1.0);
      float aa = 0.018;
      vec3 grain = texture2D(plasterMap, vec2(vFacadeUv.x * 0.28, vFacadeUv.y * 0.55)).rgb;
      vec3 grainFine = texture2D(plasterMap, vec2(vFacadeUv.x * 0.7, vFacadeUv.y * 1.05)).rgb;
      vec3 plaster = diffuseColor.rgb * mix(vec3(0.9), vec3(1.08), mix(grain, grainFine, 0.28));
      float brickOn = 0.0;
      float bx = fract(vFacadeUv.x * 2.15 + floor(vFacadeUv.y * 5.4) * 0.5);
      float by = fract(vFacadeUv.y * 5.4);
      float mortar = (1.0 - smoothstep(0.06, 0.1, bx)) + (1.0 - smoothstep(0.08, 0.14, by));
      plaster = mix(plaster, plaster * vec3(0.72, 0.42, 0.34), brickOn * 0.55);
      plaster = mix(plaster, plaster * vec3(0.62, 0.56, 0.5), brickOn * min(1.0, mortar) * 0.7);
      float dirt = smoothstep(0.0, 0.26, 1.0 - gfy) * ground;
      plaster *= 1.0 - dirt * 0.18;
      float winW = mix(0.18, 0.28, fract(vSeed * 4.2));
      if (style > 0.5 && style < 1.5) winW = 0.14;
      float winL = 0.5 - winW;
      float winR = 0.5 + winW;
      float winB = mix(0.12, 0.1, step(0.5, style) * (1.0 - step(1.5, style)));
      float winT = mix(0.9, 0.94, step(0.5, style) * (1.0 - step(1.5, style)));
      float pane = smoothstep(winL - aa, winL + aa, nx) * (1.0 - smoothstep(winR - aa, winR + aa, nx)) * smoothstep(winB - aa, winB + aa, fy) * (1.0 - smoothstep(winT - aa, winT + aa, fy));
      float frame = smoothstep(winL - 0.07, winL - 0.02, nx) * (1.0 - smoothstep(winR + 0.02, winR + 0.07, nx)) * smoothstep(winB - 0.07, winB - 0.02, fy) * (1.0 - smoothstep(winT + 0.02, winT + 0.07, fy)) * (1.0 - pane);
      float reveal = smoothstep(winL - 0.11, winL - 0.05, nx) * (1.0 - smoothstep(winR + 0.05, winR + 0.11, nx)) * smoothstep(winB - 0.11, winB - 0.05, fy) * (1.0 - smoothstep(winT + 0.05, winT + 0.11, fy)) * (1.0 - pane);
      float mullion = pane * ((1.0 - smoothstep(0.012, 0.028, abs(nx - 0.5))) + (1.0 - smoothstep(0.016, 0.034, abs(fy - 0.52))));
      float sill = smoothstep(winL - 0.1, winL - 0.04, nx) * (1.0 - smoothstep(winR + 0.04, winR + 0.1, nx)) * smoothstep(winB - 0.14, winB - 0.1, fy) * (1.0 - smoothstep(winB - 0.03, winB + 0.01, fy));
      float lintel = smoothstep(winL - 0.1, winL - 0.04, nx) * (1.0 - smoothstep(winR + 0.04, winR + 0.1, nx)) * smoothstep(winT + 0.01, winT + 0.04, fy) * (1.0 - smoothstep(winT + 0.1, winT + 0.14, fy));
      float pilaster = (1.0 - smoothstep(0.04, 0.09, nx)) + smoothstep(0.91, 0.96, nx);
      float sky = 0.28 + 0.72 * fy;
      vec3 glass = mix(vec3(0.07, 0.12, 0.18), vec3(0.42, 0.58, 0.68), sky);
      glass += vec3(0.28, 0.34, 0.38) * smoothstep(0.48, 0.92, fy) * pane;
      float shine = pane * (1.0 - ground) * pow(max(fy - 0.35, 0.0), 1.4);
      glass += vec3(0.18, 0.22, 0.24) * shine;
      float bay = floor((vFacadeUv.x + shift) / cell);
      float shops = step(0.55, fract(vSeed * 7.7 + bay * 0.37));
      float shop = ground * shops * smoothstep(0.16, 0.22, nx) * (1.0 - smoothstep(0.78, 0.84, nx)) * smoothstep(0.22, 0.28, gfy) * (1.0 - smoothstep(0.74, 0.8, gfy));
      float shopFrame = ground * shops * (1.0 - shop) * smoothstep(0.16, 0.22, gfy) * (1.0 - smoothstep(0.84, 0.9, gfy)) * smoothstep(0.1, 0.16, nx) * (1.0 - smoothstep(0.84, 0.9, nx));
      float shopMullion = shop * (1.0 - smoothstep(0.012, 0.03, abs(nx - 0.5)));
      float entry = ground * smoothstep(0.4, 0.43, nx) * (1.0 - smoothstep(0.57, 0.6, nx)) * (1.0 - smoothstep(0.72, 0.78, gfy));
      float awning = ground * shops * smoothstep(0.84, 0.87, gfy) * (1.0 - smoothstep(0.95, 0.98, gfy)) * smoothstep(0.05, 0.09, nx) * (1.0 - smoothstep(0.91, 0.95, nx));
      float painted = (1.0 - ground) * mix(1.0, 0.35, uRelief);
      plaster = mix(plaster, plaster * vec3(0.62, 0.58, 0.52), reveal * painted * 0.85);
      plaster = mix(plaster, vec3(0.93, 0.9, 0.84), frame * painted);
      plaster = mix(plaster, glass, pane * painted);
      plaster = mix(plaster, vec3(0.88, 0.86, 0.8), mullion * painted);
      plaster = mix(plaster, vec3(0.86, 0.82, 0.72), min(1.0, sill + lintel) * painted);
      plaster = mix(plaster, plaster * vec3(1.06, 1.03, 0.98), pilaster * 0.28 * (1.0 - ground));
      plaster = mix(plaster, vec3(0.8, 0.76, 0.68), shopFrame);
      plaster = mix(plaster, mix(vec3(0.14, 0.18, 0.22), vec3(0.32, 0.4, 0.46), gfy), shop * (1.0 - entry));
      plaster = mix(plaster, vec3(0.76, 0.72, 0.66), shopMullion * (1.0 - entry));
      plaster = mix(plaster, vec3(0.28, 0.16, 0.1), entry);
      vec3 awningCol = mix(vec3(0.52, 0.2, 0.16), vec3(0.16, 0.3, 0.26), step(0.5, fract(vSeed * 3.1)));
      plaster = mix(plaster, awningCol, awning);
      float course = 1.0 - smoothstep(0.03, 0.07, fy);
      plaster *= mix(1.0, 0.74, course);
      plaster *= vec3(1.06, 1.0, 0.92);
      float cornice = smoothstep(0.84, 0.9, fy) * (1.0 - ground);
      plaster = mix(plaster, vec3(0.86, 0.8, 0.7), cornice * 0.72);
      float balcony = (1.0 - ground) * step(2.5, style) * smoothstep(0.08, 0.12, fy) * (1.0 - smoothstep(0.2, 0.24, fy)) * smoothstep(0.18, 0.24, nx) * (1.0 - smoothstep(0.76, 0.82, nx));
      plaster = mix(plaster, vec3(0.42, 0.4, 0.38), balcony * 0.65);
      float plinth = ground * (1.0 - smoothstep(0.08, 0.16, gfy));
      plaster = mix(plaster, plaster * vec3(0.6, 0.56, 0.5), plinth);
      float recess = pane * painted * (0.12 + 0.1 * (1.0 - fy));
      plaster *= 1.0 - recess;
      float id = floor((vFacadeUv.x + shift) / cell) * 17.0 + floor(vFacadeUv.y * 9.0) + vSeed * 40.0;
      float lit = step(0.55, fract(sin(id * 127.13) * 43758.5453));
      diffuseColor.rgb = plaster + vec3(1.0, 0.62, 0.28) * pane * painted * lit * nightGlow * 2.4;`,
    );
}

function convexHull(ring) {
  const pts = ring.map((p) => [p[0], p[1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return null;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  const hull = lower.concat(upper);
  return hull.length >= 3 ? hull : null;
}

function convexOpen(ring) {
  let sign = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const c = ring[(i + 2) % ring.length];
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(cross) < 1.2) continue;
    const s = Math.sign(cross);
    if (!sign) sign = s;
    else if (s !== sign) return false;
  }
  return sign !== 0;
}

function pyramidRoof(ring, sample, top, rise) {
  const [cx, cz] = ringCentroid(ring);
  const yc = sample(cx, cz) + top + rise;
  const positions = [];
  const normals = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const ya = sample(a[0], a[1]) + top;
    const yb = sample(b[0], b[1]) + top;
    let p0 = [a[0], ya, a[1]];
    let p1 = [b[0], yb, b[1]];
    let p2 = [cx, yc, cz];
    const abx = p1[0] - p0[0];
    const abz = p1[2] - p0[2];
    const acx = p2[0] - p0[0];
    const acz = p2[2] - p0[2];
    if (abz * acx - abx * acz < 0) {
      const swap = p1;
      p1 = p2;
      p2 = swap;
    }
    const ux = p1[0] - p0[0];
    const uy = p1[1] - p0[1];
    const uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0];
    const vy = p2[1] - p0[1];
    const vz = p2[2] - p0[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    positions.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
    for (let k = 0; k < 3; k++) normals.push(nx / len, ny / len, nz / len);
  }
  return positions.length ? { positions, normals } : null;
}

const facadeMaps = { plaster: null, roof: null };
let reliefFacades = false;

export function setReliefFacades(on) {
  reliefFacades = Boolean(on);
}

function fallbackWaterMap() {
  const texture = new THREE.DataTexture(new Uint8Array([128, 160, 180, 255]), 1, 1);
  texture.needsUpdate = true;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

function facadeMaterial(color) {
  const material = new THREE.MeshStandardMaterial({ color, roughness: 0.84, metalness: 0.03, side: THREE.DoubleSide });
  material.shadowSide = THREE.DoubleSide;
  if (facadeMaps.plaster) {
    material.onBeforeCompile = facadeOnBeforeCompile;
    material.customProgramCacheKey = () => (reliefFacades ? 'usti-facade-v28-relief' : 'usti-facade-v28-pbr');
  }
  return material;
}

function roofMaterial(color) {
  const material = new THREE.MeshStandardMaterial({ color, roughness: 0.72, metalness: 0.04, side: THREE.DoubleSide });
  material.shadowSide = THREE.DoubleSide;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.roofMap = { value: facadeMaps.roof };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRoofPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvRoofPos = transformed;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRoofPos;\nuniform sampler2D roofMap;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 tile = texture2D(roofMap, vRoofPos.xz * 0.42).rgb;
        vec3 tileFar = texture2D(roofMap, vRoofPos.xz * 0.17 + vec2(0.21, 0.08)).rgb;
        diffuseColor.rgb *= mix(vec3(0.38), vec3(1.34), mix(tile, tileFar, 0.22));`,
      );
  };
  material.customProgramCacheKey = () => 'usti-roof-v9-pbr';
  return material;
}

function landmarkKey(tags) {
  const id = Number(tags.osmId);
  if (LANDMARKS[id]) return LANDMARKS[id];
  const kind = String(tags.building || '');
  const name = String(tags.name || '');
  if (kind === 'cathedral' || /katedr|nanebevzet/i.test(name)) return 'cathedral';
  if (kind === 'church' || /kostel|chrám|chram/i.test(name)) return /pavla/i.test(name) ? 'pavel' : 'vojtech';
  return null;
}

function towerPoint(outer) {
  const [cx, cz] = ringCentroid(outer);
  let far = outer[0];
  let best = -1;
  for (const point of outer) {
    const dist = (point[0] - cx) ** 2 + (point[1] - cz) ** 2;
    if (dist > best) {
      best = dist;
      far = point;
    }
  }
  return [cx * 0.64 + far[0] * 0.36, cz * 0.64 + far[1] * 0.36];
}

function styledFacade(style, name) {
  const material = new THREE.MeshStandardMaterial({ color: style.color, roughness: 0.7, metalness: 0.06, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.nightGlow = nightGlow;
    shader.uniforms.uCell = { value: style.cell };
    shader.uniforms.uMode = { value: style.mode };
    shader.uniforms.uGlow = { value: style.glow };
    shader.uniforms.uGlass = { value: new THREE.Vector3(...style.glass) };
    shader.uniforms.uTrim = { value: new THREE.Vector3(...style.trim) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <uv_pars_vertex>', '#include <uv_pars_vertex>\nvarying vec2 vFacadeUv;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvFacadeUv = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <uv_pars_fragment>',
        '#include <uv_pars_fragment>\nvarying vec2 vFacadeUv;\nuniform float nightGlow;\nuniform float uCell;\nuniform float uMode;\nuniform float uGlow;\nuniform vec3 uGlass;\nuniform vec3 uTrim;',
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float nx = mod(vFacadeUv.x, uCell) / uCell;
        float fy = uMode > 3.5 ? clamp(vFacadeUv.y, 0.0, 1.0) : fract(vFacadeUv.y);
        float aa = 0.02;
        float pane = smoothstep(0.22 - aa, 0.22 + aa, nx) * (1.0 - smoothstep(0.78 - aa, 0.78 + aa, nx)) * smoothstep(0.26 - aa, 0.26 + aa, fy) * (1.0 - smoothstep(0.76 - aa, 0.76 + aa, fy));
        if (uMode > 0.5 && uMode < 1.5) {
          float arch = smoothstep(0.62, 0.9, fy) * 0.1;
          pane = smoothstep(0.32 + arch - aa, 0.32 + arch + aa, nx) * (1.0 - smoothstep(0.68 - arch - aa, 0.68 - arch + aa, nx)) * smoothstep(0.14 - aa, 0.14 + aa, fy) * (1.0 - smoothstep(0.9 - aa, 0.9 + aa, fy));
        }
        if (uMode > 1.5 && uMode < 2.5) pane = smoothstep(0.06, 0.1, nx) * (1.0 - smoothstep(0.9, 0.94, nx)) * smoothstep(0.1, 0.14, fy) * (1.0 - smoothstep(0.78, 0.82, fy));
        if (uMode > 2.5 && uMode < 3.5) pane = smoothstep(0.08, 0.12, nx) * (1.0 - smoothstep(0.88, 0.92, nx)) * smoothstep(0.42, 0.48, fy) * (1.0 - smoothstep(0.78, 0.84, fy));
        if (uMode > 3.5) {
          float lancetX = abs(nx - 0.5);
          float shaft = (1.0 - smoothstep(0.12, 0.16, lancetX)) * smoothstep(0.34, 0.4, fy) * (1.0 - smoothstep(0.7, 0.76, fy));
          float tip = (1.0 - smoothstep(0.02, 0.08, lancetX - (0.86 - fy) * 0.7)) * smoothstep(0.7, 0.74, fy) * (1.0 - smoothstep(0.86, 0.9, fy));
          pane = max(shaft, tip);
        }
        float frame = smoothstep(0.14, 0.18, nx) * (1.0 - smoothstep(0.82, 0.86, nx)) * smoothstep(0.18, 0.22, fy) * (1.0 - smoothstep(0.8, 0.84, fy)) * (1.0 - pane);
        if (uMode > 0.5 && uMode < 1.5) frame = smoothstep(0.26, 0.3, nx) * (1.0 - smoothstep(0.7, 0.74, nx)) * smoothstep(0.1, 0.14, fy) * (1.0 - smoothstep(0.9, 0.94, fy)) * (1.0 - pane);
        if (uMode > 3.5) frame = (1.0 - pane) * (1.0 - smoothstep(0.14, 0.2, abs(nx - 0.5))) * smoothstep(0.3, 0.36, fy) * (1.0 - smoothstep(0.88, 0.93, fy));
        float mullion = pane * ((1.0 - smoothstep(0.012, 0.028, abs(nx - 0.5))) + (1.0 - smoothstep(0.012, 0.028, abs(fy - 0.52))));
        if (uMode > 3.5) mullion = pane * (1.0 - smoothstep(0.01, 0.03, abs(nx - 0.5)));
        float cornice = smoothstep(0.82, 0.9, fy);
        float base = 1.0 - smoothstep(0.0, 0.16, fy);
        float ashlar = max(step(0.5, uMode) * (1.0 - step(1.5, uMode)), step(3.5, uMode));
        float course = ashlar * (1.0 - smoothstep(0.035, 0.08, fract(vFacadeUv.y * (uMode > 3.5 ? 16.0 : 2.4))));
        float joint = ashlar * step(3.5, uMode) * (1.0 - smoothstep(0.03, 0.07, fract(vFacadeUv.x * 0.55 + floor(vFacadeUv.y * 16.0) * 0.5)));
        vec3 tone = diffuseColor.rgb * (0.96 + 0.06 * fract(sin(dot(floor(vFacadeUv * 18.0), vec2(12.9898, 78.233))) * 43758.5453));
        tone = mix(tone, tone * vec3(0.82, 0.76, 0.66), course * (uMode > 3.5 ? 0.7 : 0.45));
        tone = mix(tone, tone * vec3(0.78, 0.72, 0.62), joint * 0.55);
        tone = mix(tone, uTrim, frame);
        vec3 glassTone = mix(uGlass, uGlass * 1.55 + vec3(0.16, 0.2, 0.24), fy);
        glassTone += vec3(0.12, 0.16, 0.18) * smoothstep(0.55, 0.95, fy);
        tone = mix(tone, glassTone, pane);
        tone = mix(tone, uTrim * 0.92, mullion);
        tone = mix(tone, uTrim, cornice);
        tone *= mix(1.0, 0.78, base * 0.7);
        if (uMode > 2.5 && uMode < 3.5) {
          float bay = smoothstep(0.16, 0.22, nx) * (1.0 - smoothstep(0.78, 0.84, nx));
          float band = bay * smoothstep(0.4, 0.46, fy) * (1.0 - smoothstep(0.7, 0.76, fy));
          vec3 glassBand = mix(vec3(0.32, 0.4, 0.46), vec3(0.55, 0.64, 0.7), fy);
          glassBand += vec3(0.1, 0.12, 0.14) * smoothstep(0.55, 0.95, fy);
          tone = mix(vec3(0.93, 0.94, 0.95), glassBand, band);
          float rail = (1.0 - smoothstep(0.012, 0.03, abs(fy - 0.36))) + (1.0 - smoothstep(0.012, 0.03, abs(fy - 0.8)));
          tone = mix(tone, vec3(0.78, 0.8, 0.82), min(1.0, rail));
          float pier = 1.0 - smoothstep(0.018, 0.04, abs(nx - 0.5));
          tone = mix(tone, vec3(0.94, 0.95, 0.96), pier * 0.55);
          float plinth = 1.0 - smoothstep(0.0, 0.12, fy);
          tone = mix(tone, vec3(0.42, 0.4, 0.36), plinth);
        }
        float id = floor(vFacadeUv.x / max(uCell, 0.2)) * 19.0 + floor(vFacadeUv.y * 8.0);
        float lit = step(0.52, fract(sin(id * 91.17) * 43758.5453));
        diffuseColor.rgb = tone + vec3(1.0, 0.48, 0.08) * pane * lit * nightGlow * uGlow * 2.8;`,
      );
  };
  material.shadowSide = THREE.DoubleSide;
  material.customProgramCacheKey = () => `usti-landmark-${name}-pbr-v9`;
  return material;
}

const CAFE_GARDEN = {
  name: "C'UP",
  // Palachova side of the house, in the strip between that wall and the roadway.
  lon: 14.0274680,
  lat: 50.6657236,
  yaw: 0.8669,
};

function addCafeGarden(group, sample, projector) {
  const [x, z] = projector.toLocal(CAFE_GARDEN.lon, CAFE_GARDEN.lat);
  if (x < projector.minX + 4 || x > projector.maxX - 4 || z < projector.minZ + 4 || z > projector.maxZ - 4) return null;
  const y = sample(x, z);
  const root = new THREE.Group();
  root.name = 'cafe-garden';
  root.position.set(x, y, z);
  root.rotation.y = CAFE_GARDEN.yaw;

  const wood = new THREE.MeshLambertMaterial({ color: 0x8d5a34 });
  const top = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.07, 0.9), wood);
  top.position.y = 0.74;
  root.add(top);
  const legGeo = new THREE.BoxGeometry(0.08, 0.7, 0.08);
  for (const [lx, lz] of [[-1.05, -0.32], [1.05, -0.32], [-1.05, 0.32], [1.05, 0.32]]) {
    const leg = new THREE.Mesh(legGeo, wood);
    leg.position.set(lx, 0.35, lz);
    root.add(leg);
  }

  const shirts = [0x3c6eae, 0xc4553a, 0x3d8b5f, 0xd4a24a, 0x6a4c93, 0x2f6f8f, 0xb85c38, 0x355e78];
  const hairs = [0x3a2c24, 0x1c140f, 0x6b4a32, 0x2a211c, 0x4a3428, 0x111111, 0x8a6844, 0x241810];
  const seats = [
    [-0.78, 0.86, 0],
    [0, 0.86, 0],
    [0.78, 0.86, 0],
    [-0.78, -0.86, Math.PI],
    [0, -0.86, Math.PI],
    [0.78, -0.86, Math.PI],
    [1.55, 0, Math.PI / 2],
    [-1.55, 0, -Math.PI / 2],
  ];
  seats.forEach(([sx, sz, rot], i) => {
    const guest = makeSeatedGuest(shirts[i], hairs[i]);
    guest.position.set(sx, 0, sz);
    guest.rotation.y = rot;
    root.add(guest);
  });
  group.add(root);
  return { name: CAFE_GARDEN.name, x, y: y + 2.5, z };
}

function makeSeatedGuest(shirtColor, hairColor) {
  const skin = new THREE.MeshLambertMaterial({ color: 0xd2a679 });
  const hair = new THREE.MeshLambertMaterial({ color: hairColor });
  const shirt = new THREE.MeshLambertMaterial({ color: shirtColor });
  const pants = new THREE.MeshLambertMaterial({ color: 0x2a3644 });
  const chairMat = new THREE.MeshLambertMaterial({ color: 0x6e4a30 });
  const cupMat = new THREE.MeshLambertMaterial({ color: 0xf7f4ee });
  const coffee = new THREE.MeshLambertMaterial({ color: 0x4a2e22 });
  const guest = new THREE.Group();

  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.05, 0.42), chairMat);
  seat.position.set(0, 0.46, 0.06);
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.46, 0.05), chairMat);
  back.position.set(0, 0.7, 0.26);
  guest.add(seat, back);

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.36, 0.16), shirt);
  torso.position.set(0, 0.86, 0.02);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.16), skin);
  head.position.set(0, 1.16, 0.01);
  const cap = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.06, 0.17), hair);
  cap.position.set(0, 1.26, 0.01);
  guest.add(torso, head, cap);

  const thighL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.34), pants);
  thighL.position.set(-0.09, 0.5, -0.16);
  const thighR = thighL.clone();
  thighR.position.x = 0.09;
  const shinL = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.32, 0.09), pants);
  shinL.position.set(-0.09, 0.28, -0.32);
  const shinR = shinL.clone();
  shinR.position.x = 0.09;
  const footL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.05, 0.16), new THREE.MeshLambertMaterial({ color: 0x241c18 }));
  footL.position.set(-0.09, 0.08, -0.36);
  const footR = footL.clone();
  footR.position.x = 0.09;
  guest.add(thighL, thighR, shinL, shinR, footL, footR);

  const armL = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.08, 0.28), shirt);
  armL.position.set(-0.2, 0.78, -0.16);
  const armR = armL.clone();
  armR.position.x = 0.2;
  guest.add(armL, armR);

  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.03, 0.07, 8), cupMat);
  cup.position.set(0.12, 0.8, -0.58);
  const drink = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.015, 8), coffee);
  drink.position.set(0.12, 0.83, -0.58);
  guest.add(cup, drink);
  return guest;
}

function streetEdge(ring, roads) {
  let best = null;
  let longest = 0;
  let longestIndex = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len > longest) {
      longest = len;
      longestIndex = i;
    }
    if (len < 2.2) continue;
    const mx = (a[0] + b[0]) / 2;
    const mz = (a[1] + b[1]) / 2;
    const hit = roads.query(mx, mz, 36);
    if (!hit) continue;
    const nx = dz / len;
    const nz = -dx / len;
    const vx = hit.x - mx;
    const vz = hit.z - mz;
    const dist = Math.hypot(vx, vz) || 1;
    if ((vx * nx + vz * nz) / dist < 0.2) continue;
    const score = dist - Math.min(len, 22) * 0.03;
    if (!best || score < best.score) best = { index: i, score };
  }
  return best ? best.index : longestIndex;
}

function queryBlockers(blockers) {
  const size = 32;
  const bins = new Map();
  for (const block of blockers) {
    if (!block.blocksWalk || block.kind === 'water') continue;
    const x0 = Math.floor(block.minX / size);
    const x1 = Math.floor(block.maxX / size);
    const z0 = Math.floor(block.minZ / size);
    const z1 = Math.floor(block.maxZ / size);
    for (let ix = x0; ix <= x1; ix++) {
      for (let iz = z0; iz <= z1; iz++) {
        const key = `${ix},${iz}`;
        if (!bins.has(key)) bins.set(key, []);
        bins.get(key).push(block);
      }
    }
  }
  return (x, z) => {
    const list = bins.get(`${Math.floor(x / size)},${Math.floor(z / size)}`);
    if (!list) return false;
    for (const block of list) {
      if (
        x >= block.minX
        && x <= block.maxX
        && z >= block.minZ
        && z <= block.maxZ
        && pointInRing(x, z, block.outer)
      ) {
        return true;
      }
    }
    return false;
  };
}

function drapeFlat(flat, sample, lift, parts, blocked, holdBank = false, roadCover = null) {
  const positions = [];
  const normals = [];
  const cell = 2.2;
  const grid = new Map();
  if (holdBank) {
    for (let i = 0; i < flat.length; i += 2) {
      const x = flat[i];
      const z = flat[i + 1];
      const y = sample(x, z) + lift;
      const key = `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
      const prev = grid.get(key);
      if (prev == null || y > prev) grid.set(key, y);
    }
  }
  const roadYAt = (x, z) => {
    const cover = roadCover?.covered;
    const rc = roadCover?.cell;
    if (!cover || !rc) return null;
    const ix = Math.floor(x / rc);
    const iz = Math.floor(z / rc);
    let best = null;
    let bestD = 8.5;
    for (let dx = -8; dx <= 8; dx++) {
      for (let dz = -8; dz <= 8; dz++) {
        const rec = cover.get(`${ix + dx},${iz + dz}`);
        if (!rec) continue;
        const d = Math.hypot(x - rec.x, z - rec.z);
        if (d < bestD) {
          bestD = d;
          best = rec.y;
        }
      }
    }
    return best;
  };
  const yAt = (x, z) => {
    const roadY = roadYAt(x, z);
    if (Number.isFinite(roadY)) return roadY + 0.04;
    if (!holdBank) return sample(x, z) + lift;
    const ix = Math.floor(x / cell);
    const iz = Math.floor(z / cell);
    let high = sample(x, z) + lift;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const y = grid.get(`${ix + dx},${iz + dz}`);
        if (y != null && y > high) high = y;
      }
    }
    return high;
  };
  for (let i = 0; i < flat.length; i += 6) {
    const tri = [];
    for (let k = 0; k < 3; k++) {
      const x = flat[i + k * 2];
      const z = flat[i + k * 2 + 1];
      tri.push([x, yAt(x, z), z]);
    }
    const mx = (tri[0][0] + tri[1][0] + tri[2][0]) / 3;
    const mz = (tri[0][2] + tri[1][2] + tri[2][2]) / 3;
    if (blocked?.(mx, mz)) continue;
    let [a, b, c] = tri;
    const abx = b[0] - a[0];
    const abz = b[2] - a[2];
    const acx = c[0] - a[0];
    const acz = c[2] - a[2];
    if (abz * acx - abx * acz < 0) {
      const swap = b;
      b = c;
      c = swap;
    }
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    if (ny < 0.55) continue;
    const spanY = Math.max(a[1], b[1], c[1]) - Math.min(a[1], b[1], c[1]);
    if (spanY > 1.35) continue;
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    for (let k = 0; k < 3; k++) normals.push(nx, ny, nz);
  }
  if (positions.length) parts.push({ positions, normals });
}

function coverIndex(polys) {
  const cell = 48;
  const grid = new Map();
  polys.forEach((poly, index) => {
    const minIx = Math.floor(poly.minX / cell);
    const maxIx = Math.floor(poly.maxX / cell);
    const minIz = Math.floor(poly.minZ / cell);
    const maxIz = Math.floor(poly.maxZ / cell);
    for (let ix = minIx; ix <= maxIx; ix++) {
      for (let iz = minIz; iz <= maxIz; iz++) {
        const key = `${ix},${iz}`;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(index);
      }
    }
  });
  return function blocked(x, z) {
    const list = grid.get(`${Math.floor(x / cell)},${Math.floor(z / cell)}`) || [];
    for (const index of list) {
      const poly = polys[index];
      if (!pointInRing(x, z, poly.outer)) continue;
      let hole = false;
      for (const h of poly.holes) {
        if (pointInRing(x, z, h)) {
          hole = true;
          break;
        }
      }
      if (!hole) return true;
    }
    return false;
  };
}

function treeUnit(salt, x, z) {
  let h = Math.imul((Math.round(x * 10) ^ Math.imul(Math.round(z * 10), 0x9e3779b1) ^ salt) >>> 0, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h >>> 0) / 4294967296;
}

function canopyGeometry() {
  const blob = (x, y, z, sx, sy, sz) => {
    const geo = new THREE.IcosahedronGeometry(1, 1);
    geo.scale(sx, sy, sz);
    geo.translate(x, y, z);
    return geo;
  };
  const merged = mergeGeometries([
    blob(0, 0.55, 0, 1.05, 0.78, 1.0),
    blob(0.42, 0.78, 0.18, 0.68, 0.52, 0.64),
    blob(-0.38, 0.7, -0.22, 0.64, 0.5, 0.6),
    blob(0.08, 1.12, -0.04, 0.52, 0.42, 0.5),
  ], false);
  merged.computeVertexNormals();
  return merged;
}

function addTrees(group, data, projector, sample, roads, blockers) {
  const blocked = coverIndex(blockers);
  const points = [];
  const occupied = new Set();
  const claim = (x, z) => {
    const key = `${Math.round(x / 3.2)},${Math.round(z / 3.2)}`;
    if (occupied.has(key)) return false;
    occupied.add(key);
    return true;
  };
  const place = (x, z, extra) => {
    if (x < projector.minX + 3 || x > projector.maxX - 3 || z < projector.minZ + 3 || z > projector.maxZ - 3) return;
    const hit = roads.query(x, z, 28);
    if (hit && hit.dist < hit.half + extra) return;
    if (blocked(x, z)) return;
    if (!claim(x, z)) return;
    const roll = treeUnit(1, x, z);
    points.push({
      x,
      z,
      y: sample(x, z),
      scale: 0.82 + roll * 0.55,
      rot: treeUnit(2, x, z) * Math.PI * 2,
      tint: treeUnit(3, x, z),
    });
  };
  // Sidewalk rhythm: trees just outside the carriageway every ~18 m (41501-like spacing).
  // Skip building blockers here — footprints often hug the curb and would wipe the row.
  for (const seg of roads.segs || []) {
    const dx = seg.b[0] - seg.a[0];
    const dz = seg.b[1] - seg.a[1];
    const len = Math.hypot(dx, dz);
    if (len < 8) continue;
    const tx = dx / len;
    const tz = dz / len;
    const nx = -tz;
    const nz = tx;
    const step = 18;
    for (let d = 5; d < len - 3; d += step) {
      const cx = seg.a[0] + tx * d;
      const cz = seg.a[1] + tz * d;
      const sides = len > 24 ? [1, -1] : [treeUnit(10, cx, cz) > 0.5 ? 1 : -1];
      for (const side of sides) {
        const ox = cx + nx * (seg.half + 1.55) * side;
        const oz = cz + nz * (seg.half + 1.55) * side;
        if (ox < projector.minX + 3 || ox > projector.maxX - 3 || oz < projector.minZ + 3 || oz > projector.maxZ - 3) continue;
        const hit = roads.query(ox, oz, 20);
        if (!hit || hit.dist < hit.half + 0.7 || hit.dist > hit.half + 3.4) continue;
        if (!claim(ox, oz)) continue;
        const roll = treeUnit(1, ox, oz);
        points.push({
          x: ox,
          z: oz,
          y: sample(ox, oz),
          scale: 0.78 + roll * 0.5,
          rot: treeUnit(2, ox, oz) * Math.PI * 2,
          tint: treeUnit(3, ox, oz),
        });
      }
    }
  }
  const box = [projector.minX, projector.minZ, projector.maxX, projector.maxZ];
  const scatterArea = (feature, spacing) => {
    eachPolygon(feature.geometry, (coords) => {
      if (!coords?.[0]) return;
      const outer = orient(clipPolygon(projectRing(coords[0], projector), ...box), true);
      if (!outer) return;
      const holes = [];
      for (let i = 1; i < coords.length; i++) {
        const hole = orient(clipPolygon(projectRing(coords[i], projector), ...box), false);
        if (hole) holes.push(hole);
      }
      const area = Math.abs(signedArea(outer));
      if (area < 80) return;
      let step = spacing;
      if (area / (step * step) > 620) step = Math.sqrt(area / 620);
      const bounds = polygonBounds([outer]);
      for (let x = bounds.minX + step * 0.5; x < bounds.maxX; x += step) {
        for (let z = bounds.minZ + step * 0.5; z < bounds.maxZ; z += step) {
          const jx = x + (treeUnit(4, x, z) - 0.5) * step * 0.7;
          const jz = z + (treeUnit(5, x, z) - 0.5) * step * 0.7;
          if (!pointInRing(jx, jz, outer)) continue;
          let hole = false;
          for (const ring of holes) {
            if (pointInRing(jx, jz, ring)) hole = true;
          }
          if (!hole) place(jx, jz, 4.4);
        }
      }
    });
  };
  for (const feature of data.trees?.features || []) {
    const tags = feature.properties || {};
    const geometry = feature.geometry;
    if (!geometry) continue;
    if (geometry.type === 'Point' && tags.natural === 'tree') {
      const [x, z] = projector.toLocal(geometry.coordinates[0], geometry.coordinates[1]);
      place(x, z, -0.35);
      continue;
    }
    if (geometry.type === 'LineString' && tags.natural === 'tree_row') {
      const local = projectRing(geometry.coordinates, projector);
      for (const part of clipPolyline(local, ...box)) {
        let acc = 6;
        for (let i = 1; i < part.length; i++) {
          const len = Math.hypot(part[i][0] - part[i - 1][0], part[i][1] - part[i - 1][1]);
          let walked = 0;
          while (acc + walked <= len) {
            const t = len ? (acc + walked) / len : 0;
            place(
              part[i - 1][0] + (part[i][0] - part[i - 1][0]) * t,
              part[i - 1][1] + (part[i][1] - part[i - 1][1]) * t,
              -0.2,
            );
            walked += 8;
          }
          acc = acc + walked - len;
        }
      }
      continue;
    }
    if (geometry.type === 'Polygon' || geometry.type === 'MultiPolygon') {
      const park = tags.leisure === 'park';
      const wood = tags.natural === 'wood' || tags.landuse === 'forest';
      if (park || wood) scatterArea(feature, park ? 8.2 : 11);
    }
  }
  for (const feature of data.landuse?.features || []) {
    if (feature.properties?.landuse === 'forest') scatterArea(feature, 11);
  }
  if (!points.length) return { count: 0, trunks: null, canopy: null, rings: null };
  // Slightly richer greens against muted plaster (town-skyline contrast).
  const greens = [0x7eae5c, 0x6a9a4e, 0x8fbf68, 0x5d8a46, 0x97c472, 0x749e52];
  const bark = data.barkMap || null;
  const leaf = data.leafMap || null;
  const trunkMat = new THREE.MeshLambertMaterial({ color: bark ? 0xffffff : 0x6a4b32, map: bark });
  const canopyMat = new THREE.MeshLambertMaterial({ color: 0xffffff, map: leaf });
  if (leaf) {
    canopyMat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
          vec4 sampledDiffuseColor = texture2D(map, vMapUv * 1.6);
          vec4 sampledFar = texture2D(map, vMapUv * 0.55 + vec2(0.19, 0.11));
          vec4 leafMix = mix(sampledDiffuseColor, sampledFar, 0.32);
          diffuseColor *= leafMix;
          diffuseColor.rgb *= 0.72 + leafMix.g * 0.48;
        #endif`,
      );
    };
    canopyMat.customProgramCacheKey = () => 'usti-canopy-leaf-v2';
  }
  const trunks = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.16, 0.24, 1, 7).translate(0, 0.5, 0),
    trunkMat,
    points.length,
  );
  const canopy = new THREE.InstancedMesh(
    canopyGeometry(),
    canopyMat,
    points.length,
  );
  const rings = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.62, 0.72, 0.1, 8).translate(0, 0.05, 0),
    new THREE.MeshLambertMaterial({ color: 0x3e2a18 }),
    points.length,
  );
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  points.forEach((point, index) => {
    const trunkH = 2.6 + point.scale * 1.5;
    const canopyH = 2.8 + point.scale * 1.7;
    const radius = 1.7 + point.scale * 1.15;
    dummy.rotation.set(0, point.rot, 0);
    dummy.position.set(point.x, point.y, point.z);
    dummy.scale.set(1, trunkH, 1);
    dummy.updateMatrix();
    trunks.setMatrixAt(index, dummy.matrix);
    dummy.position.y = point.y + trunkH * 0.86;
    dummy.scale.set(radius, canopyH, radius);
    dummy.updateMatrix();
    canopy.setMatrixAt(index, dummy.matrix);
    color.setHex(greens[Math.floor(point.tint * greens.length) % greens.length]);
    canopy.setColorAt(index, color);
    const ringR = 0.72 + point.scale * 0.28;
    dummy.position.set(point.x, point.y + 0.02, point.z);
    dummy.scale.set(ringR, 1, ringR);
    dummy.rotation.set(0, point.rot, 0);
    dummy.updateMatrix();
    rings.setMatrixAt(index, dummy.matrix);
  });
  trunks.instanceMatrix.needsUpdate = true;
  canopy.instanceMatrix.needsUpdate = true;
  rings.instanceMatrix.needsUpdate = true;
  if (canopy.instanceColor) canopy.instanceColor.needsUpdate = true;
  const grove = new THREE.Group();
  grove.name = 'trees';
  grove.add(trunks, canopy, rings);
  group.add(grove);
  trunks.userData.fullCount = points.length;
  canopy.userData.fullCount = points.length;
  rings.userData.fullCount = points.length;
  return { count: points.length, trunks, canopy, rings };
}

function plazaMaterial() {
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.86,
    metalness: 0.04,
    side: THREE.DoubleSide,
    shadowSide: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <uv_pars_vertex>', '#include <uv_pars_vertex>\nvarying vec2 vPlaza;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvPlaza = position.xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <uv_pars_fragment>', '#include <uv_pars_fragment>\nvarying vec2 vPlaza;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec2 p = vPlaza;
        float bandX = 1.0 - smoothstep(0.22, 0.55, abs(fract(p.x / 6.8 + 0.15) - 0.5) * 6.8);
        float bandZ = 1.0 - smoothstep(0.2, 0.5, abs(fract(p.y / 8.6) - 0.5) * 8.6);
        float band = max(bandX * 0.85, bandZ);
        vec2 cell = vec2(0.24, 0.17);
        vec2 g = p / cell;
        g.x += mod(floor(g.y), 2.0) * 0.5;
        vec2 id = floor(g);
        vec2 f = fract(g);
        float edge = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y));
        float joint = 1.0 - smoothstep(0.035, 0.09, edge);
        float n = fract(sin(dot(id, vec2(12.9898, 78.233))) * 43758.5453);
        vec3 basalt = mix(vec3(0.15, 0.16, 0.17), vec3(0.29, 0.3, 0.31), n);
        basalt *= 0.9 + 0.1 * fract(sin(dot(p, vec2(4.7, 2.9))) * 19341.17);
        vec3 granite = mix(vec3(0.58, 0.56, 0.5), vec3(0.72, 0.69, 0.62), n);
        vec3 col = mix(basalt, granite, clamp(band, 0.0, 1.0));
        col *= 1.0 - joint * mix(0.42, 0.16, band);
        diffuseColor.rgb *= col;`,
      );
  };
  material.customProgramCacheKey = () => 'usti-plaza-basalt-v1';
  return material;
}

function surfaceMaterial(texture, fallback, scale, key, offset = -3, lift = 0) {
  const material = new THREE.MeshStandardMaterial({
    color: texture ? 0xffffff : fallback,
    roughness: 0.9,
    metalness: 0.02,
    side: THREE.DoubleSide,
    shadowSide: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: offset,
    polygonOffsetUnits: offset,
  });
  if (!texture) return material;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.surfaceMap = { value: texture };
    shader.vertexShader = shader.vertexShader
      .replace('#include <uv_pars_vertex>', '#include <uv_pars_vertex>\nvarying vec2 vSurfUv;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>\nvSurfUv = position.xz * ${scale.toFixed(3)};`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_pars_fragment>', '#include <map_pars_fragment>\nuniform sampler2D surfaceMap;\nvarying vec2 vSurfUv;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 surf = texture2D(surfaceMap, vSurfUv).rgb;
        float grit = fract(sin(dot(floor(vSurfUv * 28.0), vec2(12.9898, 78.233))) * 43758.5453);
        vec3 surfB = texture2D(surfaceMap, vSurfUv * 0.37 + vec2(0.19, 0.07)).rgb;
        vec3 mixed = mix(surf, surfB, 0.18);
        mixed = mix(mixed, vec3(0.34, 0.35, 0.36), ${lift.toFixed(2)});
        diffuseColor.rgb *= mixed * (0.96 + grit * 0.08);`,
      );
  };
  material.customProgramCacheKey = () => `${key}-pbr-v10`;
  return material;
}

function onMapEdge(ax, az, bx, bz, box) {
  const [minX, minZ, maxX, maxZ] = box;
  const near = (value, limit) => Math.abs(value - limit) < 1.4;
  return (
    (near(ax, minX) && near(bx, minX))
    || (near(ax, maxX) && near(bx, maxX))
    || (near(az, minZ) && near(bz, minZ))
    || (near(az, maxZ) && near(bz, maxZ))
  );
}

function pushRibbon(positions, ax, az, bx, bz, ox, oz, sample, lift, cap = Infinity) {
  const y0 = Math.min(cap, sample(ax, az) + lift);
  const y1 = Math.min(cap, sample(bx, bz) + lift);
  const y2 = Math.min(cap, sample(bx + ox, bz + oz) + lift);
  const y3 = Math.min(cap, sample(ax + ox, az + oz) + lift);
  positions.push(ax, y0, az, bx, y1, bz, bx + ox, y2, bz + oz, ax, y0, az, bx + ox, y2, bz + oz, ax + ox, y3, az + oz);
}

function addShores(group, rings, sample, box, waterY = 0.9) {
  const gravel = [];
  const wet = [];
  const stone = [];
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 0.8) continue;
      if (onMapEdge(a[0], a[1], b[0], b[1], box)) continue;
      const pieces = Math.max(1, Math.ceil(len / 24));
      for (let s = 0; s < pieces; s++) {
        const t0 = s / pieces;
        const t1 = (s + 1) / pieces;
        const ax = a[0] + dx * t0;
        const az = a[1] + dz * t0;
        const bx = a[0] + dx * t1;
        const bz = a[1] + dz * t1;
        const ox = (dz / len) * 8.5;
        const oz = (-dx / len) * 8.5;
        pushRibbon(gravel, ax, az, bx, bz, ox, oz, sample, 0.12, waterY + 0.35);
        pushRibbon(wet, ax, az, bx, bz, (dz / len) * 2.8, (-dx / len) * 2.8, () => waterY, 0.02, waterY + 0.08);
        const ix = ox * 1.15;
        const iz = oz * 1.15;
        const yLand0 = sample(ax + ix, az + iz);
        const yLand1 = sample(bx + ix, bz + iz);
        if (yLand0 - waterY > 2.4 || yLand1 - waterY > 2.4) {
          stone.push(
            ax, waterY + 0.12, az,
            bx, waterY + 0.12, bz,
            bx + ix, yLand1 + 0.06, bz + iz,
            ax, waterY + 0.12, az,
            bx + ix, yLand1 + 0.06, bz + iz,
            ax + ix, yLand0 + 0.06, az + iz,
          );
        }
      }
    }
  }
  const make = (positions, color, factor) => {
    if (positions.length < 9) return;
    const normals = new Float32Array(positions.length);
    for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    group.add(
      new THREE.Mesh(
        geometry,
        new THREE.MeshLambertMaterial({
          color,
          side: THREE.DoubleSide,
          polygonOffset: true,
          polygonOffsetFactor: factor,
          polygonOffsetUnits: factor,
        }),
      ),
    );
  };
  make(gravel, 0xc6b59a, -2);
  make(wet, 0x5e6d66, -3);
  make(stone, 0x7a746c, -3);
}

export async function buildCity(data, projector, hooks = {}) {
  facadeMaps.plaster = data.plasterMap || null;
  facadeMaps.roof = data.roofMap || null;
  const tick = async (phase, done, total) => {
    if (!hooks.onSlice) return;
    await hooks.onSlice({ phase, done, total });
  };
  const { buildings, highways, water } = data;
  const sample = data.terrain?.sample || (() => 0);
  const roads = buildRoadGeometry(highways.features || [], projector);
  const carriageways = makeLineIndex(roads.centerlines);
  const wallBuckets = WALLS.map(() => ({ plain: [], windows: [] }));
  const roofBuckets = ROOFS.map(() => []);
  const extraWalls = new Map();
  const extraRoofs = new Map();
  const extraBucket = (map, color) => {
    if (!map.has(color)) map.set(color, []);
    return map.get(color);
  };
  const styledParts = Object.fromEntries(Object.keys(FACADE).map((name) => [name, { walls: [], roofs: [] }]));
  const doorParts = [];
  const corniceParts = [];
  const plinthParts = [];
  const facadeSegments = [];
  const walkParts = [];
  const asphaltParts = [];
  const paveParts = [];
  const markingParts = [];
  const curbParts = [];
  const waterParts = [];
  const parkParts = [];
  const blockers = [];
  const towers = [];
  const chimneys = [];
  const heroes = [];
  const buildingLabels = new Map();
  const streetLabels = new Map();
  const riverLabels = new Map();
  const shoreRings = [];
  const stats = { buildings: 0, skippedBuildings: 0, roads: 0, sidewalks: 0, water: 0, labels: 0, trees: 0 };
  const box = [projector.minX, projector.minZ, projector.maxX, projector.maxZ];

  for (const feature of buildings.features || []) {
    const tags = feature.properties || {};
    const top = buildingHeight(tags);
    const base = buildingBase(tags, top);
    const colorKey = String(tags.osmId ?? tags.name ?? '');
    const wallIndex = hashId(colorKey) % WALLS.length;
    const roofIndex = hashId(`${colorKey}:roof`) % ROOFS.length;
    const taggedWall = wallColorFor(tags, null);
    const taggedRoof = roofColorFor(tags, null);
    const name = niceName(tags.name);
    const styleName = landmarkKey(tags);
    let placed = false;
    eachPolygon(feature.geometry, (coords) => {
      if (!coords?.[0]) return;
      const outer = orient(clipPolygon(projectRing(coords[0], projector), ...box), true);
      if (!outer) return;
      const holes = [];
      for (let i = 1; i < coords.length; i++) {
        const hole = orient(clipPolygon(projectRing(coords[i], projector), ...box), false);
        if (hole) holes.push(hole);
      }
      const rows = styleName === 'cathedral' ? 1 : windowRows(tags, top, base);
      if (styleName && HERO_DETAIL.has(styleName)) {
        const [hx, hz] = ringCentroid(outer);
        const areaNow = Math.abs(signedArea(outer));
        const prevHero = heroes.find((item) => item.key === styleName);
        if (!prevHero || areaNow > prevHero.area) {
          const next = {
            key: styleName,
            tags,
            outer,
            holes,
            x: hx,
            z: hz,
            y: sample(hx, hz),
            top,
            area: areaNow,
          };
          if (prevHero) Object.assign(prevHero, next);
          else heroes.push(next);
        }
      }
      const church = styleName === 'cathedral' || styleName === 'pavel' || styleName === 'vojtech';
      const shell = church ? simplifyRing(outer, styleName === 'cathedral' ? 1.85 : 1.35) : outer;
      const strips = [];
      const seed = (hashId(colorKey) % 1000) / 1000;
      const outerWall = wallStrip(shell, sample, base, top, Math.max(1, rows), seed);
      if (outerWall) strips.push(outerWall);
      for (const hole of holes) {
        const innerWall = wallStrip(hole, sample, base, top, Math.max(1, rows), seed);
        if (innerWall) strips.push(innerWall);
      }
      const shape = String(tags['roof:shape'] || '');
      const area = Math.abs(signedArea(outer));
      let roofRing = convexOpen(shell) ? shell : null;
      if (!roofRing && !holes.length) {
        const hull = convexHull(shell);
        if (hull && Math.abs(signedArea(hull)) <= area * 1.42) roofRing = orient(hull, true);
      }
      const pitched = styleName !== 'cathedral' && !holes.length && top >= 5 && area >= 48 && shape !== 'flat' && shape !== 'skillion' && Boolean(roofRing);
      const roofTarget = styleName
        ? styledParts[styleName].roofs
        : taggedRoof
          ? extraBucket(extraRoofs, taggedRoof)
          : roofBuckets[roofIndex];
      if (pitched) {
        const rise = Math.min(5.2, Math.max(1.8, Math.sqrt(area) * 0.24));
        const hip = pyramidRoof(roofRing, sample, top, rise);
        if (hip) roofTarget.push(hip);
        if (area > 70 && hashId(`${colorKey}:chim`) % 3 !== 0) {
          const [cx, cz] = ringCentroid(shell);
          chimneys.push({
            x: cx + ((hashId(`${colorKey}:cx`) % 17) - 8) * 0.18,
            z: cz + ((hashId(`${colorKey}:cz`) % 17) - 8) * 0.18,
            y: sample(cx, cz) + top + rise * 0.42,
          });
        }
      } else if (styleName !== 'cathedral') {
        const roof = triangulate(shell, holes, 0, 1);
        if (roof) {
          const p = roof.positions;
          for (let i = 0; i < p.length; i += 3) p[i + 1] = sample(p[i], p[i + 2]) + top + 0.35;
          roofTarget.push(roof);
        }
      }
      const wallTarget = styleName
        ? styledParts[styleName].walls
        : taggedWall
          ? extraBucket(extraWalls, taggedWall)
          : rows > 0
            ? wallBuckets[wallIndex].windows
            : wallBuckets[wallIndex].plain;
      for (const strip of strips) wallTarget.push(strip);
      if (top >= 5.5) {
        const cornice = corniceStrip(shell, sample, base, top);
        if (cornice) corniceParts.push(cornice);
      }
      if (top >= 4.2) {
        const plinth = plinthStrip(shell, sample, base);
        if (plinth) plinthParts.push(plinth);
      }
      if (!styleName && rows > 0 && top - base > 4.5) {
        let acc = 0;
        for (let i = 0; i < shell.length; i++) {
          const a = shell[i];
          const b = shell[(i + 1) % shell.length];
          const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (len >= 2.2) {
            facadeSegments.push({
              ax: a[0],
              az: a[1],
              bx: b[0],
              bz: b[1],
              y0: sample(a[0], a[1]) + base,
              y1: sample(b[0], b[1]) + base,
              base,
              top,
              floors: Math.max(1, rows),
              seed,
              acc,
            });
          }
          acc += len;
        }
      }
      const door = doorStrip(shell, sample, base, top, streetEdge(shell, carriageways));
      if (door) doorParts.push(door);
      const closedOuter = outer.concat([outer[0]]);
      const closedHoles = holes.map((hole) => hole.concat([hole[0]]));
      const bounds = polygonBounds([closedOuter, ...closedHoles]);
      const [gx, gz] = ringCentroid(outer);
      blockers.push({
        outer: closedOuter,
        holes: closedHoles,
        top,
        groundY: sample(gx, gz),
        blocksWalk: true,
        blocksCamera: true,
        ...bounds,
      });
      if (styleName && FACADE[styleName]?.tower && area > 18) {
        const [tx, tz] = towerPoint(outer);
        towers.push({ x: tx, z: tz, y: sample(tx, tz), top, area, tower: FACADE[styleName].tower });
      }
      if (name) {
        const [cx, cz] = ringCentroid(outer);
        const area = Math.abs(signedArea(outer));
        const prev = buildingLabels.get(name);
        if (!prev || area > prev.area) {
          buildingLabels.set(name, { area, x: cx, z: cz, y: sample(cx, cz) + top + 2.4 });
        }
      }
      placed = true;
    });
    if (placed) stats.buildings += 1;
    else stats.skippedBuildings += 1;
    if (stats.buildings > 0 && stats.buildings % 400 === 0) {
      await tick('buildings', stats.buildings, (buildings.features || []).length);
    }
  }

  await tick('roads', 1, 1);
  const roadBlocked = queryBlockers(blockers);
  const skipSurface = (x, z) => roadBlocked(x, z);
  drapeFlat(roads.asphalt, sample, 0.04, asphaltParts, skipSurface);
  drapeFlat(roads.walk, sample, 0.04, walkParts, skipSurface);
  drapeFlat(roads.pave, sample, 0.04, paveParts, skipSurface);
  drapeFlat(roads.curbs || [], sample, 0.09, curbParts, skipSurface);
  drapeFlat(roads.markings || [], sample, 0.11, markingParts, skipSurface);
  stats.roads = roads.stats.chains;
  stats.sidewalks = roads.stats.sidewalkRuns;
  for (const label of roads.labels) rememberLine(streetLabels, label.name, label.pts, sample, 4.2);

  const basins = [];
  const riverHeights = [];
  for (const feature of water.features || []) {
    const tags = feature.properties || {};
    if (feature.geometry?.type === 'LineString') {
      const local = projectRing(feature.geometry.coordinates, projector);
      for (const part of clipPolyline(local, ...box)) rememberLine(riverLabels, tags.name, part, sample, 9);
    }
    eachPolygon(feature.geometry, (coords) => {
      if (!coords?.[0]) return;
      const outer = orient(clipPolygon(projectRing(coords[0], projector), ...box), true);
      if (!outer) return;
      const holes = [];
      for (let i = 1; i < coords.length; i++) {
        const hole = orient(clipPolygon(projectRing(coords[i], projector), ...box), false);
        if (hole) holes.push(hole);
      }
      const edge = densify(outer.concat([outer[0]]), 24);
      const samples = [];
      for (const p of edge) samples.push(sample(p[0], p[1]));
      samples.sort((a, b) => a - b);
      const level = samples.length ? samples[Math.max(0, Math.floor(samples.length * 0.18))] : 0.8;
      const river = tags.water === 'river' || tags.waterway === 'river' || /Labe|Bílina|Bilina/i.test(tags.name || '');
      if (river) riverHeights.push(level);
      basins.push({ outer, holes, y: level, river, name: tags.name || '' });
      if (river) shoreRings.push(outer);
      if (tags.name && feature.geometry?.type !== 'LineString') {
        rememberLine(riverLabels, tags.name, outer.concat([outer[0]]), sample, 9);
      }
    });
  }
  const riverY = riverHeights.length ? Math.min(...riverHeights) : 0.85;
  const riverBeds = [];
  for (const basin of basins) {
    if (!basin.river) continue;
    const bounds = polygonBounds([basin.outer]);
    for (let x = bounds.minX; x <= bounds.maxX; x += 18) {
      for (let z = bounds.minZ; z <= bounds.maxZ; z += 18) {
        if (!pointInRing(x, z, basin.outer)) continue;
        riverBeds.push(sample(x, z));
      }
    }
  }
  riverBeds.sort((a, b) => a - b);
  const bedHigh = riverBeds.length ? riverBeds[Math.min(riverBeds.length - 1, Math.floor(riverBeds.length * 0.97))] : riverY;
  // Keep the sheet above the channel bed and below the riverside park.
  const riverSurface = Math.max(riverY + 0.62, Math.min(bedHigh + 0.2, 1.72));
  for (const basin of basins) {
    basin.y = basin.river ? riverSurface : basin.y + 0.9;
    const holes = basin.holes;
    const flat = triangulate(
      densify(basin.outer.concat([basin.outer[0]]), 28).slice(0, -1),
      holes.map((hole) => densify(hole.concat([hole[0]]), 28).slice(0, -1)),
      basin.y,
      1,
    );
    if (flat) {
      const pos = flat.positions;
      for (let i = 1; i < pos.length; i += 3) pos[i] = basin.y;
      const nrm = flat.normals;
      for (let i = 0; i < nrm.length; i += 3) {
        nrm[i] = 0;
        nrm[i + 1] = 1;
        nrm[i + 2] = 0;
      }
      waterParts.push(flat);
      stats.water += 1;
    }
    const closedOuter = basin.outer.concat([basin.outer[0]]);
    const closedHoles = holes.map((hole) => hole.concat([hole[0]]));
    const bounds = polygonBounds([closedOuter, ...closedHoles]);
    blockers.push({
      outer: closedOuter,
      holes: closedHoles,
      top: basin.y,
      blocksWalk: true,
      blocksCamera: false,
      kind: 'water',
      ...bounds,
    });
  }
  const riverRings = basins.filter((basin) => basin.river).map((basin) => basin.outer);
  if (riverRings.length) {
    const nearRiver = (x, z, reach) => riverRings.some((ring) => {
      if (pointInRing(x, z, ring)) return true;
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i];
        const b = ring[(i + 1) % ring.length];
        if (distPointSeg(x, z, a[0], a[1], b[0], b[1]) < reach) return true;
      }
      return false;
    });
    const positions = [];
    const normals = [];
    const step = 8;
    const [minX, minZ, maxX, maxZ] = box;
    for (let x = minX; x < maxX; x += step) {
      for (let z = minZ; z < maxZ; z += step) {
        const cx = x + step * 0.5;
        const cz = z + step * 0.5;
        // Basin meshes already cover the OSM river. Fill only the dry channel beside them.
        if (riverRings.some((ring) => pointInRing(cx, cz, ring))) continue;
        if (sample(cx, cz) > riverSurface - 0.22 || !nearRiver(cx, cz, 28)) continue;
        const corners = [[x, z], [x + step, z], [x + step, z + step], [x, z + step]];
        if (corners.some(([px, pz]) => sample(px, pz) > riverSurface + 0.06)) continue;
        const y = riverSurface;
        positions.push(
          x, y, z, x + step, y, z, x + step, y, z + step,
          x, y, z, x + step, y, z + step, x, y, z + step,
        );
        for (let k = 0; k < 6; k++) normals.push(0, 1, 0);
      }
    }
    if (positions.length) {
      waterParts.push({ positions, normals });
      stats.water += 1;
    }
  }

  const areaLabels = [];
  const [startX, startZ] = data.startHint ? projector.toLocal(data.startHint.lon, data.startHint.lat) : [0, 0];
  for (const feature of data.landuse?.features || []) {
    const tags = feature.properties || {};
    const name = niceName(tags.name);
    if (!PARKISH.has(tags.landuse)) continue;
    let best = null;
    eachPolygon(feature.geometry, (coords) => {
      if (!coords?.[0]) return;
      const outer = orient(clipPolygon(projectRing(coords[0], projector), ...box), true);
      if (!outer) return;
      const area = Math.abs(signedArea(outer));
      if (name && (!best || area > best.area)) {
        const [x, z] = ringCentroid(outer);
        best = { area, x, z, y: sample(x, z) + 8 };
      }
        if (!pointInRing(startX, startZ, outer)) {
        const edge = densify(outer.concat([outer[0]]), 32);
        const flat = triangulate(edge.slice(0, -1), [], 0, 1);
        if (flat) parkParts.push(conformSurface(flat, sample, 0.06));
      }
    });
    if (best) areaLabels.push({ text: name, ...best });
  }

  await tick('merge', 1, 2);
  const group = new THREE.Group();
  group.name = 'city';

  WALLS.forEach((color, index) => {
    const windows = mergeList(wallBuckets[index].windows);
    if (windows) {
      const mesh = new THREE.Mesh(windows, facadeMaterial(color));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    const plain = mergeList(wallBuckets[index].plain);
    if (plain) {
      const plainMesh = new THREE.Mesh(plain, facadeMaterial(color));
      plainMesh.receiveShadow = true;
      group.add(plainMesh);
    }
  });
  ROOFS.forEach((color, index) => {
    const geometry = mergeList(roofBuckets[index]);
    if (!geometry) return;
    group.add(new THREE.Mesh(geometry, roofMaterial(color)));
  });
  for (const [color, parts] of extraWalls) {
    const geometry = mergeList(parts);
    if (geometry) group.add(new THREE.Mesh(geometry, facadeMaterial(color)));
  }
  for (const [color, parts] of extraRoofs) {
    const geometry = mergeList(parts);
    if (geometry) group.add(new THREE.Mesh(geometry, roofMaterial(color)));
  }
  const plinthGeo = mergeList(plinthParts);
  if (plinthGeo) {
    const plinthMesh = new THREE.Mesh(
      plinthGeo,
      new THREE.MeshStandardMaterial({ color: 0x8d8478, roughness: 0.9, metalness: 0.03, side: THREE.DoubleSide }),
    );
    plinthMesh.castShadow = true;
    plinthMesh.receiveShadow = true;
    group.add(plinthMesh);
  }
  const corniceGeo = mergeList(corniceParts);
  if (corniceGeo) {
    const corniceMesh = new THREE.Mesh(
      corniceGeo,
      new THREE.MeshStandardMaterial({ color: 0xd9d0c2, roughness: 0.74, metalness: 0.05, side: THREE.DoubleSide }),
    );
    corniceMesh.castShadow = true;
    corniceMesh.receiveShadow = true;
    group.add(corniceMesh);
  }
  for (const [name, parts] of Object.entries(styledParts)) {
    const style = FACADE[name];
    const walls = mergeList(parts.walls);
    if (walls) {
      const wallMesh = new THREE.Mesh(walls, styledFacade(style, name));
      wallMesh.castShadow = true;
      wallMesh.receiveShadow = true;
      group.add(wallMesh);
    }
    const roofs = mergeList(parts.roofs);
    if (roofs) {
      const roofMesh = new THREE.Mesh(roofs, roofMaterial(style.roof));
      roofMesh.castShadow = true;
      roofMesh.receiveShadow = true;
      group.add(roofMesh);
    }
  }
  const keptTowers = [];
  for (const tower of towers.sort((a, b) => b.area - a.area)) {
    if (keptTowers.some((kept) => Math.hypot(kept.x - tower.x, kept.z - tower.z) < 16)) continue;
    keptTowers.push(tower);
    const spire = tower.tower === 'spire';
    const brick = tower.tower === 'brick';
    const width = spire ? 3.6 : brick ? 5.4 : 4.6;
    const height = tower.top + (spire ? 26 : brick ? 18 : 15);
    const shaftColor = brick ? 0x7a342c : 0xe4d6c2;
    const capColor = brick ? 0x3c2826 : 0x5e3832;
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(width, height, width), new THREE.MeshLambertMaterial({ color: shaftColor }));
    shaft.position.set(tower.x, tower.y + height / 2, tower.z);
    const capH = spire ? 12 : 5.2;
    const cap = new THREE.Mesh(new THREE.ConeGeometry(width * (spire ? 0.62 : 0.78), capH, 4), new THREE.MeshLambertMaterial({ color: capColor }));
    cap.position.set(tower.x, tower.y + height + capH / 2, tower.z);
    cap.rotation.y = Math.PI / 4;
    const band = new THREE.Mesh(
      new THREE.BoxGeometry(width * 1.04, 0.45, width * 1.04),
      new THREE.MeshLambertMaterial({ color: brick ? 0x2c1c1a : 0x4a4038 }),
    );
    band.position.set(tower.x, tower.y + height * 0.72, tower.z);
    group.add(shaft, cap, band);
  }
  addShores(group, shoreRings, sample, box, riverY);
  const doors = geometryFromParts(doorParts);
  if (doors) {
    group.add(new THREE.Mesh(doors, new THREE.MeshStandardMaterial({ color: 0x6a422c, roughness: 0.62, metalness: 0.04, side: THREE.DoubleSide })));
  }
  if (chimneys.length) {
    const stack = new THREE.BoxGeometry(0.42, 1.15, 0.42);
    stack.translate(0, 0.55, 0);
    const cap = new THREE.BoxGeometry(0.52, 0.1, 0.52);
    cap.translate(0, 1.16, 0);
    const chimneyGeo = mergeGeometries([stack, cap], false);
    const chimneyMesh = new THREE.InstancedMesh(
      chimneyGeo,
      new THREE.MeshStandardMaterial({ color: 0x8a5a48, roughness: 0.86, metalness: 0.04 }),
      chimneys.length,
    );
    const dummy = new THREE.Object3D();
    chimneys.forEach((item, index) => {
      dummy.position.set(item.x, item.y, item.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      chimneyMesh.setMatrixAt(index, dummy.matrix);
    });
    chimneyMesh.instanceMatrix.needsUpdate = true;
    chimneyMesh.castShadow = true;
    chimneyMesh.name = 'chimneys';
    group.add(chimneyMesh);
  }

  const parks = geometryFromParts(parkParts);
  if (parks) {
    const parkMesh = new THREE.Mesh(parks, surfaceMaterial(data.grassMap, 0x4d6840, 0.86, 'usti-grass-v7', -1));
    parkMesh.name = 'parks';
    parkMesh.renderOrder = 1;
    group.add(parkMesh);
  }
  const plazaMesh = geometryFromParts(paveParts);
  if (plazaMesh) {
    const plazaObject = new THREE.Mesh(plazaMesh, plazaMaterial());
    plazaObject.name = 'plaza';
    plazaObject.renderOrder = 1;
    group.add(plazaObject);
  }
  const walkMesh = geometryFromParts(walkParts);
  if (walkMesh) {
    const walkObject = new THREE.Mesh(walkMesh, surfaceMaterial(data.paveMap, 0xb7aa96, 0.55, 'usti-walk-v9', -3));
    walkObject.name = 'sidewalk';
    walkObject.renderOrder = 2;
    group.add(walkObject);
  }
  const asphalt = geometryFromParts(asphaltParts);
  if (asphalt) {
    const asphaltMesh = new THREE.Mesh(asphalt, surfaceMaterial(data.asphaltMap, 0x3a4048, 0.38, 'usti-asphalt-v13', -4, 0.08));
    asphaltMesh.name = 'asphalt';
    asphaltMesh.renderOrder = 3;
    group.add(asphaltMesh);
  }
  const curbGeo = geometryFromParts(curbParts);
  if (curbGeo) {
    const curbMesh = new THREE.Mesh(
      curbGeo,
      new THREE.MeshStandardMaterial({
        color: 0xb8b2a6,
        roughness: 0.88,
        metalness: 0.02,
        polygonOffset: true,
        polygonOffsetFactor: -6,
        polygonOffsetUnits: -6,
      }),
    );
    curbMesh.name = 'curb';
    curbMesh.renderOrder = 4;
    group.add(curbMesh);
  }
  const markingGeo = geometryFromParts(markingParts);
  if (markingGeo) {
    const markingMesh = new THREE.Mesh(
      markingGeo,
      new THREE.MeshBasicMaterial({
        color: 0xf4f1ea,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: -10,
        polygonOffsetUnits: -10,
      }),
    );
    markingMesh.name = 'markings';
    markingMesh.renderOrder = 5;
    markingMesh.userData.noShadow = true;
    group.add(markingMesh);
  }
  const waterMesh = geometryFromParts(waterParts);
  let waterMaterial = null;
  if (waterMesh) {
    waterMaterial = new THREE.MeshPhongMaterial({
      color: 0x0d3d52,
      specular: 0xb7d4de,
      shininess: 78,
      emissive: 0x03141c,
      emissiveIntensity: 0.05,
      transparent: false,
      opacity: 1,
      depthWrite: true,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    waterMaterial.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = { value: 0 };
      shader.uniforms.uNight = { value: 0 };
      shader.uniforms.waterMap = { value: data.waterMap || fallbackWaterMap() };
      waterMaterial.userData.shader = shader;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;\nuniform float uTime;\nuniform float uNight;\nuniform sampler2D waterMap;')
        .replace(
          '#include <normal_fragment_begin>',
          `#include <normal_fragment_begin>
          float nx = sin(vWorld.x * 0.28 + vWorld.z * 0.17 + uTime * 0.85) * 0.46 + sin(vWorld.z * 0.41 - uTime * 1.05) * 0.26;
          float nz = cos(vWorld.z * 0.24 + vWorld.x * 0.14 + uTime * 0.74) * 0.4;
          vec3 rippleN = texture2D(waterMap, vWorld.xz * 0.07 + vec2(uTime * 0.02, -uTime * 0.015)).rgb;
          normal = normalize(normal + vec3(nx + (rippleN.r - 0.5) * 1.05, 0.0, nz + (rippleN.g - 0.5) * 1.05));`,
        )
        .replace(
          'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + reflectedLight.directSpecular + reflectedLight.indirectSpecular + totalEmissiveRadiance;',
          `          vec2 wuv = vWorld.xz * 0.046;
          vec3 rippleA = texture2D(waterMap, wuv + vec2(uTime * 0.018, uTime * 0.011)).rgb;
          vec3 rippleB = texture2D(waterMap, wuv * 2.35 + vec2(-uTime * 0.024, uTime * 0.016)).rgb;
          float chop = sin(vWorld.x * 0.23 + vWorld.z * 0.13 + uTime * 0.95) * sin(vWorld.z * 0.19 - vWorld.x * 0.08 - uTime * 0.7);
          float wave = (rippleA.r - 0.38) * 1.7 + (rippleB.g - 0.36) * 1.15 + chop * 0.42;
          float body = clamp(0.32 + wave * 0.86, 0.0, 1.0);
          vec3 deep = vec3(0.012, 0.055, 0.10);
          vec3 shallow = vec3(0.03, 0.20, 0.26);
          vec3 crest = vec3(0.16, 0.40, 0.44);
          vec3 waterColor = mix(deep, shallow, body);
          waterColor = mix(waterColor, crest, smoothstep(0.16, 0.8, wave) * 0.58);
          waterColor += vec3(0.42, 0.58, 0.62) * smoothstep(0.5, 0.96, wave) * 0.14;
          float foam = smoothstep(0.7, 0.98, wave) * (0.3 + 0.7 * rippleB.b);
          waterColor = mix(waterColor, vec3(0.55, 0.68, 0.70), foam * 0.18);
          float ndl = clamp(dot(normalize(normal), normalize(vec3(0.32, 0.86, 0.28))), 0.0, 1.0);
          waterColor *= 0.58 + 0.54 * ndl;
          float fres = pow(1.0 - max(dot(normalize(normal), normalize(vViewPosition)), 0.0), 2.0);
          waterColor = mix(waterColor, vec3(0.28, 0.46, 0.56), fres * 0.32);
          waterColor += reflectedLight.directSpecular * 1.15;
          waterColor *= mix(1.0, 0.58, uNight);
          vec3 outgoingLight = waterColor;`,
        );
    };
    waterMaterial.customProgramCacheKey = () => 'usti-water-waves-v15';
    const waterObject = new THREE.Mesh(waterMesh, waterMaterial);
    waterObject.name = 'water';
    waterObject.renderOrder = 2;
    waterObject.userData.noShadow = true;
    group.add(waterObject);
  }

  const labelPoints = [];
  const textures = new Map();
  const place = (text, x, y, z, kind = 'place') => {
    if (x < projector.minX + 2 || x > projector.maxX - 2 || z < projector.minZ + 2 || z > projector.maxZ - 2) return;
    stats.labels += 1;
    labelPoints.push({ text, x, y, z, kind });
    if (typeof document === 'undefined') return;
    let map = textures.get(text);
    if (!map) {
      map = labelTexture(text);
      textures.set(text, map);
    }
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, depthTest: false, fog: false }),
    );
    sprite.position.set(x, y, z);
    sprite.center.set(0.5, 0);
    sprite.renderOrder = 10;
    sprite.userData.aspect = map.userData.aspect;
    sprite.userData.text = text;
    sprite.scale.set(map.userData.aspect * 4, 4, 1);
    group.add(sprite);
  };

  await tick('trees', 1, 1);
  const trees = addTrees(group, data, projector, sample, carriageways, blockers);
  stats.trees = trees.count;
  const cafe = addCafeGarden(group, sample, projector);
  if (cafe) place(cafe.name, cafe.x, cafe.y, cafe.z);

  for (const [text, point] of streetLabels) place(text, point.x, point.y, point.z, 'street');
  for (const [text, point] of riverLabels) place(text, point.x, point.y, point.z);
  for (const point of areaLabels) place(point.text, point.x, point.y, point.z);
  for (const [text, point] of buildingLabels) place(text, point.x, point.y, point.z);

  const collision = makeCollision(blockers, projector);
  const start = findStart(highways, collision, projector, data.startHint);
  const labels = group.children.filter((child) => child.isSprite);
  return {
    group,
    collision,
    start,
    stats,
    labels,
    labelPoints,
    trees,
    waterMaterial,
    waterY: riverY,
    riverSurface,
    basins,
    heroes,
    facades: facadeSegments,
    centerlines: roads.centerlines,
    quayChains: roads.quayChains || [],
  };
}

function makeCollision(blockers, projector) {
  const cell = 42;
  const grid = new Map();
  blockers.forEach((poly, index) => {
    const minIx = Math.floor(poly.minX / cell);
    const maxIx = Math.floor(poly.maxX / cell);
    const minIz = Math.floor(poly.minZ / cell);
    const maxIz = Math.floor(poly.maxZ / cell);
    for (let ix = minIx; ix <= maxIx; ix++) {
      for (let iz = minIz; iz <= maxIz; iz++) {
        const key = `${ix},${iz}`;
        let list = grid.get(key);
        if (!list) {
          list = [];
          grid.set(key, list);
        }
        list.push(index);
      }
    }
  });
  return { blockers, cell, grid, projector, decks: [], rails: [] };
}

export function addBlocker(collision, poly) {
  if (!collision || !poly) return;
  const index = collision.blockers.length;
  collision.blockers.push(poly);
  const { cell, grid } = collision;
  const minIx = Math.floor(poly.minX / cell);
  const maxIx = Math.floor(poly.maxX / cell);
  const minIz = Math.floor(poly.minZ / cell);
  const maxIz = Math.floor(poly.maxZ / cell);
  for (let ix = minIx; ix <= maxIx; ix++) {
    for (let iz = minIz; iz <= maxIz; iz++) {
      const key = `${ix},${iz}`;
      let list = grid.get(key);
      if (!list) {
        list = [];
        grid.set(key, list);
      }
      list.push(index);
    }
  }
}

function polysNear(collision, x, z, pad) {
  const { cell, grid, blockers } = collision;
  const minIx = Math.floor((x - pad) / cell);
  const maxIx = Math.floor((x + pad) / cell);
  const minIz = Math.floor((z - pad) / cell);
  const maxIz = Math.floor((z + pad) / cell);
  const seen = new Set();
  const found = [];
  for (let ix = minIx; ix <= maxIx; ix++) {
    for (let iz = minIz; iz <= maxIz; iz++) {
      const list = grid.get(`${ix},${iz}`);
      if (!list) continue;
      for (const index of list) {
        if (seen.has(index)) continue;
        seen.add(index);
        found.push(blockers[index]);
      }
    }
  }
  return found;
}

function hitsPoly(x, z, radius, poly) {
  if (x + radius < poly.minX || x - radius > poly.maxX || z + radius < poly.minZ || z - radius > poly.maxZ) return false;
  const inOuter = pointInRing(x, z, poly.outer);
  let inHole = false;
  for (const hole of poly.holes) {
    if (pointInRing(x, z, hole)) {
      inHole = true;
      break;
    }
  }
  if (inOuter && !inHole) return true;
  const rings = [poly.outer, ...poly.holes];
  for (const ring of rings) {
    for (let i = 0; i < ring.length - 1; i++) {
      if (distPointSeg(x, z, ring[i][0], ring[i][1], ring[i + 1][0], ring[i + 1][1]) < radius) return true;
    }
  }
  return false;
}

export function walkBlocked(collision, x, z, radius) {
  const { projector } = collision;
  if (x < projector.minX + radius || x > projector.maxX - radius || z < projector.minZ + radius || z > projector.maxZ - radius) {
    return true;
  }
  const deck = onDeck(collision.decks, x, z, radius);
  for (const poly of polysNear(collision, x, z, radius + 2)) {
    if (!poly.blocksWalk) continue;
    if (deck && (poly.kind === 'water' || poly.kind === 'track')) continue;
    if (hitsPoly(x, z, radius, poly)) return true;
  }
  if (!deck) {
    for (const poly of collision.rails || []) {
      if (poly.kind === 'track' && hitsPoly(x, z, radius, poly)) return true;
    }
  } else {
    for (const poly of collision.rails || []) {
      if (poly.kind === 'rail' && hitsPoly(x, z, 0.12, poly)) return true;
    }
  }
  return false;
}

export function makeRoadHeightIndex(geometries, cell = 2.2) {
  const grid = new Map();
  for (const geometry of geometries || []) {
    const pos = geometry?.attributes?.position;
    if (!pos) continue;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const key = `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
      const prev = grid.get(key);
      if (prev == null || y > prev) grid.set(key, y);
    }
  }
  return {
    sample(x, z) {
      const ix = Math.floor(x / cell);
      const iz = Math.floor(z / cell);
      let best = null;
      let bestD = Infinity;
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          const y = grid.get(`${ix + dx},${iz + dz}`);
          if (y == null) continue;
          const cx = (ix + dx + 0.5) * cell;
          const cz = (iz + dz + 0.5) * cell;
          const d = Math.hypot(x - cx, z - cz);
          if (d < bestD) {
            bestD = d;
            best = y;
          }
        }
      }
      return best;
    },
  };
}

export function walkHeight(collision, x, z, ground) {
  if (!collision) return ground;
  let y = ground;
  const deck = onDeck(collision.decks, x, z, 0.45);
  if (deck) y = Math.max(y, deck.y);
  const road = collision.roadHeight?.sample(x, z);
  if (Number.isFinite(road) && road > y) y = road;
  return y;
}

export function sinkGround() {
  // Walk sits on the DMR street envelope. Water is a separate flat plane.
}

export function sinkRiverChannel(root, rings, surface) {
  if (!root || !rings?.length || !Number.isFinite(surface)) return;
  const names = new Set(['ground', 'parks', 'plaza', 'sidewalk', 'asphalt', 'curb', 'markings', 'quay-ribbon']);
  root.traverse((obj) => {
    if (!obj.isMesh || !names.has(obj.name) || !obj.geometry?.attributes?.position) return;
    const pos = obj.geometry.attributes.position;
    let changed = false;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y > surface + 0.55) continue;
      const x = pos.getX(i);
      const z = pos.getZ(i);
      if (!rings.some((ring) => pointInRing(x, z, ring))) continue;
      const next = Math.min(y, surface - 0.38);
      if (next < y - 0.01) {
        pos.setY(i, next);
        changed = true;
      }
    }
    if (changed) pos.needsUpdate = true;
  });
}

function seatY(x, z, y, collision, basins) {
  for (const basin of basins || []) {
    if (!basin.river) continue;
    if (pointInRing(x, z, basin.outer)) return y;
  }
  let seat = y;
  const blockers = collision?.blockers;
  if (!blockers?.length) return seat;
  const consider = (block) => {
    if (!block.blocksWalk || block.kind === 'water' || !Number.isFinite(block.groundY)) return;
    if (x < block.minX - 16 || x > block.maxX + 16 || z < block.minZ - 16 || z > block.maxZ + 16) return;
    if (pointInRing(x, z, block.outer) || distToClosedRing(x, z, block.outer) < 14) {
      seat = Math.max(seat, block.groundY);
    }
  };
  const grid = collision.grid;
  const cell = collision.cell || 42;
  if (!grid) {
    for (const block of blockers) consider(block);
    return seat;
  }
  const seen = new Set();
  const ix0 = Math.floor((x - 16) / cell);
  const ix1 = Math.floor((x + 16) / cell);
  const iz0 = Math.floor((z - 16) / cell);
  const iz1 = Math.floor((z + 16) / cell);
  for (let ix = ix0; ix <= ix1; ix++) {
    for (let iz = iz0; iz <= iz1; iz++) {
      const list = grid.get(`${ix},${iz}`);
      if (!list) continue;
      for (const index of list) {
        if (seen.has(index)) continue;
        seen.add(index);
        consider(blockers[index]);
      }
    }
  }
  return seat;
}

export function wrapSeatSample(sample, collision, basins) {
  return (x, z) => seatY(x, z, sample(x, z), collision, basins);
}

export function terraceGround(geometry, collision, basins) {
  if (!geometry?.attributes?.position) return;
  const pos = geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, seatY(x, z, pos.getY(i), collision, basins));
  }
  pos.needsUpdate = true;
  geometry.computeVertexNormals();
}

export function liftSunkRoads(geometry, radius = 5.8, maxLift = 3.2) {
  if (!geometry?.attributes?.position) return;
  const pos = geometry.attributes.position;
  const n = pos.count;
  const cell = 3;
  const grid = new Map();
  const key = (x, z) => `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
  for (let i = 0; i < n; i++) {
    const k = key(pos.getX(i), pos.getZ(i));
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(i);
  }
  const next = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    let high = y;
    const ix = Math.floor(x / cell);
    const iz = Math.floor(z / cell);
    const reach = Math.ceil(radius / cell);
    for (let dx = -reach; dx <= reach; dx++) {
      for (let dz = -reach; dz <= reach; dz++) {
        for (const j of grid.get(`${ix + dx},${iz + dz}`) || []) {
          const d = Math.hypot(x - pos.getX(j), z - pos.getZ(j));
          if (d > radius) continue;
          high = Math.max(high, pos.getY(j));
        }
      }
    }
    next[i] = high - y > maxLift ? y : high;
  }
  for (let i = 0; i < n; i++) pos.setY(i, next[i]);
  pos.needsUpdate = true;
  geometry.computeVertexNormals();
}

function distToClosedRing(x, z, ring) {
  let best = Infinity;
  for (let i = 0; i < ring.length - 1; i++) {
    const d = distPointSeg(x, z, ring[i][0], ring[i][1], ring[i + 1][0], ring[i + 1][1]);
    if (d < best) best = d;
  }
  return best;
}

function segIntersect(x1, z1, x2, z2, x3, z3, x4, z4) {
  const d = (x1 - x2) * (z3 - z4) - (z1 - z2) * (x3 - x4);
  if (Math.abs(d) < 1e-9) return null;
  const t = ((x1 - x3) * (z3 - z4) - (z1 - z3) * (x3 - x4)) / d;
  const u = ((x1 - x3) * (z1 - z2) - (z1 - z3) * (x1 - x2)) / d;
  if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return t;
  return null;
}

export function cameraDistance(collision, x0, z0, x1, z1) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  if (len < 0.05) return len;
  let best = len;
  const steps = Math.max(1, Math.ceil(len / collision.cell));
  const seen = new Set();
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = x0 + (x1 - x0) * t;
    const z = z0 + (z1 - z0) * t;
    for (const poly of polysNear(collision, x, z, 1)) {
      if (!poly.blocksCamera || seen.has(poly)) continue;
      seen.add(poly);
      const rings = [poly.outer, ...poly.holes];
      for (const ring of rings) {
        for (let k = 0; k < ring.length - 1; k++) {
          const hit = segIntersect(x0, z0, x1, z1, ring[k][0], ring[k][1], ring[k + 1][0], ring[k + 1][1]);
          if (hit != null) best = Math.min(best, hit * len);
        }
      }
    }
  }
  return best;
}

function findStart(highways, collision, projector, hint) {
  const hx = hint ? projector.toLocal(hint.lon, hint.lat)[0] : 0;
  const hz = hint ? projector.toLocal(hint.lon, hint.lat)[1] : 0;
  const radius = 0.55;
  const free = (x, z) => !walkBlocked(collision, x, z, radius);

  const candidates = [];
  for (const feature of highways.features || []) {
    const tags = feature.properties || {};
    if (feature.geometry?.type !== 'LineString') continue;
    const pref = startPreference(tags.highway);
    if (pref > 10) continue;
    const coords = feature.geometry.coordinates;
    for (let i = 0; i < coords.length - 1; i++) {
      const a = projector.toLocal(coords[i][0], coords[i][1]);
      const b = projector.toLocal(coords[i + 1][0], coords[i + 1][1]);
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 2) continue;
      const steps = Math.max(1, Math.floor(len / 8));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const x = a[0] + (b[0] - a[0]) * t;
        const z = a[1] + (b[1] - a[1]) * t;
        const dist = Math.hypot(x - hx, z - hz);
        if (dist > 200) continue;
        const dx = b[0] - a[0];
        const dz = b[1] - a[1];
        candidates.push({
          x,
          z,
          dx,
          dz,
          score: dist + pref * 14,
          name: tags.name || '',
          highway: tags.highway,
        });
      }
    }
  }
  candidates.sort((p, q) => p.score - q.score);

  const yawFrom = (dx, dz) => Math.atan2(-dx, -dz);
  const finish = (x, z, dx, dz, name) => {
    const [lon, lat] = projector.toLonLat(x, z);
    const label = name || hint?.name || 'centrum';
    return { x, y: 0, z, yaw: yawFrom(dx || 0, dz || 1), label, lon, lat, inside: walkBlocked(collision, x, z, 0.35) };
  };

  if (free(hx, hz)) {
    const near = candidates[0];
    return finish(hx, hz, near?.dx ?? 0, near?.dz ?? 1, hint?.name || near?.name);
  }

  for (const candidate of candidates) {
    if (free(candidate.x, candidate.z)) return finish(candidate.x, candidate.z, candidate.dx, candidate.dz, candidate.name || hint?.name);
    const len = Math.hypot(candidate.dx, candidate.dz) || 1;
    const px = -candidate.dz / len;
    const pz = candidate.dx / len;
    for (const side of [2.2, -2.2, 3.6, -3.6]) {
      const x = candidate.x + px * side;
      const z = candidate.z + pz * side;
      if (free(x, z)) return finish(x, z, candidate.dx, candidate.dz, candidate.name || hint?.name);
    }
  }

  for (let ring = 3; ring < 280; ring += 3) {
    for (let a = 0; a < 20; a++) {
      const x = hx + Math.cos((a / 20) * Math.PI * 2) * ring;
      const z = hz + Math.sin((a / 20) * Math.PI * 2) * ring;
      if (free(x, z)) return finish(x, z, 0, 1, hint?.name || 'centrum');
    }
  }
  return finish(hx, hz, 0, 1, hint?.name || 'centrum');
}
