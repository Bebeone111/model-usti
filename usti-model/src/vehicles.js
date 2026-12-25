import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function paint(geo, color) {
  const c = new THREE.Color(color);
  const count = geo.attributes.position.count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

function box(sx, sy, sz, x, y, z) {
  const geo = new THREE.BoxGeometry(sx, sy, sz);
  geo.translate(x, y, z);
  return geo;
}

function profileExtrude(points, width, bevel = 0.045) {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) shape.lineTo(points[i][0], points[i][1]);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel * 0.85,
    bevelSegments: 2,
    curveSegments: 1,
  });
  geo.translate(0, 0, -width / 2);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function sedanBody() {
  // Beltline body only. The greenhouse sits above this so the side view is a car, not a brick.
  return profileExtrude(
    [
      [-2.16, 0.28],
      [2.14, 0.28],
      [2.22, 0.42],
      [1.86, 0.56],
      [1.28, 0.68],
      [0.42, 0.74],
      [-1.15, 0.76],
      [-1.78, 0.68],
      [-2.16, 0.52],
      [-2.22, 0.4],
    ],
    1.78,
    0.055,
  );
}

function glassCabin() {
  return profileExtrude(
    [
      [0.52, 0.72],
      [0.08, 1.22],
      [-0.78, 1.3],
      [-1.28, 0.98],
      [-1.34, 0.74],
    ],
    1.52,
    0.012,
  );
}

function roofPanel() {
  return profileExtrude(
    [
      [0.02, 1.18],
      [-0.74, 1.26],
      [-0.78, 1.32],
      [0.0, 1.24],
    ],
    1.46,
    0.01,
  );
}

function detailPieces() {
  const pieces = [];
  pieces.push(paint(box(1.78, 0.12, 0.16, 0, 0.34, 2.2), 0x2a3038));
  pieces.push(paint(box(1.78, 0.12, 0.14, 0, 0.34, -2.16), 0x24282e));
  pieces.push(paint(box(1.7, 0.07, 3.7, 0, 0.24, 0), 0x1a1e24));
  pieces.push(paint(box(0.22, 0.1, 0.16, -0.98, 1.02, 0.42), 0x1a1e24));
  pieces.push(paint(box(0.22, 0.1, 0.16, 0.98, 1.02, 0.42), 0x1a1e24));
  pieces.push(paint(box(0.42, 0.1, 0.04, 0, 0.42, 2.24), 0xe8e4d8));
  pieces.push(paint(box(0.42, 0.1, 0.04, 0, 0.44, -2.22), 0xd8d2c8));
  pieces.push(paint(box(1.15, 0.16, 0.08, 0, 0.5, 2.2), 0x1c2228));
  const wheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.28, 22);
  wheelGeo.rotateZ(Math.PI / 2);
  for (const [x, z] of [
    [-0.96, 1.32],
    [0.96, 1.32],
    [-0.96, -1.34],
    [0.96, -1.34],
  ]) {
    const wheel = wheelGeo.clone();
    wheel.translate(x, 0.36, z);
    pieces.push(paint(wheel, 0x121418));
    const hub = new THREE.CylinderGeometry(0.16, 0.16, 0.3, 14);
    hub.rotateZ(Math.PI / 2);
    hub.translate(x, 0.36, z);
    pieces.push(paint(hub, 0xc5ccd4));
    const arch = box(0.16, 0.28, 0.78, x > 0 ? 0.9 : -0.9, 0.58, z);
    pieces.push(paint(arch, 0x1a1e24));
  }
  return pieces;
}

function lampPieces() {
  const pieces = [];
  pieces.push(paint(box(0.38, 0.12, 0.06, -0.58, 0.58, 2.2), 0xfff4d2));
  pieces.push(paint(box(0.38, 0.12, 0.06, 0.58, 0.58, 2.2), 0xfff4d2));
  pieces.push(paint(box(0.34, 0.1, 0.05, -0.58, 0.62, -2.16), 0xc41818));
  pieces.push(paint(box(0.34, 0.1, 0.05, 0.58, 0.62, -2.16), 0xc41818));
  return pieces;
}

export function carBodyGeometry() {
  const body = sedanBody();
  const roof = roofPanel();
  const merged = mergeGeometries([body, roof], false);
  merged.computeVertexNormals();
  return merged;
}

export function carDetailGeometry() {
  return mergeGeometries(detailPieces(), false);
}

export function carGlassGeometry() {
  return glassCabin();
}

export function carLampGeometry() {
  return mergeGeometries(lampPieces(), false);
}

export function carGeometry() {
  return mergeGeometries([sedanBody(), carDetailGeometry(), carLampGeometry()], false);
}

export function carMaterial() {
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.32,
    metalness: 0.48,
  });
}

export function carBodyMaterial() {
  return new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.26,
    metalness: 0.46,
    clearcoat: 0.78,
    clearcoatRoughness: 0.16,
  });
}

export function carGlassMaterial() {
  return new THREE.MeshStandardMaterial({
    color: 0x152838,
    roughness: 0.05,
    metalness: 0.82,
    transparent: true,
    opacity: 0.82,
  });
}

export function carLampMaterial() {
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.22,
    metalness: 0.1,
    emissive: 0xffe2a0,
    emissiveIntensity: 0.7,
  });
}

export const CAR_COLORS = [0xe8edf2, 0x1f262e, 0xa33a32, 0x245a94, 0xc9b896, 0x2f6a45, 0xd8d2c4, 0x6a3a72, 0xc45a28];

export function makeCarMesh(color = 0xc45a32) {
  const group = new THREE.Group();
  const body = new THREE.Mesh(carBodyGeometry(), carBodyMaterial());
  body.material.color.setHex(color);
  const glass = new THREE.Mesh(carGlassGeometry(), carGlassMaterial());
  const detail = new THREE.Mesh(carDetailGeometry(), carMaterial());
  const lamps = new THREE.Mesh(carLampGeometry(), carLampMaterial());
  for (const mesh of [body, glass, detail, lamps]) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  glass.castShadow = false;
  return group;
}
