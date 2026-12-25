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

function box(sx, sy, sz, x, y, z, rx = 0) {
  const geo = new THREE.BoxGeometry(sx, sy, sz);
  if (rx) geo.rotateX(rx);
  geo.translate(x, y, z);
  return geo;
}

function sedanBody() {
  const parts = [];
  parts.push(paint(box(1.78, 0.46, 4.15, 0, 0.58, 0.02), 0xffffff));
  parts.push(paint(box(1.7, 0.22, 1.35, 0, 0.78, 1.28), 0xffffff));
  parts.push(paint(box(1.66, 0.16, 0.95, 0, 0.74, -1.55), 0xffffff));
  parts.push(paint(box(1.82, 0.18, 0.28, 0, 0.4, 2.18), 0xffffff));
  parts.push(paint(box(1.82, 0.18, 0.26, 0, 0.4, -2.12), 0xffffff));
  const cabin = box(1.52, 0.62, 1.72, 0, 1.16, -0.18);
  parts.push(paint(cabin, 0xffffff));
  const roof = box(1.46, 0.08, 1.55, 0, 1.5, -0.22);
  parts.push(paint(roof, 0xffffff));
  const windshield = box(1.42, 0.52, 0.06, 0, 1.18, 0.72, -0.55);
  parts.push(paint(windshield, 0xffffff));
  const rearGlass = box(1.4, 0.46, 0.06, 0, 1.16, -1.08, 0.48);
  parts.push(paint(rearGlass, 0xffffff));
  const merged = mergeGeometries(parts, false);
  merged.computeVertexNormals();
  return merged;
}

function glassCabin() {
  const parts = [];
  parts.push(box(1.28, 0.42, 0.04, 0, 1.18, 0.7, -0.55));
  parts.push(box(1.26, 0.38, 0.04, 0, 1.16, -1.04, 0.48));
  parts.push(box(0.04, 0.36, 0.7, -0.76, 1.18, 0.18));
  parts.push(box(0.04, 0.36, 0.7, 0.76, 1.18, 0.18));
  parts.push(box(0.04, 0.34, 0.55, -0.76, 1.16, -0.58));
  parts.push(box(0.04, 0.34, 0.55, 0.76, 1.16, -0.58));
  const merged = mergeGeometries(parts, false);
  merged.computeVertexNormals();
  return merged;
}

function wheel(x, z) {
  const parts = [];
  const tire = new THREE.CylinderGeometry(0.33, 0.33, 0.22, 18);
  tire.rotateZ(Math.PI / 2);
  tire.translate(x, 0.33, z);
  parts.push(paint(tire, 0x121418));
  const rim = new THREE.CylinderGeometry(0.18, 0.18, 0.24, 14);
  rim.rotateZ(Math.PI / 2);
  rim.translate(x, 0.33, z);
  parts.push(paint(rim, 0xb7c0c8));
  const hub = new THREE.CylinderGeometry(0.06, 0.06, 0.26, 10);
  hub.rotateZ(Math.PI / 2);
  hub.translate(x, 0.33, z);
  parts.push(paint(hub, 0x3a4248));
  const arch = new THREE.TorusGeometry(0.38, 0.05, 6, 12, Math.PI);
  arch.rotateY(Math.PI / 2);
  arch.translate(x > 0 ? 0.9 : -0.9, 0.34, z);
  parts.push(paint(arch, 0x1c2026));
  return parts;
}

function detailPieces() {
  const pieces = [];
  pieces.push(paint(box(1.7, 0.06, 3.6, 0, 0.32, 0), 0x1a1e24));
  pieces.push(paint(box(0.22, 0.1, 0.16, -0.98, 1.08, 0.42), 0x1a1e24));
  pieces.push(paint(box(0.22, 0.1, 0.16, 0.98, 1.08, 0.42), 0x1a1e24));
  pieces.push(paint(box(0.42, 0.1, 0.04, 0, 0.46, 2.32), 0xe8e4d8));
  pieces.push(paint(box(0.42, 0.1, 0.04, 0, 0.48, -2.26), 0xd8d2c8));
  pieces.push(paint(box(0.9, 0.16, 0.06, 0, 0.56, 2.16), 0x1c2228));
  pieces.push(paint(box(0.05, 0.02, 1.5, -0.9, 0.82, 0.05), 0x2a3038));
  pieces.push(paint(box(0.05, 0.02, 1.5, 0.9, 0.82, 0.05), 0x2a3038));
  for (const [x, z] of [
    [-0.92, 1.28],
    [0.92, 1.28],
    [-0.92, -1.32],
    [0.92, -1.32],
  ]) pieces.push(...wheel(x, z));
  return pieces;
}

function lampPieces() {
  const pieces = [];
  pieces.push(paint(box(0.36, 0.12, 0.06, -0.58, 0.62, 2.12), 0xfff4d2));
  pieces.push(paint(box(0.36, 0.12, 0.06, 0.58, 0.62, 2.12), 0xfff4d2));
  pieces.push(paint(box(0.32, 0.1, 0.05, -0.58, 0.66, -2.08), 0xc41818));
  pieces.push(paint(box(0.32, 0.1, 0.05, 0.58, 0.66, -2.08), 0xc41818));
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
    roughness: 0.34,
    metalness: 0.42,
  });
}

export function carBodyMaterial() {
  return new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.3,
    metalness: 0.38,
    clearcoat: 0.55,
    clearcoatRoughness: 0.2,
  });
}

export function carGlassMaterial() {
  return new THREE.MeshStandardMaterial({
    color: 0x163044,
    roughness: 0.08,
    metalness: 0.55,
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
