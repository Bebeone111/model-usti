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

function sedanBody() {
  const parts = [];
  parts.push(box(1.64, 0.38, 4.15, 0, 0.5, 0.02));
  const hood = box(1.52, 0.1, 1.28, 0, 0.78, 1.28);
  hood.rotateX(-0.12);
  parts.push(hood);
  const trunk = box(1.5, 0.1, 0.92, 0, 0.76, -1.48);
  trunk.rotateX(0.1);
  parts.push(trunk);
  parts.push(box(1.4, 0.5, 1.72, 0, 1.08, -0.08));
  parts.push(box(1.32, 0.07, 1.58, 0, 1.36, -0.12));
  parts.push(box(1.58, 0.1, 3.7, 0, 0.28, 0));
  parts.push(box(1.7, 0.16, 0.18, 0, 0.36, 2.12));
  parts.push(box(1.7, 0.16, 0.16, 0, 0.36, -2.1));
  const merged = mergeGeometries(parts, false);
  merged.computeVertexNormals();
  return merged;
}

function glassCabin() {
  const parts = [];
  const windshield = new THREE.BoxGeometry(1.34, 0.48, 0.04);
  windshield.rotateX(-0.5);
  windshield.translate(0, 1.04, 0.74);
  parts.push(windshield);
  const rear = new THREE.BoxGeometry(1.3, 0.4, 0.04);
  rear.rotateX(0.46);
  rear.translate(0, 1.06, -0.98);
  parts.push(rear);
  parts.push(box(0.04, 0.36, 1.32, -0.71, 1.08, -0.1));
  parts.push(box(0.04, 0.36, 1.32, 0.71, 1.08, -0.1));
  const merged = mergeGeometries(parts, false);
  merged.computeVertexNormals();
  return merged;
}

function detailPieces() {
  const pieces = [];
  pieces.push(paint(box(1.72, 0.14, 0.16, 0, 0.32, 2.18), 0x2a3038));
  pieces.push(paint(box(1.72, 0.14, 0.14, 0, 0.32, -2.16), 0x2a3038));
  pieces.push(paint(box(1.7, 0.08, 3.55, 0, 0.22, 0), 0x1a1e24));
  pieces.push(paint(box(0.2, 0.1, 0.14, -0.96, 1.02, 0.62), 0x1a1e24));
  pieces.push(paint(box(0.2, 0.1, 0.14, 0.96, 1.02, 0.62), 0x1a1e24));
  pieces.push(paint(box(0.46, 0.12, 0.04, 0, 0.42, 2.2), 0xe8e4d8));
  pieces.push(paint(box(0.46, 0.12, 0.04, 0, 0.42, -2.18), 0xe8e4d8));
  const wheelGeo = new THREE.CylinderGeometry(0.33, 0.33, 0.26, 20);
  wheelGeo.rotateZ(Math.PI / 2);
  for (const [x, z] of [
    [-0.92, 1.28],
    [0.92, 1.28],
    [-0.92, -1.32],
    [0.92, -1.32],
  ]) {
    const wheel = wheelGeo.clone();
    wheel.translate(x, 0.34, z);
    pieces.push(paint(wheel, 0x121418));
    const hub = new THREE.CylinderGeometry(0.15, 0.15, 0.25, 12);
    hub.rotateZ(Math.PI / 2);
    hub.translate(x, 0.34, z);
    pieces.push(paint(hub, 0xc0c6ce));
    const arch = box(0.18, 0.22, 0.7, x * 0.98, 0.52, z);
    pieces.push(paint(arch, 0x16191d));
  }
  return pieces;
}

function lampPieces() {
  const pieces = [];
  pieces.push(paint(box(0.34, 0.1, 0.06, -0.58, 0.58, 2.16), 0xfff4d2));
  pieces.push(paint(box(0.34, 0.1, 0.06, 0.58, 0.58, 2.16), 0xfff4d2));
  pieces.push(paint(box(0.3, 0.08, 0.05, -0.58, 0.6, -2.14), 0xc41818));
  pieces.push(paint(box(0.3, 0.08, 0.05, 0.58, 0.6, -2.14), 0xc41818));
  return pieces;
}

export function carBodyGeometry() {
  return sedanBody();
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
    roughness: 0.28,
    metalness: 0.42,
    clearcoat: 0.72,
    clearcoatRoughness: 0.18,
  });
}

export function carGlassMaterial() {
  return new THREE.MeshStandardMaterial({
    color: 0x1a3040,
    roughness: 0.06,
    metalness: 0.78,
    transparent: true,
    opacity: 0.78,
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
  const body = new THREE.Mesh(sedanBody(), carBodyMaterial());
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
