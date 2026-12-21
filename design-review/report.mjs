import { readFileSync } from 'node:fs';
import { screens, sizes, themes } from './matrix.mjs';

const asset = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const escape = text => String(text ?? '').replace(/[&<>"']/g, ch =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const themeName = theme => theme === 'dark' ? 'Тёмная' : 'Светлая';

export function scenarios(data) {
  const rows = [];
  function walk(suites = []) {
    for (const suite of suites) {
      for (const spec of suite.specs || []) {
        for (const test of spec.tests) {
          const last = test.results.at(-1);
          rows.push({ title: spec.title, file: spec.file, line: spec.line,
            status: test.status === 'expected' ? last?.status || 'unknown' : test.status });
        }
      }
      walk(suite.suites);
    }
  }
  walk(data?.suites);
  return rows;
}

function pairCard(pair) {
  const { key, title, width, height, theme, changed, missing } = pair;
  const description = `${title} · ${width} × ${height} · ${themeName(theme)}`;
  const share = (changed / (width * height) * 100).toLocaleString('ru-RU', { maximumFractionDigits: 2 });
  const result = missing ? 'Нет пары' : changed ? `Различаются ${share === '0' ? '&lt; 0,01' : share}% пикселей` : 'Различий не найдено';
  const highlight = !missing && changed && pair.mask;
  return `<article id="${key}" data-theme="${theme}">
    <div class="label"><strong>${description}</strong><span>${result}</span></div>
    ${missing ? '<p>Проверьте журнал Playwright для этого экрана.</p>' : `
    ${highlight ? '<p class="legend">На снимке «После» выделены изменения, включая сдвиги и места удалённых элементов.</p>' : ''}
    <div class="images">
      <figure><figcaption>До</figcaption><img loading="lazy" src="${pair.before}" width="${width}" height="${height}" alt="До · ${description}"></figure>
      <figure><figcaption>После</figcaption><img loading="lazy" src="${pair.after}" width="${width}" height="${height}" alt="После · ${description}">
        ${highlight ? `<img class="mask" loading="lazy" src="${pair.mask}" width="${width}" height="${height}" alt="">` : ''}
      </figure>
    </div>`}
  </article>`;
}

const list = entries => entries.map(item =>
  `<pre>${escape(typeof item === 'string' ? item : JSON.stringify(item, null, 2))}</pre>`).join('');
const labels = {
  passed: 'Пройдено', skipped: 'Пропущено', failed: 'Ошибка', unexpected: 'Ошибка', flaky: 'Нестабильно',
  'checked-sample': 'Проверена выборка', partial: 'Частично', 'not-checked': 'Нет проверки', findings: 'Замечания',
};
const status = key => `<span class="badge ${['passed', 'checked-sample'].includes(key) ? 'ok' : 'warn'}">${escape(labels[key] || key)}</span>`;
const reportRow = (title, state, detail = '') =>
  `<div class="row"><div>${title}${detail}</div>${status(state)}</div>`;
function validation(row, title) {
  return reportRow(title, row.status,
    list(row.findings) + list(row.pending) + list(row.exceptions || []));
}

export function render({ base, mergeBase = base, head, notes, files, pairs, checks, vini, failures }) {
  const { chat, sources, version } = vini;
  const changed = pairs.filter(p => p.changed).length;
  const complete = pairs.filter(p => !p.missing).length;
  const passed = checks.filter(t => t.status === 'passed').length;
  const pending = [...sources, chat].filter(r => r.pending.length || ['partial', 'not-checked'].includes(r.status)).length;
  const issues = [...sources, chat].reduce((n, r) => n + r.findings.length, 0);
  const buttons = (items, label) => items.map((item, i) =>
    `<button type="button" aria-pressed="${i === 0}" data-value="${item.id}">${label(item)}</button>`).join('');
  return `<!doctype html><html lang="ru"><meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="thesis-base" content="${escape(base)}"><meta name="thesis-head" content="${escape(head)}">
  <title>Тезис · Сравнение интерфейса · ${escape(head.slice(0,8))}</title>
  <style>${asset('report.css')}</style>
  <main>
    <header><span class="brand"><i aria-hidden="true"></i>Тезис <span>Desktop</span></span>
    <code>${escape(base.slice(0,8))} → ${escape(head.slice(0,8))}</code></header>
    <h1>Сравнение интерфейса</h1>
    <p class="brief">${escape(notes || 'Автор не добавил описание дизайнерского решения для этих изменений.')}</p>
    ${mergeBase !== base ? '<p class="error">Ветки разошлись. На снимках могут быть видны и изменения из основной ветки. Список файлов и проверка VINi учитывают только изменения автора PR от общего коммита.</p>' : ''}
    ${failures.length ? `<p class="error">Требуют внимания · ${escape(failures.join(' · '))}</p>` : ''}
    <div class="stats">
      <div>Различия<strong>${changed} из ${complete} пар</strong></div>
      <div>Сценарии Playwright<strong>${passed} из ${checks.length} пройдено</strong></div>
      <div>VINi · два чата<strong>${Number(chat.observations)} проверок</strong></div>
      <div>VINi · замечания<strong>${issues} <small>· Частично или без проверки: ${pending}</small></strong></div>
    </div>
    <section aria-label="Снимки интерфейса">
      <div id="tools" hidden>
        <div class="bar">
          <div role="group" aria-label="Экран" data-group="screen">${buttons(screens, s => s.title)}</div>
          <div role="group" aria-label="Размер окна" data-group="size">${buttons(sizes.map(v => ({...v, id: v.width})), v => v.width+' × '+v.height)}</div>
          <div role="group" aria-label="Тема" data-group="theme">${buttons(themes.map(id => ({ id })), v => themeName(v.id))}</div>
        </div>
        <div class="bar bottom">
          <div role="group" aria-label="Сравнение" data-group="mode">${buttons([{id:'both',t:'Рядом'},{id:'before',t:'До'},{id:'after',t:'После'},{id:'split',t:'Шторка'},{id:'changes',t:'Изменения'}], v=>v.t)}</div>
          <input type="range" min="0" max="100" value="50" aria-label="Граница до и после" hidden>
          <label class="intensity" hidden>Яркость подсветки <input type="range" min="0" max="100" value="45"></label>
        </div>
      </div>
      <div id="shots" aria-live="polite">${pairs.map(pairCard).join('')}</div>
      <p class="muted">Демоданные · VINTEO Orange · Main выключен. Сравнение исходных PNG учитывает пиксели с разницей более 16 из 255 хотя бы в одном канале RGB. Снимки в отчёте сжаты в WebP. Различие само по себе не означает ошибку.</p>
    </section>
    <h2>Проверки</h2>
    <details ${pending || issues ? 'open' : ''}><summary>VINi ${escape(version)} · Изменённые исходники <span>${sources.length}</span></summary>
    ${sources.map(r => validation(r, escape(r.file))).join('') || '<p>Нет добавленных или изменённых строк JS, TS или CSS в src для проверки.</p>'}
    </details>
    <details ${chat.findings.length || chat.pending.length ? 'open' : ''}><summary>VINi · Ассистент <span>${Number(chat.observations)}</span></summary>
    ${validation(chat, 'Общий Ассистент и Ассистент записи')}
    <p>${chat.observations ? 'Проверены взаимодействия на демоданных.' : 'Нет результатов проверки чатов.'} Доступность внешних моделей и качество распознавания речи здесь не оцениваются.</p></details>
    <details ${passed !== checks.length ? 'open' : ''}><summary>Пользовательские сценарии <span>${passed} / ${checks.length}</span></summary>
    ${checks.map(t=>reportRow(escape(t.title), t.status, `<small>${escape(t.file)} · ${Number(t.line)}</small>`)).join('') || '<p>Нет результатов Playwright.</p>'}
    </details>
    <details><summary>Коммиты и файлы <span>${files.length}</span></summary><p>До <code>${escape(base)}</code><br>После <code>${escape(head)}</code><br>Общий коммит <code>${escape(mergeBase)}</code></p>
    <pre>${escape(files.join('\n'))}</pre></details>
    <footer>Thesis Desktop · Проверка дизайна</footer>
  </main><script>${asset('controls.js')}</script></html>`;
}
