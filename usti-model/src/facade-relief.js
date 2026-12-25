import * as THREE from 'three';

function fract(value) {
  return value - Math.floor(value);
}

function facadeRhythm(seed) {
  const style = Math.floor(fract(seed * 9.17) * 5);
  let cell = 2.55 + (3.45 - 2.55) * fract(seed * 13.7);
  if (style === 2) cell = 2.35;
  if (style === 3) cell = 3.7;
  if (style >= 4) cell = 2.7;
  const narrow = style === 1;
  return {
    cell,
    shift: fract(seed * 5.3) * cell,
    width: narrow ? 0.86 : 1.02,
    height: narrow ? 1.92 : 1.74,
    balcony: style === 3 || style === 4,
  };
}

function windowUnit() {
  const recess = new THREE.BoxGeometry(1.12, 2.05, 0.38);
  recess.translate(0, 0, -0.16);
  const frame = new THREE.BoxGeometry(1.4, 2.32, 0.16);
  const glass = new THREE.BoxGeometry(0.96, 1.84, 0.04);
  glass.translate(0, 0, 0.08);
  const sill = new THREE.BoxGeometry(1.58, 0.12, 0.4);
  sill.translate(0, -1.22, 0.18);
  const lintel = new THREE.BoxGeometry(1.52, 0.14, 0.26);
  lintel.translate(0, 1.22, 0.1);
  const mullion = new THREE.BoxGeometry(0.055, 1.76, 0.05);
  mullion.translate(0, 0, 0.1);
  return { recess, frame, glass, sill, lintel, mullion };
}

function shopUnit() {
  const frame = new THREE.BoxGeometry(2.15, 2.55, 0.16);
  const glass = new THREE.BoxGeometry(1.86, 2.22, 0.05);
  glass.translate(0, -0.04, 0.08);
  const awning = new THREE.BoxGeometry(2.28, 0.08, 0.92);
  awning.translate(0, 1.28, 0.42);
  awning.rotateX(-0.18);
  return { frame, glass, awning };
}

export function createFacadeRelief(segments, quality = 'medium') {
  const root = new THREE.Group();
  root.name = 'facade-relief';
  if (!segments?.length || quality === 'low') {
    return { group: root, update() {} };
  }
  const cap = quality === 'high' ? 5200 : 3600;
  const shopCap = quality === 'high' ? 900 : 620;
  const parts = windowUnit();
  const shops = shopUnit();
  const recessMat = new THREE.MeshStandardMaterial({ color: 0x2c2824, roughness: 0.88, metalness: 0.02 });
  const frameMat = new THREE.MeshStandardMaterial({ color: 0xf4efe4, roughness: 0.56, metalness: 0.04 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x1a3344,
    roughness: 0.08,
    metalness: 0.62,
    envMapIntensity: 1.35,
  });
  const sillMat = new THREE.MeshStandardMaterial({ color: 0xd8ccb4, roughness: 0.68, metalness: 0.03 });
  const shopGlassMat = new THREE.MeshStandardMaterial({
    color: 0x1c3344,
    roughness: 0.1,
    metalness: 0.55,
  });
  const awningMat = new THREE.MeshStandardMaterial({ color: 0x8d3a32, roughness: 0.72, metalness: 0.04 });
  const recesses = new THREE.InstancedMesh(parts.recess, recessMat, cap);
  const frames = new THREE.InstancedMesh(parts.frame, frameMat, cap);
  const glass = new THREE.InstancedMesh(parts.glass, glassMat, cap);
  const sills = new THREE.InstancedMesh(parts.sill, sillMat, cap);
  const lintels = new THREE.InstancedMesh(parts.lintel, sillMat, cap);
  const mullions = new THREE.InstancedMesh(parts.mullion, frameMat, cap);
  const shopFrames = new THREE.InstancedMesh(shops.frame, frameMat, shopCap);
  const shopGlass = new THREE.InstancedMesh(shops.glass, shopGlassMat, shopCap);
  const awnings = new THREE.InstancedMesh(shops.awning, awningMat, shopCap);
  for (const mesh of [recesses, frames, glass, sills, lintels, mullions, shopFrames, shopGlass, awnings]) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.count = 0;
    root.add(mesh);
  }
  glass.castShadow = false;
  shopGlass.castShadow = false;

  const dummy = new THREE.Object3D();
  const radius = quality === 'high' ? 136 : 108;
  let lastX = Infinity;
  let lastZ = Infinity;

  function place(mesh, index, x, y, z, yaw, sx, sy) {
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(sx, sy, 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(index, dummy.matrix);
  }

  function rebuild(px, pz) {
    let n = 0;
    let s = 0;
    for (const seg of segments) {
      const mx = (seg.ax + seg.bx) * 0.5;
      const mz = (seg.az + seg.bz) * 0.5;
      if (Math.hypot(mx - px, mz - pz) > radius) continue;
      const dx = seg.bx - seg.ax;
      const dz = seg.bz - seg.az;
      const len = Math.hypot(dx, dz) || 1;
      const nx = dz / len;
      const nz = -dx / len;
      const yaw = Math.atan2(nx, nz);
      const rhythm = facadeRhythm(seg.seed);
      const span = Math.max(2.4, seg.top - seg.base);
      const floorH = span / seg.floors;
      const start = seg.acc;
      const end = seg.acc + len;
      let cellIndex = Math.floor((start + rhythm.shift) / rhythm.cell);
      for (let guard = 0; guard < 80 && n < cap; guard++) {
        const center = (cellIndex + 0.5) * rhythm.cell - rhythm.shift;
        cellIndex += 1;
        if (center > end - 0.45) break;
        if (center < start + 0.45) continue;
        const t = (center - start) / len;
        const x = seg.ax + dx * t + nx * 0.24;
        const z = seg.az + dz * t + nz * 0.24;
        const ground = seg.y0 + (seg.y1 - seg.y0) * t;
        if (s < shopCap && len > 5.5 && fract(seg.seed * 7.7 + cellIndex * 0.37) > 0.42) {
          const shopY = ground + Math.min(1.55, floorH * 0.48);
          place(shopFrames, s, x, shopY, z, yaw, 1, 1);
          place(shopGlass, s, x + nx * 0.03, shopY, z + nz * 0.03, yaw, 1, 1);
          place(awnings, s, x + nx * 0.08, shopY, z + nz * 0.08, yaw, 1, 1);
          s += 1;
        }
        for (let floor = 1; floor < seg.floors && n < cap; floor++) {
          const y = ground + floor * floorH + floorH * 0.5;
          const sx = rhythm.width / 1.12;
          const sy = rhythm.height / 2.05;
          place(recesses, n, x - nx * 0.05, y, z - nz * 0.05, yaw, sx, sy);
          place(frames, n, x, y, z, yaw, sx, sy);
          place(glass, n, x + nx * 0.03, y, z + nz * 0.03, yaw, sx, sy);
          place(sills, n, x, y, z, yaw, sx, sy);
          place(lintels, n, x, y, z, yaw, sx, sy);
          place(mullions, n, x + nx * 0.04, y, z + nz * 0.04, yaw, sx, sy);
          n += 1;
        }
      }
      if (n >= cap) break;
    }
    for (const mesh of [recesses, frames, glass, sills, lintels, mullions]) {
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
    }
    for (const mesh of [shopFrames, shopGlass, awnings]) {
      mesh.count = s;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  return {
    group: root,
    update(px, pz) {
      if (Math.hypot(px - lastX, pz - lastZ) < 5.5) return;
      lastX = px;
      lastZ = pz;
      rebuild(px, pz);
    },
  };
}
