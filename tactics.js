'use strict';
// Both views use the same Demo samples. In the eye view we clip each segment to
// the camera's near plane before dividing by depth, including on a sudden turn.
const ctBlue = '#77ccff',
  tOrange = '#ffb466',
  trailRed = '#ff4049';
function sideInk(team) {
  return team === 3 ? ctBlue : team === 2 ? tOrange : muted;
}
function sideName(team) {
  return team === 3 ? 'CT 警' : team === 2 ? 'T 匪' : '阵营未知';
}
function heightMark(z) {
  // Compare to the same level as the cached map. Do not guess floor numbers.
  const delta = z - radarCache.z;
  return delta > 106 ? ' ↑' : delta < -106 ? ' ↓' : '';
}
function outline(x, y, r, color, width = 2) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}
function toScreen(v) {
  return v[2] < 1.5 ? null : [512 + v[0] / v[2], 288 + v[1] / v[2]];
}
function inside([x, y]) {
  return x >= 0 && y >= 0 && x <= 1024 && y <= 576;
}
function flight(t, flash, mapPoint) {
  if (!flash) return;
  const project = (x, y, z) => (mapPoint ? mapPoint(x, y) : toScreen(world.cameraPoint(x, y, z)));
  const endPoint = flash.pos && project(...flash.pos);
  const samples = arc.slice();
  if (arc.length && flash.pos && arc.at(-1)[0] < flash.t) samples.push([flash.t, ...flash.pos]);
  const data = samples.map(([, x, y, z]) => (mapPoint ? mapPoint(x, y) : world.cameraPoint(x, y, z)));
  const segment = (p, q) => {
    if (mapPoint) return [p, q];
    if (p[2] < 1.5 && q[2] < 1.5) return null;
    function trim(a, b) {
      if (a[2] >= 1.5) return toScreen(a);
      const k = (1.5 - a[2]) / (b[2] - a[2]);
      return toScreen([a[0] + k * (b[0] - a[0]), a[1] + k * (b[1] - a[1]), 1.5]);
    }
    return [trim(p, q), trim(q, p)];
  };
  const paths = [new Path2D(), new Path2D()];
  let last = null,
    previous = -1,
    inSight = false;
  for (let i = 1; i < data.length; i++) {
    const pair = segment(data[i - 1], data[i]);
    if (!pair) {
      last = null;
      continue;
    }
    const [a, b] = pair,
      phase = samples[i][0] <= t ? 1 : 0;
    if (!last || previous !== phase || last[0] !== a[0] || last[1] !== a[1]) paths[phase].moveTo(...a);
    paths[phase].lineTo(...b);
    if (inside(a) || inside(b)) inSight = true;
    previous = phase;
    last = b;
  }
  ctx.save();
  ctx.lineJoin = ctx.lineCap = 'round';
  for (const [i, path] of paths.entries()) {
    ctx.setLineDash(i ? [] : [8, 7]);
    ctx.lineWidth = i ? 7 : 5;
    ctx.strokeStyle = i ? '#420b1bd9' : '#31081c88';
    ctx.stroke(path);
    ctx.strokeStyle = i ? trailRed : '#ff676bee';
    ctx.lineWidth = i ? 4 : 2.6;
    ctx.stroke(path);
    if (i) {
      ctx.strokeStyle = '#ffb4a8';
      ctx.lineWidth = 1;
      ctx.stroke(path);
    }
  }
  ctx.restore();
  function pin(x, y, label, ox, oy) {
    const bx = Math.min(960, Math.max(64, x + ox)),
      by = Math.max(90, Math.min(428, y + oy));
    poly(
      [
        [x, y],
        [bx, by],
      ],
      '#ff7478',
      1.6,
    );
    rect(bx - 34, by - 13, 68, 26, '#470f1eee', 5);
    textAt(label, bx, by, 15, '#ffced0', 'center', 63, 650);
  }
  if (mapPoint && data.length) {
    const [x, y] = data[0];
    pin(x, y, '出手' + heightMark(arc[0][3] - 60), x < 512 ? -54 : 54, y < 260 ? -43 : 43);
    dot(x, y, 5, trailRed);
    outline(x, y, 6, '#ffe9e4');
  }
  if (endPoint && inside(endPoint)) {
    const [x, y] = endPoint;
    if (mapPoint) pin(x, y, '爆点' + heightMark(flash.pos[2] - 60), x > 512 ? 54 : -54, y < 260 ? -46 : 46);
    if (t >= flash.t && (mapPoint || t - flash.t < 26)) flashStar(x, y, t - flash.t);
    outline(x, y, 13, '#260914bb', 4);
    outline(x, y, 13, trailRed, 2.4);
    if (t < flash.t || (!mapPoint && t - flash.t >= 26)) dot(x, y, 4, trailRed);
  }
  const current = t < flash.t && arc.find((p) => p[0] === t);
  if (current) {
    const p = project(current[1], current[2], current[3]);
    if (p && inside(p)) {
      dot(...p, 9, '#4a1223');
      dot(...p, 7, trailRed);
      dot(...p, 3, '#fff4db');
      outline(...p, 12, '#ff9495dd', 1.7);
    }
  }
  const status = !arc.length
    ? '缺少可核实的轨迹'
    : !mapPoint && !inSight
      ? '弹道在视野外'
      : t < arc[0][0]
        ? '弹道预览'
        : t < flash.t
          ? '闪光弹飞行中'
          : '闪光弹轨迹';
  rect(23, 76, 198, 34, '#09111de6');
  poly(
    [
      [39, 93],
      [60, 93],
    ],
    trailRed,
    3.5,
  );
  dot(60, 93, 4, '#ff8086');
  textAt(status, 73, 93, 16, light, 'left', 137);
}
function mateTags(f, crowd, flash) {
  if (!showMates || ![2, 3].includes(f[9])) return;
  const marks = [];
  for (const p of crowd) {
    if (p.team !== f[9]) continue;
    const raw = world.cameraPoint(p.x, p.y, p.z + 74 - 17 * p.duck);
    const pt = toScreen(raw);
    if (!pt || !inside(pt) || pt[1] > 455) continue;
    const name = track.names.get(p.id) || '队友';
    marks.push({ pt, name, source: p.id === flash?.actor, depth: raw[2] });
  }
  const taken = [];
  marks.sort((a, b) => Number(b.source) - Number(a.source) || a.depth - b.depth);
  for (const {
    pt: [x, y],
    source,
    name,
  } of marks) {
    const col = sideInk(f[9]),
      accent = source ? gold : col;
    const label = (source ? '投闪 · ' : '') + name;
    ctx.font = '600 15px "Microsoft YaHei UI",sans-serif';
    const w = Math.min(184, Math.max(70, ctx.measureText(label).width + 23));
    const bx = Math.max(10 + w / 2, Math.min(1014 - w / 2, x));
    const minHeight =
      bx < 237 || (flash && selected.t + cursor >= flash.t && selected.t + cursor < flash.stop) ? 133 : 86;
    const touches = (by) =>
      taken.some((q) => Math.abs(q[0] - bx) < (w + q[2]) / 2 + 4 && Math.abs(q[1] - by) < 29);
    let by = Math.max(y - 31, minHeight);
    while (touches(by)) by -= 30;
    if (by < minHeight) {
      by = minHeight;
      while (touches(by)) by += 30;
    }
    if (by > 438) continue;
    taken.push([bx, by, w]);
    poly(
      [
        [bx, by],
        [x, y - 3],
      ],
      '#0c1b2ac9',
      3,
    );
    poly(
      [
        [bx, by],
        [x, y - 3],
      ],
      accent,
      1.4,
    );
    rect(bx - w / 2, by - 13, w, 26, '#091421e8', 5);
    rect(bx - w / 2, by - 9, 3, 18, col, 2);
    textAt(label, bx + 1, by, 15, accent, 'center', w - 12, 650);
    poly(
      [
        [x - 5, y - 6],
        [x, y],
        [x + 5, y - 6],
      ],
      '#0c1523',
      5,
    );
    poly(
      [
        [x - 5, y - 6],
        [x, y],
        [x + 5, y - 6],
      ],
      accent,
      3,
    );
  }
}
function radarBase(f, flash) {
  const focus = frames.get(selected.t) || f;
  const coords = [[focus[1], focus[2]]];
  if (flash?.pos) coords.push(flash.pos);
  for (const [, x, y] of arc) coords.push([x, y]);
  if (flash) {
    const thrower = others(arc[0]?.[0] ?? selected.t).find((p) => p.id === flash.actor);
    if (thrower) coords.push([thrower.x, thrower.y]);
  }
  for (let n = start; n <= end; n += 8) {
    const v = frames.get(selected.t + n);
    if (v) coords.push([v[1], v[2]]);
  }
  const x0 = Math.min(...coords.map((p) => p[0])),
    x1 = Math.max(...coords.map((p) => p[0])),
    y0 = Math.min(...coords.map((p) => p[1])),
    y1 = Math.max(...coords.map((p) => p[1]));
  const cx = (x0 + x1) / 2,
    cy = (y0 + y1) / 2;
  const scale = Math.min(672 / (x1 - x0 + 190), 286 / (y1 - y0 + 190), 0.72) * (wideMap ? 0.52 : 1);
  const point = (x, y) => [512 + (x - cx) * scale, 266 - (y - cy) * scale];
  const layer = document.createElement('canvas');
  layer.width = 1024;
  layer.height = 576;
  const base = layer.getContext('2d', { alpha: false });
  let terrain = false;
  try {
    terrain = !!minimap?.paint(base, { cx, cy, scale, z: focus[3] });
  } catch {
    terrain = false;
  }
  if (!terrain) {
    const g = base.createRadialGradient(512, 266, 10, 512, 266, 580);
    g.addColorStop(0, '#213849');
    g.addColorStop(1, '#0c1721');
    base.fillStyle = g;
    base.fillRect(0, 0, 1024, 576);
    base.strokeStyle = '#66869939';
    base.lineWidth = 1;
    const step = scale * (scale < 0.24 ? 256 : 128);
    base.beginPath();
    for (let x = (512 - cx * scale) % step; x < 1024; x += step) {
      base.moveTo(x, 0);
      base.lineTo(x, 576);
    }
    for (let y = (266 + cy * scale) % step; y < 576; y += step) {
      base.moveTo(0, y);
      base.lineTo(1024, y);
    }
    base.stroke();
  }
  return { point, layer, terrain, scale, z: focus[3] };
}
function drawRadar(f, crowd, t, flash) {
  radarCache ??= radarBase(f, flash);
  const { point, layer, scale } = radarCache;
  ctx.drawImage(layer, 0, 0);
  const xy = point(f[1], f[2]);
  const angle = (-f[4] * Math.PI) / 180;
  ctx.save();
  ctx.translate(...xy);
  ctx.rotate(angle);
  const cone = ctx.createRadialGradient(0, 0, 0, 0, 0, 240);
  cone.addColorStop(0, '#b8f58464');
  cone.addColorStop(1, '#a1f87500');
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, 240, -0.927, 0.927);
  ctx.closePath();
  ctx.fillStyle = cone;
  ctx.fill();
  poly(
    [
      [0, 0],
      [216, 0],
    ],
    '#c2f67575',
    1.4,
  );
  ctx.restore();
  const path = [];
  for (let n = selected.t + start; n <= t; n++) {
    const s = frames.get(n);
    if (s) path.push(point(s[1], s[2]));
    else {
      poly(path, lime, 2.5);
      path.length = 0;
    }
  }
  poly(path, lime, 2.5);
  const markers = [];
  for (const p of crowd) {
    if (![2, 3].includes(p.team)) continue;
    const [x, y] = point(p.x, p.y);
    if (!inside([x, y])) continue;
    const c = sideInk(p.team),
      a = (-p.yaw * Math.PI) / 180;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.beginPath();
    ctx.moveTo(5, -6);
    ctx.lineTo(18, 0);
    ctx.lineTo(5, 6);
    ctx.fillStyle = c;
    ctx.fill();
    ctx.restore();
    dot(x, y, 11, '#0a1724');
    dot(x, y, 8, c);
    const level = heightMark(p.z);
    if (level) {
      dot(x, y, 9, c);
      textAt(level.trim(), x, y - 1, 15, '#091523', 'center', 16, 800);
    }
    if (p.id === flash?.actor) {
      markers.push([x, y]);
    }
  }
  flight(t, flash, point);
  if (flash?.kind === 'self') markers.push(xy);
  for (const [x, y] of markers) {
    outline(x, y, 17, gold, 2);
    const bx = Math.max(95, Math.min(929, x + (x < 512 ? -91 : 91))),
      by = Math.min(432, Math.max(130, y + (y < 260 ? 34 : -34)));
    poly(
      [
        [bx, by],
        [x, y],
      ],
      '#ffdb8fbb',
      1.5,
    );
    rect(bx - 81, by - 14, 162, 28, '#0a1422ed', 5);
    textAt('投闪 · ' + flash.from, bx, by, 15, gold, 'center', 150, 620);
  }
  dot(...xy, 13, '#0f2517');
  dot(...xy, 10, lime);
  ctx.save();
  ctx.translate(...xy);
  ctx.rotate(angle);
  poly(
    [
      [-3, -4],
      [4, 0],
      [-3, 4],
    ],
    '#173324',
    2.6,
  );
  ctx.restore();
  rect(23, flash ? 117 : 76, 112, 95, '#09111ddf');
  for (const [i, desc, c] of [
    [0, '所选玩家', lime],
    [1, 'CT 警', ctBlue],
    [2, 'T 匪', tOrange],
  ]) {
    const y = (flash ? 137 : 96) + 27 * i;
    dot(43, y, 5, c);
    textAt(desc, 58, y, 15, light);
  }
  rect(896, 78, 104, 55, '#09111ddf');
  textAt('北 ↑', 992, 94, 15, light, 'right');
  const units = scale < 0.12 ? 512 : scale < 0.24 ? 256 : scale < 0.5 ? 128 : 64;
  const len = units * scale;
  poly(
    [
      [948 - len / 2, 115],
      [948 - len / 2, 120],
      [948 + len / 2, 120],
      [948 + len / 2, 115],
    ],
    muted,
    1.5,
  );
  textAt(units + ' u', 909, 94, 13, muted);
}
