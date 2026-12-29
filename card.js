/* The PNG is a fresh drawing. No captures of the UI, files, radar or player IDs. */
(() => {
  'use strict';
  const ui = '"Microsoft YaHei UI","Microsoft YaHei",sans-serif';
  const numerals = 'Consolas,"Courier New",monospace';
  const white = '#f3f6fa',
    muted = '#afbed1',
    soft = '#91a4bb',
    lime = '#c2f675',
    gold = '#ffd37b';
  const error = '#ff9a79',
    border = '#334154',
    ink = '#0e131b';
  const has = (x) => Number.isFinite(x) && x >= 0;
  const int = (x) => (has(x) && Number.isSafeInteger(x) && x < 1e10 ? String(x) : '—');
  const fixed = (x) => (has(x) && x < 1000 ? x.toFixed(2) : '—');
  const side = (n) => (n === 2 ? 'T' : n === 3 ? 'CT' : '阵营未知');
  const safe = (s, fallback) => {
    s = String(s ?? '')
      .slice(0, 120)
      .replace(/[\u0000-\u001f\u007f\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
      .trim();
    return !s || /\d{15,}|STEAM_\d+:|\[U:\d+:|[a-z]:[\\/]|\\\\|file:|(?:^|\s)\/(?:[^/]+\/)+|\.dem\b/i.test(s)
      ? fallback
      : s;
  };
  function roundClock(ticks) {
    if (!has(ticks) || ticks > 384000) return '时间未知';
    const tenths = Math.floor((ticks * 10) / 64);
    const mm = String(Math.floor(tenths / 600)).padStart(2, '0');
    const ss = String(Math.floor(tenths / 10) % 60).padStart(2, '0');
    return '回合已过 ' + mm + ':' + ss + '.' + (tenths % 10);
  }
  function flashCard({ match = {}, player = {}, event: e = {}, mapName } = {}) {
    const canvas = document.createElement('canvas');
    canvas.width = 1400;
    canvas.height = 822;
    const c = canvas.getContext('2d', { alpha: false });
    const w = canvas.width,
      h = canvas.height,
      pi = Math.PI;
    const kind = e.check === 'conflict' ? 'na' : e.kind;
    const [relation, quip, accent] = {
      mate: ['队友闪', '自己人，手下留闪！', gold],
      enemy: ['对手闪', '对面的闪，收到了。', error],
      self: ['自闪', '这颗闪，顺路回来了。', lime],
      na: ['关系待确认', '这颗闪，先看回放。', muted],
    }[kind] || ['关系待确认', '这颗闪，先看回放。', muted];
    const verified = e.check === 'both';
    const conflict = e.check === 'conflict';
    const identified = !conflict && e.check !== 'unknown' && int(e.actor) !== '—';
    const times =
      identified && Array.isArray(player.blinds)
        ? player.blinds.filter((b) => b.actor === e.actor && b.check !== 'conflict' && b.check !== 'unknown')
            .length
        : 0;
    const author = conflict || e.check === 'unknown' ? '来源待确认' : safe(e.from, '未知投手');
    const target = safe(player.name, '未知玩家');
    const angle = has(e.angle) && e.angle <= 180 ? e.angle : null;
    const date = /^\d{4}-\d\d-\d\d(?: \d\d:\d\d)?$/.test(match.date) ? match.date : '未识别';
    const dead = has(e.death) && has(e.t) && e.death >= e.t && (!has(e.stop) || e.death <= e.stop);
    const segmenter =
      typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('zh', { granularity: 'grapheme' }) : null;
    function font(size, bold, family) {
      c.font = (bold ? '700 ' : '400 ') + size + 'px ' + (family || ui);
    }
    function label(s, x, y, size, color = white, opts = {}) {
      s = String(s);
      c.save();
      font(size, opts.bold, opts.family);
      while (size > (opts.min || size) && c.measureText(s).width > opts.max) {
        font(--size, opts.bold, opts.family);
      }
      if (opts.max && c.measureText(s).width > opts.max) {
        const chars = segmenter ? Array.from(segmenter.segment(s), (g) => g.segment) : Array.from(s);
        while (chars.length && c.measureText(chars.join('') + '…').width > opts.max) chars.pop();
        s = chars.join('') + '…';
      }
      c.fillStyle = color;
      c.textAlign = opts.align || 'left';
      c.textBaseline = 'middle';
      c.direction = 'ltr';
      c.fillText(s, x, y, opts.max || w);
      const width = c.measureText(s).width;
      c.restore();
      return width;
    }
    function box(x, y, b, d, r, fill, stroke) {
      c.beginPath();
      c.roundRect(x, y, b, d, r);
      if (fill) {
        c.fillStyle = fill;
        c.fill();
      }
      if (stroke) {
        c.strokeStyle = stroke;
        c.lineWidth = 1.4;
        c.stroke();
      }
    }
    function line(points, stroke, width = 2, dash = []) {
      c.save();
      c.strokeStyle = stroke;
      c.lineWidth = width;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.setLineDash(dash);
      c.beginPath();
      c.moveTo(...points[0]);
      for (const p of points.slice(1)) c.lineTo(...p);
      c.stroke();
      c.restore();
    }
    function circle(x, y, r, fill, stroke, width = 2, a = 0, b = 2 * pi) {
      c.beginPath();
      c.arc(x, y, r, a, b);
      if (fill) {
        c.fillStyle = fill;
        c.fill();
      }
      if (stroke) {
        c.strokeStyle = stroke;
        c.lineWidth = width;
        c.stroke();
      }
    }
    function burst(x, y, r, col) {
      c.beginPath();
      for (let i = 0; i < 16; i++) {
        const angle = (i * pi) / 8,
          radius = r * (i % 2 ? 0.25 : i % 4 ? 0.65 : 1);
        c.lineTo(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius);
      }
      c.closePath();
      c.fillStyle = col;
      c.fill();
    }
    function halo(x, y, r, color) {
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, color);
      g.addColorStop(1, '#00000000');
      c.fillStyle = g;
      c.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
    function stat(x, title, value, suffix, col, hint) {
      label(title, x, 394, 24, muted);
      const len = label(value, x, 459, 67, col, { bold: true, family: numerals, max: 194, min: 43 });
      if (value !== '—') label(suffix, x + len + 9, 468, 25, col, { bold: true });
      label(hint, x, 524, 21, soft, { max: 255, min: 18 });
    }

    c.fillStyle = ink;
    c.fillRect(0, 0, w, h);
    const bg = c.createLinearGradient(0, 0, 0, 352);
    bg.addColorStop(0, '#161f2c');
    bg.addColorStop(1, ink);
    c.fillStyle = bg;
    c.fillRect(0, 0, w, 352);
    halo(700, 225, 260, accent + '0e');
    for (let y = 104; y < 330; y += 20)
      for (let x = 485; x <= 915; x += 20) {
        c.fillStyle = '#a0b4ca16';
        c.fillRect(x, y, 2, 2);
      }
    // Masthead
    box(55, 30, 49, 49, 13, lime);
    burst(79.5, 54.5, 20, ink);
    label('CS2', 121, 56, 34, white, { family: numerals, bold: true });
    line(
      [
        [201, 43],
        [201, 67],
      ],
      '#506074',
      2,
    );
    label('闪光复盘', 223, 54, 29, white, { bold: true });
    let right = 1345;
    for (const title of [
      roundClock(e.dt),
      '第 ' + int(e.r) + ' 回合',
      safe(mapName || match.map, '未知地图'),
    ]) {
      if (right < 1345) {
        right -= 24;
        circle(right, 55, 3, '#64798d');
        right -= 24;
      }
      right -= label(title, right, 54, 24, muted, { align: 'right', max: 292, min: 21 });
    }
    line(
      [
        [55, 103],
        [1345, 103],
      ],
      border,
      1.3,
    );

    // The arrow identifies the recipient. It does not trace the grenade.
    const mid = { align: 'center', bold: true };
    for (const [x, role, team, nick, col] of [
      [307, '投掷者', conflict ? null : e.fromSide, author, accent],
      [1093, '被闪者', e.side, target, white],
    ]) {
      label(role + '   /   ' + side(team), x, 167, 24, muted, { align: 'center' });
      label(nick, x, 234, 56, col, { ...mid, max: 488, min: 38 });
    }
    const chipWidth = relation.length > 3 ? 178 : 126;
    box(700 - chipWidth / 2, 129, chipWidth, 44, 22, accent + '14', accent + '60');
    label(relation, 700, 150, 24, accent, mid);
    line(
      [
        [568, 230],
        [636, 230],
      ],
      accent + 'aa',
      2,
      [3, 9],
    );
    circle(567, 230, 5, accent);
    line(
      [
        [766, 230],
        [830, 230],
      ],
      accent + 'ca',
      2.5,
    );
    line(
      [
        [817, 219],
        [831, 230],
        [817, 241],
      ],
      accent,
      3,
    );
    halo(700, 230, 72, accent + '30');
    circle(700, 230, 39, null, accent + '55', 1.4);
    burst(700, 230, 31, accent);
    label(quip, 700, 308, 24, white, { align: 'center' });

    // The angle is unsigned, so an arc shows separation without implying left/right.
    box(54, 350, 1292, 212, 25, '#161f2b', '#303e4e');
    for (const x of [366, 678, 990])
      line(
        [
          [x, 388],
          [x, 526],
        ],
        border,
        1.4,
      );
    stat(
      92,
      '事件标称时长',
      fixed(e.dur),
      '秒',
      gold,
      e.overlap ? '与其他闪光重叠' : has(e.dur) ? '未发现闪光重叠' : '重叠情况未知',
    );
    stat(
      404,
      '新增覆盖 · 估算',
      fixed(e.added),
      '秒',
      lime,
      dead
        ? '爆开后 ' + fixed((e.death - e.t) / 64) + ' 秒阵亡'
        : has(e.dur)
          ? '标称时段内未阵亡'
          : '阵亡情况未知',
    );
    stat(
      716,
      kind === 'self' ? '本场自闪次数' : '本场闪中次数',
      times ? String(times) : '—',
      '次',
      white,
      kind === 'self' ? '自己投掷，自己被闪' : identified ? '同一投手和被闪者' : '投手身份待确认',
    );
    label('视线夹角', 1026, 394, 24, muted);
    const av = angle === null ? '—' : String(Math.round(angle)) + '°';
    label(av, 1026, 459, 55, white, { family: numerals, bold: true });
    label(
      angle === null
        ? '闪光方位未知'
        : Math.round(angle) === 90
          ? '爆点位于侧方'
          : angle > 90
            ? '爆点位于身后'
            : '爆点位于前方',
      1026,
      524,
      21,
      soft,
    );
    const cx = 1250,
      cy = 454;
    circle(cx, cy, 51, '#111923', '#405166', 2);
    for (let i = 0; i < 24; i++) {
      const a = (i * pi) / 12,
        sx = Math.cos(a),
        sy = Math.sin(a),
        r = i % 6 === 0 ? 40 : 45;
      line(
        [
          [cx + sx * r, cy + sy * r],
          [cx + sx * 49, cy + sy * 49],
        ],
        '#4d5f74',
        2,
      );
    }
    if (angle !== null) {
      const a = (angle * pi) / 180 - pi / 2;
      circle(cx, cy, 51, null, lime, 4, -pi / 2, a);
      const x = cx + 51 * Math.cos(a),
        y = cy + 51 * Math.sin(a);
      circle(x, y, 12, '#161f2b');
      burst(x, y, 12, gold);
    }
    line(
      [
        [cx - 10, cy - 6],
        [cx, cy - 19],
        [cx + 10, cy - 6],
      ],
      white,
      3,
    );
    line(
      [
        [cx, cy - 18],
        [cx, cy + 16],
      ],
      white,
      3,
    );

    // Cross-check status is deliberately conservative when either source is absent.
    const status = verified ? '两条事件吻合' : conflict ? '记录存在冲突' : '缺少交叉验证';
    const detail = verified
      ? '致盲与爆炸记录的投手、Tick 和实体编号一致'
      : conflict
        ? '致盲与爆炸记录的投手不同，来源待确认'
        : e.check === 'event'
          ? '仅由致盲记录识别投手，缺少爆炸记录佐证'
          : e.check === 'blast'
            ? '仅由对应的爆炸记录识别投手'
            : '现有记录不足以确认投手';
    const statusColor = verified ? lime : conflict ? error : muted;
    circle(73, 616, 16, statusColor + '15', statusColor, 2);
    if (verified)
      line(
        [
          [65, 616],
          [71, 622],
          [82, 610],
        ],
        statusColor,
        3,
      );
    else label('!', 73, 617, 24, statusColor, mid);
    const sl = label(status, 104, 615, 24, statusColor, { bold: true });
    label(detail, 128 + sl, 615, 22, muted, { max: 580, min: 19 });
    label('Tick  ' + int(e.t) + '     /     实体  ' + int(e.entity), 1344, 615, 23, white, {
      align: 'right',
      max: 440,
      min: 18,
    });
    line(
      [
        [55, 668],
        [1345, 668],
      ],
      border,
      1.3,
    );
    label('数据说明', 55, 714, 22, muted, { bold: true });
    label(
      '标称时长来自 Demo。新增覆盖按事件顺序扣除重叠，遇阵亡或回合结束即截断。视线夹角仅表示水平偏差，不分左右。',
      174,
      714,
      21,
      soft,
      { max: 1172, min: 19 },
    );
    label('已核对受闪者本人的致盲状态。录像无法还原屏幕全白时长，也无法判断投手意图。', 55, 767, 21, soft);
    label('录像文件名日期   ' + date, 1344, 767, 21, soft, { align: 'right' });
    return canvas;
  }
  window.flashCard = flashCard;
})();
