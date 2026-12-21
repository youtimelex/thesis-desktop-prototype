export const screens = [
  { id: 'home', title: 'Главная', route: 'home', ready: '.home-preparation button' },
  { id: 'records', title: 'Все записи', route: 'records', ready: '.record-row' },
  { id: 'summary', title: 'Карточка записи', route: 'records/team-sync/summary?area=project', ready: '.summary-card .markdown' },
];
export const sizes = [{ width: 1920, height: 1080 }, { width: 1024, height: 800 }];
export const themes = ['dark', 'light'];
export const matrix = screens.flatMap(screen => sizes.flatMap(viewport => themes.map(theme => ({
  ...screen, ...viewport, theme, key: [screen.id, viewport.width, theme].join('-'),
}))));
