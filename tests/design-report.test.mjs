import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { render, scenarios } from '../design-review/report.mjs';
import { matrix, screens } from '../design-review/matrix.mjs';
import { compareBuilds, verifyExperiment, withPlan } from '../design-review/comparison.mjs';

test('compare every client file, including changed bytes and extra assets', t => {
  const root = mkdtempSync(join(tmpdir(), 'thesis-builds-'));
  t.after(() => rmSync(root, { recursive: true }));
  const [a, b] = ['control', 'head'].map(name => join(root, name));
  for (const dir of [a, b]) {
    mkdirSync(join(dir, 'assets'), { recursive: true });
    writeFileSync(join(dir, 'index.html'), 'test');
    writeFileSync(join(dir, 'assets', 'main.js'), '1');
  }
  assert.deepEqual(compareBuilds(a, b), { identical: true, before: 2, after: 2 });
  writeFileSync(join(b, 'assets', 'main.js'), '2');
  assert.equal(compareBuilds(a, b).identical, false);
  writeFileSync(join(b, 'assets', 'main.js'), '1');
  writeFileSync(join(a, 'extra.css'), '');
  assert.deepEqual(compareBuilds(a, b), { identical: false, before: 3, after: 2 });
});

test('matrix pairs use unique keys for every theme and size', () => {
  assert.equal(new Set(matrix.map(row => row.key)).size, 44);
  for (const screen of screens) {
    assert.deepEqual(matrix.filter(p => p.id === screen.id).map(p => [p.width, p.theme]),
      [[1920,'dark'], [1920,'light'], [1024,'dark'], [1024,'light']]);
  }
});

test('the control must change VINi without changing other dependencies or build commands', () => {
  const before = { version: '0.1.2', manifest: { scripts: {} }, lock: { react: '18' } };
  const after = { ...before, version: '0.1.4' };
  assert.deepEqual(verifyExperiment('commit', before, after), { control: 'commit', from: '0.1.2', to: '0.1.4' });
  assert.throws(() => verifyExperiment('commit', before, before));
  assert.throws(() => verifyExperiment('commit', before, { ...after, lock: { react: '19' } }));
  assert.throws(() => verifyExperiment('commit', before, { ...after, manifest: {} }));
});

test('unplanned changes come first, and missing screenshots are tracked separately', () => {
  const input = {
    base: 'a'.repeat(40), head: 'b'.repeat(40), files: [], checks: [], failures: [],
    vini: { sources: [], chat: { findings: [], pending: [] } },
  };
  const shots = [
    { ...matrix[0], changed: 400 }, { ...matrix[1], changed: 0 },
    { ...matrix[4], changed: 1 }, { ...matrix[5], missing: true },
  ];
  assert.throws(() => withPlan(shots, ['nonexistent']));
  const html = render({ ...input, pairs: withPlan(shots, ['home']) });
  const states = [...html.matchAll(/<article [^>]+data-state="(\w+)"/g)].map(m => m[1]);
  assert.equal(states[0], 'unexpected');
  assert.equal(states[1], 'changed');
  assert.match(html, /Вне плана <b>1<\/b>/);
  assert.match(html, /Только изменённые <b>2<\/b>/);
  assert.match(html, /Нет пары <b>1<\/b>/);
  assert.doesNotMatch(html, /name="thesis-control"/);
  const experiment = { control: 'c'.repeat(40), from: '0.1.2', to: '0.1.4', builds: { identical: true, before: 66, after: 66 } };
  const isolated = render({ ...input, experiment, pairs: withPlan(shots, []) });
  assert.match(isolated, /name="thesis-control" content="c{40}"/);
  assert.match(isolated, /Вне плана <b>2<\/b>/);
  assert.match(isolated, /До · VINi 0\.1\.2/);
  assert.match(isolated, /После · VINi 0\.1\.4/);
  assert.match(isolated, /совпадают побайтно/);
  assert.match(isolated, /отрисовка браузера/);
  const identical = render({ ...input, experiment, pairs: withPlan([shots[1]], []) });
  assert.match(identical, /data-value="changed" disabled/);
  assert.match(identical, /data-value="unexpected" disabled/);
  assert.doesNotMatch(identical, /отрисовка браузера/);
});

test('only changed, complete pairs have a highlight over the after image', () => {
  const mask = 'data:image/png;base64,AAAA';
  const html = render({
    base: 'a'.repeat(40), head: 'b'.repeat(40), files: [], checks: [], failures: [],
    vini: { sources: [], chat: { findings: [], pending: [] } },
    pairs: [
      { ...matrix[0], before: 'old', after: 'new', changed: 1, mask },
      { ...matrix[1], before: 'same', after: 'same', changed: 0 },
      { ...matrix[2], missing: true },
    ],
  });
  assert.match(html, /aria-pressed="false" data-value="changes">Изменения/);
  assert.match(html, /1 из 2 пар/);
  const [changed, same, missing] = html.match(/<article\b[\s\S]*?<\/article>/g);
  assert.match(changed, /&lt; 0,01%/);
  assert.match(changed, /Отличия · 1 из/);
  assert.match(changed, /src="new"[^>]*>\s*<img class="mask"/);
  assert.ok(changed.includes(mask));
  assert.match(same, /Различий не найдено/);
  assert.match(missing, /Нет пары/);
  assert.doesNotMatch(same + missing, /class="(?:mask|legend)"/);
});

test('missing, skipped, retried and failed scenarios cannot silently turn green', () => {
  assert.deepEqual(scenarios(null), []);
  const tests = ['passed', 'skipped', 'failed', 'passed'].map((status, i) => ({
    status: i === 3 ? 'flaky' : 'expected', results: [{ status }],
  }));
  const rows = scenarios({ suites: [{ suites: [{ specs: [{ title: 'Проверка', tests }] }] }] });
  assert.deepEqual(rows.map(row => row.status), ['passed', 'skipped', 'failed', 'flaky']);
});

test('report associates full revisions, escapes PR data and exposes incomplete checks', () => {
  const input = '</p><script>window.injected=true</script>';
  const html = render({
    base: 'a'.repeat(40), head: 'b'.repeat(40), mergeBase: 'c'.repeat(40), notes: input, files: [input],
    pairs: [{ ...matrix[0], missing: true }], failures: ['Неполное сравнение'], checks: [],
    vini: { version: 'test', sources: [{ file: input, status: 'partial', findings: [], pending: [input] }],
      chat: { status: 'not-checked', observations: 0, findings: [], pending: [{ action: input }] } },
  });
  assert.match(html, /name="thesis-head" content="b{40}"/);
  assert.match(html, /name="thesis-base" content="a{40}"/);
  assert.ok(!html.includes(input));
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /Ветки разошлись/);
  assert.match(html, /Частично или без проверки: 2/);
  assert.match(html, /Нет результатов проверки чатов/);
  for (const text of ['Нет пары', 'Частично', 'Нет проверки', 'Нет результатов Playwright']) assert.ok(html.includes(text));
  assert.doesNotMatch(html, /(?:src|href)="https?:/);
});
