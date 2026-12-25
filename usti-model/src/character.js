import * as THREE from 'three';

function mat(color, roughness = 0.72, metalness = 0.04) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

function limb(radius, length, material, segs = 10) {
  const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(radius, Math.max(0.04, length - radius * 2), 4, segs), material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function makePerson() {
  const skin = mat(0xc9956e, 0.55, 0.02);
  const hair = mat(0x241c16, 0.84, 0.02);
  const jacket = mat(0x2f6ea3, 0.58, 0.06);
  const shirt = mat(0xe4dccf, 0.68, 0.03);
  const pants = mat(0x2a3340, 0.76, 0.04);
  const shoes = mat(0x1a1612, 0.42, 0.14);
  const sole = mat(0x3a342c, 0.9, 0.02);
  const bag = mat(0x4a3428, 0.68, 0.06);
  const eye = mat(0x1a1614, 0.35, 0.08);
  const white = mat(0xf4f0ea, 0.4, 0.02);

  const group = new THREE.Group();
  group.name = 'person';

  const hips = new THREE.Mesh(new THREE.CapsuleGeometry(0.125, 0.1, 4, 12), pants);
  hips.position.y = 0.92;
  hips.rotation.z = Math.PI / 2;
  hips.castShadow = true;
  group.add(hips);

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.145, 0.36, 5, 12), jacket);
  torso.position.y = 1.22;
  torso.scale.set(1.08, 1, 0.72);
  const hem = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.2, 12), jacket);
  hem.position.y = 0.98;
  hem.scale.set(1.05, 1, 0.72);
  hem.castShadow = true;
  group.add(hem);
  const shoulders = new THREE.Mesh(new THREE.CapsuleGeometry(0.078, 0.38, 4, 10), jacket);
  shoulders.position.y = 1.42;
  shoulders.rotation.z = Math.PI / 2;
  shoulders.castShadow = true;
  group.add(shoulders);
  torso.castShadow = true;
  group.add(torso);

  const lapel = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.18, 0.04), shirt);
  lapel.position.set(0, 1.34, -0.12);
  group.add(lapel);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.016, 6, 14), shirt);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 1.43;
  group.add(collar);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.046, 0.12, 10), skin);
  neck.position.y = 1.5;
  group.add(neck);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.1, 16, 14), skin);
  head.position.y = 1.62;
  head.scale.set(0.88, 1.12, 0.92);
  head.castShadow = true;
  group.add(head);

  const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), hair);
  hairCap.position.y = 1.665;
  hairCap.scale.set(1.02, 0.92, 1.08);
  group.add(hairCap);
  const hairBack = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), hair);
  hairBack.position.set(0, 1.6, 0.05);
  hairBack.scale.set(1.08, 0.85, 0.95);
  group.add(hairBack);

  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), skin);
  nose.position.set(0, 1.575, -0.1);
  nose.scale.set(0.7, 0.85, 1.1);
  group.add(nose);

  for (const side of [-1, 1]) {
    const sclera = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 6), white);
    sclera.position.set(side * 0.034, 1.6, -0.092);
    sclera.scale.set(1.15, 0.85, 0.55);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.008, 8, 6), eye);
    pupil.position.set(side * 0.034, 1.6, -0.102);
    group.add(sclera, pupil);
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), skin);
    ear.position.set(side * 0.098, 1.575, 0.01);
    ear.scale.set(0.55, 1, 0.7);
    group.add(ear);
  }

  const pack = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.16, 3, 8), bag);
  pack.position.set(0, 1.18, 0.17);
  pack.scale.set(1.15, 1, 0.7);
  pack.castShadow = true;
  group.add(pack);
  const strapL = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.28, 0.03), bag);
  strapL.position.set(-0.08, 1.28, -0.02);
  const strapR = strapL.clone();
  strapR.position.x = 0.08;
  group.add(strapL, strapR);

  const hipY = 0.9;
  const upper = 0.38;
  const lower = 0.38;

  function leg(side) {
    const hip = new THREE.Group();
    hip.position.set(side * 0.09, hipY, 0);
    const thigh = limb(0.056, upper, pants);
    thigh.position.y = -upper / 2;
    const knee = new THREE.Group();
    knee.position.y = -upper;
    const shin = limb(0.046, lower, pants);
    shin.position.y = -lower / 2;
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.05, 0.24), shoes);
    foot.position.set(0, -lower - 0.02, -0.055);
    foot.castShadow = true;
    const soleMesh = new THREE.Mesh(new THREE.BoxGeometry(0.094, 0.016, 0.25), sole);
    soleMesh.position.set(0, -lower - 0.048, -0.055);
    knee.add(shin, foot, soleMesh);
    hip.add(thigh, knee);
    return { hip, knee, foot };
  }

  function arm(side) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.3, 1.36, 0);
    shoulder.rotation.z = side * 0.28;
    const upperArm = limb(0.05, 0.32, jacket);
    upperArm.position.y = -0.16;
    const elbow = new THREE.Group();
    elbow.position.y = -0.32;
    elbow.rotation.x = 0.18;
    const forearm = limb(0.042, 0.3, jacket);
    forearm.position.y = -0.15;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.038, 8, 6), skin);
    hand.position.y = -0.32;
    hand.scale.set(0.8, 1.35, 0.55);
    elbow.add(forearm, hand);
    shoulder.add(upperArm, elbow);
    return { shoulder, elbow };
  }

  const left = leg(-1);
  const right = leg(1);
  const leftArm = arm(-1);
  const rightArm = arm(1);
  group.add(left.hip, right.hip, leftArm.shoulder, rightArm.shoulder);
  group.userData.rig = {
    leftLeg: left.hip,
    rightLeg: right.hip,
    leftKnee: left.knee,
    rightKnee: right.knee,
    leftFoot: left.foot,
    rightFoot: right.foot,
    leftArm: leftArm.shoulder,
    rightArm: rightArm.shoulder,
    leftElbow: leftArm.elbow,
    rightElbow: rightArm.elbow,
  };
  return group;
}

export function posePerson(person, swing, gait = 1) {
  const rig = person.userData.rig;
  if (!rig) return;
  const amp = 0.55 + gait * 0.28;
  rig.leftLeg.rotation.x = swing * amp;
  rig.rightLeg.rotation.x = -swing * amp;
  rig.leftKnee.rotation.x = Math.max(0, swing) * 1.28;
  rig.rightKnee.rotation.x = Math.max(0, -swing) * 1.28;
  rig.leftArm.rotation.x = -swing * 0.72;
  rig.rightArm.rotation.x = swing * 0.72;
  rig.leftArm.rotation.z = -0.28;
  rig.rightArm.rotation.z = 0.28;
  rig.leftElbow.rotation.x = 0.28 + Math.max(0, -swing) * 0.48;
  rig.rightElbow.rotation.x = 0.28 + Math.max(0, swing) * 0.48;
  rig.leftLeg.rotation.z = 0.035;
  rig.rightLeg.rotation.z = -0.035;
}
