// One course put together and filmed: builds the world, moves what moves, holds the camera.
import * as THREE from "three";
import { centre, ground, noise, LENGTH } from "../course";
import { BOOST, CRUISE, type Race } from "../sim";
import { CONDITIONS, noiseTexture, skyMesh, uniforms, type Any } from "./env";
import { CHUNK, Z0, Z1, landChunk, landMaterial, shoreTexture } from "./land";
import { water } from "./water";
import { bridges, forest, gateRings, rocks, towns } from "./props";
import { fighter, sharedParts, LIVERIES } from "./fighter";
import { lightning, particles, rain, trail } from "./fx";
import { post } from "./post";

export interface Tier { samples: number; mirror: boolean; shadow: number; coarse: number; trees: number; puffs: number; levels: number; rays: boolean; blur: boolean; far: number; rain: number }
export const TIERS: readonly Tier[] = [
  { samples: 0, mirror: false, shadow: 0, coarse: 1.7, trees: 0.22, puffs: 500, levels: 3, rays: false, blur: false, far: 5500, rain: 700 },
  { samples: 2, mirror: false, shadow: 1024, coarse: 1.25, trees: 0.55, puffs: 1300, levels: 4, rays: true, blur: true, far: 7500, rain: 1800 },
  { samples: 4, mirror: true, shadow: 2048, coarse: 1, trees: 1, puffs: 2400, levels: 5, rays: true, blur: true, far: 10000, rain: 3200 },
];

export type Shot = "title" | "intro" | "chase" | "cockpit" | "finish";
export interface Pose { x: number; y: number; z: number; yaw: number; pitch: number; roll: number }
export interface Frame { race: Race; poses: Pose[]; dt: number; time: number; shot: Shot; shotTime: number; calm: boolean; steer: number; climb: number; brake: boolean }
export interface Mark { id: number; x: number; y: number; on: boolean; d: number }

export async function buildStage(renderer: Any, course: number, tier: Tier, race: Race, progress: (f: number) => void, gone: () => boolean) {
  const c = CONDITIONS[course], noiseMap = noiseTexture(), u = uniforms(c, noiseMap);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(62, 1.6, 0.6, 40000);
  const sky = skyMesh(u);
  scene.add(sky);
  const own: { dispose(): void }[] = [noiseMap, sky.geometry, sky.material];
  const breathe = () => new Promise<void>((r) => setTimeout(r, 0));

  // the sky lights everything, straight and mirrored
  const pmrem = new THREE.PMREMGenerator(renderer), envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(sky.geometry, sky.material));
  const env = pmrem.fromScene(envScene, 0, 1, 1000);
  pmrem.dispose();
  scene.environment = env.texture;
  own.push(env);
  const top = Math.max(...c.sunColor);
  const sun = new THREE.DirectionalLight(new THREE.Color(c.sunColor[0] / top, c.sunColor[1] / top, c.sunColor[2] / top), top * (c.night ? 1.5 : 0.85));
  const hemi = new THREE.HemisphereLight(new THREE.Color(...c.ambient), new THREE.Color(...c.bounce), c.night ? 2.2 : 1.5);
  const blast = new THREE.PointLight(0xffa050, 0, 500, 1.6);
  scene.add(sun, sun.target, hemi, blast);
  renderer.shadowMap.enabled = tier.shadow > 0;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  if (tier.shadow) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(tier.shadow, tier.shadow);
    const cam = sun.shadow.camera;
    cam.left = cam.bottom = -130; cam.right = cam.top = 130; cam.near = 50; cam.far = 900;
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6;
    own.push({ dispose: () => sun.shadow.dispose() });
  }

  const shore = shoreTexture(course);
  const sea = water(u, c, course, shore);
  scene.add(sea.mesh);
  own.push(shore, sea.mesh.geometry, sea.mesh.material);
  progress(0.08);
  await breathe();

  const landMat = landMaterial(u, c), strips: { z: number; mesh: Any }[] = [], count = (Z1 - Z0) / CHUNK;
  own.push(landMat);
  for (let i = 0; i < count; i++) {
    const mesh = landChunk(course, c, landMat, i, tier.coarse);
    mesh.receiveShadow = tier.shadow > 0;
    scene.add(mesh); strips.push({ z: Z0 + (i + 0.5) * CHUNK, mesh });
    own.push(mesh.geometry);
    if (i % 2 === 1) { progress(0.08 + 0.74 * (i / count)); await breathe(); if (gone()) break; }
  }
  const woods = forest(course, c.sun, tier.trees);
  scene.add(woods.group);
  const structures = [bridges(course, c), rocks(course, landMat), towns(course, c)];
  for (const s of structures) scene.add(s);
  const rings = gateRings(race.gates);
  scene.add(rings.group);
  progress(0.9);
  await breathe();

  const shared = sharedParts();
  const planes = race.jets.map((j) => { const f = fighter(LIVERIES[j.id], shared); scene.add(f.group); return f; });
  // the inside: a rounded glare shield with two screens, the sight glass, slim rails and the canopy bow
  const dash = new THREE.Group(), dark = new THREE.MeshStandardMaterial({ color: 0x07080a, roughness: 0.9, metalness: 0.1, envMapIntensity: 0.3 });
  const screen = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.02, 0.22, 0.2) }), ink = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.35, 1.6, 0.9), transparent: true, opacity: 0.7, depthWrite: false });
  const part = (g: Any, m: Any, x: number, y: number, z: number, rx = 0, rz = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.rotation.set(rx, 0, rz); dash.add(o); own.push(g); };
  const hood = new THREE.CylinderGeometry(0.34, 0.34, 1.1, 24, 1, false, 0, Math.PI);
  hood.rotateZ(Math.PI / 2); hood.scale(1, 0.42, 0.55);
  part(hood, dark, 0, 0.64, 4.7);
  part(new THREE.BoxGeometry(1.3, 0.5, 0.06), dark, 0, 0.42, 4.55, -0.15);
  for (const s of [-1, 1]) {
    part(new THREE.PlaneGeometry(0.2, 0.17), screen, s * 0.27, 0.56, 4.47, 0.12, 0); dash.children[dash.children.length - 1].rotation.y = Math.PI;
    for (let k = 0; k < 4; k++) part(new THREE.BoxGeometry(0.13 - k * 0.022, 0.006, 0.004), ink, s * 0.27, 0.51 + k * 0.035, 4.455);
    part(new THREE.BoxGeometry(0.1, 0.1, 2.3), dark, s * 0.72, 0.72, 3.9, 0, s * 0.12);
    part(new THREE.BoxGeometry(0.01, 0.2, 0.012), dark, s * 0.13, 0.9, 4.66);
    // the sight glass marks
    part(new THREE.BoxGeometry(0.06, 0.002, 0.001), ink, s * 0.07, 1.085, 4.66);
    part(new THREE.BoxGeometry(0.002, 0.02, 0.001), ink, s * 0.1, 1.075, 4.66);
  }
  part(new THREE.BoxGeometry(0.28, 0.008, 0.014), dark, 0, 1.0, 4.66);
  part(new THREE.TorusGeometry(0.018, 0.0016, 4, 24), ink, 0, 1.085, 4.66);
  // the canopy bow is one piece from sill to sill
  const at3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), bow = new THREE.CurvePath();
  bow.add(new THREE.LineCurve3(at3(-0.956, 0.82, 4.877), at3(-0.36, 1.63, 5.14)));
  bow.add(new THREE.QuadraticBezierCurve3(at3(-0.36, 1.63, 5.14), at3(0, 2.1, 5.3), at3(0.36, 1.63, 5.14)));
  bow.add(new THREE.LineCurve3(at3(0.36, 1.63, 5.14), at3(0.956, 0.82, 4.877)));
  part(new THREE.TubeGeometry(bow, 96, 0.014, 6, false), dark, 0, 0, 0);
  dash.visible = false;
  planes[0].group.add(dash);
  own.push(dark, screen, ink);

  const smoke = particles(u, tier.puffs, false), fire = particles(u, tier.puffs, true);
  scene.add(smoke.mesh, fire.mesh);
  const trails = race.jets.map(() => [trail(), trail()]);
  for (const t of trails) scene.add(t[0].mesh, t[1].mesh);
  const missileGeometry = new THREE.CylinderGeometry(0.16, 0.16, 2.6, 8); missileGeometry.rotateX(Math.PI / 2);
  const missileMaterial = new THREE.MeshStandardMaterial({ color: 0xc8ccd2, roughness: 0.4, metalness: 0.6 });
  const rockets = Array.from({ length: 14 }, () => { const m = new THREE.Mesh(missileGeometry, missileMaterial); m.visible = false; scene.add(m); return m; });
  own.push(missileGeometry, missileMaterial);
  const drops = c.storm ? rain(tier.rain) : null, bolt = c.storm ? lightning() : null;
  if (drops) scene.add(drops.mesh);
  if (bolt) scene.add(bolt.mesh);
  const film = post(renderer, u, c, { samples: tier.samples, rays: tier.rays, levels: tier.levels, blur: tier.blur });
  const mirror = tier.mirror ? new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }) : null;
  const mirrorCamera = new THREE.PerspectiveCamera(), clip = [new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.6)];
  if (mirror) { sea.uniforms.uMirror.value = mirror.texture; sea.uniforms.uHasMirror.value = 1; own.push(mirror); }

  const eye = new THREE.Vector3(), at = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), fwd = new THREE.Vector3(), tmp = new THREE.Vector3(), look = new THREE.Vector3(0, 0, 1);
  let last: Shot | "" = "", time = 0, shake = 0, flash = 0, hurt = 0, strikeAt = 3, strikes = 0, blastPower = 0, fade = 0, fov = 62, emit = 0, heat: [number, number, number][] = [], speed = 0, camRoll = 0;
  let width = 4, height = 4;
  const rnd = (() => { let s = 99; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
  const spread = (k: number) => (rnd() - 0.5) * k;

  function explode(x: number, y: number, z: number, big: number) {
    for (let i = 0; i < 26 * big; i++) fire.add({ x, y, z, vx: spread(60), vy: spread(60), vz: spread(60) + 40, size: 2 + rnd() * 3, grow: 9, life: 0.35 + rnd() * 0.6, r: 7, g: 2.4 + rnd() * 2, b: 0.5, a: 0.9, drag: 2 });
    for (let i = 0; i < 16 * big; i++) smoke.add({ x: x + spread(8), y: y + spread(8), z: z + spread(8), vx: spread(30), vy: spread(20) + 6, vz: spread(30) + 30, size: 4, grow: 9, life: 2 + rnd() * 2, r: 0.03, g: 0.028, b: 0.03, a: 0.75, drag: 1.4 });
    for (let i = 0; i < 30 * big; i++) { const v: [number, number, number] = [spread(220), spread(220), spread(220) + 60]; fire.add({ x, y, z, vx: v[0], vy: v[1], vz: v[2], size: 0.16, life: 0.4 + rnd() * 0.6, r: 9, g: 4.5, b: 1.4, a: 1, drag: 1.5, fall: 30 }, [v[0] / 45, v[1] / 45, v[2] / 45]); }
    blast.position.set(x, y, z); blastPower = 4200 * big;
  }

  function events(r: Race) {
    for (const e of r.events) {
      const j = r.jets[e.id];
      if (e.type === "shot" && j) {
        const fx = Math.sin(j.yaw) * Math.cos(j.pitch), fy = Math.sin(j.pitch), fz = Math.cos(j.yaw) * Math.cos(j.pitch), v = 900 + j.speed;
        const x = j.x + fx * 6, y = j.y + fy * 6, z = j.z + fz * 6;
        fire.add({ x, y, z, vx: fx * v + spread(14), vy: fy * v + spread(14), vz: fz * v, size: 0.2, life: 0.55, r: 10, g: 6, b: 1.8, a: 1 }, [fx * 11, fy * 11, fz * 11]);
        fire.add({ x, y, z, vx: fx * j.speed, vy: fy * j.speed, vz: fz * j.speed, size: 1.3, life: 0.05, r: 8, g: 4, b: 1, a: 0.9 });
        if (e.id === 0) shake = Math.max(shake, 0.14);
      } else if (e.type === "boom") explode(e.x, e.y, e.z, 0.8);
      else if (e.type === "down") { explode(e.x, e.y, e.z, 1.2); if (e.id === 0) { flash = 0.8; hurt = 1; shake = 1; } }
      else if (e.type === "hit") { for (let i = 0; i < 9; i++) { const v = [spread(60), spread(60), spread(60)] as const; fire.add({ x: e.x, y: e.y, z: e.z, vx: v[0], vy: v[1], vz: v[2] + j.speed, size: 0.13, life: 0.3, r: 9, g: 5, b: 2, a: 1 }, [v[0] / 20, v[1] / 20, v[2] / 20]); } if (e.id === 0) { hurt = 1; shake = Math.max(shake, 0.5); } }
      else if (e.type === "scrape" && e.id === 0) { shake = 0.8; hurt = 0.7; for (let i = 0; i < 24; i++) smoke.add({ x: e.x + spread(8), y: e.y - 4, z: e.z + spread(8), vx: spread(30), vy: 8 + rnd() * 12, vz: 60 + spread(30), size: 2, grow: 8, life: 1.2, r: 0.4, g: 0.38, b: 0.35, a: 0.5, drag: 1.5 }); }
      else if (e.type === "missile" && e.id === 0) shake = Math.max(shake, 0.35);
      else if (e.type === "gate" && e.id === 0) flash = Math.max(flash, 0.09);
    }
  }

  function effects(f: Frame) {
    const r = f.race, dt = f.dt;
    emit += dt;
    const puff = emit > 1 / 60;
    if (puff) emit %= 1 / 60;
    const storm = c.storm, lit = c.night ? 0.1 : storm ? 0.3 : 1;
    r.jets.forEach((j, i) => {
      const p = f.poses[i], plane = planes[i];
      const near = Math.abs(p.z - camera.position.z) < 1400;
      plane.group.updateMatrixWorld(true);
      const strength = !near || j.down ? 0 : Math.max(0, Math.min(0.32, (j.g - 2.6) / 9)) + (storm ? 0.05 : 0);
      plane.tips.forEach((tip: Any, k: number) => { tip.getWorldPosition(tmp); trails[i][k].push(tmp.x, tmp.y, tmp.z, strength, camera); });
      if (!puff || !near) return;
      const vx = Math.sin(p.yaw) * j.speed, vz = Math.cos(p.yaw) * j.speed;
      if (j.down) {
        smoke.add({ x: p.x + spread(3), y: p.y, z: p.z, vx: spread(6), vy: 4 + spread(4), vz: vz * 0.12, size: 3, grow: 7, life: 2.6, r: 0.022, g: 0.02, b: 0.02, a: 0.8 });
        fire.add({ x: p.x + spread(3), y: p.y + spread(2), z: p.z + spread(3), vx: vx * 0.5, vz: vz * 0.5, size: 2.2, grow: 3, life: 0.25, r: 7, g: 2.2, b: 0.4, a: 0.9 });
      } else if (j.hp < 45 && rnd() < 0.7) smoke.add({ x: p.x, y: p.y, z: p.z - 8, vx: spread(4), vy: 2, vz: vz * 0.2, size: 1.2, grow: 4, life: 1.6, r: 0.05, g: 0.05, b: 0.055, a: 0.55 });
      // spray thrown up flying low over the water
      if (p.y < 38 && ground(course, p.x, p.z, 3) < -1 && !j.down) {
        const k = 1 - p.y / 38;
        for (let n = 0; n < 3; n++) smoke.add({ x: p.x + spread(9), y: 0.5 + rnd(), z: p.z - 14 - rnd() * 8, vx: vx * 0.3 + spread(18), vy: 3 + rnd() * 9 * k, vz: vz * 0.3, size: 1.2 + k * 1.5, grow: 9 * k, life: 0.9 + rnd() * 0.5, r: 0.55 * lit + 0.04, g: 0.6 * lit + 0.05, b: 0.66 * lit + 0.08, a: 0.6 * k, drag: 1.6, fall: 9 });
        // the wake left lying on the sea
        if (rnd() < 0.5) smoke.add({ x: p.x + spread(5), y: 0.4, z: p.z - 22, vz: 3, size: 3.5 * k + 1, grow: 6, life: 2.4, r: 0.45 * lit + 0.03, g: 0.52 * lit + 0.04, b: 0.57 * lit + 0.07, a: 0.22 * k });
      }
      // vapour off the wing roots in a hard pull
      if (j.g > 3.2 && !j.down) for (const s of [-1, 1]) {
        tmp.set(s * (1.8 + rnd() * 2), 0.5, -1 - rnd() * 2).applyMatrix4(plane.group.matrixWorld);
        smoke.add({ x: tmp.x, y: tmp.y, z: tmp.z, vx: vx * 0.9, vz: vz * 0.9, size: 1.1, grow: 9, life: 0.16, r: 0.7 * lit + 0.05, g: 0.75 * lit + 0.06, b: 0.82 * lit + 0.1, a: Math.min(0.3, (j.g - 3.2) * 0.16) });
      }
    });
    rockets.forEach((m, i) => {
      const s = r.missiles[i];
      m.visible = !!s;
      if (!s) return;
      m.position.set(s.x, s.y, s.z);
      m.lookAt(s.x + s.vx, s.y + s.vy, s.z + s.vz);
      if (puff) for (let n = 0; n < 3; n++) {
        const k = n / 3 / 60;
        smoke.add({ x: s.x - s.vx * k, y: s.y - s.vy * k, z: s.z - s.vz * k, vx: spread(3), vy: spread(3), vz: spread(3), size: 0.6, grow: 3.4, life: 1.7, r: 0.5 * lit + 0.05, g: 0.5 * lit + 0.05, b: 0.52 * lit + 0.07, a: 0.4 });
      }
      fire.add({ x: s.x, y: s.y, z: s.z, vx: s.vx, vy: s.vy, vz: s.vz, size: 1.3, life: 0.04, r: 9, g: 5, b: 2, a: 1 });
    });
    for (const s of r.flares) if (puff) {
      fire.add({ x: s.x, y: s.y, z: s.z, vx: s.vx, vy: s.vy, vz: s.vz, size: 1.5, life: 0.06, r: 14, g: 9, b: 5, a: 1 });
      smoke.add({ x: s.x, y: s.y, z: s.z, vx: spread(3), vy: spread(3), vz: 6, size: 0.8, grow: 4, life: 1.4, r: 0.6 * lit, g: 0.55 * lit, b: 0.52 * lit, a: 0.3 });
    }
    smoke.update(dt); fire.update(dt);
    blastPower *= Math.exp(-dt * 7);
    blast.intensity = blastPower;
  }

  function direct(f: Frame) {
    const j = f.race.jets[0], p = f.poses[0], dt = f.dt;
    fwd.set(Math.sin(p.yaw) * Math.cos(p.pitch), Math.sin(p.pitch), Math.cos(p.yaw) * Math.cos(p.pitch));
    const cut = last !== f.shot;
    if (cut) { look.copy(fwd); camRoll = p.roll; if (last === "" || f.shot === "intro") fade = 0; }
    last = f.shot;
    look.lerp(fwd, cut ? 1 : 1 - Math.exp(-dt * 7)).normalize();
    camRoll += (p.roll - camRoll) * (1 - Math.exp(-dt * 6));
    const here = tmp.set(p.x, p.y, p.z);
    let roll = 0, want = 62;
    if (f.shot === "chase") {
      const fast = Math.max(0, Math.min(1, (j.speed - CRUISE) / (BOOST - CRUISE)));
      eye.copy(here).addScaledVector(look, -21 - fast * 3); eye.y += 5.4;
      at.copy(here).addScaledVector(look, 34); at.y += 1.8;
      roll = camRoll * 0.34; want = 62 + fast * 14;
    } else if (f.shot === "cockpit") {
      eye.set(0, 1.42, 3.55).applyMatrix4(planes[0].group.matrixWorld);
      at.copy(eye).addScaledVector(fwd, 50); at.y -= 1.2;
      roll = p.roll * 0.96; want = 74 + Math.max(0, (j.speed - CRUISE) / 12);
    } else if (f.shot === "finish") {
      // ahead of the machine, looking back over it at the mountains it has come through
      const a = 0.5 + Math.min(1.1, f.shotTime * 0.11), far = 30 - Math.min(6, f.shotTime);
      eye.set(here.x + Math.sin(a) * far, here.y + 1.5 + f.shotTime * 0.25, here.z + Math.cos(a) * far);
      at.set(here.x, here.y + 1, here.z - 3);
      want = 44;
    } else if (f.shot === "intro") {
      // low across the formation towards the light, then up and in behind one's own machine
      const t = Math.min(1, f.shotTime / 6), k = t * t * (3 - 2 * t);
      const a = -2.0 * (1 - k), far = 26 + 16 * (1 - k) - 7 * Math.sin(Math.PI * t);
      eye.set(here.x + Math.sin(a) * far, here.y + 5.4 * k - 3 * (1 - k), here.z - Math.cos(a) * far + 5 * (1 - k));
      at.set(here.x, here.y + 1.8 * k + 1.5 * (1 - k), here.z + 34 * k);
      want = 44 + 18 * k;
    } else {
      // the title: slowly round the machine
      const n = Math.floor(f.shotTime / 9), t = f.shotTime % 9;
      const [a, far, high] = [[2.45 + t * 0.045, 24, 3], [0.55 - t * 0.02, 34, 9], [4.2 + t * 0.03, 19, 1.5], [3.14 + t * 0.012, 46, 14]][n % 4];
      eye.set(here.x + Math.sin(a) * far, here.y + high, here.z + Math.cos(a) * far);
      at.set(here.x, here.y + 0.5, here.z + 2);
      want = 46;
    }
    eye.y = Math.max(eye.y, Math.max(0, ground(course, eye.x, eye.z, 4)) + 2.5);
    shake = Math.max(0, shake - dt * 2.6);
    if (!f.calm && (f.shot === "chase" || f.shot === "cockpit")) {
      const k = shake * 0.5 + (j.boosting ? 0.09 : 0.015) + (course === 1 ? 0.03 : 0);
      eye.x += noise(time * 23, 1.5) * k; eye.y += noise(time * 27, 8.5) * k;
    }
    camera.position.copy(eye);
    up.set(0, 1, 0);
    if (!f.calm) up.applyAxisAngle(fwd, -roll);
    camera.up.copy(up);
    camera.lookAt(at);
    fov += (want - fov) * (cut ? 1 : 1 - Math.exp(-dt * 4));
    // a narrow window sees as much to the sides as it should
    const aspect = width / height, v = aspect < 1.2 ? (2 * Math.atan(Math.tan((fov * Math.PI) / 360) * Math.min(1.75, 1.2 / aspect) ** 0.75) * 180) / Math.PI : fov;
    if (camera.fov !== v || camera.aspect !== aspect) { camera.fov = v; camera.aspect = aspect; camera.updateProjectionMatrix(); }
    camera.updateMatrixWorld();
  }

  const stage = {
    camera, scene,
    resize(w: number, h: number) { width = w; height = h; film.resize(w, h); mirror?.setSize(Math.max(2, w >> 1), Math.max(2, h >> 1)); },
    events,
    frame(f: Frame) {
      const r = f.race, dt = f.dt;
      time += dt;
      u.uTime.value = time;
      planes.forEach((p, i) => { p.group.visible = i < r.jets.length; });
      trails.forEach((t, i) => { t[0].mesh.visible = t[1].mesh.visible = i < r.jets.length; });
      r.jets.forEach((j, i) => {
        const p = f.poses[i], g = planes[i].group;
        g.position.set(p.x, p.y, p.z);
        g.rotation.set(-p.pitch, p.yaw, -p.roll, "YXZ");
        g.visible = !(j.safe > 0 && r.time > 0 && Math.floor(j.safe * 9) % 2 === 1 && !f.calm);
        const turning = i ? Math.max(-1, Math.min(1, -p.roll / 1.2)) : -f.steer;
        planes[i].animate(-turning, i ? p.pitch * 2 : f.climb, i === 0 && f.brake, j.down ? 0 : 0.72, j.boosting, time + i);
        g.updateMatrixWorld(true);
      });
      const inside = f.shot === "cockpit";
      for (const m of planes[0].cockpitHidden) m.visible = !inside;
      dash.visible = inside;
      direct(f);
      const me = r.jets[0];
      rings.update(me.gate, time, race.gates.map((_, i) => i < me.gate && me.passed > 0), camera.position.z, !!c.night);
      rings.group.visible = f.shot === "chase" || f.shot === "cockpit";
      sea.place(camera);
      for (const s of strips) s.mesh.visible = s.z > camera.position.z - (f.shot === "chase" || f.shot === "cockpit" ? 800 : 2600) && s.z < camera.position.z + tier.far;
      for (const w of woods.chunks) w.mesh.visible = w.z > camera.position.z - 900 && w.z < camera.position.z + Math.min(4200, tier.far * 0.55);
      const p0 = f.poses[0];
      sun.target.position.set(p0.x, p0.y, p0.z + 60);
      sun.position.set(p0.x + c.sun[0] * 420, p0.y + c.sun[1] * 420, p0.z + 60 + c.sun[2] * 420);
      if (bolt) {
        strikeAt -= dt;
        if (strikeAt <= 0) {
          strikes++;
          bolt.strike(camera.position.x + noise(strikes * 1.7, 2.2) * 1600, camera.position.z + 1800 + rnd() * 1800, strikes);
          strikeAt = 4 + rnd() * 7; flash = f.calm ? 0 : 1; bolt.mesh.visible = !f.calm;
        }
        if (flash < 0.35) bolt.mesh.visible = false;
      }
      flash *= Math.exp(-dt * 5.5); hurt = Math.max(0, hurt - dt * 1.8);
      u.uFlash.value = c.storm ? flash * (0.6 + 0.4 * Math.sin(time * 60)) : 0;
      if (c.storm) hemi.intensity = 1.5 + u.uFlash.value * 7;
      effects(f);
      if (drops) {
        drops.uniforms.uTime.value = time;
        drops.uniforms.uMove.value.set(Math.sin(p0.yaw) * me.speed * 0.3, 0, Math.cos(p0.yaw) * me.speed * 0.3);
        drops.uniforms.uFlash.value = u.uFlash.value;
      }
      fade = Math.min(1, fade + dt * 1.6);
      const flying = f.shot === "chase" || f.shot === "cockpit";
      speed += ((flying ? Math.max(0.15, (me.speed - CRUISE * 0.8) / (BOOST - CRUISE * 0.8)) : 0) - speed) * Math.min(1, dt * 4);
      heat = [];
      if (f.shot === "chase" && !me.down) for (const n of planes[0].nozzles) {
        n.getWorldPosition(tmp).addScaledVector(fwd, -3).project(camera);
        heat.push([tmp.x * 0.5 + 0.5, tmp.y * 0.5 + 0.5, me.boosting ? 0.09 : 0.055]);
      }
    },
    draw() {
      if (mirror) {
        mirrorCamera.copy(camera);
        mirrorCamera.position.y = -camera.position.y;
        camera.getWorldDirection(tmp); tmp.y = -tmp.y; tmp.add(mirrorCamera.position);
        mirrorCamera.up.set(0, 1, 0).applyQuaternion(camera.quaternion); mirrorCamera.up.y *= -1;
        mirrorCamera.lookAt(tmp);
        mirrorCamera.updateMatrixWorld();
        const hidden = [sea.mesh, sky, smoke.mesh, rings.group, woods.group, ...(drops ? [drops.mesh] : [])];
        for (const h of hidden) h.visible = false;
        renderer.clippingPlanes = clip;
        renderer.setClearColor(0x000000, 0);
        renderer.setRenderTarget(mirror);
        renderer.render(scene, mirrorCamera);
        renderer.clippingPlanes = [];
        for (const h of hidden) h.visible = true;
        sea.uniforms.uMirrorMatrix.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(mirrorCamera.projectionMatrix).multiply(mirrorCamera.matrixWorldInverse);
      }
      renderer.setRenderTarget(film.world);
      renderer.render(scene, camera);
      film.run(camera, { speed, flash: c.storm ? flash * 0.5 : flash, hurt, calm: calm, time, heat, fade, boost: 0 });
    },
    /** where a place in the world is on the screen, 0..1 from the top left */
    project(x: number, y: number, z: number): { x: number; y: number; on: boolean; d: number } {
      tmp.set(x, y, z);
      const d = tmp.distanceTo(camera.position);
      tmp.project(camera);
      return { x: tmp.x * 0.5 + 0.5, y: 0.5 - tmp.y * 0.5, on: tmp.z < 1 && Math.abs(tmp.x) < 1 && Math.abs(tmp.y) < 1, d };
    },
    info: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures, flash }),
    reset() { smoke.clear(); fire.clear(); for (const t of trails) { t[0].clear(); t[1].clear(); } flash = hurt = shake = 0; last = ""; },
    dispose() {
      for (const p of planes) p.dispose();
      shared.dispose();
      smoke.dispose(); fire.dispose();
      for (const t of trails) { t[0].dispose(); t[1].dispose(); }
      drops?.dispose(); bolt?.dispose(); film.dispose();
      const seen = new Set<Any>();
      for (const g of [woods.group, rings.group, ...structures]) g.traverse((o: Any) => {
        if (o.geometry) seen.add(o.geometry);
        const m = o.material;
        if (m && m !== landMat) { seen.add(m); for (const k of ["map", "emissiveMap"]) if (m[k]) seen.add(m[k]); }
        if (o.isInstancedMesh) o.dispose();
      });
      for (const x of seen) x.dispose();
      for (const o of own) o.dispose();
      scene.clear();
      renderer.renderLists.dispose();
    },
  };
  let calm = false;
  const frame = stage.frame;
  stage.frame = (f: Frame) => { calm = f.calm; frame(f); };
  return stage;
}
export type Stage = Awaited<ReturnType<typeof buildStage>>;
