'use strict';
const hasId = (v) => v != null && /^[1-9]\d*$/.test(String(v));
const name = (v) => String(v || '未知玩家').slice(0, 96);
// Only compare team numbers at the blind event. Sides can change in the middle of a match.
function flashesFrom(events) {
  const blasts = new Map(),
    deaths = new Map(),
    seen = new Set(),
    last = new Map(),
    out = [],
    ends = [];
  const key = (e) => e.tick + '/' + e.entityid;
  for (const e of events) {
    if (e.is_warmup_period) continue;
    if (e.event_name === 'round_end') ends.push(e.tick);
    if (e.event_name === 'flashbang_detonate' && Number.isInteger(e.entityid)) blasts.set(key(e), e);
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
    if (
      e.event_name !== 'player_blind' ||
      e.user_is_alive === false ||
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
    const tag = key(e) + '/' + id + '/' + (a || '');
    if (Number.isInteger(e.entityid) && seen.has(tag)) continue;
    seen.add(tag);
    const team = e.user_team_num,
      other = attacker ? (e.attacker_team_num ?? b?.user_team_num) : b?.user_team_num;
    let kind = 'na';
    if (a === id) kind = 'self';
    else if (a && [2, 3].includes(team) && [2, 3].includes(other)) kind = team === other ? 'mate' : 'enemy';
    const dur = Number.isFinite(e.blind_duration) && e.blind_duration >= 0 ? e.blind_duration : null;
    const pos = b && [b.x, b.y, b.z].every(Number.isFinite) ? [b.x, b.y, b.z] : null;
    let angle = null;
    if (pos && [e.user_X, e.user_Y, e.user_yaw].every(Number.isFinite)) {
      const dx = pos[0] - e.user_X,
        dy = pos[1] - e.user_Y;
      if (Math.hypot(dx, dy) > 1)
        angle = Math.abs((((Math.atan2(dy, dx) * 180) / Math.PI - e.user_yaw + 540) % 360) - 180);
    }
    const until = e.tick + (dur || 0) * 64;
    const endOfRound = ends.find((t) => t >= e.tick) ?? Infinity;
    const death = deaths.get(id)?.find((t) => t >= e.tick && t < until && t <= endOfRound);
    const stop = Math.min(until, death ?? Infinity, endOfRound);
    const old = last.get(id);
    const overlap = !!(old && old.r === r && old.until > e.tick + 0.064);
    if (overlap) old.entry.overlap = true;
    if (!overlap || old.until < stop) last.set(id, { until: stop, r, entry: null });
    const extra = Math.max(0, stop - (overlap ? old.until : e.tick)) / 64;
    const added = dur == null ? null : extra < 0.001 ? 0 : extra;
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
module.exports = { flashesFrom };
