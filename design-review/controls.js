const tools = document.getElementById('tools');
const shots = document.getElementById('shots');
const range = tools.querySelector('input');
function show() {
  const values = {};
  for (const group of tools.querySelectorAll('[data-group]')) {
    values[group.dataset.group] = group.querySelector('[aria-pressed=true]').dataset.value;
  }
  for (const card of shots.children) card.hidden = card.id !== [values.screen, values.size, values.theme].join('-');
  shots.className = values.mode;
  range.hidden = values.mode !== 'split';
}
for (const button of tools.querySelectorAll('button')) {
  button.onclick = () => {
    for (const sibling of button.parentElement.children) sibling.setAttribute('aria-pressed', String(sibling === button));
    show();
  };
}
range.oninput = () => shots.style.setProperty('--line', range.value + '%');
show();
tools.hidden = false;
