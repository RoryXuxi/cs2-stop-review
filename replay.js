'use strict';
const screenEl = $('screen'),
  ctx = screenEl.getContext('2d', { alpha: false });
const gold = '#ffda85',
  lime = '#c2f675',
  light = '#f3f6fa',
  muted = '#bdcddd';
let world = null,
  track = null,
  frames = new Map(),
  playersAt = new Map(),
  eventShots = new Map(),
  mode = 'radar';
let minimap = null,
  radarCache = null,
  showMates = true,
  wideMap = false;
let start = -192,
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
  $('zoomMap').disabled = !track;
  $('mates').disabled = !world;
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
  minimap?.close();
  minimap = null;
  radarCache = null;
  arc = [];
  trackFailure = null;
  modeUI();
  selected = null;
  ctx.clearRect(0, 0, 1024, 576);
  stageMessage('正在读取视角、操作和投掷轨迹…');
}
function coordinates(d) {
  let bytes;
  if (Uint8Array.fromBase64) bytes = Uint8Array.fromBase64(d.geometry);
  else {
    const raw = atob(d.geometry);
    bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  }
  if (!d.geometryOrigin) return new Float32Array(bytes.buffer);
  const q = new Int16Array(bytes.buffer);
  const xyz = new Float32Array(q.length);
  for (let i = 0; i < q.length; i++) xyz[i] = d.geometryOrigin[i % 3] + d.geometryUnit[i % 3] * q[i];
  return xyz;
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
      const xyz = coordinates(d);
      if (!xyz.length || xyz.length % 9) throw Error('invalid map');
      minimap = window.makeMinimap(xyz, match.map);
      const lib = await import('./world.js');
      if (thisLoad !== epoch) return;
      world = lib.openWorld(xyz, match.map);
    } catch (err) {
      world = null;
      d.terrainError = '当前设备无法显示三维视角';
    }
  }
  if (thisLoad !== epoch) return;
  track = {
    names: new Map(match.players.map((p) => [p.slot, p.name])),
    places: d.places,
    arcs: d.arcs || {},
    hop: d.hop,
  };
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
    const next = b?.get(id),
      q = next?.[6] === p[6] ? next : p,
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
  let fromEye = false;
  if (f) {
    const crowd = others(t);
    if (mode === 'eye' && world && f[4] != null && f[5] != null) {
      try {
        world.draw(
          ctx,
          f,
          crowd,
          t,
          arc.find((p) => p[0] === t),
          showMates,
        );
        flight(t, flash);
        mateTags(f, crowd, flash);
        fromEye = true;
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
    caption = fromEye ? '第一视角' : radarCache?.terrain ? '战术小地图' : '网格示意',
    team = f?.[9] ?? selected.side;
  rect(23, 19, 414, 44, dark);
  textAt(caption, 39, 41, 18, lime, 'left', 102, 700);
  textAt(sideName(team), 150, 41, 17, sideInk(team), 'left', 74, 680);
  textAt(
    nameOf(match) +
      '　' +
      roundNum(selected) +
      '　' +
      time(selected.dt == null ? null : Math.max(0, selected.dt + cursor)),
    229,
    41,
    17,
    light,
    'left',
    193,
  );
  const shots = around.filter((s) => s.t <= t && t - s.t < 7),
    fire = shots.at(-1);
  const active = player.blinds.filter((e) => e.t <= t && e.stop > t);
  if (active.length) {
    const progress = Math.max(...active.map((e) => (e.stop - t) / Math.max(1, e.stop - e.t)));
    // Gentle cue only. The replay does not contain the client's screen pixels.
    if (fromEye && !missing) {
      const opacity = Math.min(0.32, 0.06 + 0.26 * progress);
      const veil = ctx.createRadialGradient(512, 270, 75, 512, 270, 620);
      veil.addColorStop(0, 'rgba(255,255,255,' + opacity + ')');
      veil.addColorStop(1, 'rgba(248,251,255,' + opacity * 0.55 + ')');
      rect(0, 0, 1024, 576, veil, 0);
    }
    rect(0, 0, 1024 * progress, 6, fromEye ? light : gold, 0);
    const direction =
      flash && t >= flash.t && t < flash.stop && flash.angle != null
        ? flash.angle > 90
          ? '背身受闪'
          : '正面受闪'
        : '受闪中';
    rect(308, 77, 408, 34, dark);
    textAt(
      direction +
        '  ·  ' +
        active.map((e) => e.from).join(' + ') +
        (fromEye && !missing ? '  /  白屏示意' : ''),
      512,
      94,
      17,
      gold,
      'center',
      388,
      600,
    );
  }
  // The overlay remains part of a saved video, including the reconstruction disclosure.
  const offset = cursor === 0 ? '事件帧' : (cursor > 0 ? '+' : '−') + Math.abs(cursor / 64).toFixed(2) + ' s';
  const title = flash
    ? family[flash.kind] +
      '  ·  ' +
      (flash.check === 'conflict' ? '' : sideName(flash.fromSide) + '  ') +
      flash.from +
      '  →  ' +
      player.name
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
    'Tick ' +
      selected.t +
      '   /   ' +
      offset +
      '     ' +
      'Demo 重建　·　' +
      (track.places?.[f?.[13]] || '位置未知'),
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
  toggle('mates', mode === 'eye');
  toggle('zoomMap', mode === 'radar');
  chosen('mates', showMates);
  chosen('zoomMap', wideMap);
  $('mates').setAttribute('aria-pressed', String(showMates));
  $('zoomMap').setAttribute('aria-pressed', String(wideMap));
  set('zoomMap', wideMap ? '近景' : '大范围');
}
function changeView(v) {
  mode = v;
  modeUI();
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
  radarCache = null;
  modeUI();
  seek(auto ? start : 0);
  if (auto && !$('modal').open) play();
}
function seek(offset) {
  stop();
  cursor = Math.max(start, Math.min(end, offset));
  renderFrame();
}
function stop() {
  cancelAnimationFrame(anim);
  playing = false;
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
  function step(now) {
    if (!playing) return;
    const next = Math.min(end, baseTick + Math.floor(Math.max(0, now - clockStart) * 0.064 * rate));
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
on('mates', () => {
  showMates = !showMates;
  modeUI();
  renderFrame();
});
on('zoomMap', () => {
  wideMap = !wideMap;
  radarCache = null;
  modeUI();
  renderFrame();
});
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
