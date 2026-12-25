import * as THREE from 'three';

function fract(value) {
  return value - Math.floor(value);
}

function facadeRhythm(seed) {
  const style = Math.floor(fract(seed * 9.17) * 5);
  let cell = 2.35 + (3.35 - 2.35) * fract(seed * 13.7);
  if (style === 2) cell = 2.15;
  if (style === 3) cell = 3.55;
  if (style >= 4) cell = 2.55;
  const narrow = style === 1;
  return {
    cell,
    shift: fract(seed * 5.3) * cell,
    width: narrow ? 0.92 : 1.18,
    height: narrow ? 1.72 : 1.48,
  };
}

function windowUnit() {
  const recess = new THREE.BoxGeometry(1.18, 1.52, 0.28);
  recess.translate(0, 0, -0.12);
  const frame = new THREE.BoxGeometry(1.46, 1.82, 0.16);
  const glass = new THREE.BoxGeometry(0.98, 1.28, 0.04);
  glass.translate(0, 0, 0.08);
  const sill = new THREE.BoxGeometry(1.62, 0.1, 0.34);
  sill.translate(0, -0.96, 0.14);
  const lintel = new THREE.BoxGeometry(1.54, 0.12, 0.24);
  lintel.translate(0, 0.96, 0.1);
  return { recess, frame, glass, sill, lintel };
}

export function createFacadeRelief(segments, quality = 'medium') {
  const root = new THREE.Group();
  root.name = 'facade-relief';
  if (!segments?.length || quality === 'low') {
    return { group: root, update() {} };
  }
  const cap = quality === 'high' ? 4800 : 3200;
  const parts = windowUnit();
  const recessMat = new THREE.MeshStandardMaterial({ color: 0x3a342c, roughness: 0.86, metalness: 0.02 });
  const frameMat = new THREE.MeshStandardMaterial({ color: 0xf3ead8, roughness: 0.58, metalness: 0.04 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x1a3344,
    roughness: 0.08,
    metalness: 0.62,
    envMapIntensity: 1.35,
  });
  const sillMat = new THREE.MeshStandardMaterial({ color: 0xd4c6ae, roughness: 0.68, metalness: 0.03 });
  const recesses = new THREE.InstancedMesh(parts.recess, recessMat, cap);
  const frames = new THREE.InstancedMesh(parts.frame, frameMat, cap);
  const glass = new THREE.InstancedMesh(parts.glass, glassMat, cap);
  const sills = new THREE.InstancedMesh(parts.sill, sillMat, cap);
  const lintels = new THREE.InstancedMesh(parts.lintel, sillMat, cap);
  for (const mesh of [recesses, frames, glass, sills, lintels]) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.count = 0;
    root.add(mesh);
  }
  glass.castShadow = false;

  const dummy = new THREE.Object3D();
  const radius = quality === 'high' ? 128 : 96;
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
        const x = seg.ax + dx * t + nx * 0.22;
        const z = seg.az + dz * t + nz * 0.22;
        const ground = seg.y0 + (seg.y1 - seg.y0) * t;
        for (let floor = 1; floor < seg.floors && n < cap; floor++) {
          const y = ground + floor * floorH + floorH * 0.52;
          const sx = rhythm.width / 1.28;
          const sy = rhythm.height / 1.62;
          place(recesses, n, x - nx * 0.04, y, z - nz * 0.04, yaw, sx, sy);
          place(frames, n, x, y, z, yaw, sx, sy);
          place(glass, n, x + nx * 0.03, y, z + nz * 0.03, yaw, sx, sy);
          place(sills, n, x, y, z, yaw, sx, sy);
          place(lintels, n, x, y, z, yaw, sx, sy);
          n += 1;
        }
      }
      if (n >= cap) break;
    }
    for (const mesh of [recesses, frames, glass, sills, lintels]) {
      mesh.count = n;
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
