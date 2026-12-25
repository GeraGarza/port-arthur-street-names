const { test } = require('node:test'), assert = require('node:assert');
const { buildIndex, match } = require('../match.js');
const { streets } = require('../data/port-arthur.json'), idx = buildIndex(streets);
const groves = require('../data/groves.json').streets, gidx = buildIndex(groves);
const hits = t => match(idx, t).sort();
test('every street is reachable by its own displayed name', () => {
  for (const [list, i] of [[streets, idx], [groves, gidx]]) for (const { properties: p } of list) assert.ok(match(i, p.display).includes(p.clean), p.display);
});
for (const [typed, want] of [
  ['procter', 'PROCTER'], ['Proctor St.', 'PROCTER'], ['twenty-fifth street', '25TH'], ['9th ave', '9TH'], ['ninth', '9TH'],
  ['west 9th', '9TH'], ['w 9th st', '9TH'], ['West Ninth Street', '9TH'], ['mlk', 'MARTINLUTHERKINGJR'], ['martin luther king jr drive', 'MARTINLUTHERKINGJR'],
  ['hwy 69', 'HWY69'], ['us 69', 'HWY69'], ['73', 'HWY73'], ['fm 365', 'HWY365'], ['farm to market road 366', 'HWY366'], ['state highway 87', 'HWY87'],
  ['avenue a', 'A'], ['jimmy johnson', 'JIMMYJOHNSON'], ['st augustine', 'SAINTAUGUSTINE'], ['ft worth', 'FORTWORTH'], ['ransom howard', 'REVERENDDOCTORRANSOMHOWARD'],
  ['mississippi', 'MISSISSIPPI'], ['gulfway', 'GULFWAY'], ['woodworth blvd', 'WOODWORTH'], ['twin city', 'TWINCITY'],
]) test(typed, () => assert.ok(hits(typed).includes(want), `${typed} -> ${hits(typed)}`));
test('nonsense and blanks match nothing', () => { for (const t of ['', '  ', 'lombard street', 'street', '999th', 'avenue']) assert.deepEqual(hits(t), [], t); });
test('Groves spellings', () => {
  for (const [t, w] of [['mckinley', 'MCKINLEY'], ['w parkway', 'PARKWAY'], ['parkway', 'PARKWAY'], ['van buren', 'VANBUREN'], ['little john', 'LITTLEJOHN']]) assert.ok(match(gidx, t).includes(w), `${t} -> ${match(gidx, t)}`);
});
test('roads on the shared city line count in both cities', () => {
  for (const i of [idx, gidx]) for (const [t, w] of [['twin city highway', 'TWINCITY'], ['twin city hwy', 'TWINCITY'], ['highway 73', 'HWY73'], ['73', 'HWY73']]) assert.ok(match(i, t).includes(w), t);
});
