'use strict';
const $ = (id) => document.getElementById(id);
const matches = JSON.parse($('data').textContent);
const el = (tag, cls, caption) => {
  let n = document.createElement(tag);
  if (cls) n.className = cls;
  if (caption != null) n.textContent = caption;
  return n;
};
const icon = (id) => '<svg aria-hidden="true"><use href="#' + id + '"/></svg>';
const mapName = (m) =>
  ({
    de_dust2: '炙热沙城 II',
    de_nuke: '核子危机',
    de_mirage: '荒漠迷城',
    de_inferno: '炼狱小镇',
    de_ancient: '远古遗迹',
    de_overpass: '死亡游乐园',
    de_anubis: '阿努比斯',
    de_train: '列车停放站',
    de_vertigo: '殒命大厦',
  })[m.map] || m.map;
const color = {
  all: '#eff7ff',
  run: '#ff997f',
  edge: '#f8ce76',
  ok: '#b5ec82',
  still: '#b5ec82',
  slow: '#67d8cb',
  air: '#b2abff',
  na: '#a6b4bf',
};
let floating = null;
let match,
  player,
  seq = 'first',
  statusKey = 'all',
  visible = [],
  activeIndex = -1,
  strict = false;
const fmt = (v) => (v == null ? '—' : v.toFixed(1));
const stamp = (dt) =>
  dt == null
    ? '—'
    : Math.floor(dt / 3840) +
      ':' +
      String(Math.floor(dt / 64) % 60).padStart(2, '0') +
      '.' +
      Math.floor(((dt % 64) * 10) / 64);
const label = (k) => (strict && k === 'run' ? '仍在移动' : labels[k]);
const line = (s) => {
  let l = limitFor(s, strict);
  return l == null ? '—' : String(+l.toFixed(2));
};
const tag = (k) => '<span class="tag" style="--tone:' + color[k] + '">' + label(k) + '</span>';
const seqText = (s) => (s.seq === 1 ? '首发' : '第 ' + s.seq + ' 枪');
const pose = (s) => (s.air ? '空中' : s.duck == null ? '姿态未知' : s.duck ? '蹲姿' : '站姿');
const phase = (s) => [pose(s), s.scope ? '开镜' : ''].filter(Boolean).join(' · ');
const add = (select, text, value) => select.add(new Option(text, String(value)));
const matchLabel = (m) => (m.date || m.name || '本地录像') + '  ·  ' + mapName(m);
function home() {
  match = matches[+$('match').value];
  player = null;
  refreshPin();
  $('home').hidden = false;
  $('review').hidden = true;
  $('title').textContent = '哪位是你？';
  $('eyebrow').textContent = '选择玩家';
  $('map').textContent = mapName(match);
  $('gameinfo').textContent = match.rounds + ' 回合  ·  ' + match.players.length + ' 名玩家';
  $('teams').replaceChildren();
  const groups = new Set(match.players.map((p) => Number(p.team)));
  for (const id of groups) {
    const team = el('div', 'team');
    team.style.setProperty('--team', id === 2 ? '#f4bf72' : '#87bbf7');
    const head = el('div', 'teamHead');
    head.append(
      el('strong', '', id === 2 ? 'T' : id === 3 ? 'CT' : '—'),
      el('span', '', id === 2 ? '开局进攻方' : id === 3 ? '开局防守方' : '阵营未知'),
    );
    team.append(head);
    match.players
      .filter((p) => Object.is(+p.team, id))
      .forEach((p, i) => {
        const b = el('button', 'player');
        b.title = p.name;
        b.append(el('span', 'num', String(i + 1).padStart(2, '0')), el('b', '', p.name));
        b.insertAdjacentHTML('beforeend', icon('go'));
        b.onclick = () => choose(p);
        team.append(b);
      });
    $('teams').append(team);
  }
}
function choose(p) {
  player = p;
  seq = 'first';
  statusKey = 'all';
  $('title').textContent = p.name;
  $('eyebrow').textContent = '个人开枪记录';
  $('home').hidden = true;
  $('review').hidden = false;
  const weap = $('weapon'),
    rd = $('round');
  weap.replaceChildren();
  rd.replaceChildren();
  $('rule').value = 'weapon';
  add(weap, '全部枪械', 'all');
  add(rd, '全部回合', 'all');
  const keys = new Set(p.shots.map((s) => s.w));
  for (const name of new Set(Object.values(guns).map((g) => g[1]))) {
    const group = [...keys].filter((w) => guns[w][1] === name);
    if (!group.length) continue;
    add(weap, name, name);
    for (const w of group) add(weap, '　' + guns[w][0], w);
  }
  if ([...keys].some((w) => guns[w][1] === '步枪')) weap.value = '步枪';
  for (const r of new Set(p.shots.map((s) => s.r))) add(rd, '第 ' + r + ' 回合', r);
  render();
  window.scrollTo(0, 0);
}
function render() {
  strict = $('rule').value === 'strict';
  for (const b of $('sequences').children) {
    b.classList.toggle('on', b.dataset.seq === seq);
    b.setAttribute('aria-pressed', String(b.dataset.seq === seq));
  }
  const weapon = $('weapon').value,
    round = $('round').value;
  const filtered = player.shots.filter(
    (s) =>
      (seq === 'all' || (seq === 'first') === (s.seq === 1)) &&
      (round === 'all' || s.r === +round) &&
      (weapon === 'all' || weapon === s.w || guns[s.w][1] === weapon),
  );
  const bucket = (s) => {
    const k = grade(s, strict);
    return k === 'still' || k === 'slow' ? 'ok' : k;
  };
  const nums = { all: filtered.length, run: 0, edge: 0, ok: 0, air: 0, na: 0 };
  for (const s of filtered) nums[bucket(s)]++;
  const captions = {
    all: '当前枪次',
    run: label('run'),
    edge: '临界',
    ok: strict ? '近静止' : '低速或近静止',
    air: '空中',
    na: '待确认',
  };
  const notes = {
    all: '全部判断',
    run: '高于参考线',
    edge: '建议回看',
    ok: '参考线以内',
    air: '离地开枪',
    na: '未作判断',
  };
  $('summary').replaceChildren();
  for (const key in nums) {
    const count = nums[key],
      selected = statusKey === key;
    const b = el('button', 'metric' + (selected ? ' active' : '') + (!count ? ' emptyStat' : ''));
    b.setAttribute('aria-pressed', String(selected));
    b.title = '点击筛选' + captions[key];
    b.style.setProperty('--tone', color[key]);
    b.append(el('span', '', captions[key]), el('strong', '', count));
    let percent =
      key !== 'all' && filtered.length ? Math.round((100 * count) / filtered.length) + '% · ' : '';
    b.append(el('small', '', percent + notes[key]));
    b.onclick = () => {
      statusKey = selected ? 'all' : key;
      render();
    };
    $('summary').append(b);
  }
  refreshPin();
  visible = filtered.filter((s) => statusKey === 'all' || bucket(s) === statusKey);
  $('count').textContent = visible.length + ' 枪';
  $('csv').disabled = !visible.length;
  $('rows').replaceChildren();
  $('noshots').hidden = visible.length > 0;
  $('detail').replaceChildren();
  activeIndex = -1;
  const frag = document.createDocumentFragment();
  visible.forEach((s, i) => {
    const k = grade(s, strict);
    const tr = el('tr');
    tr.tabIndex = 0;
    tr.innerHTML =
      '<td><b class="num">R' +
      String(s.r).padStart(2, '0') +
      '</b><span class="num time">' +
      stamp(s.dt) +
      '</span></td><td>' +
      guns[s.w][0] +
      '</td><td>' +
      seqText(s) +
      '</td><td class="num">' +
      fmt(s.v[mid]) +
      '</td><td>' +
      tag(k) +
      '</td>';
    tr.onclick = () => selectShot(i, false);
    tr.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        selectShot(i, false);
      }
    };
    frag.append(tr);
  });
  $('rows').append(frag);
  document.querySelector('.tablebox').scrollTop = 0;
  if (visible.length)
    selectShot(
      Math.max(
        0,
        visible.findIndex((s) => grade(s, strict) === 'run'),
      ),
      true,
    );
  else $('detail').innerHTML = '<h2>暂无速度曲线</h2><p class="muted">可换一个回合、枪械或筛选条件。</p>';
}
function chart(s, kind) {
  const limit = limitFor(s, strict),
    vals = s.v.filter(Number.isFinite);
  const top = Math.max(strict ? 20 : 100, Math.ceil(Math.max(0, ...vals) / 50) * 50);
  const x = (i) => 42 + i * 23.5,
    y = (v) => 175 - (142 * v) / top;
  let html =
    '<svg class="chart" viewBox="0 0 440 213" role="img" aria-label="开火前后各 125 毫秒的水平速度，虚线为参考线">';
  for (const v of [top, top / 2, 0]) {
    html +=
      '<path stroke="#344050" stroke-width="1" d="M42 ' +
      y(v) +
      'H418"/><text x="34" y="' +
      (y(v) + 4) +
      '" text-anchor="end">' +
      v +
      '</text>';
  }
  if (limit != null)
    html += '<path stroke="#f8ce76" stroke-width="1.3" stroke-dasharray="5 5" d="M42 ' + y(limit) + 'H418"/>';
  html +=
    '<path stroke="#abbed1" stroke-dasharray="3 4" d="M230 23V175"/><text class="cn" x="230" y="15" text-anchor="middle">开枪</text>';
  for (const [i, txt] of [
    [0, '−125 ms'],
    [8, '0'],
    [16, '+125 ms'],
  ]) {
    html +=
      '<text x="' +
      x(i) +
      '" y="199" text-anchor="' +
      (i === 0 ? 'start' : i === 16 ? 'end' : 'middle') +
      '">' +
      txt +
      '</text>';
  }
  let path = '';
  s.v.forEach((v, i) => {
    if (v != null) path += (i && s.v[i - 1] != null ? 'L' : 'M') + x(i) + ' ' + y(v) + ' ';
  });
  html += '<path fill="none" d="' + path + '" stroke="#c4d6e9" stroke-width="2.5"/>';
  s.v.forEach((v, i) => {
    if (v == null) return;
    const c = i === mid ? color[kind] : '#cedae6';
    html +=
      '<circle cx="' +
      x(i) +
      '" cy="' +
      y(v) +
      '" fill="' +
      c +
      '" stroke="#161e29" stroke-width="1.7" r="' +
      (i === mid ? 6 : 3) +
      '"><title>' +
      Math.round(((i - mid) * 1000) / 64) +
      ' ms · ' +
      fmt(v) +
      ' u/s</title></circle>';
  });
  return html + '</svg>';
}
function feedback(s, k) {
  const v = s.v[mid],
    before = s.v[mid - 1],
    after = s.v[mid + 1],
    limit = limitFor(s, strict);
  if (k === 'air') return '开枪前后角色都处于空中。这一枪单列，不计入地面急停判断。';
  if (k === 'na') return '这一枪附近的有效采样不足，或处在梯子等特殊移动状态，无法可靠判断。';
  if (k === 'edge') {
    if (s.air !== s.after) return '正好处在起跳或落地附近。录像无法确认开枪的精确时刻是否着地。';
    return (
      '开枪前、中、后分别约为 ' +
      [before, v, after].map(fmt).join('、') +
      ' u/s。速度接近参考线或刚好跨线，建议回看这一枪。'
    );
  }
  if (k === 'run') {
    let msg = '比参考线高约 ' + fmt(v - limit) + ' u/s。';
    if (strict && v <= limitFor(s, false)) return msg + '仍有小幅移动，但处在武器速度参考线以内。';
    const later = s.v.slice(mid + 1).findIndex((x) => x != null && x <= limit);
    if (later >= 0 && s.v.slice(mid + 1, mid + 2 + later).every(Number.isFinite))
      msg += '约 ' + Math.round(((later + 1) * 1000) / 64) + ' 毫秒后，录像中的水平速度首次降到线内。';
    else if (s.seq > 1) msg += '这是连射中途的一枪。可切回“首发”确认开始射击时是否已停。';
    else if (guns[s.w][1] === '步枪') msg += '这组第一枪打出时仍在移动。练习时可等准星进一步收拢再点射。';
    else msg += '请结合这把枪的用法判断，当时可能是有意移动射击。';
    return msg;
  }
  if (k === 'slow')
    return '开火时仍有位移，水平速度处在武器参考线以内。想练完全停住再开枪，可切换到严格静止模式。';
  return '开火时水平速度已接近零。若子弹偏离目标，还要结合瞄准位置、后坐力和武器散布来判断。';
}
function selectShot(i, scroll) {
  const s = visible[i];
  if (!s) return;
  const rows = $('rows').children;
  rows[activeIndex]?.classList.remove('selected');
  rows[i].classList.add('selected');
  activeIndex = i;
  if (scroll) {
    const box = document.querySelector('.tablebox'),
      r = rows[i].getBoundingClientRect(),
      b = box.getBoundingClientRect();
    if (r.top < b.top + 40 || r.bottom > b.bottom) box.scrollTop += r.top - b.top - box.clientHeight / 2;
  }
  const k = grade(s, strict),
    v = s.v[mid];
  $('detail').innerHTML =
    '<div class="line"><h2>R' +
    s.r +
    ' · ' +
    guns[s.w][0] +
    ' · ' +
    seqText(s) +
    '</h2>' +
    tag(k) +
    '</div>' +
    '<div class="metadata">回合已过 ' +
    stamp(s.dt) +
    '　·　' +
    phase(s) +
    '　·　Tick ' +
    s.t +
    '</div>' +
    '<div class="speed"><strong style="color:' +
    color[k] +
    '">' +
    fmt(v) +
    '</strong><small>u/s</small><span>参考线 ' +
    line(s) +
    ' u/s</span></div>' +
    chart(s, k) +
    '<p class="advice">' +
    feedback(s, k) +
    '</p><div class="tipline"><button id="prev">← 上一枪</button><span class="num">' +
    (i + 1) +
    ' / ' +
    visible.length +
    '</span><button id="next">下一枪 →</button></div>';
  $('prev').disabled = i === 0;
  $('next').disabled = i === visible.length - 1;
  $('prev').onclick = () => selectShot(i - 1, true);
  $('next').onclick = () => selectShot(i + 1, true);
}
function csv() {
  const a = [
    [
      '回合',
      '回合已过秒数',
      'Tick',
      '武器',
      '组内枪序',
      '姿态',
      '前一帧速度 u/s',
      '开火速度 u/s',
      '后一帧速度 u/s',
      '参考线 u/s',
      '模式',
      '判断',
    ],
  ];
  for (const s of visible)
    a.push([
      s.r,
      s.dt == null ? '' : (s.dt / 64).toFixed(3),
      s.t,
      guns[s.w][0],
      s.seq,
      phase(s),
      ...s.v.slice(mid - 1, mid + 2).map((v) => v ?? ''),
      limitFor(s, strict) ?? '',
      strict ? '严格静止' : '持枪速度 34%',
      label(grade(s, strict)),
    ]);
  const str = a
    .map((row) => row.map((x) => '"' + String(x).replaceAll('"', '""') + '"').join(','))
    .join('\r\n');
  const url = URL.createObjectURL(new Blob(['\ufeff', str], { type: 'text/csv;charset=utf-8' }));
  const b = el('a');
  b.href = url;
  b.download =
    'CS2-逐枪记录-' + (match.date || '复盘').replace(/[: ]/g, '-') + '-' + visible.length + '枪.csv';
  document.body.append(b);
  b.click();
  b.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
$('match').onchange = home;
$('switch').onclick = home;
for (const id of ['weapon', 'round', 'rule'])
  $(id).onchange = () => {
    statusKey = 'all';
    render();
  };
$('sequences').onclick = (e) => {
  const key = e.target.dataset.seq;
  if (key) {
    statusKey = 'all';
    seq = key;
    render();
  }
};
$('csv').onclick = csv;
$('reset').onclick = () => {
  $('weapon').value = 'all';
  $('round').value = 'all';
  seq = 'all';
  statusKey = 'all';
  render();
};
$('tips').append($('live').content.cloneNode(true));
$('close').onclick = () => $('dialog').close();
$('dialog').onclick = (e) => {
  if (e.target === $('dialog')) {
    const r = $('dialog').getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      $('dialog').close();
  }
};
document.addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.classList.contains('saveSnapshot') && player && !strict) {
    const nums = [...$('summary').querySelectorAll('strong')].map((n) => n.textContent).join(',');
    const href = URL.createObjectURL(new Blob([nums], { type: 'text/plain;charset=utf-8' }));
    const a = el('a');
    a.href = href;
    a.download = '跑打统计-' + Date.now() + '.txt';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 2000);
    return;
  }
  if (b.dataset.help) {
    $('body').replaceChildren($(b.dataset.help).content.cloneNode(true));
    $('body').querySelector('h2').id = 'dialogTitle';
    prepareSnapshot();
    $('dialog').showModal();
    $('dialog').scrollTop = 0;
  }
});
matches.forEach((m, i) => add($('match'), matchLabel(m), i));
home();
function syncPinButton() {
  const on = !!floating && !floating.closed;
  $('pin').setAttribute('aria-pressed', String(on));
  $('pin').querySelector('span').textContent = on ? '关闭小窗' : '置顶统计';
}
function refreshPin() {
  if (!floating || floating.closed) return;
  const d = floating.document;
  d.title = '跑打统计 · 赛后录像';
  const box = d.getElementById('pinned');
  if (!box) return;
  if (!player) {
    box.replaceChildren(el('div', 'waiting', '请在主报告中选择玩家'));
    return;
  }
  const metrics = [...$('summary').children].map((src, i) => {
    const b = src.cloneNode(true);
    b.title =
      '录像复盘 · ' +
      player.name +
      ' · ' +
      $('weapon').selectedOptions[0].text.trim() +
      ' · ' +
      $('round').selectedOptions[0].text +
      ' · ' +
      src.title;
    b.onclick = () => $('summary').children[i]?.click();
    return b;
  });
  box.replaceChildren(...metrics);
}
$('pin').onclick = async () => {
  if (floating && !floating.closed) {
    floating.close();
    floating = null;
    syncPinButton();
    return;
  }
  try {
    const w = await window.documentPictureInPicture.requestWindow({ width: 848, height: 104 });
    floating = w;
    w.addEventListener(
      'pagehide',
      () => {
        if (floating === w) {
          floating = null;
          syncPinButton();
        }
      },
      { once: true },
    );
    const d = w.document;
    d.documentElement.lang = 'zh-CN';
    const style = d.createElement('style');
    style.textContent = document.querySelector('head style').textContent;
    d.head.append(style);
    d.body.className = 'mini';
    const box = d.createElement('div');
    box.id = 'pinned';
    d.body.replaceChildren(box);
    syncPinButton();
    refreshPin();
  } catch {
    if (floating && !floating.closed) floating.close();
    floating = null;
    syncPinButton();
    $('body').replaceChildren($('unsupported').content.cloneNode(true));
    $('body').querySelector('h2').id = 'dialogTitle';
    prepareSnapshot();
    $('dialog').showModal();
  }
};

function prepareSnapshot() {
  const b = $('body').querySelector('.saveSnapshot');
  if (!b || !player) return;
  b.hidden = false;
  if (strict) {
    b.textContent = '导出前请选择按武器速度判断';
    b.disabled = true;
  }
}
