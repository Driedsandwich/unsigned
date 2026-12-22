import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { residualRisks, ruleBasedSourceRisks } from '../src/domain.js';
import { resolveConfig } from '../src/config.js';

const names = raw => ruleBasedSourceRisks(raw).filter(r => r.category === 'name').map(r => r.text);

test('A name that appears more than once is still marked, once', () => {
  assert.deepEqual(names('Ken asked first. Then Ken wrote it down.'), ['Ken']);
  assert.deepEqual(names('田中さんに聞いた。田中さんは忙しい。'), ['田中さん']);
  assert.deepEqual(names('Maya asked Maya about Priya.'), ['Maya', 'Priya']);
});

test('A repeated short name stays covered by the longer one', () => {
  assert.deepEqual(names('中田中さんと田中さんと田中さん'), ['中田中さん']);
});

test('Accented and Mc names are marked; common words, acronyms and product names are not', () => {
  assert.deepEqual(names('José fixed it with Zoë and McDonald.'), ['José', 'Zoë', 'McDonald']);
  assert.deepEqual(names('Our QA API uses JavaScript and GitHub.'), []);
});

test('A short weekday in the original also blocks its full form in the draft', () => {
  const left = (raw, draft) => residualRisks(draft, ruleBasedSourceRisks(raw)).map(r => r.text);
  assert.deepEqual(left('The review on Mon was long.', 'The Monday review was long.'), ['Monday']);
  assert.deepEqual(left('定例は(月)でした。', '月曜日の定例でした。'), ['月曜日', '月曜']);
  assert.deepEqual(left('定例は月曜日でした。', '定例は(月)でした。'), ['(月)']);
  assert.deepEqual(left('The review on Mon was long.', 'The monthly review was long.'), []);
});

test('Configuration accepts a real project whose name contains "example", and still refuses placeholders', () => {
  const value = firebase => ({ firebase: { apiKey: 'k', projectId: 'p', appId: 'a', authDomain: 'p.firebaseapp.com', ...firebase }, appCheckSiteKey: 's', cloudModel: 'm' });
  assert.equal(resolveConfig(value({ projectId: 'my-example-app', authDomain: 'my-example-app.firebaseapp.com' })).demo, false);
  for (const bad of ['example', 'example-project', 'example.com', 'auth.example.com', 'REPLACE_WITH_LOCAL_VALUE', 'YOUR_PROJECT']) {
    assert.throws(() => resolveConfig(value({ projectId: bad })), /incomplete/, bad);
  }
});

// The App Check debug provider is for development builds only.
test('iOS release builds do not register the App Check debug provider', () => {
  const lines = readFileSync(new URL('../ios/Sources/UnsignedApp.swift', import.meta.url), 'utf8').split('\n');
  const release = [], stack = [];
  for (const line of lines) {
    if (/^\s*#if DEBUG\s*$/.test(line)) stack.push(false);
    else if (/^\s*#else\s*$/.test(line)) stack.push(!stack.pop());
    else if (/^\s*#endif\s*$/.test(line)) stack.pop();
    else if (stack.every(Boolean)) release.push(line);
  }
  assert.equal(stack.length, 0);
  assert.doesNotMatch(release.join('\n'), /AppCheckDebugProviderFactory/);
  assert.match(release.join('\n'), /setAppCheckProviderFactory\((?!AppCheckDebug)/);
});
