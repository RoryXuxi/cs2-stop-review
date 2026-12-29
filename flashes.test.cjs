'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { flashesFrom, firstPersonFlashes, flashArcsFor } = require('./flashes.cjs');
function record(t = 100, values = {}) {
  return {
    event_name: 'player_blind',
    tick: t,
    attacker_steamid: '22',
    attacker_name: 'Example',
    user_steamid: '23',
    user_name: 'Viewer',
    user_team_num: 2,
    attacker_team_num: 2,
    entityid: t + 5,
    blind_duration: 2,
    user_X: 25,
    user_Y: 0,
    user_yaw: 0,
    ...values,
  };
}
function blast(t = 100, source = '22') {
  return {
    event_name: 'flashbang_detonate',
    tick: t,
    user_steamid: source,
    user_team_num: 2,
    user_name: 'Example',
    entityid: t + 5,
    x: 0,
    y: 0,
    z: 40,
  };
}
function events(...list) {
  const begin = [
    { event_name: 'round_start', tick: 0, round: 1 },
    { event_name: 'round_freeze_end', tick: 50 },
  ];
  return flashesFrom([...begin, ...list]).map((e) => e.entry);
}
test('死亡后不计，投手死亡仍可影响其他玩家', () => {
  const a = events(record(70, { user_is_alive: false }), record(80, { attacker_is_alive: false }));
  assert.equal(a.length, 1);
  assert.equal(a[0].t, 80);
});
test('同一人、同一颗、同一时刻只计一次，飞行物可用同一实体号', () => {
  const a = events(blast(), record(), record(), record(500, { entityid: 105 }));
  assert.equal(a.length, 2);
  assert.equal(a[0].check, 'both');
  assert.equal(a[0].angle, 180);
  assert.equal(a[1].check, 'event');
  assert.equal(a[1].angle, null);
});
test('先核对身份再核对当时阵营，换边后投手也可判为队友', () => {
  const a = events(
    record(),
    record(300, { attacker_steamid: '23' }),
    record(500, { attacker_team_num: 3 }),
    record(700, { user_team_num: 3, attacker_team_num: 3 }),
    record(900, { attacker_team_num: null }),
  );
  assert.deepEqual(
    a.map((e) => e.kind),
    ['mate', 'self', 'enemy', 'mate', 'na'],
  );
});
test('致盲和爆炸记录冲突时不归因，丢失投手可由爆炸事件补足', () => {
  const a = events(record(), blast(100, '12'), record(400, { attacker_steamid: '0' }), blast(400));
  assert.deepEqual(
    a.map((e) => e.check),
    ['conflict', 'blast'],
  );
  assert.equal(a[0].kind, 'na');
  assert.equal(a[1].kind, 'mate');
});
test('多颗连闪按所有来源的覆盖并集计算，不能重复把剩余时间归给队友', () => {
  const a = events(
    record(100, { attacker_team_num: 3, blind_duration: 4 }),
    record(164, { blind_duration: 3 }),
    record(228, { blind_duration: 3 }),
  );
  assert.deepEqual(
    a.map((e) => e.added),
    [4, 0, 1],
  );
  assert.ok(a.every((e) => e.overlap));
});
test('受闪期间阵亡和回合结束都截断新增时间', () => {
  const a = events(
    record(100),
    { event_name: 'player_death', tick: 148, user_steamid: '23' },
    { event_name: 'round_end', tick: 200 },
    { event_name: 'round_start', tick: 280, round: 2 },
    { event_name: 'round_freeze_end', tick: 350 },
    record(400),
    { event_name: 'round_end', tick: 432 },
    record(490),
  );
  assert.equal(a.length, 2);
  assert.deepEqual(
    a.map((e) => e.added),
    [0.75, 0.5],
  );
  assert.equal(a[0].death, 148);
});
test('忽略热身和冻结时间，缺少角度时只要确有致盲就保留', () => {
  const a = events(
    record(100, { is_warmup_period: true }),
    record(120, { is_freeze_period: true }),
    record(200),
  );
  assert.equal(a.length, 1);
  assert.equal(a[0].angle, null);
  assert.equal(a[0].added, 2);
});

test('爆炸或投掷不等于本人被闪，拒绝零、负值、缺失或非有限时长', () => {
  const invalid = [0, -0, -1, null, undefined, NaN, Infinity, -Infinity, '1', true];
  const list = invalid.flatMap((blind_duration, i) => [blast(100 + i), record(100 + i, { blind_duration })]);
  assert.deepEqual(events(blast(70), record(80, { event_name: 'weapon_fire' }), ...list), []);
  const [e] = events(blast(), record(100, { blind_duration: 0 }), record(100, { blind_duration: 0.02 }));
  assert.equal(e.dur, 0.02);
  assert.equal(e.angle, 180);
  assert.equal(e.check, 'both');
});

test('原始事件按受闪者区分，完全重叠的候选记录标记为零新增', () => {
  const out = flashesFrom([
    { event_name: 'round_start', tick: 1, round: 1 },
    blast(),
    record(100, { user_steamid: '33', blind_duration: 0 }),
    record(100, { user_steamid: '23', blind_duration: 4 }),
    record(100, { user_steamid: '34', blind_duration: 1 }),
    blast(164),
    record(164, { user_steamid: '23', blind_duration: 3 }),
  ]);
  assert.deepEqual(
    out.map((b) => b.id),
    ['23', '34', '23'],
  );
  assert.deepEqual(
    out.map((b) => b.entry.added),
    [4, 1, 0],
  );
  assert.deepEqual(
    out.map((b) => b.entry.overlap),
    [true, false, true],
  );
});

const startRound = { event_name: 'round_start', tick: 1, round: 1 };
function verified(list, overrides = {}) {
  const hits = list.filter((x) => x.event_name === 'player_blind');
  return firstPersonFlashes([startRound, ...list], () => ({
    tick: hits.map((x) => x.tick),
    steamid: hits.map((x) => x.user_steamid),
    flash_duration: hits.map((x) => x.blind_duration),
    flash_max_alpha: hits.map(() => 255),
    is_alive: hits.map(() => true),
    ...overrides,
  }));
}
test('只认同帧本人状态，死亡、零强度、旧持续时间和缺样均不计', () => {
  for (const sample of [
    { tick: [99] },
    { steamid: ['22'] },
    { is_alive: [false] },
    { flash_duration: [0] },
    { flash_duration: [1.2] },
    { flash_max_alpha: [0] },
    { flash_max_alpha: [null] },
    { flash_max_alpha: [Infinity] },
  ]) {
    assert.deepEqual(verified([record()], sample).blinds, []);
  }
  assert.deepEqual(
    firstPersonFlashes([startRound, record()], () => {
      throw Error();
    }),
    { blinds: [], missing: true },
  );
  assert.equal(verified([record()], { flash_duration: [] }).missing, true);
  assert.equal(verified([blast(), record()]).blinds[0].entry.angle, 180);
});
test('不计完全被盖住的连闪，延长致盲的连闪只计新增区间', () => {
  const state = verified([
    record(100, { blind_duration: 4 }),
    record(164, { blind_duration: 3 }),
    record(228, { blind_duration: 3 }),
  ]);
  assert.deepEqual(
    state.blinds.map((b) => [b.entry.t, b.entry.added]),
    [
      [100, 4],
      [228, 1],
    ],
  );
  const hidden = verified([record(100), record(164, { blind_duration: 1 })]);
  assert.equal(hidden.blinds.length, 1);
  assert.equal(hidden.blinds[0].entry.overlap, false);
});
test('未确认的前一颗不得压掉后来的真实受闪，阵亡前至少需一个新增 Tick', () => {
  const state = verified([record(100), record(164, { blind_duration: 1 })], { flash_max_alpha: [0, 255] });
  assert.deepEqual(
    state.blinds.map((b) => [b.entry.t, b.entry.added]),
    [[164, 1]],
  );
  assert.equal(verified([record(100, { blind_duration: 0.01 })]).blinds.length, 0);
  assert.equal(verified([record(100, { blind_duration: 1 / 64 })]).blinds.length, 1);
  assert.equal(
    verified([record(100), record(164), { event_name: 'player_death', tick: 180, user_steamid: '23' }]).blinds
      .length,
    1,
  );
});

test('缺失存活标识时用阵亡记录补判，新回合换边和重生后清除死亡状态', () => {
  const a = events(
    { event_name: 'player_death', user_steamid: '23', tick: 99 },
    record(100),
    { event_name: 'player_spawn', user_steamid: '23', tick: 130 },
    record(135),
    { event_name: 'player_death', user_steamid: '23', tick: 150 },
    record(160),
    { event_name: 'round_end', tick: 220 },
    { event_name: 'round_start', tick: 300, round: 2 },
    { event_name: 'round_freeze_end', tick: 380 },
    record(400, { user_team_num: 3, attacker_team_num: 3 }),
  );
  assert.deepEqual(
    a.map((e) => [e.t, e.side, e.fromSide, e.kind]),
    [
      [135, 2, 2, 'mate'],
      [400, 3, 3, 'mate'],
    ],
  );
  assert.equal(a[1].dt, 20);
  assert.equal(a[1].r, 2);
});

test('结算后的死亡不属于被闪期间，结算后的致盲也不计', () => {
  const a = events(
    record(),
    { event_name: 'round_end', tick: 116 },
    { event_name: 'player_death', user_steamid: '23', tick: 120 },
    record(140, { user_is_alive: true }),
  );
  assert.equal(a.length, 1);
  assert.equal(a[0].death, null);
  assert.equal(a[0].added, 0.25);
});

function point(tick, x, extra = {}) {
  return {
    tick,
    x,
    y: 0,
    z: 40,
    grenade_type: 'CFlashbangProjectile',
    grenade_entity_id: 105,
    steamid: '22',
    ...extra,
  };
}

test('没有本人有效受闪记录、缺少双重确认或时长无效时不解析任何抛物线', () => {
  const skip = () => assert.fail('不应解析飞行物');
  const [entry] = events(blast(), record());
  const b = { id: '23', entry, source: '22' };
  assert.deepEqual(flashArcsFor([b], '24', 192, skip), {});
  for (const patch of [{ dur: 0 }, { dur: null }, { check: 'event' }, { check: 'conflict' }, { pos: null }]) {
    assert.deepEqual(flashArcsFor([{ ...b, entry: { ...entry, ...patch } }], '23', 192, skip), {});
  }
});

test('同实体重复利用时只取本人被闪对应的连续轨迹，核对投手、时刻和爆点', () => {
  const [entry] = events(blast(), record());
  const matches = (points) => flashArcsFor([{ id: '23', source: '22', entry }], '23', 192, () => points);
  const good = [point(99, 0), point(98, 8)];
  assert.deepEqual(matches([point(80, 12), point(97, 128), ...good, point(100, 12)]), {
    '100/105': [
      [98, 8, 0, 40],
      [99, 0, 0, 40],
    ],
  });
  for (const bad of [
    good.map((p) => ({ ...p, steamid: '33' })),
    good.map((p) => ({ ...p, grenade_entity_id: 120 })),
    good.map((p) => ({ ...p, grenade_type: 'CSmokeGrenadeProjectile' })),
    [point(98, 30), point(99, 24)],
    [point(92, 1), point(93, 0)],
    [point(99, 0)],
  ])
    assert.deepEqual(matches(bad), {});
});
