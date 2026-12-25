import * as THREE from 'three';

export function createWalker() {
  return { vx: 0, vz: 0, yVel: 0 };
}

export function stepWalker(state, wishX, wishZ, dt, blocked, trySlide) {
  const accel = 38;
  const friction = 22;
  const maxSpeed = Math.hypot(wishX, wishZ);
  if (maxSpeed > 0.05) {
    const ax = (wishX - state.vx) * Math.min(1, accel * dt);
    const az = (wishZ - state.vz) * Math.min(1, accel * dt);
    state.vx += ax;
    state.vz += az;
  } else {
    const speed = Math.hypot(state.vx, state.vz);
    if (speed > 0.02) {
      const drop = Math.min(speed, friction * dt);
      state.vx *= (speed - drop) / speed;
      state.vz *= (speed - drop) / speed;
    } else {
      state.vx = 0;
      state.vz = 0;
    }
  }
  const dx = state.vx * dt;
  const dz = state.vz * dt;
  const moved = trySlide(dx, dz, blocked);
  if (!moved.x) state.vx *= 0.15;
  if (!moved.z) state.vz *= 0.15;
  return moved;
}

export function addLooseProps(group, sample, spots) {
  const root = new THREE.Group();
  root.name = 'loose-props';
  const crateMat = new THREE.MeshStandardMaterial({ color: 0x8a5a32, roughness: 0.78, metalness: 0.04 });
  const slatMat = new THREE.MeshStandardMaterial({ color: 0x6a4324, roughness: 0.82, metalness: 0.03 });
  const binMat = new THREE.MeshStandardMaterial({ color: 0x3a4650, roughness: 0.55, metalness: 0.18 });
  const props = [];
  spots.forEach((spot, i) => {
    const crate = i % 2 === 0;
    let mesh;
    if (crate) {
      mesh = new THREE.Group();
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.42, 0.55), crateMat);
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.57, 0.05, 0.57), slatMat);
      band.position.y = 0.08;
      const lid = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.04, 0.58), slatMat);
      lid.position.y = 0.22;
      mesh.add(box, band, lid);
    } else {
      mesh = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.18, 0.7, 12), binMat);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.025, 6, 14), binMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 0.34;
      mesh.add(body, rim);
    }
    const y = sample(spot.x, spot.z) + (crate ? 0.21 : 0.35);
    mesh.position.set(spot.x, y, spot.z);
    mesh.traverse((obj) => {
      if (!obj.isMesh) return;
      obj.castShadow = true;
      obj.receiveShadow = true;
    });
    root.add(mesh);
    props.push({
      mesh,
      x: spot.x,
      z: spot.z,
      y,
      vx: 0,
      vz: 0,
      vy: 0,
      radius: crate ? 0.38 : 0.24,
      rest: crate ? 0.21 : 0.35,
      mass: crate ? 1.4 : 0.7,
    });
  });
  group.add(root);

  return {
    props,
    update(dt, player, blocked, sampleGround) {
      for (const prop of props) {
        const dx = prop.x - player.x;
        const dz = prop.z - player.z;
        const dist = Math.hypot(dx, dz) || 0.001;
        const hit = player.radius + prop.radius + 0.08;
        if (dist < hit) {
          const push = (hit - dist) / prop.mass;
          const nx = dx / dist;
          const nz = dz / dist;
          const rel = (player.vx || 0) * nx + (player.vz || 0) * nz;
          prop.vx += nx * (push * 8 + Math.max(0, -rel) * 0.55);
          prop.vz += nz * (push * 8 + Math.max(0, -rel) * 0.55);
          prop.vy += 0.4;
        }
        prop.vx *= Math.max(0, 1 - 3.4 * dt);
        prop.vz *= Math.max(0, 1 - 3.4 * dt);
        prop.vy -= 14 * dt;
        const nx = prop.x + prop.vx * dt;
        const nz = prop.z + prop.vz * dt;
        if (!blocked(nx, nz, prop.radius)) {
          prop.x = nx;
          prop.z = nz;
        } else {
          prop.vx *= -0.25;
          prop.vz *= -0.25;
        }
        const ground = sampleGround(prop.x, prop.z) + prop.rest;
        prop.y += prop.vy * dt;
        if (prop.y < ground) {
          prop.y = ground;
          prop.vy *= -0.18;
          if (Math.abs(prop.vy) < 0.4) prop.vy = 0;
        }
        prop.mesh.position.set(prop.x, prop.y, prop.z);
        prop.mesh.rotation.y += prop.vx * dt * 0.4;
        prop.mesh.rotation.z = Math.max(-0.18, Math.min(0.18, -prop.vx * 0.04));
        prop.mesh.rotation.x = Math.max(-0.18, Math.min(0.18, prop.vz * 0.04));
      }
    },
    blocks(x, z, radius) {
      for (const prop of props) {
        if (Math.hypot(prop.x - x, prop.z - z) < prop.radius + radius) return true;
      }
      return false;
    },
  };
}
