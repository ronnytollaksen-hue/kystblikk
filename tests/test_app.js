const test = require('node:test');
const assert = require('node:assert/strict');
const {
  yearFromValue,
  featureYear,
  gearQuantity,
  countClubGearForYear
} = require('../app.js');

const club = (date, quantity = 1, extra = {}) => ({
  type: 'Feature',
  properties: { source_kind: 'club_report', date, quantity, ...extra }
});

test('yearFromValue reads common date formats', () => {
  assert.equal(yearFromValue('2026-10-12'), 2026);
  assert.equal(yearFromValue('12.10.2026'), 2026);
  assert.equal(yearFromValue('2027-01-01T00:00:00Z'), 2027);
  assert.equal(yearFromValue(''), null);
});

test('featureYear falls back to the explicit year property', () => {
  assert.equal(featureYear(club(null, 1, { year: '2025' })), 2025);
});

test('gearQuantity uses one for missing or invalid quantities', () => {
  assert.equal(gearQuantity(undefined), 1);
  assert.equal(gearQuantity('3'), 3);
  assert.equal(gearQuantity('2,5'), 2.5);
  assert.equal(gearQuantity('ukjent'), 1);
});

test('club total includes only gear from the selected calendar year', () => {
  const features = [
    club('2025-12-31', 8),
    club('2026-01-01', 3),
    club('18.07.2026', 2),
    club('2027-01-01', 11),
    { type: 'Feature', properties: { source_kind: 'official_cleanup', date: '2026-05-04', quantity: 99 } },
    club(null, 4)
  ];

  assert.equal(countClubGearForYear(features, 2025), 8);
  assert.equal(countClubGearForYear(features, 2026), 5);
  assert.equal(countClubGearForYear(features, 2027), 11);
});