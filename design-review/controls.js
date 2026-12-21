const tools = document.getElementById('tools');
const shots = document.getElementById('shots');
const range = tools.querySelector('.bottom > input');
const intensity = tools.querySelector('.intensity');
const opacity = intensity.querySelector('input');
const stepButtons = tools.querySelectorAll('[data-step]');
const cards = Array.from(shots.querySelectorAll('article'));
const changed = card => ['unexpected', 'changed'].includes(card.dataset.state);
let selection = cards;
let current = cards[0];
let mode = 'both';
let filter = 'all';

function show() {
  const view = { ...current.dataset, mode, filter };
  for (const card of cards) card.hidden = card !== current;
  for (const button of tools.querySelectorAll('[data-value]')) {
    const group = button.parentElement.dataset.group;
    const value = button.dataset.value;
    button.setAttribute('aria-pressed', String(value === view[group]));
    if (group === 'screen') button.hidden = !selection.some(card => card.dataset.screen === value);
    if (group === 'size' || group === 'theme') {
      button.disabled = !selection.some(card => card.dataset.screen === view.screen && card.dataset[group] === value);
    }
    if (group === 'mode') button.disabled = view.state === 'missing';
  }
  for (const button of stepButtons) button.disabled = selection.length < 2;
  tools.querySelector('output').textContent = (selection.indexOf(current) + 1) + ' из ' + selection.length;
  shots.className = mode;
  range.hidden = mode !== 'split' || view.state === 'missing';
  intensity.hidden = mode !== 'changes' || !current.querySelector('.mask');
}

for (const button of stepButtons) {
  button.onclick = () => {
    const next = selection.indexOf(current) + Number(button.dataset.step);
    current = selection[(next + selection.length) % selection.length];
    show();
  };
}

for (const button of tools.querySelectorAll('[data-value]')) {
  button.onclick = () => {
    if (button.getAttribute('aria-pressed') === 'true') return;
    const group = button.parentElement.dataset.group;
    const value = button.dataset.value;
    if (group === 'mode') {
      mode = value;
    } else if (group === 'filter') {
      filter = value;
      selection = cards.filter(card => filter === 'all' || (filter === 'changed' ? changed(card) : card.dataset.state === filter));
      if (!selection.includes(current)) current = selection[0];
    } else {
      const { screen, size, theme } = current.dataset;
      const matches = selection.filter(card => card.dataset[group] === value &&
        (group === 'screen' || card.dataset.screen === screen));
      // When switching screens, show an unplanned or changed pair first if present.
      const preferred = matches.find(card =>
        (group !== 'screen' || card.dataset.state === matches[0].dataset.state) &&
        (group === 'size' || card.dataset.size === size) &&
        (group === 'theme' || card.dataset.theme === theme));
      current = preferred || matches[0];
    }
    show();
  };
}
range.oninput = () => shots.style.setProperty('--line', range.value + '%');
opacity.oninput = () => shots.style.setProperty('--opacity', opacity.value / 100);
if (current) {
  show();
  tools.hidden = false;
}
