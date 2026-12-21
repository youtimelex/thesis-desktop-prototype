export const screens = [
  { id: 'home', title: 'Главная', route: 'home', ready: '.home-preparation button' },
  { id: 'records', title: 'Все записи', route: 'records', ready: '.record-row' },
  { id: 'summary', title: 'Карточка записи', route: 'records/team-sync/summary?area=project', ready: '.summary-card .markdown' },
  { id: 'recorder', title: 'Диктофон · пауза', route: 'records', ready: '.record-row' },
  { id: 'assistant', title: 'Ассистент', route: 'assistant/dialog-decisions', ready: '.assistant-composer' },
  { id: 'spaces', title: 'Пространства', route: 'spaces', ready: '.workspace-catalogue-row' },
  { id: 'appearance', title: 'Оформление', route: 'settings/appearance', ready: '.settings-panel' },
  { id: 'menu', title: 'Меню сортировки', route: 'records', ready: '.record-row' },
  { id: 'popover', title: 'Выбор пространства', route: 'recorder/draft-first', ready: '.dictaphone-destination' },
  { id: 'empty', title: 'Пустой поиск', route: 'records', ready: '.record-row' },
  { id: 'dialog', title: 'Новое пространство', route: 'spaces', ready: '.workspace-catalogue-row' },
];
export const sizes = [{ width: 1920, height: 1080 }, { width: 1024, height: 800 }];
export const themes = ['dark', 'light'];
export const matrix = screens.flatMap(screen => sizes.flatMap(viewport => themes.map(theme => ({
  ...screen, ...viewport, theme, key: [screen.id, viewport.width, theme].join('-'),
}))));
