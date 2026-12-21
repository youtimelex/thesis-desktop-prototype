import { readFileSync } from 'node:fs';
import { sizes, themes } from './matrix.mjs';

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

function pairState(pair) {
  if (pair.missing) return 'missing';
  if (!pair.changed) return 'same';
  return pair.expected === false ? 'unexpected' : 'changed';
}

// Keep the initial review order available in the static preview without scripts.
const priority = { unexpected: 0, changed: 1, same: 2, missing: 3 };

function pairCard(pair, experiment) {
  const { key, id, title, width, height, theme, changed, missing, state } = pair;
  const description = escape(`${title} · ${width} × ${height} · ${themeName(theme)}`);
  const before = experiment ? 'До · VINi ' + escape(experiment.from) : 'До';
  const after = experiment ? 'После · VINi ' + escape(experiment.to) : 'После';
  const share = changed / (width * height) * 100;
  const percent = share < 0.01 ? '&lt; 0,01' : share.toLocaleString('ru-RU', { maximumFractionDigits: 2 });
  const result = missing ? 'Нет пары' : changed
    ? `Отличия · ${changed.toLocaleString('ru-RU')} из ${(width * height).toLocaleString('ru-RU')} пикселей (${percent}%)`
    : 'Различий не найдено';
  const highlight = !missing && changed && pair.mask;
  return `<article id="${escape(key)}" data-screen="${escape(id)}" data-size="${width}" data-theme="${escape(theme)}" data-state="${state}">
    <div class="label"><strong>${description}</strong><span>${state === 'unexpected' ? '<b class="badge warn">Вне плана</b> ' : ''}${result}</span></div>
    ${missing ? '<p>Проверьте журнал Playwright для этого экрана.</p>' : `
    ${highlight ? '<p class="legend">На снимке «После» выделены изменения, включая сдвиги и места удалённых элементов.</p>' : ''}
    <div class="images">
      <figure><figcaption>${before}</figcaption><img loading="lazy" src="${escape(pair.before)}" width="${width}" height="${height}" alt="${before} · ${description}"></figure>
      <figure><figcaption>${after}</figcaption><img loading="lazy" src="${escape(pair.after)}" width="${width}" height="${height}" alt="${after} · ${description}">
        ${highlight ? `<img class="mask" loading="lazy" src="${escape(pair.mask)}" width="${width}" height="${height}" alt="">` : ''}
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

export function render({ base, mergeBase = base, head, notes, files, pairs, checks, vini, failures, experiment }) {
  const { chat, sources, version } = vini;
  const heading = experiment ? 'Обновление VINi' : 'Сравнение интерфейса';
  const before = experiment?.control || base;
  const cards = pairs.map(pair => ({ ...pair, state: pairState(pair) }))
    .sort((a, b) => priority[a.state] - priority[b.state]);
  const missing = cards.filter(p => p.state === 'missing').length;
  const complete = cards.length - missing;
  const changed = cards.filter(p => !p.missing && p.changed).length;
  const unexpected = cards.filter(p => p.state === 'unexpected').length;
  const builds = experiment?.builds;
  const screens = [...new Map(cards.map(p => [p.id, p])).values()].map(({ id, title }) => {
    const items = cards.filter(p => p.id === id);
    const count = items.filter(p => !p.missing && p.changed).length;
    const absent = items.filter(p => p.missing).length;
    const outside = items.filter(p => p.state === 'unexpected').length;
    const label = `${title} · Различия ${count} · Вне плана ${outside} · Нет пары ${absent}`;
    return { id, title, label, badge: (count || '') + (absent ? ' !' : ''),
      state: outside ? 'unexpected' : absent ? 'missing' : count ? 'changed' : 'same' };
  });
  const passed = checks.filter(t => t.status === 'passed').length;
  const pending = [...sources, chat].filter(r => r.pending.length || ['partial', 'not-checked'].includes(r.status)).length;
  const issues = [...sources, chat].reduce((n, r) => n + r.findings.length, 0);
  const buttons = (items, label) => items.map((item, i) =>
    `<button type="button" aria-pressed="${i === 0}" data-value="${escape(item.id)}"${item.count === 0 ? ' disabled' : ''}${item.state ? ` data-state="${item.state}" title="${escape(item.label)}"` : ''}>${label(item)}</button>`).join('');
  const filters = [
    { id: 'all', title: 'Все пары', count: cards.length },
    { id: 'changed', title: 'Только изменённые', count: changed },
    { id: 'unexpected', title: 'Вне плана', count: unexpected },
    ...(missing ? [{ id: 'missing', title: 'Нет пары', count: missing }] : []),
  ];
  return `<!doctype html><html lang="ru"><meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="thesis-base" content="${escape(base)}"><meta name="thesis-head" content="${escape(head)}">
  ${experiment ? `<meta name="thesis-control" content="${escape(before)}">` : ''}
  <title>Тезис · ${heading} · ${escape(head.slice(0,8))}</title>
  <style>${asset('report.css')}</style>
  <main>
    <header><span class="brand"><i aria-hidden="true"></i>Тезис <span>Desktop</span></span>
    <code>${escape(before.slice(0,8))} → ${escape(head.slice(0,8))}</code></header>
    <h1>${heading}${experiment ? ` <span>${escape(experiment.from)} → ${escape(experiment.to)}</span>` : ''}</h1>
    ${experiment ? `<p>На снимке «До» — контрольный коммит <code>${escape(before.slice(0,8))}</code>. В обеих сборках один и тот же интерфейс.</p>` : ''}
    <p class="brief">${escape(notes || 'Автор не добавил описание дизайнерского решения для этих изменений.')}</p>
    ${builds ? `<p><strong>${builds.identical ? 'Файлы приложения совпадают побайтно' : 'Файлы приложения различаются'}</strong> · До — ${builds.before}, после — ${builds.after}.${builds.identical && changed ? ' При одинаковых файлах на снимки могут влиять состояние экрана и отрисовка браузера.' : ''}</p>` : ''}
    ${mergeBase !== base ? `<p class="error">Ветки разошлись. ${experiment ? '' : 'На снимках могут быть видны и изменения из основной ветки. '}Список файлов и проверка VINi учитывают только изменения автора PR от общего коммита.</p>` : ''}
    ${failures.length ? `<p class="error">Требуют внимания · ${escape(failures.join(' · '))}</p>` : ''}
    <div class="stats">
      <div>Различия<strong>${changed} из ${complete} пар</strong>${missing ? `<small class="incomplete">Нет пары · ${missing}</small>` : ''}</div>
      <div>Сценарии Playwright<strong>${passed} из ${checks.length} пройдено</strong></div>
      <div>Проверки VINi · два чата<strong>${Number(chat.observations)}</strong></div>
      <div>VINi · замечания<strong>${issues} <small>· Частично или без проверки: ${pending}</small></strong></div>
    </div>
    <section aria-label="Снимки интерфейса">
      <div id="tools" hidden>
        <div class="bar">
          <div role="group" aria-label="Фильтр пар" data-group="filter">${buttons(filters, f => `${f.title} <b>${f.count}</b>`)}</div>
          <nav aria-label="Переход по парам">
            <button type="button" data-step="-1" aria-label="Предыдущая пара">←</button>
            <output id="position"></output>
            <button type="button" data-step="1" aria-label="Следующая пара">→</button>
          </nav>
        </div>
        <div role="group" aria-label="Экран" data-group="screen">${buttons(screens, s => escape(s.title) + (s.badge ? `<b>${s.badge}</b>` : ''))}</div>
        <div class="bar bottom">
          <div role="group" aria-label="Размер окна" data-group="size">${buttons(sizes.map(v => ({...v, id: v.width})), v => v.width+' × '+v.height)}</div>
          <div role="group" aria-label="Тема" data-group="theme">${buttons(themes.map(id => ({ id })), v => themeName(v.id))}</div>
          <div role="group" aria-label="Сравнение" data-group="mode">${buttons([{id:'both',t:'Рядом'},{id:'before',t:'До'},{id:'after',t:'После'},{id:'split',t:'Шторка'},{id:'changes',t:'Изменения'}], v=>v.t)}</div>
          <input type="range" min="0" max="100" value="50" aria-label="Граница до и после" hidden>
          <label class="intensity" hidden>Яркость подсветки <input type="range" min="0" max="100" value="45"></label>
        </div>
      </div>
      <div id="shots" aria-live="polite">${cards.map(p => pairCard(p, experiment)).join('') || '<p>Нет снимков для сравнения.</p>'}</div>
      <p class="muted">«Вне плана» — отличия на экране, который не планировали менять. Они требуют просмотра и сами по себе не означают ошибку.</p>
      <p class="muted">Демоданные · VINTEO Orange · Main выключен. Сравнение исходных PNG учитывает пиксели с разницей более 16 из 255 хотя бы в одном канале RGB. Снимки в отчёте сжаты в WebP.</p>
    </section>
    <h2>${experiment ? 'Проверки всего PR' : 'Проверки'}</h2>
    ${experiment ? '<p>Сценарии Playwright и проверка чатов выполнены на сборке «После». В списке файлов и проверке исходников учтены изменения всего PR.</p>' : ''}
    <details ${pending || issues ? 'open' : ''}><summary>VINi ${escape(version)} · Изменённые исходники <span>${sources.length}</span></summary>
    ${sources.map(r => validation(r, escape(r.file))).join('') || '<p>Нет добавленных или изменённых строк JS, TS или CSS в src для проверки.</p>'}
    </details>
    <details ${chat.findings.length || chat.pending.length ? 'open' : ''}><summary>VINi · Ассистент <span>${Number(chat.observations)}</span></summary>
    ${validation(chat, 'Общий Ассистент и Ассистент записи')}
    <p>${chat.observations ? 'Проверены взаимодействия на демоданных.' : 'Нет результатов проверки чатов.'} Доступность внешних моделей и качество распознавания речи здесь не оцениваются.</p></details>
    <details ${passed !== checks.length ? 'open' : ''}><summary>Пользовательские сценарии <span>${passed} / ${checks.length}</span></summary>
    ${checks.map(t=>reportRow(escape(t.title), t.status, `<small>${escape(t.file)} · ${Number(t.line)}</small>`)).join('') || '<p>Нет результатов Playwright.</p>'}
    </details>
    <details><summary>Коммиты и файлы${experiment ? ' всего PR' : ''} <span>${files.length}</span></summary><p>${experiment ? `Контрольный коммит · До · VINi ${escape(experiment.from)} <code>${escape(before)}</code><br>После · VINi ${escape(experiment.to)} <code>${escape(head)}</code><br>База PR <code>${escape(base)}</code>` : `До <code>${escape(base)}</code><br>После <code>${escape(head)}</code>`}<br>Общий коммит <code>${escape(mergeBase)}</code></p>
    <pre>${escape(files.join('\n'))}</pre></details>
    <footer>Thesis Desktop · Проверка дизайна</footer>
  </main><script>${asset('controls.js')}</script></html>`;
}
