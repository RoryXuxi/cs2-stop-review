import { mannequin } from './operator.js';
import { scenery } from './scenery.js';
import * as T from './three.module.min.js';
const rad = Math.PI / 180;
const look = new T.Vector3();
let renderer;
export function openWorld(base64, map) {
  if (!renderer) {
    renderer = new T.WebGLRenderer({
      antialias: true,
      preserveDrawingBuffer: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    renderer.setSize(1024, 576, false);
    renderer.setPixelRatio(1);
    renderer.outputColorSpace = T.SRGBColorSpace;
  }
  const scene = new T.Scene();
  const cam = new T.PerspectiveCamera(73.74, 16 / 9, 1.5, 8200);
  cam.up.set(0, 0, 1);
  scene.background = new T.Color(0xa0c3db);
  scene.fog = new T.FogExp2(0xb6cfde, 0.00039);
  const bytes = Uint8Array.fromBase64
    ? Uint8Array.fromBase64(base64)
    : Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const array = new Float32Array(bytes.buffer);
  if (array.length % 9) throw Error('invalid faces');
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.BufferAttribute(array, 3));
  geo.computeVertexNormals();
  const areas = scenery(renderer, scene, geo, map);
  const light = new T.HemisphereLight(0xe2edff, 0x84939e, 1.9);
  light.position.set(0, 0, 1);
  scene.add(light);
  const sun = new T.DirectionalLight(0xfff0cb, 2.2);
  sun.position.set(-430, 260, 520);
  scene.add(sun);
  const fill = new T.DirectionalLight(0xc4dcff, 1.05);
  fill.position.set(430, -260, 300);
  scene.add(fill);
  const figures = [];
  const grenade = new T.Mesh(
    new T.CylinderGeometry(1.8, 1.8, 6.1, 10),
    new T.MeshLambertMaterial({ color: 0x524735, emissive: 0x3e2a07 }),
  );
  const ring = new T.Mesh(new T.TorusGeometry(5, 0.72, 6, 24), new T.MeshBasicMaterial({ color: 0xffcf67 }));
  scene.add(grenade, ring);
  const pt = new T.Vector3();
  return {
    draw(ctx, f, others, flash, tick, projectile) {
      const yaw = f[4] * rad,
        pitch = f[5] * rad;
      cam.position.set(f[1], f[2], f[3] + 64 - 18 * (f[6] || 0));
      look
        .set(Math.cos(yaw) * Math.cos(pitch), Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch))
        .add(cam.position);
      cam.lookAt(look);
      grenade.visible = ring.visible = !!projectile;
      if (projectile) {
        grenade.position.fromArray(projectile, 1);
        grenade.rotation.set(tick * 0.14, tick * 0.24, tick * 0.06);
        ring.position.copy(grenade.position);
        ring.quaternion.copy(cam.quaternion);
        ring.scale.setScalar(Math.max(1, cam.position.distanceTo(ring.position) / 340));
      }
      let count = 0;
      for (const p of others) {
        if (Math.hypot(p.x - f[1], p.y - f[2]) > 4600) continue;
        if (!figures[count]) {
          const man = mannequin();
          figures.push(man);
          scene.add(man.figure);
        }
        figures[count++].update(p, p.team === f[9], p.id === flash?.actor, tick);
      }
      for (; count < figures.length; count++) figures[count].figure.visible = false;
      areas.update(cam, others);
      renderer.render(scene, cam);
      if (renderer.getContext().isContextLost()) throw Error('WebGL context lost');
      ctx.drawImage(renderer.domElement, 0, 0);
      if (flash?.pos) {
        pt.fromArray(flash.pos).project(cam);
        return pt.z >= -1 && pt.z <= 1 && Math.abs(pt.x) < 1 && Math.abs(pt.y) < 1
          ? [512 * (1 + pt.x), 288 * (1 - pt.y)]
          : null;
      }
      return null;
    },
    close() {
      scene.traverse((child) => {
        child.geometry?.dispose();
        child.material?.dispose();
      });
      areas.close();
      scene.clear();
      renderer.renderLists.dispose();
    },
  };
}
