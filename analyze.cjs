'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto');
const { guns, mid } = require('./core.js');
const parserFile = path.join(__dirname, 'parser.node');
const fingerprint = crypto.createHash('sha256').update(fs.readFileSync(parserFile)).digest('hex');
if (fingerprint !== 'a047191097baff5d935f2dac42a21d102227c28c4807564b6b80c3d6d8a4d66a')
  throw Error('解析组件校验失败，请使用完整的原始文件夹。');
const parser = require(parserFile);
const hz = 64;
function readEvents(demo) {
  const events = parser.parseEvents(
    demo,
    [
      'round_start',
      'round_freeze_end',
      'round_end',
      'weapon_fire',
      'player_hurt',
      'player_death',
      'player_spawn',
      'player_blind',
      'flashbang_detonate',
    ],
    ['team_num', 'is_scoped', 'X', 'Y', 'yaw', 'is_alive'],
    ['is_warmup_period', 'is_freeze_period', 'total_rounds_played'],
  );
  const shots = [],
    effects = new Map();
  let round = null,
    rounds = 0,
    teamTick = null;
  for (const e of events.sort((a, b) => a.tick - b.tick)) {
    if (e.is_warmup_period) continue;
    if (e.event_name === 'player_hurt' || e.event_name === 'player_death') {
      if (
        !Object.hasOwn(guns, (e.weapon || '').replace(/^weapon_/, '')) ||
        !e.attacker_steamid ||
        e.attacker_steamid === e.user_steamid
      )
        continue;
      const key = e.attacker_steamid + '/' + e.tick;
      let effect = effects.get(key) || { damage: 0, kills: 0, head: false };
      if (e.event_name === 'player_hurt') effect.damage += Math.max(0, e.dmg_health || 0);
      else {
        effect.kills++;
        effect.head ||= !!e.headshot;
      }
      effects.set(key, effect);
    } else if (e.event_name === 'round_start') {
      round = { n: e.round || (e.total_rounds_played ?? rounds) + 1, t0: null };
      rounds = Math.max(rounds, round.n);
    } else if (e.event_name === 'round_freeze_end') {
      if (!round) round = { n: (e.total_rounds_played ?? rounds) + 1 };
      round.t0 = e.tick;
      teamTick ??= e.tick + 1;
      rounds = Math.max(rounds, round.n);
    } else if (e.event_name === 'round_end') {
      if (round) round.end = e.tick;
    } else if (
      e.event_name === 'weapon_fire' &&
      round &&
      !e.is_freeze_period &&
      (round.end == null || e.tick <= round.end)
    ) {
      const w = (e.weapon || '').replace(/^weapon_/, '');
      if (!Object.hasOwn(guns, w) || !e.user_steamid || e.user_steamid === '0') continue;
      shots.push({
        t: e.tick,
        w,
        id: String(e.user_steamid),
        name: (e.user_name || '未命名玩家').slice(0, 96),
        team: e.user_team_num,
        scope: e.user_is_scoped,
        r: round.n,
        dt: round.t0 == null ? null : e.tick - round.t0,
      });
    }
  }
  const { blinds, missing: blindDataMissing } = require('./flashes.cjs').firstPersonFlashes(
    events,
    (fields, ticks, ids) => parser.parseTicks(demo, fields, ticks, ids, true),
  );
  if (!shots.length && !blinds.length)
    throw Error('未找到正式回合的枪械开火或致盲记录。请使用完整的 CS2 对局录像。');
  for (const s of shots) s.effect = effects.get(s.id + '/' + s.t);
  const slots = [
    ...new Set([
      ...shots.map((s) => s.id),
      ...blinds.map((b) => b.id),
      ...blinds.map((b) => b.source).filter(Boolean),
    ]),
  ];
  return { shots, rounds, teamTick, blinds, slots, blindDataMissing };
}

function sample(demo, shots, teamTick, blinds, slots) {
  const ticks = new Set(),
    ids = new Set();
  for (const s of shots) {
    ids.add(s.id);
    for (let t = s.t - mid - 1; t <= s.t + mid; t++) if (t >= 0) ticks.add(t);
  }
  if (teamTick != null) ticks.add(teamTick);
  for (const b of blinds) {
    ids.add(b.id);
    ticks.add(b.entry.t);
  }
  const fields = [
    'X',
    'Y',
    'game_time',
    'is_alive',
    'is_airborne',
    'move_type',
    'duck_amount',
    'is_scoped',
    'team_num',
  ];
  const a = parser.parseTicks(
    demo,
    fields,
    Array.from(ticks).sort((a, b) => a - b),
    [...ids],
    true,
  );
  const index = new Map([...ids].map((id) => [id, new Map()]));
  for (let i = 0; i < a.tick.length; i++) index.get(String(a.steamid[i]))?.set(a.tick[i], i);
  function speed(i, j) {
    if (i == null || j == null || a.is_alive[i] === false || a.is_alive[j] === false) return null;
    const x = a.X[i],
      y = a.Y[i],
      xx = a.X[j],
      yy = a.Y[j];
    if (![x, y, xx, yy, a.game_time[i], a.game_time[j]].every(Number.isFinite)) return null;
    const dt = a.game_time[j] - a.game_time[i];
    if (Math.abs(dt - 1 / hz) > 0.0005) return null;
    const v = Math.hypot(xx - x, yy - y) / dt;
    return v > 400 ? null : Math.round(v * 100) / 100;
  }
  const players = new Map();
  for (const s of shots) {
    const m = index.get(s.id);
    if (!players.has(s.id))
      players.set(s.id, {
        slot: slots.indexOf(s.id),
        name: s.name,
        team: a.team_num[m.get(teamTick)] ?? s.team,
        shots: [],
        blinds: [],
      });
    const player = players.get(s.id);
    const prev = player.shots.at(-1);
    // A new firing sequence starts after 0.5 s, on weapon change or at round start.
    const seq = !prev || s.r !== prev.r || s.w !== prev.w || s.t - prev.t >= hz / 2 ? 1 : prev.seq + 1;
    const before = m.get(s.t - 1),
      now = m.get(s.t);
    const v = [];
    for (let t = s.t - mid; t <= s.t + mid; t++) v.push(speed(m.get(t - 1), m.get(t)));
    const other = [before, now].some(
      (i) => i == null || String(a.move_type[i]) !== '2' || a.is_alive[i] === false,
    );
    player.shots.push({
      t: s.t,
      r: s.r,
      // player.team is the opening side for the roster, not the side after halftime.
      side: [2, 3].includes(s.team) ? s.team : (a.team_num[now] ?? null),
      w: s.w,
      dt: s.dt,
      seq,
      effect: s.effect,
      v,
      air: a.is_airborne[before] ?? null,
      after: a.is_airborne[now] ?? null,
      scope: a.is_scoped[before] ?? s.scope ?? null,
      duck: a.duck_amount[before] == null ? null : a.duck_amount[before] >= 0.5,
      ...(other ? { other: true } : {}),
    });
  }
  for (const b of blinds) {
    if (!players.has(b.id))
      players.set(b.id, {
        slot: slots.indexOf(b.id),
        name: b.name,
        team: a.team_num[index.get(b.id)?.get(teamTick)] ?? b.team,
        shots: [],
        blinds: [],
      });
    b.entry.actor = slots.indexOf(b.source);
    players.get(b.id).blinds.push(b.entry);
  }
  return [...players.values()].sort((a, b) => a.team - b.team || a.name.localeCompare(b.name, 'zh-CN'));
}
function validate(demo) {
  const stat = fs.statSync(demo);
  if (!stat.isFile() || path.extname(demo).toLowerCase() !== '.dem')
    throw Error('请选择已解压的 .dem 文件。');
  const fd = fs.openSync(demo, 'r'),
    head = Buffer.alloc(8);
  try {
    fs.readSync(fd, head, 0, 8, 0);
  } finally {
    fs.closeSync(fd);
  }
  if (head.toString('ascii') !== 'PBDEMS2\0') throw Error('文件头不符，请检查是否为完整的 CS2 .dem 录像。');
  return { len: stat.size, mtime: stat.mtimeMs };
}
function analyze(demo) {
  const version = validate(demo);
  const name = path.basename(demo);
  const header = parser.parseHeader(demo);
  const { shots, rounds, teamTick, blinds, slots, blindDataMissing } = readEvents(demo);
  const players = sample(demo, shots, teamTick, blinds, slots);
  const stamp = name.match(/(?:^|\D)(20\d\d)(0\d|1[0-2])([0-3]\d)([0-2]\d)([0-5]\d)\d{2}/);
  const date = stamp ? stamp[1] + '-' + stamp[2] + '-' + stamp[3] + ' ' + stamp[4] + ':' + stamp[5] : null;
  const map = String(header.map_name || '未知地图').slice(0, 64);
  if (!blinds.length && !players.some((p) => p.shots.some((s) => s.v[mid] != null)))
    throw Error('没有读到连续的 64 tick 位移数据，无法可靠估速。');
  return { map, date, name: name.slice(0, 160), rounds, players, version, blindDataMissing };
}
module.exports = { analyze, readEvents, validate, parser };
