import { mannequin } from './operator.js';
import { scenery } from './scenery.js';
import * as T from './three.module.min.js';
const rad = Math.PI / 180;
const look = new T.Vector3();
let renderer;
export function openWorld(array, map) {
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
  if (array.length % 9) throw Error('invalid faces');
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.BufferAttribute(array, 3));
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
  for (const lamp of [light, sun, fill]) lamp.layers.enable(2);
  const figures = [];
  const grenade = new T.Mesh(
    new T.CylinderGeometry(1.8, 1.8, 6.1, 10),
    new T.MeshLambertMaterial({ color: 0x524735, emissive: 0x3e2a07 }),
  );
  const ring = new T.Mesh(new T.TorusGeometry(5, 0.72, 6, 24), new T.MeshBasicMaterial({ color: 0xffcf67 }));
  scene.add(grenade, ring);
  const pt = new T.Vector3();
  const mask = new T.MeshBasicMaterial({
    color: 0x57d3ff,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    depthFunc: T.GreaterDepth,
    fog: false,
    toneMapped: false,
  });
  // Return camera space coordinates. Segments are clipped before perspective division.
  function cameraPoint(x, y, z) {
    pt.set(x, y, z).applyMatrix4(cam.matrixWorldInverse);
    return [
      pt.x * 512 * cam.projectionMatrix.elements[0],
      -pt.y * 288 * cam.projectionMatrix.elements[5],
      -pt.z,
    ];
  }
  return {
    cameraPoint,
    draw(ctx, f, others, tick, projectile, showMates) {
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
      let count = 0,
        highlight = false;
      for (const p of others) {
        if (p.team !== 2 && p.team !== 3) continue;
        if (!figures[count]) {
          const man = mannequin();
          figures.push(man);
          scene.add(man.figure);
        }
        const ally = showMates && p.team === f[9];
        figures[count++].update(p, tick, ally);
        highlight ||= ally;
      }
      for (; count < figures.length; count++) figures[count].figure.visible = false;
      areas.update(cam, others);
      renderer.render(scene, cam);
      const bg = scene.background;
      try {
        scene.background = null;
        renderer.autoClear = false;
        if (highlight) {
          // Compare to terrain only. A teammate's backpack must not hide their own body.
          cam.layers.set(1);
          mask.color.setHex(f[9] === 3 ? 0x5bc6ff : 0xffb44b);
          scene.overrideMaterial = mask;
          renderer.render(scene, cam);
        }
        scene.overrideMaterial = null;
        cam.layers.set(2);
        renderer.render(scene, cam);
      } finally {
        scene.overrideMaterial = null;
        cam.layers.set(0);
        renderer.autoClear = true;
        scene.background = bg;
      }
      if (renderer.getContext().isContextLost()) throw Error('WebGL context lost');
      ctx.drawImage(renderer.domElement, 0, 0);
    },
    close() {
      scene.traverse((child) => {
        child.geometry?.dispose();
        child.material?.dispose();
      });
      mask.dispose();
      areas.close();
      scene.clear();
      renderer.renderLists.dispose();
    },
  };
}
