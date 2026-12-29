'use strict';
const $ = (id) => document.getElementById(id);
const bridge = window.chrome?.webview;
const send = (type, extra = {}) =>
  bridge ? bridge.postMessage({ type, ...extra }) : notify('请运行 CS2急停复盘.exe。');
const color = {
  all: '#e9f1f6',
  mate: '#ffd37b',
  enemy: '#ff947b',
  self: '#89ccff',
  na: '#a6b4c6',
  run: '#ff987e',
  edge: '#ffd37b',
  ok: '#c2f675',
  slow: '#80d9bc',
  still: '#c2f675',
  air: '#b7aafa',
};
const family = { all: '全部受闪', mate: '队友闪', enemy: '对手闪', self: '自闪', na: '待确认' };
const icon = (id) => '<svg aria-hidden="true"><use href="#' + id + '"/></svg>';
const el = (tag, cls, caption) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (caption != null) n.textContent = caption;
  return n;
};
const time = (t) =>
  t == null
    ? '—'
    : Math.floor(t / 3840) +
      ':' +
      String(Math.floor(t / 64) % 60).padStart(2, '0') +
      '.' +
      (Math.floor((t * 10) / 64) % 10);
const roundNum = (s) => 'R' + String(s.r).padStart(2, '0');
const sec = (s) => (s == null ? '—' : s.toFixed(2));
const speed = (s) => (s == null ? '—' : s.toFixed(1));
const nameOf = (m) =>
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
    de_cache: '死城之谜',
  })[m.map] || m.map;
const add = (id, caption, value) => $(id).add(new Option(caption, String(value)));
const set = (id, v) => ($(id).textContent = v);
const on = (id, fn) => ($(id).onclick = fn);
const chosen = (id, v) => $(id).classList.toggle('chosen', v);
const toggle = (id, v) => ($(id).hidden = !v);
let match,
  player,
  tab = 'flash',
  key = 'mate',
  selected,
  events = [],
  ix = 0,
  strict = false,
  numbers = [],
  toastTimer,
  backOnly = false;
function notify(text, long = false) {
  clearTimeout(toastTimer);
  set('toast', text);
  toggle('toast', true);
  toastTimer = setTimeout(() => toggle('toast', false), long ? 7000 : 3400);
}
function page(id) {
  for (const p of ['welcome', 'roster', 'review', 'loading']) toggle(p, p === id);
  const active = id === 'review';
  toggle('nav', active);
  toggle('other', active || id === 'roster');
  toggle('downloadOther', active || id === 'roster');
  toggle('playerBtn', active);
  toggle('info', active);
  document.body.classList.remove('big');
  window.scrollTo(0, 0);
}
function openDialog(id, title) {
  stop();
  for (const name of ['helpPage', 'previewPage', 'downloadPage']) toggle(name, name === id);
  set('modalTitle', title);
  $('modal').showModal();
  $('modal').scrollTop = 0;
}
function roster() {
  resetTrack();
  page('roster');
  set('matchLabel', nameOf(match) + '    /    ' + match.rounds + ' 回合');
  set('rosterHint', (match.date ? match.date + '　·　' : '') + match.name);
  $('teams').replaceChildren();
  for (const t of new Set(match.players.map((p) => p.team))) {
    const col = el('section', 'team');
    col.style.setProperty('--team', t === 2 ? '#ffd37b' : '#89ccff');
    col.append(el('h3', '', t === 2 ? 'T　开局进攻方' : t === 3 ? 'CT　开局防守方' : '开局阵营未知'));
    match.players
      .filter((p) => p.team === t)
      .forEach((p, i) => {
        const b = el('button', 'player');
        b.title = p.name;
        b.append(
          el('span', '', String(i + 1).padStart(2, '0')),
          el('b', '', p.name),
          el('small', '', p.blinds.length + ' 次受闪'),
        );
        b.insertAdjacentHTML('beforeend', icon('next'));
        b.onclick = () => choose(p);
        col.append(b);
      });
    $('teams').append(col);
  }
}
function choose(p) {
  player = p;
  page('review');
  set('nick', p.name);
  $('playerBtn').title = p.name + ' · 切换玩家';
  set('info', nameOf(match) + '  ·  ' + match.rounds + ' 回合');
  for (const id of ['weapon', 'round']) $(id).replaceChildren();
  add('weapon', '全部枪械', 'all');
  add('round', '全部回合', 'all');
  const types = new Set(p.shots.map((s) => guns[s.w][1]));
  for (const type of types) {
    add('weapon', type, type);
    for (const w of new Set(p.shots.map((s) => s.w)))
      if (guns[w][1] === type) add('weapon', '　' + guns[w][0], w);
  }
  if (types.has('步枪')) $('weapon').value = '步枪';
  for (const r of new Set(p.shots.map((s) => s.r))) add('round', '第 ' + r + ' 回合', r);
  $('seq').value = 'first';
  $('rule').value = 'normal';
  $('sort').value = 'extra';
  strict = false;
  switchTab(p.blinds.length || !p.shots.length ? 'flash' : 'shot');
  send('track', { index: p.slot });
}
function switchTab(mode) {
  tab = mode;
  const flash = tab === 'flash';
  key = flash && player.blinds.some((b) => b.kind === 'mate') ? 'mate' : 'all';
  backOnly = false;
  chosen('tabFlash', flash);
  chosen('tabShot', !flash);
  toggle('flashFilter', flash);
  toggle('shotFilter', !flash);
  toggle('card', flash);
  set('zero', flash ? '爆闪帧' : '开枪帧');
  refresh(true);
}
function bothLabel(e) {
  return {
    both: '投手与爆炸记录一致',
    event: '仅有致盲记录',
    blast: '由爆炸记录匹配',
    conflict: '投手信息冲突',
    unknown: '投手未知',
  }[e.check];
}
function shotKind(s) {
  const k = grade(s, strict);
  return k === 'still' || k === 'slow' ? 'ok' : k;
}
function shotLabel(s) {
  const g = grade(s, strict);
  return strict && g === 'run' ? '仍在移动' : labels[g];
}
function groups(items) {
  const g = new Map();
  for (const e of items) {
    if (!g.has(e.actor)) g.set(e.actor, { id: e.actor, name: e.from, count: 0, extra: 0 });
    const o = g.get(e.actor);
    o.count++;
    o.extra += e.added || 0;
  }
  return [...g.values()].sort((a, b) => b.count - a.count || b.extra - a.extra);
}
function refresh(resetActor = false) {
  stop();
  const flash = tab === 'flash';
  strict = $('rule').value === 'strict';
  const seq = $('seq').value,
    w = $('weapon').value,
    r = $('round').value;
  const base = flash
    ? player.blinds
    : player.shots.filter(
        (s) =>
          (seq === 'all' || (seq === 'first') === (s.seq === 1)) &&
          (r === 'all' || s.r === +r) &&
          (w === 'all' || w === s.w || w === guns[s.w][1]),
      );
  const items = flash
    ? family
    : {
        all: '当前枪次',
        run: strict ? '仍在移动' : '疑似跑打',
        edge: '临界',
        ok: strict ? '近静止' : '低速或近静止',
        air: '空中',
        na: '待确认',
      };
  const cat = (s) => (flash ? s.kind : shotKind(s));
  const filtered = (k) => base.filter((s) => k === 'all' || cat(s) === k);
  numbers = [];
  $('stats').replaceChildren();
  for (const [k, name] of Object.entries(items)) {
    const total = filtered(k).length;
    numbers.push(total);
    const note =
      k === 'all'
        ? flash
          ? '本场受闪次数'
          : '所选范围'
        : (base.length ? Math.round((total / base.length) * 100) : 0) + '%' + (flash ? ' · 占全部' : '');
    const btn = el('button', 'metric' + (k === key ? ' on' : ''));
    btn.style.setProperty('--hue', color[k]);
    const title = el('span', '', name);
    title.append(el('small', '', note));
    btn.append(title, el('strong', '', total));
    btn.setAttribute('aria-pressed', k === key);
    btn.onclick = () => {
      key = k === key ? 'all' : k;
      backOnly = false;
      refresh(true);
    };
    $('stats').append(btn);
  }
  events = filtered(key);
  $('bottom').replaceChildren();
  if (flash) {
    if (resetActor) {
      $('actor').replaceChildren();
      add('actor', '全部投掷者', 'all');
      for (const a of groups(events)) add('actor', a.name + ' · ' + a.count + ' 次', a.id);
    }
    const actor = $('actor').value;
    events = events.filter((e) => (actor === 'all' || +actor === e.actor) && (!backOnly || e.angle > 90));
    const sort = $('sort').value;
    events.sort(
      (a, b) => (sort === 'time' ? 0 : sort === 'duration' ? b.dur - a.dur : b.added - a.added) || a.t - b.t,
    );
    chosen('behind', backOnly);
    const leaders = groups(base.filter((s) => s.kind === 'mate'));
    if (leaders.length) {
      const top = leaders[0],
        line = el('div', 'leader');
      line.append(el('span', '', '闪你最多的队友'), el('b', '', top.name), el('span', '', top.count + ' 次'));
      line.title = leaders.map((g) => g.name + ' · ' + g.count + ' 次').join('\n');
      $('bottom').append(line);
    }
    $('bottom').append(
      el(
        'div',
        '',
        match.blindDataMissing
          ? '部分记录缺少本人致盲状态，已排除未核实的闪光。'
          : '只计本人致盲状态已核实、且新增覆盖至少 1 Tick 的闪光。',
      ),
    );
  } else {
    $('bottom').textContent = '选中一枪回放前 3 秒到后 2 秒。速度为水平位移估算值，单位 u/s。';
    $('snapshot').disabled = strict;
    $('snapshot').title = strict ? '置顶统计使用默认武器模式' : '把当前六项统计保存为置顶快照';
  }
  set('listTitle', (flash ? '受闪记录' : '逐枪记录') + ' · ' + events.length);
  $('csv').disabled = !events.length;
  const head = el('tr');
  for (const txt of flash ? ['回合', '投掷者', '时长 / s', '新增 / s'] : ['回合', '武器', '速度', '判断'])
    head.append(el('th', '', txt));
  $('head').replaceChildren(head);
  $('rows').replaceChildren();
  const frag = document.createDocumentFragment();
  events.forEach((s, i) => {
    const row = el('tr');
    row.tabIndex = 0;
    const a = el('td', '', roundNum(s));
    a.append(el('small', '', time(s.dt)));
    const b = el('td'),
      c = el('td'),
      d = el('td');
    if (flash) {
      b.append(
        el('b', '', s.from),
        el('small', 'sub', family[s.kind] + (s.overlap ? ' · 连闪' : s.angle > 90 ? ' · 背身' : '')),
      );
      b.title = s.from + ' · ' + bothLabel(s);
      c.textContent = sec(s.dur);
      d.textContent = sec(s.added);
      if (s.death != null) d.append(el('small', 'sub', '期间阵亡'));
    } else {
      b.append(
        el('b', '', guns[s.w][0]),
        el(
          'small',
          'sub',
          (s.seq === 1 ? '首发' : '第 ' + s.seq + ' 枪') +
            (s.effect?.kills ? ' · 击杀' : s.effect?.damage ? ' · 命中' : ''),
        ),
      );
      c.textContent = speed(s.v[mid]);
      d.append(el('b', '', shotLabel(s)));
      d.style.color = color[grade(s, strict)];
    }
    row.append(a, b, c, d);
    row.onclick = () => select(i, true);
    row.onkeydown = (e) => {
      if (e.key === 'Enter') select(i, true);
    };
    frag.append(row);
  });
  $('rows').append(frag);
  document.querySelector('.scroll').scrollTop = 0;
  toggle('viewer', !!events.length);
  toggle('blank', !events.length);
  toggle('empty', !events.length);
  set(
    'blank',
    flash && !player.blinds.length
      ? match.blindDataMissing
        ? '缺少可核实的第一视角受闪数据'
        : '没有核实到新增的第一视角受闪'
      : '选一条记录，回看当时的操作',
  );
  ix = -1;
  selected = null;
  if (events.length)
    select(
      flash
        ? 0
        : Math.max(
            0,
            events.findIndex((s) => shotKind(s) === 'run'),
          ),
      true,
    );
}
function select(i, auto = true) {
  const s = events[i];
  if (!s) return;
  stop();
  const flash = tab === 'flash';
  const rows = $('rows').children;
  rows[ix]?.classList.remove('selected');
  rows[i].classList.add('selected');
  ix = i;
  selected = s;
  const wrap = document.querySelector('.scroll'),
    pos = rows[i].getBoundingClientRect(),
    box = wrap.getBoundingClientRect();
  if (pos.top < box.top + 34 || pos.bottom > box.bottom)
    wrap.scrollTop += pos.top - box.top - wrap.clientHeight / 2;
  $('previous').disabled = i === 0;
  $('nextEvent').disabled = i === events.length - 1;
  const title =
    roundNum(s) +
    '  ·  ' +
    (flash ? s.from : guns[s.w][0] + '  ·  ' + (s.seq === 1 ? '首发' : '第 ' + s.seq + ' 枪'));
  set('eventTitle', title);
  $('eventTitle').title = title;
  set('relation', flash ? family[s.kind] : shotLabel(s));
  $('relation').style.color = color[flash ? s.kind : grade(s, strict)];
  const facts = el('div'),
    desc = el('p');
  function pair(text, value) {
    const item = el('span', '', text);
    item.append(el('strong', '', value));
    facts.append(item);
  }
  if (flash) {
    pair('事件时长', sec(s.dur) + ' s');
    pair('估计新增', sec(s.added) + ' s');
    pair(s.angle > 90 ? '背身夹角' : '水平夹角', s.angle == null ? '—' : Math.round(s.angle) + '°');
    pair('同一投手', player.blinds.filter((b) => b.actor === s.actor).length + ' 次');
    desc.textContent = [
      '本人致盲已核实',
      bothLabel(s),
      s.overlap ? '连闪重叠' : null,
      s.death != null ? '爆闪后 ' + sec((s.death - s.t) / 64) + ' 秒阵亡' : null,
      'Tick ' + s.t,
      '闪光弹 #' + (s.entity ?? '—'),
    ]
      .filter(Boolean)
      .join('　·　');
  } else {
    const limit = limitFor(s, strict),
      v = s.v[mid],
      later = s.v.slice(mid + 1).findIndex((x) => x != null && x <= limit);
    pair('开枪速度', speed(v));
    pair('参考线', speed(limit));
    pair('伤害', s.effect?.damage || 0);
    if (s.effect?.kills) pair('击杀', s.effect.kills);
    desc.textContent =
      'Tick ' +
      s.t +
      '　·　前后速度 ' +
      s.v
        .slice(mid - 1, mid + 2)
        .map(speed)
        .join(' → ') +
      ' u/s' +
      (v > limit && limit != null && later >= 0 && s.v.slice(mid, mid + later + 2).every(Number.isFinite)
        ? '　·　约 ' + Math.round(((later + 1) * 1000) / 64) + ' ms 后降到线内'
        : '');
  }
  $('facts').replaceChildren(facts, desc);
  cue(s, auto);
}
function csv() {
  const flash = tab === 'flash';
  const rows = [
    [
      '地图',
      '文件名日期',
      '受闪者或开枪者',
      '事件时阵营',
      '回合',
      '回合已过秒数',
      'Tick',
      ...(flash
        ? [
            '投掷者',
            '投手爆闪时阵营',
            '关系',
            '标称秒数',
            '新增覆盖估计秒数',
            '重叠',
            '水平夹角',
            '闪光弹实体编号',
            '核对',
            '阵亡Tick',
          ]
        : ['枪械', '组内枪序', '速度 u/s', '参考线 u/s', '判断', '伤害', '击杀']),
    ],
  ];
  for (const s of events)
    rows.push([
      match.map,
      match.date,
      player.name,
      sideName(s.side),
      s.r,
      s.dt == null ? '' : (s.dt / 64).toFixed(3),
      s.t,
      ...(flash
        ? [
            s.from,
            sideName(s.check === 'conflict' || s.check === 'unknown' ? null : s.fromSide),
            family[s.kind],
            s.dur?.toFixed(4),
            s.added?.toFixed(4),
            s.overlap ? '是' : '否',
            s.angle?.toFixed(2),
            s.entity,
            bothLabel(s),
            s.death,
          ]
        : [
            guns[s.w][0],
            s.seq,
            s.v[mid],
            limitFor(s, strict),
            shotLabel(s),
            s.effect?.damage || 0,
            s.effect?.kills || 0,
          ]),
    ]);
  const escape = (v) => {
    let x = String(v ?? '').replace(/[\r\n\t\0]/g, ' ');
    if (/^\s*[=+\-@＝＋－＠]/u.test(x)) x = "'" + x;
    return '"' + x.replaceAll('"', '""') + '"';
  };
  send('save', { csv: rows.map((r) => r.map(escape).join(',')).join('\r\n') });
}
let fetching = false;
function busyDownload(value) {
  fetching = value;
  $('shareCode').disabled = value;
  $('fetchMatch').disabled = value;
  toggle('abortDownload', value);
  toggle('retryMatch', false);
  toggle('retryHint', false);
  toggle('historyHelp', !value);
  $('downloadPage').classList.toggle('waiting', value);
}
function downloadNotice(message, warning = false) {
  set('downloadStatus', message);
  $('downloadStatus').classList.toggle('warning', warning);
}
function showDownload(value) {
  busyDownload(false);
  if (typeof value === 'string') $('shareCode').value = value;
  downloadNotice('先检查本机，已有完整录像就直接打开。');
  openDialog('downloadPage', '下载官匹录像');
  $('shareCode').focus();
  $('shareCode').select();
}
function beginDownload(retry = false) {
  const code = $('shareCode').value.trim();
  if (fetching) return;
  if (!code) {
    downloadNotice('请先粘贴分享链接或分享码。', true);
    $('shareCode').focus();
    return;
  }
  if (!bridge) {
    downloadNotice('请在桌面版中使用下载功能。', true);
    return;
  }
  busyDownload(true);
  toggle('retryHint', retry);
  downloadNotice(retry ? '正在后台重试…' : '正在检查比赛信息…');
  send(retry ? 'retryMatch' : 'download', { code });
}
function abortDownload() {
  if (!fetching) return;
  busyDownload(false);
  send('cancelDownload');
  downloadNotice('已取消。可以修改链接或重新下载。');
}
on('download', () => showDownload());
on('downloadOther', () => showDownload());
on('fetchMatch', () => beginDownload());
on('abortDownload', abortDownload);
on('retryMatch', () => beginDownload(true));
for (const id of ['competitiveHistory', 'premierHistory'])
  on(id, () => {
    if (fetching) return;
    if (!bridge) return downloadNotice('请在桌面版中打开 Steam 比赛记录。', true);
    send(id);
    downloadNotice('在 Steam 网页里右键「下载回放」，复制链接地址，再粘贴到上方。');
    $('shareCode').focus();
    $('shareCode').select();
  });
$('modal').addEventListener('close', abortDownload);
$('shareCode').oninput = () => {
  toggle('retryMatch', false);
  downloadNotice('先检查本机，已有完整录像就直接打开。');
};
$('shareCode').onkeydown = (e) => {
  if (e.key === 'Enter' && !e.isComposing) {
    e.preventDefault();
    beginDownload();
  }
};

function receive(e) {
  const d = e.data;
  switch (d.type) {
    case 'retryPrefill':
      showDownload(d.message);
      beginDownload(true);
      break;
    case 'historyError':
      downloadNotice(d.message, true);
      break;
    case 'sharePrefill':
      showDownload(d.message);
      break;
    case 'downloadProgress':
      if (fetching) downloadNotice(d.message);
      break;
    case 'canRetry':
    case 'needHistory':
    case 'downloadError':
      if (fetching) {
        busyDownload(false);
        downloadNotice(d.message, true);
        toggle('retryMatch', d.type === 'canRetry');
      }
      break;
    case 'loading':
      if (!$('downloadPage').hidden) {
        busyDownload(false);
        $('modal').close();
        $('shareCode').value = '';
      }
      resetTrack();
      match = player = null;
      page('loading');
      set('file', d.name);
      break;
    case 'match':
      match = d.match;
      roster();
      break;
    case 'track':
      if (player && d.index === player.slot && !$('review').hidden) loadTrack(d);
      break;
    case 'trackError':
      if (!$('review').hidden) {
        trackFailure = d.message;
        stageMessage(d.message);
      }
      break;
    case 'error':
      page('welcome');
      notify(d.message, true);
      break;
    case 'notice':
      notify(d.message);
      break;
  }
}
for (const btn of document.querySelectorAll('.pick'))
  btn.onclick = () => {
    stop();
    send('pick');
  };
on('playerBtn', () => {
  send('cancel');
  roster();
});
on('cancel', () => {
  send('cancel');
  page('welcome');
});
on('guide', () => openDialog('helpPage', '复盘说明'));
on('close', () => $('modal').close());
on('tabFlash', () => switchTab('flash'));
on('tabShot', () => switchTab('shot'));
for (const id of ['weapon', 'rule', 'round', 'seq', 'actor', 'sort'])
  $(id).onchange = () => {
    if (tab === 'shot') key = 'all';
    refresh();
  };
on('behind', () => {
  backOnly = !backOnly;
  refresh();
});
on('reset', () => {
  key = 'all';
  backOnly = false;
  $('seq').value = $('weapon').value = $('round').value = 'all';
  refresh(true);
});
on('snapshot', () => send('pin', { counts: numbers.join(',') }));
on('csv', csv);
on('previous', () => select(ix - 1));
on('nextEvent', () => select(ix + 1));
on('card', () => {
  const canvas = window.flashCard({ match, player, event: selected, mapName: nameOf(match) });
  $('preview').replaceChildren(canvas);
  openDialog('previewPage', '闪光复盘 · 证据图');
});
on('savePic', () => {
  const png = $('preview').firstChild.toDataURL('image/png').split(',')[1];
  $('modal').close();
  send('png', { png });
});
