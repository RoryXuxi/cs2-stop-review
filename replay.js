'use strict';
const screenEl = $('screen'),
  ctx = screenEl.getContext('2d', { alpha: false });
const video = $('source'),
  gold = '#ffda85',
  lime = '#c2f675',
  light = '#f3f6fa',
  muted = '#bdcddd';
let world = null,
  track = null,
  frames = new Map(),
  playersAt = new Map(),
  eventShots = new Map(),
  mode = 'radar';
let anchor = null,
  blobURL = null,
  start = -192,
  end = 128,
  cursor = 0,
  playing = false,
  anim = 0,
  clockStart = 0,
  baseTick = 0,
  epoch = 0;
let exportSession = null,
  arc = [],
  around = [],
  wantPlay = false,
  trackFailure = null;
function stageMessage(msg) {
  set('stageMessage', msg || '');
  toggle('stageMessage', !!msg);
  $('eye').disabled = !world;
  $('radar').disabled = !track;
  for (const id of ['play', 'replay', 'rate', 'scrub', 'zero', 'movie']) $(id).disabled = !!msg;
}
function resetTrack() {
  stop();
  epoch++;
  track = null;
  frames.clear();
  playersAt.clear();
  eventShots.clear();
  world?.close();
  world = null;
  mode = 'radar';
  anchor = null;
  trackFailure = null;
  if (blobURL) {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(blobURL);
    blobURL = null;
  }
  $('videoFile').value = '';
  selected = null;
  ctx.clearRect(0, 0, 1024, 576);
  stageMessage('正在读取视角、操作和投掷轨迹…');
}
async function loadTrack(d) {
  const thisLoad = ++epoch;
  if (d.version.len !== match.version.len || d.version.mtime !== match.version.mtime) {
    trackFailure = '录像文件已变化，请重新打开 Demo。';
    stageMessage(trackFailure);
    return;
  }
  const map = new Map(d.frames.map((f) => [f[0], f]));
  const crowd = new Map();
  for (const p of d.crowd) {
    if (!crowd.has(p[0])) crowd.set(p[0], new Map());
    crowd.get(p[0]).set(p[1], p);
  }
  if (d.geometry) {
    stageMessage('正在构建本机地图的三维视角…');
    try {
      const lib = await import('./world.js');
      if (thisLoad !== epoch) return;
      world = lib.openWorld(d.geometry, match.map);
    } catch (err) {
      world = null;
      d.terrainError = '当前设备无法显示三维视角';
    }
  }
  if (thisLoad !== epoch) return;
  track = { places: d.places, arcs: d.arcs || {}, hop: d.hop };
  frames = map;
  playersAt = crowd;
  eventShots = new Map(player.shots.map((s) => [s.t, s]));
  mode = world ? 'eye' : 'radar';
  if (!world) notify((d.terrainError || '没有可用的本机地图') + '，已切换至俯视回放。', true);
  stageMessage('');
  if (selected) cue(selected, wantPlay && !$('modal').open);
}
function others(t) {
  const gap = track.hop;
  const t0 = t - (t % gap),
    a = playersAt.get(t0),
    b = playersAt.get(t0 + gap);
  const people = [];
  if (!a) return people;
  for (const [id, p] of a) {
    const q = b?.get(id) || p,
      d = (t - t0) / gap;
    const distance = Math.hypot(q[2] - p[2], q[3] - p[3], q[4] - p[4]);
    const mix = (i) => p[i] + (q[i] - p[i]) * (distance < 160 ? d : 0);
    people.push({
      id,
      x: mix(2),
      y: mix(3),
      z: mix(4),
      yaw: p[5] + (((q[5] - p[5] + 540) % 360) - 180) * d,
      team: p[6],
      duck: mix(7),
      pitch: mix(8) || 0,
      speed: (distance * 64) / gap,
    });
  }
  return people;
}
function rect(x, y, w, h, color, r = 6) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
}
function textAt(str, x, y, size = 18, colour = light, align = 'left', width = 900, weight = 500) {
  ctx.font = weight + ' ' + size + 'px "Microsoft YaHei UI",sans-serif';
  ctx.fillStyle = colour;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y, width);
}
function dot(x, y, r, fill) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}
function poly(points, stroke, width = 2) {
  ctx.beginPath();
  for (const p of points) ctx.lineTo(p[0], p[1]);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = stroke;
  ctx.lineWidth = width;
  ctx.stroke();
}
function flashStar(x, y, time) {
  ctx.save();
  ctx.translate(x, y);
  const s = 1 + Math.max(0, 1 - Math.abs(time) / 18) * 0.45;
  ctx.scale(s, s);
  const g = ctx.createRadialGradient(0, 0, 1, 0, 0, 60);
  g.addColorStop(0, '#ffde65ad');
  g.addColorStop(1, '#ffb02400');
  dot(0, 0, 60, g);
  ctx.beginPath();
  for (let i = 0; i < 16; i++) {
    const r = i % 2 ? 6 : i % 4 ? 14 : 26;
    ctx.lineTo(Math.cos((i * Math.PI) / 8) * r, Math.sin((i * Math.PI) / 8) * r);
  }
  ctx.fillStyle = '#fff7bc';
  ctx.fill();
  ctx.strokeStyle = '#996519';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}
function drawRadar(f, crowd, t, flash) {
  const focus = frames.get(selected.t) || f,
    coords = [[focus[1], focus[2]]];
  const source = crowd.find((p) => p.id === flash?.actor);
  if (flash?.pos) coords.push(flash.pos);
  if (flash && source) coords.push([source.x, source.y]);
  if (arc.length) coords.push([arc[0][1], arc[0][2]]);
  for (let n = start; n <= end; n += 16) {
    const row = frames.get(selected.t + n);
    if (row) coords.push([row[1], row[2]]);
  }
  const x0 = Math.min(...coords.map((p) => p[0])),
    x1 = Math.max(...coords.map((p) => p[0])),
    y0 = Math.min(...coords.map((p) => p[1])),
    y1 = Math.max(...coords.map((p) => p[1]));
  const scale = Math.min(730 / (x1 - x0 + 230), 335 / (y1 - y0 + 230), 0.86),
    cx = (x1 + x0) / 2,
    cy = (y1 + y0) / 2;
  const point = (x, y) => [512 + (x - cx) * scale, 270 - (y - cy) * scale];
  const ground = ctx.createRadialGradient(512, 280, 20, 512, 280, 540);
  ground.addColorStop(0, '#233542');
  ground.addColorStop(1, '#101a25');
  rect(0, 0, 1024, 576, ground, 0);
  const grid = scale < 0.24 ? 256 : 128;
  for (let x = Math.floor((cx - 540 / scale) / grid) * grid; x < cx + 540 / scale; x += grid)
    poly([point(x, cy + 310 / scale), point(x, cy - 320 / scale)], '#43566660', 1);
  for (let y = Math.floor((cy - 315 / scale) / grid) * grid; y < cy + 315 / scale; y += grid)
    poly([point(cx - 530 / scale, y), point(cx + 530 / scale, y)], '#43566660', 1);
  const playerXY = point(f[1], f[2]);
  const orientation = (-(f[4] || 0) * Math.PI) / 180;
  ctx.save();
  ctx.translate(...playerXY);
  ctx.rotate(orientation);
  const cone = ctx.createRadialGradient(0, 0, 2, 0, 0, 280);
  cone.addColorStop(0, '#a7e57544');
  cone.addColorStop(1, '#91ed5500');
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, 280, -0.84, 0.84);
  ctx.closePath();
  ctx.fillStyle = cone;
  ctx.fill();
  poly(
    [
      [0, 0],
      [240, 0],
    ],
    '#c2f67580',
    1.5,
  );
  ctx.restore();
  const path = [];
  for (let u = selected.t + start; u <= t; u++) {
    const row = frames.get(u);
    if (!row) {
      poly(path, lime, 3);
      path.length = 0;
      continue;
    }
    path.push(point(row[1], row[2]));
  }
  poly(path, lime, 3);
  for (const p of crowd) {
    const isSource = p.id === flash?.actor,
      col = isSource ? gold : p.team === f[9] ? '#77c4fc' : '#ff9880';
    const [x, y] = point(p.x, p.y);
    if (x < 0 || x > 1024 || y < 0 || y > 576) continue;
    dot(x, y, 12, '#101a21');
    dot(x, y, 9, col);
    const v = (-p.yaw * Math.PI) / 180;
    poly(
      [
        [x, y],
        [x + 18 * Math.cos(v), y + 18 * Math.sin(v)],
      ],
      col,
      3,
    );
    if (isSource) {
      rect(x - 70, y + 18, 140, 29, '#0c141eef');
      textAt(flash.from, x, y + 32, 16, gold, 'center', 126);
    }
  }
  if (flash?.pos) {
    const tail = arc.filter((k) => k[0] <= t);
    if (tail.length) {
      const points = tail.map((k) => point(k[1], k[2]));
      poly(points, gold, 3.4);
      if (t < flash.t) dot(...points.at(-1), 7, gold);
    }
    if (t >= flash.t) flashStar(...point(...flash.pos), t - flash.t);
  }
  dot(...playerXY, 15, '#112617');
  dot(...playerXY, 11, lime);
  textAt('你', playerXY[0], playerXY[1] - 26, 17, lime, 'center');
  rect(26, 82, 135, 96, '#0b151fcf');
  for (const [i, desc, c] of [
    [0, '所选玩家', lime],
    [1, '队友 / 对手', '#8fd0ff'],
    [2, '闪光弹', gold],
  ]) {
    dot(43, 101 + i * 29, 5, c);
    if (i === 1) dot(54, 130, 5, '#ff9880');
    textAt(desc, 64, 101 + i * 29, 15);
  }
  textAt('北 ↑', 966, 99, 16, muted, 'right');
}
function fitVideo() {
  if (video.readyState < 2) return;
  const scale = Math.min(1024 / video.videoWidth, 576 / video.videoHeight);
  const w = video.videoWidth * scale,
    h = video.videoHeight * scale;
  ctx.drawImage(video, (1024 - w) / 2, (576 - h) / 2, w, h);
}
function renderFrame() {
  if (!track || !selected) return;
  const t = selected.t + cursor,
    flash = tab === 'flash' ? selected : null;
  let f = frames.get(t);
  const missing = !f;
  if (!f) {
    for (let i = 1; i <= 512 && !f; i++) f = frames.get(t - i);
    f ??= frames.get(selected.t);
  }
  rect(0, 0, 1024, 576, '#0d141d', 0);
  if (mode === 'video') {
    if (inMovie(t)) fitVideo();
    else textAt('录屏未覆盖这一帧', 512, 288, 25, muted, 'center');
  } else if (f) {
    const crowd = others(t);
    if (mode === 'eye' && world && f[4] != null && f[5] != null) {
      try {
        const point = world.draw(
          ctx,
          f,
          crowd,
          flash,
          t,
          arc.find((point) => point[0] === t),
        );
        if (cursor >= 0 && cursor < 26 && point) flashStar(point[0], point[1], cursor);
        for (const [x, y] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const line = [
            [512 + x * 4, 288 + y * 4],
            [512 + x * 10, 288 + y * 10],
          ];
          poly(line, '#24332b', 3.8);
          poly(line, lime, 1.9);
        }
      } catch {
        world.close();
        world = null;
        mode = 'radar';
        $('eye').disabled = true;
        modeUI();
        drawRadar(f, crowd, t, flash);
      }
    } else drawRadar(f, crowd, t, flash);
    if (missing) {
      rect(0, 0, 1024, 576, '#0a0f1a75', 0);
      rect(333, 220, 358, 54, '#131b29e8');
      textAt(
        selected.death != null && t >= selected.death ? '已阵亡 · 定格最后视角' : '当前帧缺失 · 画面暂停',
        512,
        247,
        21,
        light,
        'center',
      );
    }
  } else textAt('没有这一帧的位置数据', 512, 288, 23, muted, 'center');
  const dark = '#09111de0',
    caption =
      mode === 'video' ? '本机录屏' : mode === 'eye' && world && f?.[4] != null ? '3D 视角重建' : '俯视轨迹';
  rect(23, 19, 393, 44, dark);
  textAt(caption, 39, 41, 18, lime, 'left', 117, 700);
  textAt(
    nameOf(match) +
      '　' +
      roundNum(selected) +
      '　' +
      time(selected.dt == null ? null : Math.max(0, selected.dt + cursor)),
    177,
    41,
    18,
    light,
    'left',
    223,
  );
  const shots = around.filter((s) => s.t <= t && t - s.t < 7),
    fire = shots.at(-1);
  const active = player.blinds.filter((e) => e.t <= t && e.stop > t);
  if (flash && mode !== 'video') {
    if (cursor >= 0 && t < flash.stop) {
      const progress = (flash.stop - t) / Math.max(1, flash.stop - flash.t);
      rect(0, 0, 1024, 576, 'rgba(251,220,152,' + (0.05 + 0.15 * progress) + ')', 0);
      rect(0, 0, 1024 * progress, 6, gold, 0);
    }
    if (flash.pos && f) {
      const a = Math.atan2(flash.pos[1] - f[2], flash.pos[0] - f[1]) - (f[4] * Math.PI) / 180;
      if (cursor >= 0 && t < Math.max(flash.stop, flash.t + 28)) {
        const x = 512 - 170 * Math.sin(a),
          y = 285 - 80 * Math.cos(a);
        const direction = flash.angle == null ? '爆闪' : flash.angle > 90 ? '身后爆闪' : '前方爆闪';
        rect(x - 65, y - 17, 130, 34, dark);
        textAt(direction, x, y, 17, gold, 'center');
      }
    }
  }
  if (active.length) {
    rect(301, 86, 422, 36, dark);
    textAt('受闪中  ·  ' + active.map((e) => e.from).join(' + '), 512, 104, 18, gold, 'center', 392, 600);
  }
  // The overlay remains part of a saved video, including the reconstruction disclosure.
  const offset = cursor === 0 ? '事件帧' : (cursor > 0 ? '+' : '−') + Math.abs(cursor / 64).toFixed(2) + ' s';
  const title = flash
    ? family[flash.kind] + '  ·  ' + flash.from + '  →  ' + player.name
    : player.name + '  ·  ' + guns[selected.w][0] + '  ·  ' + shotLabel(selected);
  rect(22, 459, 610, 99, dark, 10);
  textAt(title, 39, 483, 21, flash ? gold : lime, 'left', 560, 650);
  const value = flash
    ? '标称 ' +
      sec(flash.dur) +
      ' s    新增约 ' +
      sec(flash.added) +
      ' s' +
      (flash.overlap ? '    连闪重叠' : '')
    : '开枪 ' + speed(selected.v[mid]) + ' u/s    参考线 ' + speed(limitFor(selected, strict)) + ' u/s';
  textAt(value, 39, 514, 17, light);
  textAt(
    'Tick ' + selected.t + '   /   ' + offset + '     ' + (mode === 'video' ? '按录屏对时' : '录像数据示意'),
    39,
    541,
    16,
    muted,
  );
  rect(647, 459, 355, 99, dark, 10);
  const btn = missing ? null : f?.[7];
  for (const [key, mask, x, y] of [
    ['W', 8, 709, 471],
    ['A', 512, 666, 512],
    ['S', 16, 709, 512],
    ['D', 1024, 752, 512],
  ]) {
    const pressed = !!(btn & mask);
    rect(x, y, 38, 34, pressed ? lime : '#324252');
    textAt(key, x + 19, y + 17, 18, pressed ? '#152313' : btn == null ? '#79818f' : light, 'center', 35, 700);
  }
  const current = missing
    ? '无采样'
    : fire
      ? '开火'
      : f?.[11]
        ? '空中'
        : btn & 2
          ? '跳跃'
          : btn & 8192
            ? '装弹'
            : btn & 4 || f?.[6] > 0.5
              ? '蹲下'
              : btn & 65536
                ? '静步'
                : btn == null
                  ? '指令未知'
                  : f?.[10]
                    ? '开镜'
                    : f?.[8] > 5
                      ? '移动'
                      : '停稳';
  textAt(current, 814, 489, 19, fire ? gold : light, 'left', 91, 600);
  textAt(!missing && f?.[12] != null ? f[12] + ' HP' : '—', 979, 489, 17, lime, 'right');
  textAt((!missing ? speed(f?.[8]) : '—') + ' u/s', 814, 529, 21, light);
  set('clock', (cursor > 0 ? '+' : '') + (cursor / 64).toFixed(2) + ' s  /  ' + t);
  $('scrub').value = cursor;
  wave();
  if (exportSession) exportSession.track.requestFrame();
}
function wave() {
  const canvas = $('graph'),
    w = canvas.clientWidth * 2,
    h = canvas.clientHeight * 2;
  if (!w || !h) return;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const g = canvas.getContext('2d'),
    x = (u) => ((u - start) / (end - start)) * w;
  g.clearRect(0, 0, w, h);
  const base = h - 6;
  g.fillStyle = '#202d3c';
  g.fillRect(0, base - 2, w, 2);
  const limit = tab === 'shot' ? limitFor(selected, strict) : null;
  if (limit != null) {
    g.setLineDash([8, 7]);
    g.strokeStyle = '#ffd37baf';
    g.beginPath();
    g.moveTo(0, base - (limit / 300) * (h - 20));
    g.lineTo(w, base - (limit / 300) * (h - 20));
    g.lineWidth = 2;
    g.stroke();
    g.setLineDash([]);
  }
  for (let i = start; i <= end; i++) {
    const v = frames.get(selected.t + i)?.[8];
    if (v == null) continue;
    const height = Math.max(2, (v / 300) * (h - 20));
    g.fillStyle = i <= cursor ? '#79bca2' : '#436077';
    g.fillRect(x(i), base - height, Math.ceil(w / (end - start)), height);
  }
  for (const b of player.blinds) {
    if (b.stop < selected.t + start || b.t > selected.t + end) continue;
    g.fillStyle = '#ffd37b44';
    g.fillRect(x(b.t - selected.t), 5, x(b.stop - selected.t) - x(b.t - selected.t), base - 6);
    g.fillStyle = gold;
    g.fillRect(x(b.t - selected.t) - 2, 5, 4, base - 6);
  }
  for (const s of around) {
    g.fillStyle = '#ff9b82';
    g.fillRect(x(s.t - selected.t), base - 12, 3, 12);
  }
  g.fillStyle = tab === 'flash' ? gold : lime;
  g.fillRect(x(0) - 2, 4, 4, base);
  g.fillRect(x(0) - 7, 2, 14, 8);
  g.fillStyle = '#fff';
  g.fillRect(x(cursor) - 2, 3, 4, h - 3);
}
function modeUI() {
  chosen('eye', mode === 'eye');
  chosen('radar', mode === 'radar');
  chosen('recording', mode === 'video');
}
function changeView(v) {
  mode = v;
  modeUI();
  if (v !== 'video') video.pause();
  renderFrame();
}
function cue(s, auto) {
  wantPlay = auto;
  if (!track) {
    stageMessage(trackFailure || '正在读取视角、操作和投掷轨迹…');
    return;
  }
  stageMessage('');
  start = -192;
  end = Math.min(512, Math.max(128, Math.ceil((s.dur || 0) * 64) + 32));
  $('scrub').min = start;
  $('scrub').max = end;
  around = player.shots.filter((x) => x.t >= s.t + start && x.t <= s.t + end);
  arc = track.arcs[s.t + '/' + s.entity] || [];
  if (mode === 'video' && !inMovie(s.t)) {
    mode = world ? 'eye' : 'radar';
    notify('这条记录超出了录屏范围，已切换到 Demo 回放。');
  }
  modeUI();
  seek(auto ? start : 0);
  if (auto && !$('modal').open) play();
}
function inMovie(t) {
  return (
    anchor !== null &&
    Number.isFinite(video.duration) &&
    t / 64 + anchor >= 0 &&
    t / 64 + anchor < video.duration
  );
}
function seek(offset) {
  stop();
  cursor = Math.max(start, Math.min(end, offset));
  if (mode === 'video' && inMovie(selected.t + cursor))
    video.currentTime = (selected.t + cursor) / 64 + anchor;
  renderFrame();
}
function stop() {
  cancelAnimationFrame(anim);
  playing = false;
  video.pause();
  $('play').innerHTML = icon('startIcon');
}
function play() {
  if (!selected || !track) return;
  if (cursor >= end) cursor = start;
  playing = true;
  clockStart = performance.now();
  baseTick = cursor;
  const rate = exportSession ? 1 : Number($('rate').value);
  $('play').innerHTML = icon('pause');
  let wasIn = false;
  function step(now) {
    if (!playing) return;
    const next = Math.min(end, baseTick + Math.floor(Math.max(0, now - clockStart) * 0.064 * rate));
    if (mode === 'video') {
      const t = selected.t + next,
        inside = inMovie(t);
      if (inside && !wasIn) {
        video.currentTime = t / 64 + anchor;
        video.playbackRate = rate;
        video.play().catch(() => {
          if (playing && mode === 'video') notify('无法播放所选录屏，请检查格式。');
        });
      }
      if (!inside && wasIn) video.pause();
      wasIn = inside;
      if (inside && !video.seeking && Math.abs(video.currentTime - (t / 64 + anchor)) > 0.25)
        video.currentTime = t / 64 + anchor;
    }
    if (next !== cursor || now === clockStart) {
      cursor = next;
      renderFrame();
    }
    if (cursor >= end) {
      stop();
      if (exportSession) finishMovie();
      else seek(0);
      return;
    }
    anim = requestAnimationFrame(step);
  }
  step(clockStart);
}
function togglePlay() {
  if (playing) stop();
  else play();
}
function fullscreen() {
  document.body.classList.toggle('big');
  wave();
}
on('play', togglePlay);
on('screen', togglePlay);
on('expand', fullscreen);
on('replay', () => {
  seek(start);
  play();
});
on('zero', () => seek(0));
$('scrub').oninput = () => seek(+$('scrub').value);
$('rate').onchange = () => {
  if (playing) {
    stop();
    play();
  }
};
on('eye', () => changeView('eye'));
on('radar', () => changeView('radar'));
on('recording', () => {
  if (!selected || !track) return;
  const s = selected;
  set(
    'videoHint',
    roundNum(s) +
      '　回合已过 ' +
      time(s.dt) +
      '　·　' +
      (tab === 'flash' ? '闪光弹爆开' : '武器开火') +
      '　·　Tick ' +
      s.t,
  );
  openDialog('syncPage', '对齐本地录屏');
  $('sync').disabled = !Number.isFinite(video.duration);
  if (anchor != null && inMovie(s.t)) video.currentTime = s.t / 64 + anchor;
});
$('videoFile').onchange = () => {
  const file = $('videoFile').files[0];
  if (!file) return;
  video.pause();
  anchor = null;
  if (mode === 'video') changeView(world ? 'eye' : 'radar');
  if (blobURL) URL.revokeObjectURL(blobURL);
  blobURL = URL.createObjectURL(file);
  video.src = blobURL;
  video.load();
  $('sync').disabled = true;
};
video.onloadedmetadata = () => {
  $('sync').disabled = !Number.isFinite(video.duration);
};
video.onseeked = () => {
  if (mode === 'video' && !playing && !$('modal').open) renderFrame();
};
video.onerror = () => {
  if (blobURL) {
    set('videoHint', '无法读取这份视频，请换用 H.264 MP4 或 WebM 文件。');
    $('sync').disabled = true;
  }
};
on('backFrame', () => {
  video.pause();
  if (video.readyState >= 1) video.currentTime = Math.max(0, video.currentTime - 0.05);
});
on('nextFrame', () => {
  video.pause();
  if (video.readyState >= 1) video.currentTime += 0.05;
});
on('sync', () => {
  video.pause();
  anchor = video.currentTime - selected.t / 64;
  $('modal').close();
  changeView('video');
  seek(0);
  notify('已按这次事件对齐。点重播，或切到其他记录查看同步片段。');
});
$('modal').onclose = () => video.pause();
function finishMovie(cancelled = false) {
  const data = exportSession;
  if (!data) return;
  data.cancelled = cancelled;
  stop();
  if (data.recorder.state !== 'inactive') {
    data.track.requestFrame();
    data.recorder.stop();
  }
}
on('movie', () => {
  if (!track || !selected || exportSession) return;
  if (
    !window.MediaRecorder ||
    !screenEl.captureStream ||
    !MediaRecorder.isTypeSupported('video/webm;codecs=vp8')
  ) {
    notify('当前系统不支持 WebM 片段导出，仍可保存证据图。');
    return;
  }
  stop();
  try {
    const stream = screenEl.captureStream(0),
      rec = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8', videoBitsPerSecond: 3000000 });
    const chunks = [],
      job = { recorder: rec, track: stream.getVideoTracks()[0], cancelled: false };
    exportSession = job;
    rec.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    rec.onerror = () => {
      job.cancelled = true;
      notify('编码失败，请重试。');
    };
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      exportSession = null;
      document.body.classList.remove('saving');
      toggle('toast', false);
      seek(0);
      if (job.cancelled) {
        notify('已取消导出。');
        return;
      }
      const out = new Blob(chunks, { type: 'video/webm' });
      if (out.size < 200 || out.size > 9 * 1024 * 1024) {
        notify('未能生成合适大小的视频，请保持软件可见再试。');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => send('webm', { webm: reader.result.split(',')[1] });
      reader.readAsDataURL(out);
    };
    document.body.classList.add('saving');
    notify('正在保存无声片段，请保持窗口可见。按 Esc 取消。', true);
    rec.start();
    seek(start);
    play();
  } catch {
    exportSession?.track.stop();
    exportSession = null;
    document.body.classList.remove('saving');
    notify('此设备暂时无法录制片段。');
  }
});
document.addEventListener('keydown', (e) => {
  if (exportSession) {
    e.preventDefault();
    if (e.key === 'Escape') finishMovie(true);
    return;
  }
  if (
    $('modal').open ||
    $('review').hidden ||
    !selected ||
    !track ||
    e.ctrlKey ||
    e.altKey ||
    e.metaKey ||
    e.target.tagName === 'SELECT'
  )
    return;
  const handler = {
    ' ': togglePlay,
    ArrowLeft: () => seek(cursor - 1),
    ArrowRight: () => seek(cursor + 1),
    ArrowUp: () => select(ix - 1),
    ArrowDown: () => select(ix + 1),
    f: fullscreen,
    F: fullscreen,
    Escape: () => {
      document.body.classList.remove('big');
      wave();
    },
  }[e.key];
  if (typeof handler === 'function') {
    e.preventDefault();
    handler();
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (exportSession) finishMovie(true);
    else stop();
  }
});
window.onresize = () => {
  if (track && selected) wave();
};
bridge?.addEventListener('message', receive);
send('ready');
