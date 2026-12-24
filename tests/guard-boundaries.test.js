import test from 'node:test';
import assert from 'node:assert/strict';
import { thresholdThemes, publicThemes, semanticNotes, residualRisks, ruleBasedSourceRisks, dedupeNestedRisks } from '../src/domain.js';
import { deviceAvailability } from '../src/inference.js';
import { createDemoParticipation } from '../src/participation.js';
import { DEMO_CHECKIN } from '../src/fixtures.js';

const theme = i => ({ title: `Theme ${i}`, summary: 'A neutral summary.', members: [0, 1, 2] });
const list = (n, make) => Array.from({ length: n }, (_, i) => make(i));

test('Grouping accepts exactly 30 themes and rejects 31', () => {
  assert.equal(thresholdThemes(list(30, theme), 3).length, 30);
  assert.throws(() => thresholdThemes(list(31, theme), 3), /Invalid theme output/);
});

test('A stored theme backed by exactly three people stays visible and one backed by two is hidden', () => {
  const stored = count => [{ title: 'Focus time', summary: 'People want fewer interruptions.', band: '3–5', count }];
  assert.equal(publicThemes(stored(3)).length, 1);
  assert.deepEqual(publicThemes(stored(2)), []);
});

test('Semantic review accepts exactly 30 notes and rejects 31', () => {
  const risks = [{ text: 'Maya', category: 'name' }];
  const note = () => ({ sourceRiskIndex: 0, text: 'Maya' });
  assert.equal(semanticNotes('We heard Maya spoke.', list(30, note), risks).length, 30);
  assert.throws(() => semanticNotes('We heard Maya spoke.', list(31, note), risks), /Invalid semantic review/);
});

test('An AI note highlights a phrase of four words but never one of five', () => {
  const risks = [{ text: 'Maya', category: 'name' }];
  const draft = 'We heard Maya rewrote the release script last spring.';
  const spans = text => semanticNotes(draft, [{ sourceRiskIndex: 0, text }], risks)[0].spans.length;
  assert.equal(spans('Maya rewrote the release'), 1);
  assert.equal(spans('Maya rewrote the release script'), 0);
});

test('A weekday inside a date or weekday risk is found in its other form, and other weekdays are left alone', () => {
  const texts = (draft, category, text = 'Monday 3/4') => residualRisks(draft, [{ text, category }]).map(r => r.text);
  assert.deepEqual(texts('The change came on Mon.', 'date'), ['Mon']);
  assert.deepEqual(texts('The change came on Mon.', 'weekday', 'Monday'), ['Mon']);
  assert.deepEqual(texts('The change came on Friday.', 'date'), []);
  assert.deepEqual(texts('The change came on Friday.', 'weekday', 'Monday'), []);
});

test('"Only" is a sole-role risk beside a role word and not beside an ordinary word', () => {
  const roles = text => ruleBasedSourceRisks(text).filter(r => r.category === 'uncommon role').map(r => r.text);
  assert.deepEqual(roles('it is the only option left'), []);
  assert.equal(roles('it is the only tester left').length, 1);
});

test('Nested risks keep the longest name and the shortest role, and equal texts are never both dropped', () => {
  const texts = (category, ...values) => dedupeNestedRisks(values.map(text => ({ text, category }))).map(r => r.text);
  assert.deepEqual(texts('name', 'Maya', 'Maya Chen'), ['Maya Chen']);
  assert.deepEqual(texts('uncommon role', 'only release lead', 'release lead'), ['release lead']);
  assert.equal(texts('name', 'Maya', 'Maya').length, 2);
  assert.equal(texts('uncommon role', 'release lead', 'release lead').length, 2);
});

test('A browser without the on-device model API reports "unavailable"', async () => {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'LanguageModel');
  delete globalThis.LanguageModel;
  try { assert.equal(await deviceAvailability(), 'unavailable'); }
  finally { if (before) Object.defineProperty(globalThis, 'LanguageModel', before); }
});

test('A participation store created without seeding starts empty', () => {
  assert.deepEqual(createDemoParticipation({ seed: false }).approved(DEMO_CHECKIN.id), { rows: [], participants: [] });
  assert.ok(createDemoParticipation().approved(DEMO_CHECKIN.id).rows.length >= 3);
});
