import test from 'node:test';
import assert from 'node:assert/strict';
import { render, scenarios } from '../design-review/report.mjs';
import { matrix } from '../design-review/matrix.mjs';

test('matrix pairs use unique keys for every theme and size', () => {
  assert.equal(new Set(matrix.map(row => row.key)).size, 12);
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
