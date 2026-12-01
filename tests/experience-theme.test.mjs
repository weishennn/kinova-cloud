import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EXPERIENCE_THEMES,
  FESTIVAL_SUBMODES,
  getEffectiveFestival,
  getThemeMeta,
  isValidExperienceTheme,
  isValidFestivalSubMode,
  resolveFestivalForDate,
} from '../src/lib/experience-theme.ts';

test('Experience Theme catalog defines 5 distinct creative worlds with signature default tones', () => {
  const ids = EXPERIENCE_THEMES.map((t) => t.id);
  assert.deepEqual(ids, ['atelier', 'web3', 'futuristic', 'vault', 'festival']);
  for (const id of ids) {
    assert.equal(isValidExperienceTheme(id), true);
  }
  assert.equal(isValidExperienceTheme('unknown'), false);
});

test('Festival Sub-modes resolve Auto-Seasonal cleanly across calendar months and expose custom personas', () => {
  assert.equal(resolveFestivalForDate(new Date('2026-12-02T00:00:00Z')), 'christmas');
  assert.equal(resolveFestivalForDate(new Date('2026-01-25T00:00:00Z')), 'cny');
  assert.equal(resolveFestivalForDate(new Date('2026-04-02T00:00:00Z')), 'raya');
  assert.equal(resolveFestivalForDate(new Date('2026-10-25T00:00:00Z')), 'deepavali');

  assert.equal(getEffectiveFestival('auto', new Date('2026-12-02T00:00:00Z')), 'christmas');
  assert.equal(getEffectiveFestival('cny', new Date('2026-12-02T00:00:00Z')), 'cny');

  const cnyMeta = getThemeMeta('festival', 'cny');
  assert.equal(cnyMeta.resolvedFestival, 'cny');
  assert.equal(cnyMeta.particleType, 'lantern');
  assert.equal(cnyMeta.aiPersonaName, 'Prosperity AI');
  assert.ok(cnyMeta.quickTagSamples.some((q) => /Angpao/i.test(q.label)));

  const web3Meta = getThemeMeta('web3');
  assert.equal(web3Meta.heroPrefix, 'Net Treasury');
  assert.equal(web3Meta.aiPersonaName, 'Kinova Oracle');

  for (const sub of FESTIVAL_SUBMODES) {
    assert.equal(isValidFestivalSubMode(sub.id), true);
  }
});
