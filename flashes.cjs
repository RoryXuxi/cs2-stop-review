'use strict';
const hasId = (v) => v != null && /^[1-9]\d*$/.test(String(v));
const name = (v) => String(v || '未知玩家').slice(0, 96);
const positiveDuration = (seconds) => Number.isFinite(seconds) && seconds > 0;
const entityKnown = (n) => Number.isSafeInteger(n) && n > 0;
// Only compare team numbers at the blind event. Sides can change in the middle of a match.
function flashesFrom(events) {
  const blasts = new Map(),
    deaths = new Map(),
    dead = new Map(),
    seen = new Set(),
    last = new Map(),
    out = [],
    ends = [];
  const key = (e) => e.tick + '/' + e.entityid;
  for (const e of events) {
    if (e.is_warmup_period) continue;
    if (e.event_name === 'round_end') ends.push(e.tick);
    if (e.event_name === 'flashbang_detonate' && entityKnown(e.entityid)) blasts.set(key(e), e);
    if (e.event_name === 'player_death') {
      const id = String(e.user_steamid);
      if (!deaths.has(id)) deaths.set(id, []);
      deaths.get(id).push(e.tick);
    }
  }
  let r = 0,
    t0 = null,
    end = null;
  for (const e of events) {
    if (e.is_warmup_period) continue;
    if (e.event_name === 'round_start') {
      r = e.round || (e.total_rounds_played ?? r) + 1;
      t0 = null;
      end = null;
      dead.clear();
      last.clear();
      continue;
    }
    if (e.event_name === 'round_freeze_end') {
      t0 = e.tick;
      r ||= (e.total_rounds_played ?? 0) + 1;
      continue;
    }
    if (e.event_name === 'round_end') {
      end = e.tick;
      continue;
    }
    if (e.event_name === 'player_death') {
      dead.set(String(e.user_steamid), e.tick);
      continue;
    }
    if (e.event_name === 'player_spawn') {
      dead.delete(String(e.user_steamid));
      continue;
    }
    // A detonation alone, or a zero-duration event, is not a blind. An actual
    // blind can add zero *new* time when its whole interval overlaps another.
    if (
      e.event_name !== 'player_blind' ||
      !positiveDuration(e.blind_duration) ||
      !Number.isSafeInteger(e.tick) ||
      e.tick < 0 ||
      e.user_is_alive === false ||
      (e.user_is_alive == null && dead.get(String(e.user_steamid)) < e.tick) ||
      !hasId(e.user_steamid) ||
      !r ||
      e.is_freeze_period ||
      (end != null && e.tick > end)
    )
      continue;
    const id = String(e.user_steamid),
      b = blasts.get(key(e)),
      attacker = hasId(e.attacker_steamid) ? String(e.attacker_steamid) : null;
    const confirmed = b && hasId(b.user_steamid) ? String(b.user_steamid) : null;
    const conflict = !!(confirmed && attacker && attacker !== confirmed);
    const a = conflict ? null : attacker || confirmed;
    if (entityKnown(e.entityid)) {
      const tag = key(e) + '/' + id;
      if (seen.has(tag)) continue;
      seen.add(tag);
    }
    const team = e.user_team_num,
      other = conflict ? null : attacker ? (e.attacker_team_num ?? b?.user_team_num) : b?.user_team_num;
    let kind = 'na';
    if (a === id) kind = 'self';
    else if (a && [2, 3].includes(team) && [2, 3].includes(other)) kind = team === other ? 'mate' : 'enemy';
    const dur = e.blind_duration;
    const pos = b && [b.x, b.y, b.z].every(Number.isFinite) ? [b.x, b.y, b.z] : null;
    let angle = null;
    if (pos && [e.user_X, e.user_Y, e.user_yaw].every(Number.isFinite)) {
      const dx = pos[0] - e.user_X,
        dy = pos[1] - e.user_Y;
      if (Math.hypot(dx, dy) > 1)
        angle = Math.abs((((Math.atan2(dy, dx) * 180) / Math.PI - e.user_yaw + 540) % 360) - 180);
    }
    const until = e.tick + dur * 64;
    const endOfRound = ends.find((t) => t >= e.tick) ?? Infinity;
    const death = deaths.get(id)?.find((t) => t >= e.tick && t < until && t <= endOfRound);
    const stop = Math.min(until, death ?? Infinity, endOfRound);
    const old = last.get(id);
    const overlap = !!(old && old.r === r && old.until > e.tick + 0.064);
    if (overlap) old.entry.overlap = true;
    if (!overlap || old.until < stop) last.set(id, { until: stop, r, entry: null });
    const extra = Math.max(0, stop - (overlap ? old.until : e.tick)) / 64;
    const added = extra < 0.001 ? 0 : extra;
    const entry = {
      t: e.tick,
      r,
      dt: t0 == null ? null : e.tick - t0,
      dur,
      kind,
      from: a ? name((attacker && e.attacker_name) || b?.user_name) : '来源待确认',
      side: team,
      fromSide: other,
      entity: e.entityid,
      angle,
      pos,
      overlap,
      added,
      stop,
      death: death ?? null,
      check: conflict
        ? 'conflict'
        : attacker && confirmed
          ? 'both'
          : attacker
            ? 'event'
            : confirmed
              ? 'blast'
              : 'unknown',
    };
    if (!last.get(id).entry) last.get(id).entry = entry;
    out.push({ id, name: name(e.user_name), source: a, team, entry });
  }
  return out;
}

// Only ask the parser for projectile data when this recipient has a matched
// flash. Entity numbers can be reused, so also check owner, time and endpoint.
function flashArcsFor(blinds, id, before, readGrenades) {
  const selected = blinds.filter(
    ({ id: victim, entry: e, source }) =>
      victim === id &&
      positiveDuration(e.dur) &&
      e.check === 'both' &&
      hasId(source) &&
      entityKnown(e.entity) &&
      e.pos?.length === 3 &&
      e.pos.every(Number.isFinite),
  );
  const arcs = {};
  if (!selected.length) return arcs;
  const byProjectile = new Map();
  const key = (entity, owner) => entity + '/' + owner;
  for (const { entry, source } of selected) byProjectile.set(key(entry.entity, source), []);
  for (const g of readGrenades()) {
    if (g.grenade_type !== 'CFlashbangProjectile' || !Number.isSafeInteger(g.tick)) continue;
    const points = byProjectile.get(key(g.grenade_entity_id, g.steamid));
    if (points && [g.x, g.y, g.z].every(Number.isFinite)) points.push(g);
  }
  const distance = (p, x, y, z) => Math.hypot(p.x - x, p.y - y, p.z - z);
  const coord = (x) => Math.round(x * 10) / 10;
  for (const { entry: e, source } of selected) {
    const arc = byProjectile
      .get(key(e.entity, source))
      .filter((p) => p.tick >= e.t - before && p.tick < e.t)
      .sort((a, b) => a.tick - b.tick);
    const last = arc.at(-1);
    if (!last) continue;
    // Usually tick t-1 already contains the final flash location. Leave
    // headroom for coordinate quantization and up to two missed frames.
    const gap = e.t - last.tick;
    if (gap > 3 || distance(last, ...e.pos) > 2 + 24 * (gap - 1)) continue;
    let i = arc.length - 1;
    while (i > 0) {
      const p = arc[i],
        prev = arc[i - 1];
      if (p.tick - prev.tick !== 1 || distance(prev, p.x, p.y, p.z) > 32) break;
      i--;
    }
    if (arc.length - i < 2) continue;
    arcs[e.t + '/' + e.entity] = arc.slice(i).map((p) => [p.tick, coord(p.x), coord(p.y), coord(p.z)]);
  }
  return arcs;
}
module.exports = { flashesFrom, flashArcsFor };
