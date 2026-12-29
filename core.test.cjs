'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { grade, limitFor, mid } = require('./core.js');
const { encodeGeometry } = require('./engine.cjs');

// 默认构造一次在地面匀速移动时的开枪事件，速度单位为 u/s。
function shot(speed, overrides = {}) {
  return {
    w: 'ak47',
    scope: false,
    air: false,
    after: false,
    v: Array(2 * mid + 1).fill(speed),
    ...overrides,
  };
}

test('常用武器的参考线按各自持枪移速计算', () => {
  for (const [w, expected] of [
    ['ak47', 73.1],
    ['m4a1', 76.5],
    ['m4a1_silencer', 76.5],
    ['glock', 81.6],
    ['deagle', 78.2],
    ['mp9', 81.6],
    ['negev', 51],
  ]) {
    assert.equal(limitFor({ w }), expected, w);
  }
});

test('开镜改变部分武器的参考线，同一速度可产生不同判定', () => {
  for (const [w, normal, scoped] of [
    ['awp', 68, 34],
    ['aug', 74.8, 51],
    ['sg556', 71.4, 51],
    ['scar20', 73.1, 40.8],
    ['g3sg1', 73.1, 40.8],
    ['ssg08', 78.2, 78.2],
  ]) {
    assert.equal(limitFor({ w, scope: false }), normal, w);
    assert.equal(limitFor({ w, scope: true }), scoped, w);
  }
  assert.equal(grade(shot(50, { w: 'awp', scope: false })), 'slow');
  assert.equal(grade(shot(50, { w: 'awp', scope: true })), 'run');
});

test('只在需要区分开镜移速时要求开镜状态', () => {
  for (const scope of [null, undefined]) {
    const s = shot(50, { w: 'awp', scope });
    assert.equal(limitFor(s), null);
    assert.equal(grade(s), 'na');
    assert.equal(grade(shot(50, { w: 'ssg08', scope })), 'slow');
  }
});

test('普通模式区分近静止、低速、临界和疑似跑打', () => {
  // M4A4 的参考线为 76.5，前后各 3 u/s 计入临界。
  for (const [speed, expected] of [
    [0, 'still'],
    [5, 'still'],
    [5.01, 'slow'],
    [73.49, 'slow'],
    [73.5, 'edge'],
    [76.5, 'edge'],
    [79.5, 'edge'],
    [79.51, 'run'],
  ]) {
    assert.equal(grade(shot(speed, { w: 'm4a1' })), expected, String(speed));
  }
});

test('严格模式使用 5 u/s 参考线和 0.5 u/s 临界区间，不依赖开镜状态', () => {
  const awp = { w: 'awp', scope: null };
  assert.equal(limitFor(awp, true), 5);
  assert.equal(limitFor({ w: 'ak47' }, true), 5);
  for (const [speed, expected] of [
    [4.49, 'still'],
    [4.5, 'edge'],
    [5, 'edge'],
    [5.5, 'edge'],
    [5.51, 'run'],
  ]) {
    assert.equal(grade(shot(speed, awp), true), expected, String(speed));
  }
});

test('开枪相邻帧跨过参考线时，急停和起步均为临界', () => {
  const stopping = shot(20);
  stopping.v[mid - 1] = 100;
  assert.equal(grade(stopping), 'edge');

  const starting = shot(95);
  starting.v[mid - 1] = 73.1;
  assert.equal(grade(starting), 'edge');

  const strict = shot(0);
  strict.v[mid + 1] = 8;
  assert.equal(grade(strict, true), 'edge');
});

test('三帧内缺样、非数值或窗口截断均待确认', () => {
  for (const i of [mid - 1, mid, mid + 1]) {
    for (const value of [null, undefined, NaN, Infinity, '0']) {
      const s = shot(0);
      s.v[i] = value;
      assert.equal(grade(s), 'na');
      assert.equal(grade(s, true), 'na');
    }
  }
  assert.equal(grade(shot(0, { v: Array(mid + 1).fill(0) })), 'na');
});

test('判定只使用开枪及相邻帧，窗口外的缺样和高速不影响结果', () => {
  const s = shot(0);
  s.v[mid - 2] = null;
  s.v[mid + 2] = 220;
  assert.equal(grade(s), 'still');
});

test('空中单独统计，起跳和落地交界均为临界', () => {
  assert.equal(grade(shot(150, { air: true, after: true })), 'air');
  assert.equal(grade(shot(0, { air: true, after: true }), true), 'air');
  assert.equal(grade(shot(150, { air: false, after: true })), 'edge');
  assert.equal(grade(shot(0, { air: true, after: false })), 'edge');
});

test('缺失着地状态和特殊移动均待确认', () => {
  assert.equal(grade(shot(0, { air: null })), 'na');
  assert.equal(grade(shot(120, { after: undefined })), 'na');
  assert.equal(grade(shot(0, { other: true })), 'na');
  assert.equal(grade(shot(120, { other: true, air: true, after: true })), 'na');
});

test('小地图保留浮点坐标和视图范围，拒绝非有限、越界和残缺三角形', () => {
  const xyz = new Float32Array([888, 0, 0, 0, 5, 0, 0, 0, 9.5, 0, 999]).subarray(1, 10);
  const result = encodeGeometry(xyz);
  assert.equal(result.geometryOrigin, undefined);
  const raw = Buffer.from(result.geometry, 'base64');
  assert.deepEqual(raw, Buffer.from(xyz.buffer, xyz.byteOffset, xyz.byteLength));
  for (const bad of [null, new Uint8Array(9), new Float32Array(), new Float32Array(8)]) {
    assert.ok(encodeGeometry(bad).terrainError);
  }
  for (const value of [NaN, -Infinity, Infinity, 1000001]) {
    xyz[8] = value;
    assert.ok(encodeGeometry(xyz).terrainError);
  }
});

test('大地图逐轴压缩为有符号偏移，误差不超过半个步长，拒绝超过 96 MiB 的数据', () => {
  const cap = 48 * 1024 * 1024;
  // Use one buffer for the oversized input and the valid, just-over-48-MiB slice.
  const full = new Float32Array((Math.floor((2 * cap) / 36) + 1) * 9);
  assert.ok(encodeGeometry(full).terrainError);
  const xyz = full.subarray(0, (Math.floor(cap / 36) + 1) * 9);
  xyz.set([-12345, -472, 0, 8789, 551, 0, -742.32, 24.3, 0]);
  const { geometry, geometryOrigin, geometryUnit } = encodeGeometry(xyz);
  assert.deepEqual(geometryOrigin, [-1778, 39.5, 0]);
  assert.deepEqual(geometryUnit, [21134 / 65534, 1 / 16, 1 / 16]);
  const raw = Buffer.from(geometry, 'base64');
  assert.equal(raw.byteLength, xyz.byteLength / 2);
  assert.ok(raw.byteLength <= cap);
  for (const i of [0, 1, 2, 3, 4, 5, 6, 7, 8, xyz.length - 3, xyz.length - 2, xyz.length - 1]) {
    const axis = i % 3;
    const value = geometryOrigin[axis] + raw.readInt16LE(i * 2) * geometryUnit[axis];
    assert.ok(Math.abs(value - xyz[i]) <= geometryUnit[axis] / 2 + 1e-8);
  }
});
