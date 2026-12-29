'use strict';
// CS2 weapons.vdata, primary speed and scoped speed (if different).
const guns = {
  ak47: ['AK-47', '步枪', 215],
  m4a1: ['M4A4', '步枪', 225],
  m4a1_silencer: ['M4A1-S', '步枪', 225],
  famas: ['FAMAS', '步枪', 220],
  galilar: ['Galil AR', '步枪', 215],
  aug: ['AUG', '步枪', 220, 150],
  sg556: ['SG 553', '步枪', 210, 150],
  awp: ['AWP', '狙击枪', 200, 100],
  ssg08: ['SSG 08', '狙击枪', 230],
  g3sg1: ['G3SG1', '狙击枪', 215, 120],
  scar20: ['SCAR-20', '狙击枪', 215, 120],
  usp_silencer: ['USP-S', '手枪', 240],
  hkp2000: ['P2000', '手枪', 240],
  glock: ['Glock-18', '手枪', 240],
  p250: ['P250', '手枪', 240],
  elite: ['双持贝瑞塔', '手枪', 240],
  fiveseven: ['Five-SeveN', '手枪', 240],
  tec9: ['Tec-9', '手枪', 240],
  cz75a: ['CZ75-Auto', '手枪', 240],
  deagle: ['沙漠之鹰', '手枪', 230],
  revolver: ['R8', '手枪', 180],
  mp9: ['MP9', '冲锋枪', 240],
  mac10: ['MAC-10', '冲锋枪', 240],
  mp7: ['MP7', '冲锋枪', 220],
  mp5sd: ['MP5-SD', '冲锋枪', 235],
  bizon: ['PP-Bizon', '冲锋枪', 240],
  p90: ['P90', '冲锋枪', 230],
  ump45: ['UMP-45', '冲锋枪', 230],
  mag7: ['MAG-7', '重型武器', 225],
  nova: ['Nova', '重型武器', 220],
  sawedoff: ['截短霰弹枪', '重型武器', 210],
  xm1014: ['XM1014', '重型武器', 215],
  negev: ['Negev', '重型武器', 150],
  m249: ['M249', '重型武器', 195],
};
const labels = { run: '疑似跑打', edge: '临界', still: '近静止', slow: '低速', air: '空中', na: '待确认' };
const mid = 8;
function limitFor(s, strict) {
  if (strict) return 5;
  let w = guns[s.w];
  if (w[3] && s.scope == null) return null;
  return Math.round(((s.scope && w[3]) || w[2]) * 34) / 100;
}
function grade(s, strict = false) {
  const limit = limitFor(s, strict),
    v = s.v[mid];
  const band = s.v.slice(mid - 1, mid + 2);
  if (s.other) return 'na';
  if (s.air === true && s.after === true) return 'air';
  if (s.air == null || s.after == null || limit == null || band.length < 3 || !band.every(Number.isFinite))
    return 'na';
  if (s.air !== s.after) return 'edge';
  if ((Math.min(...band) <= limit && Math.max(...band) > limit) || Math.abs(v - limit) <= (strict ? 0.5 : 3))
    return 'edge';
  if (v > limit) return 'run';
  return v <= 5 ? 'still' : 'slow';
}
if (typeof module !== 'undefined') module.exports = { guns, grade, limitFor, labels, mid };
