'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { flashesFrom } = require('./flashes.cjs');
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
test('忽略热身和冻结时间，保留缺失的角度和时长为未知', () => {
  const a = events(
    record(100, { is_warmup_period: true }),
    record(120, { is_freeze_period: true }),
    record(200, { blind_duration: undefined }),
  );
  assert.equal(a.length, 1);
  assert.equal(a[0].angle, null);
  assert.equal(a[0].added, null);
});
