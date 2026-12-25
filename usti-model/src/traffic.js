import * as THREE from 'three';
import { roadWidth } from './geom.js';
import { CAR_COLORS, makeCarMesh } from './vehicles.js';

const NOT_CARRIAGE = new Set(['footway', 'path', 'steps', 'pedestrian', 'cycleway', 'track', 'platform']);

function unit(x, z, salt) {
  let h = Math.imul((Math.round(x * 10) ^ Math.imul(Math.round(z * 10), 0x9e3779b1) ^ salt) >>> 0, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h >>> 0) / 4294967296;
}

function buildPaths(highways, projector) {
  const paths = [];
  for (const feature of highways?.features || []) {
    if (feature.geometry?.type !== 'LineString') continue;
    const tags = feature.properties || {};
    const key = String(tags.highway || '').replace(/_link$/, '');
    if (!key || NOT_CARRIAGE.has(key)) continue;
    const width = roadWidth(tags.highway);
    if (!(width > 5.2)) continue;
    const raw = feature.geometry.coordinates.map(([lon, lat]) => projector.toLocal(lon, lat));
    const pts = [];
    for (const p of raw) {
      if (!pts.length || Math.hypot(p[0] - pts[pts.length - 1][0], p[1] - pts[pts.length - 1][1]) > 1.2) pts.push(p);
    }
    if (pts.length < 2) continue;
    let len = 0;
    for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (len < 36) continue;
    const mid = pts[Math.floor(pts.length / 2)];
    const near = Math.hypot(mid[0], mid[1]);
    paths.push({ pts, len, width, name: tags.name || '', near });
  }
  paths.sort((a, b) => a.near - b.near || b.len - a.len);
  return paths.slice(0, 28);
}

function samplePath(path, dist) {
  let remain = ((dist % path.len) + path.len) % path.len;
  for (let i = 1; i < path.pts.length; i++) {
    const a = path.pts[i - 1];
    const b = path.pts[i];
    const seg = Math.hypot(b[0] - a[0], b[1] - a[1]) || 0.001;
    if (remain <= seg) {
      const t = remain / seg;
      const tx = (b[0] - a[0]) / seg;
      const tz = (b[1] - a[1]) / seg;
      return {
        x: a[0] + (b[0] - a[0]) * t,
        z: a[1] + (b[1] - a[1]) * t,
        tx,
        tz,
        yaw: Math.atan2(tx, tz),
      };
    }
    remain -= seg;
  }
  const a = path.pts[path.pts.length - 2];
  const b = path.pts[path.pts.length - 1];
  const tx = b[0] - a[0];
  const tz = b[1] - a[1];
  const len = Math.hypot(tx, tz) || 1;
  return { x: b[0], z: b[1], tx: tx / len, tz: tz / len, yaw: Math.atan2(tx / len, tz / len) };
}

export function addTraffic(group, highways, projector, sample, quality = 'medium') {
  const paths = buildPaths(highways, projector);
  if (!paths.length) return null;
  const count = quality === 'low' ? 10 : quality === 'high' ? 26 : 18;
  const fleet = [];
  const root = new THREE.Group();
  root.name = 'traffic';
  for (let i = 0; i < count; i++) {
    const path = paths[i % paths.length];
    const color = CAR_COLORS[i % CAR_COLORS.length];
    const mesh = makeCarMesh(color);
    root.add(mesh);
    fleet.push({
      mesh,
      path,
      dist: (path.len * (i / count) + unit(i, path.len, 9) * 18) % path.len,
      speed: 7.2 + unit(i, 3, 11) * 3.4,
      vel: 6.4,
      dir: unit(i, 7, 13) > 0.5 ? 1 : -1,
      lane: Math.min(1.55, path.width * 0.22),
    });
  }
  group.add(root);

  const poses = fleet.map(() => ({ x: 0, z: 0, yaw: 0, radius: 1.35 }));

  return {
    cars: poses,
    setEnabled(on) {
      root.visible = on;
    },
    update(dt, player) {
      if (!root.visible) return;
      for (let i = 0; i < fleet.length; i++) {
        const car = fleet[i];
        let speed = car.speed;
        const at = samplePath(car.path, car.dist);
        const nx = -at.tz;
        const nz = at.tx;
        const side = car.dir > 0 ? 1 : -1;
        const x = at.x + nx * car.lane * side;
        const z = at.z + nz * car.lane * side;
        if (player) {
          const dx = player.x - x;
          const dz = player.z - z;
          const ahead = dx * at.tx * car.dir + dz * at.tz * car.dir;
          const lat = Math.abs(dx * nx + dz * nz);
          const dist = Math.hypot(dx, dz);
          if (dist < 9 && ahead > -1 && lat < 3.2) speed *= Math.max(0.05, dist / 12);
        }
        for (let j = 0; j < fleet.length; j++) {
          if (j === i) continue;
          const other = poses[j];
          const d = Math.hypot(other.x - x, other.z - z);
          if (d < 8.5) speed *= 0.35;
        }
        car.vel += (speed - car.vel) * Math.min(1, dt * 2.6);
        car.dist += car.vel * car.dir * dt;
        const now = samplePath(car.path, car.dist);
        const px = now.x + (-now.tz) * car.lane * side;
        const pz = now.z + now.tx * car.lane * side;
        const yaw = now.yaw + (car.dir < 0 ? Math.PI : 0);
        const y = sample(px, pz);
        car.mesh.position.set(px, y, pz);
        car.mesh.rotation.y = yaw;
        poses[i] = { x: px, z: pz, yaw, radius: 1.35, y };
      }
    },
  };
}

export function carBlocks(cars, x, z, radius) {
  for (const car of cars || []) {
    const dx = x - car.x;
    const dz = z - car.z;
    if (Math.hypot(dx, dz) > 3.2 + radius) continue;
    const yaw = car.yaw || 0;
    const c = Math.cos(-yaw);
    const s = Math.sin(-yaw);
    const lx = dx * c - dz * s;
    const lz = dx * s + dz * c;
    if (Math.abs(lx) < 0.98 + radius && Math.abs(lz) < 2.25 + radius) return true;
  }
  return false;
}
