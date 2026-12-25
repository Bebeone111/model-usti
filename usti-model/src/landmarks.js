import * as THREE from 'three';
import { boxBlocker } from './furniture.js';

function std(color, roughness = 0.78, metalness = 0.04) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness, side: THREE.DoubleSide });
}

function glassMat(color = 0x1c3140) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.12, metalness: 0.46, side: THREE.DoubleSide });
}

function wallYaw(dx, dz) {
  return Math.atan2(-dz, dx);
}

function addBox(group, mat, x, y, z, sx, sy, sz, yaw = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
  mesh.position.set(x, y, z);
  mesh.rotation.y = yaw;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

function northWestPoint(outer) {
  let pt = outer[0];
  let best = Infinity;
  for (const p of outer) {
    const score = p[0] - p[1];
    if (score < best) {
      best = score;
      pt = p;
    }
  }
  return pt;
}

function westPoint(outer) {
  let pt = outer[0];
  for (const p of outer) if (p[0] < pt[0]) pt = p;
  return pt;
}

function longestEdge(outer) {
  let best = { a: outer[0], b: outer[1] || outer[0], len: 0, yaw: 0, nx: 0, nz: 1 };
  for (let i = 0; i < outer.length; i++) {
    const a = outer[i];
    const b = outer[(i + 1) % outer.length];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len > best.len) {
      best = { a, b, len, yaw: Math.atan2(dx, dz), nx: dz / (len || 1), nz: -dx / (len || 1) };
    }
  }
  return best;
}

function squareishTower(group, hero, opts) {
  const { y, outer, top } = hero;
  const plaster = std(opts.wall, 0.76, 0.03);
  const stone = std(opts.trim, 0.68, 0.05);
  const roof = new THREE.MeshStandardMaterial({ color: opts.roof, roughness: 0.42, metalness: 0.38 });
  const glass = glassMat(0x152430);
  const [tx, tz] = opts.anchor ? opts.anchor(outer) : opts.lean ? northWestPoint(outer) : westPoint(outer);
  const tower = new THREE.Group();
  const shaftH = Math.max(opts.towerH, (top || 12) + 10);
  const w = opts.towerW;
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(w, shaftH, w), plaster);
  shaft.position.y = shaftH / 2;
  tower.add(shaft);
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(w * 1.16, 2.4, w * 1.16), stone);
  plinth.position.y = 1.2;
  tower.add(plinth);
  for (const t of [0.18, 0.36, 0.54, 0.72, 0.88]) {
    const course = new THREE.Mesh(new THREE.BoxGeometry(w * 1.1, 0.34, w * 1.1), stone);
    course.position.y = shaftH * t;
    tower.add(course);
  }
  for (const face of [0, 1, 2, 3]) {
    const ang = (face * Math.PI) / 2;
    for (const hy of [0.38, 0.58, 0.78]) {
      const tall = hy > 0.7 ? 6.2 : 5.1;
      const slit = new THREE.Mesh(new THREE.BoxGeometry(w * 0.34, tall, 0.22), glass);
      slit.position.set(Math.sin(ang) * (w * 0.52 + 0.06), shaftH * hy, Math.cos(ang) * (w * 0.52 + 0.06));
      slit.rotation.y = ang;
      tower.add(slit);
      const frame = new THREE.Mesh(new THREE.BoxGeometry(w * 0.46, tall + 0.85, 0.16), stone);
      frame.position.set(Math.sin(ang) * (w * 0.5), shaftH * hy, Math.cos(ang) * (w * 0.5));
      frame.rotation.y = ang;
      tower.add(frame);
      const arch = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.13, w * 0.13, 0.16, 12, 1, false, 0, Math.PI), glass);
      arch.rotation.z = Math.PI / 2;
      arch.rotation.y = ang;
      arch.position.set(Math.sin(ang) * (w * 0.53), shaftH * hy + tall * 0.48, Math.cos(ang) * (w * 0.53));
      tower.add(arch);
    }
  }
  if (opts.buttress) {
    for (const [sx, sz] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ]) {
      const butt = new THREE.Mesh(new THREE.BoxGeometry(1.15, shaftH * 0.72, 1.15), stone);
      butt.position.set(sx * w * 0.52, shaftH * 0.36, sz * w * 0.52);
      tower.add(butt);
    }
  }
  if (opts.gallery) {
    const gh = 7.2;
    const gallery = new THREE.Mesh(new THREE.BoxGeometry(w * 1.28, gh, w * 1.28), plaster);
    gallery.position.y = shaftH + gh / 2;
    tower.add(gallery);
    for (const side of [0, 1, 2, 3]) {
      const ang = (side * Math.PI) / 2;
      for (const ox of [-0.28, 0.28]) {
        const hole = new THREE.Mesh(new THREE.BoxGeometry(w * 0.2, 4.4, 0.18), glass);
        hole.position.set(
          Math.sin(ang) * w * 0.68 + Math.cos(ang) * ox * w,
          shaftH + gh * 0.52,
          Math.cos(ang) * w * 0.68 - Math.sin(ang) * ox * w,
        );
        hole.rotation.y = ang;
        tower.add(hole);
      }
    }
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(w * 1.42, 0.48, w * 1.42), stone);
    cornice.position.y = shaftH + gh + 0.16;
    tower.add(cornice);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(w * 0.82, opts.spire, 8), roof);
    cap.position.y = shaftH + gh + opts.spire / 2;
    tower.add(cap);
    const pinnacleH = 3.1;
    for (const [sx, sz] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ]) {
      const turret = new THREE.Mesh(new THREE.ConeGeometry(0.42, pinnacleH, 6), roof);
      turret.position.set(sx * w * 0.58, shaftH + gh + pinnacleH * 0.42, sz * w * 0.58);
      tower.add(turret);
    }
    for (const face of [0, 1, 2, 3]) {
      const ang = (face * Math.PI) / 2;
      const mid = new THREE.Mesh(new THREE.ConeGeometry(0.28, 2.2, 5), roof);
      mid.position.set(Math.sin(ang) * w * 0.62, shaftH + gh + 1.05, Math.cos(ang) * w * 0.62);
      tower.add(mid);
    }
  } else {
    const cap = new THREE.Mesh(new THREE.ConeGeometry(w * 0.74, opts.spire, 8), roof);
    cap.position.y = shaftH + opts.spire / 2;
    tower.add(cap);
  }
  tower.position.set(tx, y, tz);
  tower.rotation.order = 'XYZ';
  // View +Z is north. The church leans about 5° south toward the Labe.
  tower.rotation.x = opts.lean || 0;
  tower.rotation.z = opts.lean ? Math.abs(opts.lean) * 0.18 : 0;
  tower.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
  group.add(tower);

  const edge = longestEdge(outer);
  const mx = (edge.a[0] + edge.b[0]) / 2;
  const mz = (edge.a[1] + edge.b[1]) / 2;
  if (opts.portal) {
    const portal = std(0x2a221c, 0.55, 0.08);
    addBox(group, stone, mx + edge.nx * 0.34, y + 3.1, mz + edge.nz * 0.34, 4.2, 6.2, 0.48, edge.yaw);
    addBox(group, portal, mx + edge.nx * 0.5, y + 2.35, mz + edge.nz * 0.5, 1.9, 3.8, 0.18, edge.yaw);
    const rose = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.72, 0.16, 16), glass);
    rose.rotation.x = Math.PI / 2;
    rose.rotation.y = edge.yaw;
    rose.position.set(mx + edge.nx * 0.46, y + 5.4, mz + edge.nz * 0.46);
    group.add(rose);
  }
  if (opts.naveButtress) {
    const [cx, cz] = [(hero.x || 0), (hero.z || 0)];
    for (let i = 0; i < outer.length; i++) {
      const a = outer[i];
      const b = outer[(i + 1) % outer.length];
      const face = outwardFace(a, b, cx, cz);
      if (face.len < 10) continue;
      const count = Math.max(2, Math.floor(face.len / 6.4));
      for (let k = 1; k < count; k++) {
        const t = k / count;
        addBox(group, stone, a[0] + face.dx * t + face.nx * 0.55, y + (top || 12) * 0.38, a[1] + face.dz * t + face.nz * 0.55, 0.85, (top || 12) * 0.72, 1.35, face.yaw);
      }
    }
  }
  return boxBlocker(tx, tz, w * 0.62, w * 0.62, y + shaftH + 8);
}

function outwardFace(a, b, cx, cz) {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const len = Math.hypot(dx, dz) || 1;
  let nx = dz / len;
  let nz = -dx / len;
  const mx = (a[0] + b[0]) / 2;
  const mz = (a[1] + b[1]) / 2;
  if ((mx - cx) * nx + (mz - cz) * nz < 0) {
    nx = -nx;
    nz = -nz;
  }
  return { dx, dz, len, nx, nz, yaw: wallYaw(dx, dz) };
}

function squareFacingCorner(outer) {
  let pt = outer[0];
  for (const p of outer) if (p[1] > pt[1]) pt = p;
  return pt;
}

function gableRoof(group, hero, color) {
  const ring = hero.outer || [];
  if (ring.length < 3) return;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of ring) {
    minX = Math.min(minX, p[0]);
    maxX = Math.max(maxX, p[0]);
    minZ = Math.min(minZ, p[1]);
    maxZ = Math.max(maxZ, p[1]);
  }
  const alongX = maxX - minX >= maxZ - minZ;
  const y0 = hero.y + (hero.top || 28) + 0.15;
  const rise = 7.4;
  const y1 = y0 + rise;
  const positions = [];
  const push = (a, b, c) => positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  if (alongX) {
    const zMid = (minZ + maxZ) / 2;
    push([minX, y0, minZ], [maxX, y0, minZ], [maxX, y1, zMid]);
    push([minX, y0, minZ], [maxX, y1, zMid], [minX, y1, zMid]);
    push([minX, y0, maxZ], [minX, y1, zMid], [maxX, y1, zMid]);
    push([minX, y0, maxZ], [maxX, y1, zMid], [maxX, y0, maxZ]);
    push([minX, y0, minZ], [minX, y1, zMid], [minX, y0, maxZ]);
    push([maxX, y0, minZ], [maxX, y0, maxZ], [maxX, y1, zMid]);
  } else {
    const xMid = (minX + maxX) / 2;
    push([minX, y0, minZ], [minX, y1, xMid], [minX, y0, maxZ]);
    push([maxX, y0, minZ], [maxX, y0, maxZ], [maxX, y1, xMid]);
    push([minX, y0, minZ], [maxX, y0, minZ], [maxX, y1, xMid]);
    push([minX, y0, minZ], [maxX, y1, xMid], [minX, y1, xMid]);
    push([minX, y0, maxZ], [minX, y1, xMid], [maxX, y1, xMid]);
    push([minX, y0, maxZ], [maxX, y1, xMid], [maxX, y0, maxZ]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.42, metalness: 0.32, side: THREE.DoubleSide }));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
}

function signBoard(text, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f3f5f7';
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = '#2a3138';
  ctx.font = '700 62px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 68);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.46, metalness: 0.08 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
  mesh.userData.noShadow = true;
  return mesh;
}

function leaningChurchTower(group, hero) {
  const { y, outer, top } = hero;
  const plaster = std(0xe4d2a8, 0.78, 0.03);
  const stone = std(0xd5c4a6, 0.7, 0.05);
  const quoin = std(0xcbb89a, 0.74, 0.04);
  const copper = new THREE.MeshStandardMaterial({ color: 0x3a6556, roughness: 0.4, metalness: 0.38, side: THREE.DoubleSide });
  const glass = glassMat(0x152430);
  const [tx, tz] = squareFacingCorner(outer);
  const tower = new THREE.Group();
  const shaftH = 54;
  const w = 9.6;
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(w, shaftH, w), plaster);
  shaft.position.y = shaftH / 2;
  tower.add(shaft);
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(w * 1.18, 2.8, w * 1.18), stone);
  plinth.position.y = 1.4;
  tower.add(plinth);
  for (const t of [0.22, 0.42, 0.62, 0.8]) {
    const course = new THREE.Mesh(new THREE.BoxGeometry(w * 1.08, 0.38, w * 1.08), stone);
    course.position.y = shaftH * t;
    tower.add(course);
  }
  for (const [sx, sz] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ]) {
    for (let i = 0; i < 9; i++) {
      const block = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.35, 1.15), quoin);
      block.position.set(sx * w * 0.5, 2.2 + i * 4.6, sz * w * 0.5);
      tower.add(block);
    }
    const butt = new THREE.Mesh(new THREE.BoxGeometry(1.35, shaftH * 0.62, 1.35), stone);
    butt.position.set(sx * w * 0.56, shaftH * 0.31, sz * w * 0.56);
    tower.add(butt);
  }
  for (const face of [0, 1, 2, 3]) {
    const ang = (face * Math.PI) / 2;
    for (const hy of [0.34, 0.54, 0.74]) {
      const tall = hy > 0.66 ? 7.4 : 6.2;
      const frame = new THREE.Mesh(new THREE.BoxGeometry(w * 0.4, tall + 1.1, 0.22), stone);
      frame.position.set(Math.sin(ang) * (w * 0.51), shaftH * hy, Math.cos(ang) * (w * 0.51));
      frame.rotation.y = ang;
      tower.add(frame);
      const slit = new THREE.Mesh(new THREE.BoxGeometry(w * 0.26, tall, 0.16), glass);
      slit.position.set(Math.sin(ang) * (w * 0.53), shaftH * hy - 0.15, Math.cos(ang) * (w * 0.53));
      slit.rotation.y = ang;
      tower.add(slit);
      const arch = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.14, w * 0.14, 0.18, 14, 1, false, 0, Math.PI), glass);
      arch.rotation.z = Math.PI / 2;
      arch.rotation.y = ang;
      arch.position.set(Math.sin(ang) * (w * 0.54), shaftH * hy + tall * 0.46, Math.cos(ang) * (w * 0.54));
      tower.add(arch);
    }
  }
  const stair = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 1.7, shaftH * 0.78, 8), plaster);
  stair.position.set(-w * 0.62, shaftH * 0.39, w * 0.18);
  tower.add(stair);
  const belfryH = 9.2;
  const belfry = new THREE.Mesh(new THREE.BoxGeometry(w * 1.22, belfryH, w * 1.22), plaster);
  belfry.position.y = shaftH + belfryH / 2;
  tower.add(belfry);
  for (const face of [0, 1, 2, 3]) {
    const ang = (face * Math.PI) / 2;
    for (const ox of [-0.22, 0.22]) {
      const hole = new THREE.Mesh(new THREE.BoxGeometry(w * 0.18, 5.2, 0.16), glass);
      hole.position.set(
        Math.sin(ang) * w * 0.6 + Math.cos(ang) * ox * w,
        shaftH + belfryH * 0.5,
        Math.cos(ang) * w * 0.6 - Math.sin(ang) * ox * w,
      );
      hole.rotation.y = ang;
      tower.add(hole);
    }
  }
  const cornice = new THREE.Mesh(new THREE.BoxGeometry(w * 1.32, 0.55, w * 1.32), stone);
  cornice.position.y = shaftH + belfryH + 0.2;
  tower.add(cornice);
  const spireH = 24;
  const spire = new THREE.Mesh(new THREE.ConeGeometry(w * 0.78, spireH, 8), copper);
  spire.position.y = shaftH + belfryH + spireH / 2;
  tower.add(spire);
  const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.4, 0.16), stone);
  crossV.position.y = shaftH + belfryH + spireH + 1.1;
  tower.add(crossV);
  const crossH = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.16, 0.16), stone);
  crossH.position.y = shaftH + belfryH + spireH + 1.55;
  tower.add(crossH);
  for (const [sx, sz] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ]) {
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.55, 2.4, 8), plaster);
    drum.position.set(sx * w * 0.52, shaftH + belfryH + 1.1, sz * w * 0.52);
    tower.add(drum);
    const pin = new THREE.Mesh(new THREE.ConeGeometry(0.52, 4.2, 8), copper);
    pin.position.set(sx * w * 0.52, shaftH + belfryH + 4.2, sz * w * 0.52);
    tower.add(pin);
  }
  tower.position.set(tx, y, tz);
  tower.rotation.order = 'XYZ';
  tower.rotation.x = -0.052;
  tower.rotation.z = 0.012;
  tower.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
  group.add(tower);

  const edge = longestEdge(outer);
  const mx = (edge.a[0] + edge.b[0]) / 2;
  const mz = (edge.a[1] + edge.b[1]) / 2;
  addBox(group, stone, mx + edge.nx * 0.42, y + 3.4, mz + edge.nz * 0.42, 5.2, 6.8, 0.55, edge.yaw);
  addBox(group, std(0x2a221c, 0.55, 0.08), mx + edge.nx * 0.58, y + 2.45, mz + edge.nz * 0.58, 2.1, 4.1, 0.18, edge.yaw);
  const rose = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 0.16, 18), glass);
  rose.rotation.x = Math.PI / 2;
  rose.rotation.y = edge.yaw;
  rose.position.set(mx + edge.nx * 0.5, y + 5.7, mz + edge.nz * 0.5);
  group.add(rose);

  const wallH = top || 28;
  for (let i = 0; i < outer.length; i++) {
    const a = outer[i];
    const b = outer[(i + 1) % outer.length];
    const face = outwardFace(a, b, hero.x, hero.z);
    if (face.len < 10) continue;
    const count = Math.max(2, Math.floor(face.len / 6.4));
    for (let k = 1; k < count; k++) {
      const t = k / count;
      addBox(group, stone, a[0] + face.dx * t + face.nx * 0.55, y + wallH * 0.38, a[1] + face.dz * t + face.nz * 0.55, 0.9, wallH * 0.74, 1.4, face.yaw);
    }
  }
  return boxBlocker(tx, tz, w * 0.62, w * 0.62, y + shaftH + 10);
}

function cathedral(group, hero) {
  const hit = leaningChurchTower(group, hero);
  gableRoof(group, hero, 0x3d4a46);
  const { y, outer, top } = hero;
  const stone = std(0xd9c7ae, 0.78, 0.03);
  const dark = std(0xb7a48c, 0.82, 0.03);
  const glass = glassMat(0x142430);
  const wallH = top || 28;
  const [tx, tz] = squareFacingCorner(outer);
  const face = edgeFacing(outer, hero.x, hero.z + 40);
  const clock = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, 0.14, 24), std(0xf3eee4, 0.4, 0.06));
  clock.rotation.x = Math.PI / 2;
  clock.rotation.y = Math.atan2(face.nx, face.nz);
  clock.position.set(tx + face.nx * 5.05, y + 48.4, tz + face.nz * 5.05);
  clock.userData.noShadow = true;
  group.add(clock);
  addBox(group, std(0x2a2420, 0.5, 0.08), clock.position.x + face.nx * 0.1, y + 48.6, clock.position.z + face.nz * 0.1, 0.08, 0.85, 0.05, face.yaw);
  addBox(group, std(0x2a2420, 0.5, 0.08), clock.position.x + face.nx * 0.1, y + 48.35, clock.position.z + face.nz * 0.1, 0.62, 0.07, 0.05, face.yaw);
  for (let i = 0; i < outer.length; i++) {
    const a = outer[i];
    const b = outer[(i + 1) % outer.length];
    const face = outwardFace(a, b, hero.x, hero.z);
    if (face.len < 8) continue;
    const count = Math.max(1, Math.round(face.len / 5.6));
    for (let k = 0; k < count; k++) {
      const t = (k + 0.5) / count;
      const x = a[0] + face.dx * t + face.nx * 0.72;
      const z = a[1] + face.dz * t + face.nz * 0.72;
      addBox(group, dark, x, y + wallH * 0.4, z, 1.35, wallH * 0.58, 0.34, face.yaw);
      addBox(group, glass, x + face.nx * 0.12, y + wallH * 0.38, z + face.nz * 0.12, 0.72, wallH * 0.46, 0.1, face.yaw);
      const arch = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.15, 3), glass);
      arch.rotation.y = face.yaw + Math.PI;
      arch.position.set(x + face.nx * 0.14, y + wallH * 0.66, z + face.nz * 0.14);
      arch.castShadow = true;
      group.add(arch);
      const hood = new THREE.Mesh(new THREE.ConeGeometry(0.62, 1.35, 3), stone);
      hood.rotation.y = face.yaw + Math.PI;
      hood.position.set(x + face.nx * 0.02, y + wallH * 0.68, z + face.nz * 0.02);
      hood.scale.z = 0.28;
      group.add(hood);
      addBox(group, stone, x - face.nx * 0.15, y + 1.3, z - face.nz * 0.15, 0.7, 2.6, 1.15, face.yaw);
    }
  }
  return hit;
}

function pavel(group, hero) {
  return squareishTower(group, hero, {
    wall: 0x8c342c,
    roof: 0x3c2824,
    trim: 0xd8c4a8,
    towerH: 28,
    towerW: 5.4,
    spire: 8.6,
    lean: 0,
    buttress: false,
    portal: true,
    naveButtress: false,
  });
}

function vojtech(group, hero) {
  return squareishTower(group, hero, {
    wall: 0xe8eef2,
    roof: 0x7a4332,
    trim: 0xf7f1ea,
    towerH: 26,
    towerW: 5.0,
    spire: 7.4,
    lean: 0,
    buttress: true,
    portal: true,
    naveButtress: true,
  });
}

function vetruse() {
  return null;
}

function forum(group, hero) {
  const { y, outer, top } = hero;
  const edge = longestEdge(outer);
  const mx = (edge.a[0] + edge.b[0]) / 2;
  const mz = (edge.a[1] + edge.b[1]) / 2;
  const glass = glassMat(0x3a5a6c);
  const frame = std(0xd5dbe0, 0.42, 0.22);
  const h = Math.max(8, (top || 12) * 0.72);
  addBox(group, glass, mx + edge.nx * 0.22, y + h * 0.48, mz + edge.nz * 0.22, Math.min(18, edge.len * 0.42), h * 0.72, 0.18, edge.yaw);
  addBox(group, frame, mx + edge.nx * 1.5, y + 4.4, mz + edge.nz * 1.5, Math.min(16, edge.len * 0.28), 0.18, 2.6, edge.yaw);
  addBox(group, std(0xc9a24a, 0.46, 0.18), mx + edge.nx * 1.5, y + 4.55, mz + edge.nz * 1.5, Math.min(14, edge.len * 0.24), 0.08, 2.4, edge.yaw);
  return null;
}

function nadrazi(group, hero) {
  const { y, outer } = hero;
  const edge = longestEdge(outer);
  const mx = (edge.a[0] + edge.b[0]) / 2;
  const mz = (edge.a[1] + edge.b[1]) / 2;
  const canopy = std(0xc9b79a, 0.62, 0.08);
  addBox(group, canopy, mx + edge.nx * 2.2, y + 5.2, mz + edge.nz * 2.2, Math.min(28, edge.len * 0.55), 0.24, 4.6, edge.yaw);
  const clock = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 0.18, 24), std(0xf4efe6, 0.38, 0.08));
  clock.rotation.x = Math.PI / 2;
  clock.rotation.y = edge.yaw;
  clock.position.set(mx + edge.nx * 0.22, y + 9.4, mz + edge.nz * 0.22);
  clock.userData.noShadow = true;
  group.add(clock);
  const hand = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.7, 0.06), std(0x2a2420, 0.5, 0.1));
  hand.position.copy(clock.position);
  hand.position.y += 0.18;
  group.add(hand);
  return null;
}

function divadlo(group, hero) {
  const { y, outer } = hero;
  const edge = longestEdge(outer);
  const trim = std(0xf2ebe0, 0.64, 0.05);
  const mx = (edge.a[0] + edge.b[0]) / 2;
  const mz = (edge.a[1] + edge.b[1]) / 2;
  const tx = (edge.b[0] - edge.a[0]) / (edge.len || 1);
  const tz = (edge.b[1] - edge.a[1]) / (edge.len || 1);
  for (const col of [-6.2, -2.1, 2.1, 6.2]) {
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 7.1, 12), trim);
    pillar.position.set(mx + tx * col + edge.nx * 0.85, y + 3.55, mz + tz * col + edge.nz * 0.85);
    pillar.castShadow = true;
    group.add(pillar);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.22, 0.9), trim);
    cap.position.set(pillar.position.x, y + 7.15, pillar.position.z);
    group.add(cap);
  }
  addBox(group, trim, mx + edge.nx * 0.85, y + 7.45, mz + edge.nz * 0.85, 14.6, 0.42, 1.3, edge.yaw);
  addBox(group, std(0x2a2420, 0.48, 0.1), mx + edge.nx * 0.22, y + 3.3, mz + edge.nz * 0.22, 6.6, 5.8, 0.28, edge.yaw);
  const pediment = new THREE.Mesh(new THREE.ConeGeometry(7.4, 2.2, 3), trim);
  pediment.rotation.y = edge.yaw + Math.PI;
  pediment.rotation.x = Math.PI;
  pediment.position.set(mx + edge.nx * 0.9, y + 8.7, mz + edge.nz * 0.9);
  pediment.scale.set(1, 1, 0.28);
  group.add(pediment);
  return null;
}

function edgeFacing(outer, tx, tz) {
  let best = longestEdge(outer);
  let score = -Infinity;
  for (let i = 0; i < outer.length; i++) {
    const a = outer[i];
    const b = outer[(i + 1) % outer.length];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 8) continue;
    const nx = dz / len;
    const nz = -dx / len;
    const mx = (a[0] + b[0]) / 2;
    const mz = (a[1] + b[1]) / 2;
    const facing = nx * (tx - mx) + nz * (tz - mz);
    if (facing > score) {
      score = facing;
      best = { a, b, len, yaw: Math.atan2(dx, dz), nx, nz };
    }
  }
  return best;
}

function zdar(group, hero) {
  const { y, outer, top } = hero;
  const edge = edgeFacing(outer, hero.x, hero.z - 80);
  const glass = glassMat(0x8aa4b4);
  const white = std(0xf4f6f7, 0.34, 0.08);
  const milk = std(0xe7ecef, 0.4, 0.06);
  const grey = std(0xb7c0c6, 0.36, 0.42);
  const stone = std(0x8a847a, 0.78, 0.06);
  const yellow = std(0xe2c56a, 0.62, 0.04);
  const metal = std(0xb7c0c6, 0.28, 0.62);
  const h = Math.max(18.5, top || 20);
  const floors = 4;
  const floorH = (h - 6.4) / floors;
  for (let i = 0; i < outer.length; i++) {
    const a = outer[i];
    const b = outer[(i + 1) % outer.length];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 3.2) continue;
    const nx = dz / len;
    const nz = -dx / len;
    const yaw = wallYaw(dx, dz);
    const mx = (a[0] + b[0]) / 2;
    const mz = (a[1] + b[1]) / 2;
    addBox(group, white, mx + nx * 0.34, y + h * 0.5, mz + nz * 0.34, len + 0.2, h, 0.5, yaw);
    addBox(group, stone, mx + nx * 0.48, y + 0.48, mz + nz * 0.48, len + 0.15, 0.96, 0.32, yaw);
    addBox(group, std(0xd5e2ea, 0.12, 0.35), mx + nx * 0.58, y + 2.55, mz + nz * 0.58, Math.max(2.6, len - 0.8), 3.15, 0.1, yaw);
    addBox(group, std(0xc5d6e0, 0.14, 0.32), mx + nx * 0.58, y + 5.55, mz + nz * 0.58, Math.max(2.6, len - 0.8), 2.35, 0.1, yaw);
    for (let floor = 0; floor < floors; floor++) {
      const baseY = y + 6.7 + floor * floorH;
      addBox(group, milk, mx + nx * 0.56, baseY + floorH * 0.28, mz + nz * 0.56, Math.max(2.4, len - 0.4), floorH * 0.42, 0.1, yaw);
      addBox(group, glass, mx + nx * 0.6, baseY + floorH * 0.68, mz + nz * 0.6, Math.max(2.4, len - 0.55), floorH * 0.34, 0.08, yaw);
      addBox(group, grey, mx + nx * 0.64, baseY + floorH * 0.5, mz + nz * 0.64, Math.max(2.4, len - 0.35), 0.08, 0.08, yaw);
      if (floor === 1 && len > 12) {
        addBox(group, yellow, mx + nx * 0.66, baseY + floorH * 0.86, mz + nz * 0.66, Math.min(len * 0.42, 16), 0.06, 0.18, yaw);
      }
    }
    addBox(group, white, mx + nx * 0.5, y + h + 0.55, mz + nz * 0.5, len + 0.4, 1.15, 0.55, yaw);
  }
  for (const point of outer) {
    const corner = new THREE.Mesh(new THREE.CylinderGeometry(3.15, 3.15, h + 1.1, 22), white);
    corner.position.set(point[0], y + (h + 1.1) / 2, point[1]);
    corner.castShadow = true;
    corner.receiveShadow = true;
    group.add(corner);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(3.22, 3.22, 0.1, 22), grey);
    band.position.set(point[0], y + 6.6, point[1]);
    group.add(band);
  }
  const ranked = outer
    .map((p) => ({
      p,
      facing: (p[0] - hero.x) * edge.nx + (p[1] - hero.z) * edge.nz,
    }))
    .sort((a, b) => b.facing - a.facing);
  const pavilionYaw = wallYaw(edge.b[0] - edge.a[0], edge.b[1] - edge.a[1]);
  const towerH = 6.4;
  for (const item of ranked.slice(0, 2)) {
    const insetX = item.p[0] + (hero.x - item.p[0]) * 0.16;
    const insetZ = item.p[1] + (hero.z - item.p[1]) * 0.16;
    addBox(group, white, insetX, y + h + towerH * 0.5, insetZ, 9.2, towerH, 8.4, pavilionYaw);
    addBox(group, white, insetX, y + h + towerH + 0.7, insetZ, 9.8, 1.4, 9.0, pavilionYaw);
    const round = new THREE.Mesh(new THREE.CylinderGeometry(3.3, 3.3, towerH + 1.4, 22), white);
    round.position.set(item.p[0] * 0.42 + insetX * 0.58, y + h + (towerH + 1.4) * 0.5, item.p[1] * 0.42 + insetZ * 0.58);
    round.castShadow = true;
    group.add(round);
  }
  const corner = ranked[0].p;
  const insetX = corner[0] + (hero.x - corner[0]) * 0.16;
  const insetZ = corner[1] + (hero.z - corner[1]) * 0.16;
  const faceX = edge.nx;
  const faceZ = edge.nz;
  const clockY = y + h + 3.6;
  const clock = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 2.35, 0.2, 32), std(0xf4efe4, 0.28, 0.06));
  clock.rotation.x = Math.PI / 2;
  clock.rotation.y = Math.atan2(faceX, faceZ);
  clock.position.set(insetX + faceX * 4.15, clockY, insetZ + faceZ * 4.15);
  clock.userData.noShadow = true;
  group.add(clock);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(2.22, 0.1, 8, 32), metal);
  ring.rotation.y = Math.atan2(faceX, faceZ);
  ring.position.copy(clock.position);
  group.add(ring);
  addBox(group, std(0x243038, 0.45, 0.1), clock.position.x + faceX * 0.1, clockY + 0.32, clock.position.z + faceZ * 0.1, 0.08, 1.25, 0.06, pavilionYaw);
  addBox(group, std(0x243038, 0.45, 0.1), clock.position.x + faceX * 0.1, clockY, clock.position.z + faceZ * 0.1, 0.86, 0.07, 0.06, pavilionYaw);
  const sign = signBoard('PALÁC ZDAR', 6.4, 1.05);
  sign.position.set(insetX + faceX * 4.2, y + h + 6.35, insetZ + faceZ * 4.2);
  sign.rotation.y = Math.atan2(faceX, faceZ);
  group.add(sign);
  return null;
}

function magistrat(group, hero) {
  const { y, outer } = hero;
  const edge = longestEdge(outer);
  const mx = (edge.a[0] + edge.b[0]) / 2;
  const mz = (edge.a[1] + edge.b[1]) / 2;
  const hall = std(0xc45a48, 0.7, 0.04);
  const trim = std(0xe8dcc8, 0.62, 0.05);
  addBox(group, hall, mx + edge.nx * 1.6, y + 4.4, mz + edge.nz * 1.6, Math.min(16, edge.len * 0.32), 8.2, 3.6, edge.yaw);
  addBox(group, trim, mx + edge.nx * 3.4, y + 4.8, mz + edge.nz * 3.4, Math.min(10, edge.len * 0.2), 0.28, 2.2, edge.yaw);
  for (const col of [-3.2, 0, 3.2]) {
    const tx = (edge.b[0] - edge.a[0]) / (edge.len || 1);
    const tz = (edge.b[1] - edge.a[1]) / (edge.len || 1);
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 6.4, 10), trim);
    pillar.position.set(mx + tx * col + edge.nx * 3.3, y + 3.2, mz + tz * col + edge.nz * 3.3);
    pillar.castShadow = true;
    group.add(pillar);
  }
  addBox(group, std(0x2a221c, 0.5, 0.08), mx + edge.nx * 0.2, y + 2.4, mz + edge.nz * 0.2, 2.4, 4.2, 0.2, edge.yaw);
  return null;
}

const BUILDERS = { cathedral, pavel, vojtech, vetruse, forum, nadrazi, divadlo, zdar, magistrat };

export function addHeroBuildings(group, heroes, detail = true) {
  const blockers = [];
  const root = new THREE.Group();
  root.name = 'heroes';
  const seen = new Set();
  for (const hero of heroes || []) {
    if (seen.has(hero.key)) continue;
    seen.add(hero.key);
    const build = BUILDERS[hero.key];
    if (!build) continue;
    if (!detail) {
      if (hero.key === 'cathedral' || hero.key === 'pavel' || hero.key === 'vojtech') {
        const hit = build(root, hero);
        if (hit) blockers.push(hit);
      }
      continue;
    }
    const hit = build(root, hero);
    if (hit) blockers.push(hit);
  }
  group.add(root);
  return blockers;
}
