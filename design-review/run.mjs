import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { compareImages } from './images.mjs';
import { reviewVini } from './vini.mjs';
import { render, scenarios } from './report.mjs';

const [baseDir, headDir = '.'] = process.argv.slice(2);
if (!baseDir) throw Error('npm run design:report -- <base checkout> [head checkout]');
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const root = realpathSync(headDir);
function revision(dir, expected) {
  const sha = git(dir, 'rev-parse', 'HEAD');
  if (expected && sha !== expected) throw Error('SHA не совпадает с событием PR');
  if (git(dir, 'status', '--porcelain', '--untracked-files=normal', '--', 'src', 'public', 'tests', 'index.html',
    'package.json', 'package-lock.json', 'vite.config.ts', 'tsconfig.json', 'server', 'api', 'design-review')) {
    throw Error('Для отчёта нужна чистая рабочая копия ' + dir);
  }
  return sha;
}
const base = revision(baseDir, process.env.DESIGN_BASE);
const head = revision(root, process.env.DESIGN_HEAD);
// Compare the two actual builds, but attribute only this branch's changes to the author.
const mergeBase = git(root, 'merge-base', base, head);
const files = git(root, 'diff', '--name-only', '-z', mergeBase, head, '--').split('\0').filter(Boolean);
const notesFile = 'design-review/decision.md';
// Never carry a rationale from a different change into this PR.
const notes = files.includes(notesFile) && existsSync(join(root, notesFile))
  ? git(root, 'show', head + ':' + notesFile)
  : process.env.GITHUB_ACTIONS ? '' : process.env.DESIGN_NOTES || '';
const output = resolve('test-results/design-review');
mkdirSync(output, { recursive: true });
const dir = mkdtempSync(join(output, 'run-'));
const read = file => existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
function playwright(cwd, args, extra = {}) {
  const result = spawnSync('node_modules/.bin/playwright', ['test', '--forbid-only', ...args], {
    cwd, stdio: 'inherit', env: { ...process.env, ...extra, THESIS_ASSISTANT_LIVE: '0', OPENAI_API_KEY: '' },
  });
  if (result.error) throw result.error;
  return result.status === 0;
}
const config = ['-c', 'tests/design-review.config.ts'];
const failures = [];
for (const [side, checkout] of [['before', realpathSync(baseDir)], ['after', root]]) {
  execFileSync('npm', ['run', 'build'], { cwd: checkout, stdio: 'inherit' });
  if (!playwright('.', [...config, '--project=captures', '--output', join(dir, side + '-results')], {
    DESIGN_BUILD: checkout, DESIGN_SHOTS: join(dir, side),
  })) failures.push('Снимки · ' + side);
}
const checksFile = join(dir, 'scenarios.json');
const suites = ['adaptive-window.spec.ts', 'release-acceptance.spec.ts'];
if (!playwright('.', [...config, '--project=desktop', ...suites,
  '--output', join(dir, 'desktop'), '--reporter=list,json'], {
  DESIGN_BUILD: root, PLAYWRIGHT_JSON_OUTPUT_NAME: checksFile,
})) failures.push('Сценарии Playwright');
const chatDir = join(dir, 'chat');
if (!playwright(root, ['-c', 'tests/chat-review.config.ts', 'chat-review.spec.ts', '--output', chatDir])) {
  failures.push('Проверка чата');
}
const checks = scenarios(read(checksFile));
const chatReport = globSync('**/chat-review.json', { cwd: chatDir })[0];
const chatRun = chatReport ? read(join(chatDir, chatReport)) : null;
const vini = await reviewVini({ root, base: mergeBase, head, chatRun });
const pairs = await compareImages(dir);
for (const suite of suites) {
  if (!checks.some(item => item.file === suite)) failures.push('Нет сценариев из ' + suite);
}
if (checks.some(item => item.status !== 'passed')) failures.push('Есть непройденные сценарии');
if (pairs.some(p => p.missing)) failures.push('Неполное сравнение');
if (!chatRun?.passed || !vini.chat.observations || vini.chat.findings.length || vini.chat.pending.length) failures.push('VINi · чат');
if (vini.sources.some(s => s.findings.length || s.status === 'not-checked')) failures.push('VINi · исходники');
revision(root, head);
revision(baseDir, base);
const report = { base, mergeBase, head, notes, files, pairs, checks, vini, failures };
writeFileSync(join(dir, 'results.json'), JSON.stringify({ ...report,
  pairs: pairs.map(({ before, after, mask, ...metrics }) => metrics) }, null, 2));
writeFileSync(join(output, 'report.html'), render(report));
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'report_ready=true\n');
console.log('test-results/design-review/report.html', base, '→', head);
if (failures.length) {
  console.error(failures.join(', '));
  process.exitCode = 1;
}
