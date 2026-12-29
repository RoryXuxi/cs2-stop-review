'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { flashArcsFor } = require('./flashes.cjs');
const before = 192,
  after = 128,
  hop = 8;
const round = (v, n = 10) => (Number.isFinite(v) ? Math.round(v * n) / n : null);
const valid = (a, i) => a.is_alive[i] === true && [a.X[i], a.Y[i], a.Z[i]].every(Number.isFinite);
function gameFolders() {
  if (process.platform !== 'win32') return [];
  const roots = new Set();
  const add = (p) => {
    if (typeof p === 'string' && /^[a-z]:[\\/]/i.test(p.trim())) roots.add(path.normalize(p.trim()));
  };
  for (const [key, value] of [
    ['HKCU\\Software\\Valve\\Steam', 'SteamPath'],
    ['HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam', 'InstallPath'],
  ]) {
    try {
      const res = execFileSync(
        path.join(process.env.SystemRoot, 'System32', 'reg.exe'),
        ['query', key, '/v', value],
        { windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000 },
      );
      add(res.match(/REG_SZ\s+([^\r\n]+)/i)?.[1]);
    } catch {}
  }
  for (const root of [...roots]) {
    try {
      const file = path.join(root, 'steamapps', 'libraryfolders.vdf');
      if (fs.statSync(file).size > 2 * 1024 * 1024) continue;
      for (const m of fs.readFileSync(file, 'utf8').matchAll(/"path"\s+"([^"]+)"/gi))
        add(m[1].replaceAll('\\\\', '\\'));
    } catch {}
  }
  return [...roots].map((root) =>
    path.join(root, 'steamapps', 'common', 'Counter-Strike Global Offensive', 'game', 'csgo'),
  );
}
function findMap(name) {
  if (!/^[a-z0-9_]{2,56}$/i.test(name)) return;
  for (const root of gameFolders()) {
    const file = path.join(root, 'maps', name + '.vpk');
    if (fs.existsSync(file) && fs.statSync(file).isFile()) return file;
  }
}
// Keep the binary part of a single response within 48 MiB. Small triangle
// lists retain their original float representation. Larger ones carry signed
// offsets in axis-specific units, decoded as origin + offset * unit.
function encodeGeometry(xyz) {
  const cap = 48 * 1024 * 1024;
  if (!(xyz instanceof Float32Array) || !xyz.length || xyz.length % 9 || xyz.byteLength > 2 * cap)
    return { terrainError: '地图几何量超出当前版本支持范围' };
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < xyz.length; i++) {
    const axis = i % 3,
      x = xyz[i];
    if (!Number.isFinite(x) || Math.abs(x) > 1000000) return { terrainError: '地图坐标无效' };
    if (x < min[axis]) min[axis] = x;
    if (x > max[axis]) max[axis] = x;
  }
  if (xyz.byteLength <= cap)
    return { geometry: Buffer.from(xyz.buffer, xyz.byteOffset, xyz.byteLength).toString('base64') };
  const geometryOrigin = min.map((x, axis) => (x + max[axis]) / 2);
  const geometryUnit = min.map((x, axis) => Math.max(1 / 16, (max[axis] - x) / 65534));
  const values = new Int16Array(xyz.length);
  for (let i = 0; i < xyz.length; i++) {
    const axis = i % 3;
    values[i] = Math.round((xyz[i] - geometryOrigin[axis]) / geometryUnit[axis]);
  }
  return { geometry: Buffer.from(values.buffer).toString('base64'), geometryOrigin, geometryUnit };
}
// Only a local, same-name map is considered. No textures, models or maps are saved.
function localTerrain(name) {
  try {
    const map = findMap(name);
    if (!map) return { terrainError: '本机没有找到同名地图' };
    const { terrain } = require('./terrain.cjs');
    return encodeGeometry(terrain(map));
  } catch {
    return { terrainError: '此版本地图暂不支持三维解析' };
  }
}
function track(demo, index) {
  const { readEvents, validate, parser } = require('./analyze.cjs');
  const version = validate(demo);
  const map = String(parser.parseHeader(demo).map_name || '').slice(0, 64);
  const { shots, blinds, slots } = readEvents(demo);
  const id = slots[index];
  if (!id || !Number.isInteger(index) || index < 0) throw Error('玩家信息不匹配，请重新选择录像。');
  const myBlinds = blinds.filter((b) => b.id === id);
  const selected = [...shots.filter((s) => s.id === id), ...myBlinds.map((b) => b.entry)];
  if (!selected.length) throw Error('这位玩家没有可用的操作记录。');
  const ts = new Set();
  for (const s of selected) {
    const end = Math.min(512, Math.max(after, Math.ceil((s.dur || 0) * 64) + 32));
    for (let t = Math.max(0, s.t - before - hop); t <= s.t + end + hop; t++) ts.add(t);
    if (ts.size > 240000) throw Error('本场片段过多，仍可使用逐枪统计。');
  }
  const wanted = [...ts].sort((a, b) => a - b);
  const fields = [
    'X',
    'Y',
    'Z',
    'is_alive',
    'yaw',
    'pitch',
    'team_num',
    'duck_amount',
    'is_scoped',
    'is_airborne',
    'health',
    'last_place_name',
    'game_time',
    'usercmd_buttonstate_1',
  ];
  const a = parser.parseTicks(demo, fields, wanted, [id], true);
  const idx = new Map(a.tick.map((t, i) => [t, i]));
  const frames = [];
  const places = [''];
  for (const [t, i] of idx) {
    if (!valid(a, i)) continue;
    const j = idx.get(t - 1);
    let v = null;
    if (j != null && valid(a, j)) {
      const dt = a.game_time[i] - a.game_time[j];
      if (Math.abs(dt - 1 / 64) <= 0.0005) {
        const speed = Math.hypot(a.X[i] - a.X[j], a.Y[i] - a.Y[j]) / dt;
        if (speed <= 400) v = round(speed, 100);
      }
    }
    const btn = a.usercmd_buttonstate_1?.[i];
    const place = String(a.last_place_name?.[i] || '').slice(0, 48);
    if (!places.includes(place)) places.push(place);
    // [tick,x,y,z,yaw,pitch,duck,buttons,speed,currentSide,scoped,airborne,hp,locationIndex]
    frames.push([
      t,
      round(a.X[i], 100),
      round(a.Y[i], 100),
      round(a.Z[i], 100),
      round(a.yaw[i], 100),
      round(a.pitch[i], 100),
      round(a.duck_amount[i], 100),
      btn == null ? null : Number(btn) & 0x1ffff,
      v,
      a.team_num[i],
      a.is_scoped[i],
      a.is_airborne[i],
      a.health[i],
      places.indexOf(place),
    ]);
  }
  if (!frames.length) throw Error('这位玩家没有可用的操作记录。');
  const crowd = [];
  try {
    const rest = parser.parseTicks(
      demo,
      ['X', 'Y', 'Z', 'is_alive', 'yaw', 'team_num', 'duck_amount', 'pitch'],
      wanted.filter((t) => t % hop === 0),
      undefined,
      true,
    );
    const others = new Map();
    for (let i = 0; i < rest.tick.length; i++) {
      const key = String(rest.steamid[i]);
      if (key === id || !/^[1-9]\d*$/.test(key) || !valid(rest, i) || ![2, 3].includes(rest.team_num[i]))
        continue;
      if (!others.has(key))
        others.set(key, slots.includes(key) ? slots.indexOf(key) : slots.length + others.size);
      // [tick,slot,x,y,z,yaw,currentSide,duck,pitch]
      crowd.push([
        rest.tick[i],
        others.get(key),
        round(rest.X[i]),
        round(rest.Y[i]),
        round(rest.Z[i]),
        round(rest.yaw[i]),
        rest.team_num[i],
        round(rest.duck_amount[i]),
        round(rest.pitch[i]),
      ]);
    }
  } catch {} // Player-only playback remains possible when the other positions are missing.
  let arcs = {};
  try {
    arcs = flashArcsFor(myBlinds, id, before, () => parser.parseGrenades(demo, [], false));
  } catch {} // Some GOTV versions omit the projectile path.
  if (validate(demo).mtime !== version.mtime) throw Error('录像正在变化，请等待下载完成后再打开。');
  return {
    type: 'track',
    index,
    version,
    before,
    after,
    hop,
    frames,
    places,
    crowd,
    arcs,
    ...localTerrain(map),
  };
}
function run(argv) {
  const [mode, demo, slot] = argv;
  if (mode === 'analyze') return { type: 'match', match: require('./analyze.cjs').analyze(demo) };
  if (mode === 'track') return track(demo, Number(slot));
  throw Error('请在应用内选择录像。');
}
if (require.main === module) {
  let data;
  try {
    data = run(process.argv.slice(2));
  } catch (e) {
    const safe = /^(请选择|玩家信息|录像正在|文件头|未找到正式|没有读到|本场片段|这位玩家)/.test(e.message);
    data = {
      type: process.argv[2] === 'track' ? 'trackError' : 'error',
      message: safe ? e.message : '读不到完整的录像数据。请确认文件已经下载并解压，且为受支持的 CS2 录像。',
    };
  }
  if (data.type === 'error' || data.type === 'trackError') process.exitCode = 1;
  process.stdout.write(JSON.stringify(data));
}
module.exports = { track, findMap, localTerrain, encodeGeometry, run, gameFolders };
