import { execFileSync } from 'node:child_process';
import { lstatSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { createPublicService } from '@vini-ds/agent/mcp';
import { collectInstalledSource, installedVersions } from '@vini-ds/agent/source';

const chatTargets = ['Общий Ассистент', 'Ассистент записи'];

// Only the new side of each hunk has positions in the checked-out source.
function changedSources(root, base, head) {
  const git = (...args) => execFileSync('git', ['--literal-pathspecs', ...args], {
    cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
  });
  if (![base, head].every(sha => /^[0-9a-f]{40}$/.test(sha)) || git('rev-parse', 'HEAD').trim() !== head) {
    throw new Error('Для проверки VINi нужны полные SHA и рабочая копия HEAD из PR.');
  }
  git('diff', '--quiet', '--no-ext-diff', head, '--', 'src/');
  const diff = (path, ...options) => git('diff', '--no-ext-diff', '--no-textconv', '--no-renames',
    '--no-color', ...options, base, head, '--', path);
  const files = diff('src/', '--name-only', '-z', '--diff-filter=AMT').split('\0');
  const changed = [];
  for (const file of files) {
    if (!/\.(?:[cm]?[jt]sx?|css)$/i.test(file)) continue;
    const path = join(root, file);
    if (!lstatSync(path).isFile() || realpathSync(path) !== path) continue;
    const patch = diff(file, '-U0');
    const changedLines = [];
    for (const [, start, count = '1'] of patch.matchAll(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm)) {
      if (count !== '0') changedLines.push([Number(start), Number(start) + Number(count) - 1]);
    }
    if (changedLines.length) changed.push({ projectRoot: root, file, changedLines });
  }
  return changed;
}

export async function reviewVini({ root, base, head, chatRun }) {
  const service = await createPublicService();
  const { uiVersion: version } = await installedVersions(root);
  const sources = [];
  for (const input of changedSources(realpathSync(root), base, head)) {
    try {
      const sample = await collectInstalledSource(input);
      const result = await service.call('review_source_usage', sample);
      const { status, findings = [], pending = [result.reason], exceptions = [] } = result;
      sources.push({ file: input.file, status, findings, pending, exceptions });
    } catch (error) {
      sources.push({ file: input.file, status: 'not-checked', findings: [], pending: [error.message], exceptions: [] });
    }
  }

  let chat;
  try {
    if (!chatRun) throw new Error('Нет chat-review.json от Playwright для этого коммита.');
    const result = await service.call('review_screen', { scenario: 'chat', uiVersion: version, chatTargets, chatRun });
    const { status, observations = 0, findings = [], pending = [{ action: result.reason }] } = result;
    chat = { status, observations, findings, pending };
  } catch (error) {
    chat = { status: 'not-checked', observations: 0, findings: [], pending: [{ action: error.message }] };
  }
  return { version, sources, chat };
}
