// 炉子 + 风箱（锻打、淬火加热共用）。按住"鼓风"炉温上冲，松手回落；炭色、炉光、火星随炉温变化。
import * as THREE from 'three';
import { furnace as furnaceProp, bellows as bellowsProp } from '../fx/props.js';
import { Puffs, Sparks } from '../fx/particles.js';
import { furnaceStep } from '../blade/billet.js';
import { heatColor } from '../blade/data.js';

export class FurnaceRig {
  constructor(scene, pos = new THREE.Vector3(0, -6, -190)) {
    this.pos = pos.clone();
    const f = furnaceProp();
    f.group.position.copy(pos);
    scene.add(f.group);
    this.f = f;
    const bel = bellowsProp();
    bel.position.set(pos.x - 58, pos.y - 34, pos.z + 6);
    bel.rotation.y = 0.5;
    scene.add(bel);
    this.bel = bel;
    this.embers = new Puffs(36, { additive: true, color: 0xff8a3a });
    scene.add(this.embers.obj);
    this.sparks = new Sparks(80);
    scene.add(this.sparks.obj);
    this.T = 980;          // 炉温
    this.pump = 0;         // 风箱拉杆相位
    this.on = false;
    this.c = [0, 0, 0];
  }
  /** 加热：返回当前炉温 */
  update(dt, bellowsOn, audio) {
    this.on = bellowsOn;
    this.T = furnaceStep(this.T, dt, bellowsOn);
    const k = Math.max(0, Math.min(1, (this.T - 900) / 520));
    const f = this.f;
    const flick = 0.85 + 0.15 * Math.sin(performance.now() / 70) * Math.sin(performance.now() / 113);
    f.light.intensity = (2500 + 9000 * k) * flick;
    heatColor(this.T - 80, this.c);
    const m = Math.max(this.c[0], 0.001);
    f.light.color.setRGB(1, Math.min(1, this.c[1] / m + 0.15), Math.min(1, this.c[2] / m + 0.05));
    f.coalMats.forEach((cm, i) => { cm.emissiveIntensity = (0.4 + i * 0.35) * (0.5 + 1.4 * k) * flick; cm.emissive.setRGB(1, 0.25 + 0.45 * k, 0.04 + 0.2 * k * k); });
    f.glow.material.opacity = 0.25 + 0.5 * k;
    f.glow.material.color.setRGB(1, 0.35 + 0.4 * k, 0.1 + 0.25 * k * k);
    // 风箱拉杆
    if (bellowsOn) this.pump += dt * 7;
    const rod = this.bel.userData.rod;
    rod.position.z = 26 + (bellowsOn ? 10 * Math.sin(this.pump) : 0);
    // 火星 / 余烬
    if (Math.random() < dt * (3 + 22 * k)) this.embers.emit(new THREE.Vector3(this.pos.x, this.pos.y + 6, this.pos.z), 1, { speed: 10, up: 22 + 30 * k, life: 1.6, size: [1.2, 0.3], alpha: 0.9, spread: 14 });
    if (bellowsOn && Math.random() < dt * 14) this.sparks.emit(new THREE.Vector3(this.pos.x + (Math.random() - 0.5) * 20, this.pos.y + 4, this.pos.z + (Math.random() - 0.5) * 20), 1, { speed: 60, spread: 0.5, life: 0.8, color: [1, 0.7, 0.3], grav: -30, drag: 1.5 });
    this.embers.update(dt);
    this.sparks.update(dt);
    if (audio) { audio.fire(k); audio.bellows(bellowsOn); }
    return this.T;
  }
}
