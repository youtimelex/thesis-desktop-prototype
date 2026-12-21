import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { screens } from './matrix.mjs';

const packages = ['@vini-ds/ui', '@vini-ds/tokens', '@vini-ds/agent'];

// Keep both sets of screenshots even when VINi produced identical client assets.
export function compareBuilds(control, current) {
  const files = dir => readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter(entry => !entry.isDirectory())
    .map(entry => {
      if (!entry.isFile()) throw Error('В сборке есть нестандартный файл');
      return relative(dir, join(entry.parentPath, entry.name));
    }).sort();
  const before = files(control);
  const after = files(current);
  if (!before.includes('index.html') || !after.includes('index.html')) throw Error('Нет index.html в сборке');
  const identical = isDeepStrictEqual(before, after) &&
    after.every(file => readFileSync(join(control, file)).equals(readFileSync(join(current, file))));
  return { identical, before: before.length, after: after.length };
}

export function withPlan(pairs, expectedScreens) {
  if (!Array.isArray(expectedScreens) || !expectedScreens.every(id => screens.some(s => s.id === id))) {
    throw Error('Проверьте список экранов в design-review/plan.json');
  }
  return pairs.map(pair => ({ ...pair, expected: expectedScreens.includes(pair.id) }));
}

// Exclude only the three VINi packages. Other changes, including transitive
// dependency updates, would make it impossible to attribute a difference to VINi.
export function installation(dir) {
  const json = file => JSON.parse(readFileSync(join(dir, file), 'utf8'));
  const manifest = json('package.json');
  const lock = json('package-lock.json');
  const version = manifest.dependencies[packages[0]];
  for (const name of packages) {
    const type = name === '@vini-ds/agent' ? 'devDependencies' : 'dependencies';
    const path = 'node_modules/' + name;
    const installed = json(path + '/package.json');
    if (!version || installed.name !== name || installed.version !== version ||
        manifest[type][name] !== version || lock.packages[''][type][name] !== version ||
        lock.packages[path]?.version !== version) {
      throw Error('Версии VINi в сборке и lock-файле не совпадают · ' + name);
    }
    delete manifest[type][name];
    delete lock.packages[''][type][name];
    delete lock.packages[path];
  }
  return { version, manifest, lock };
}

export function verifyExperiment(control, before, after) {
  if (before.version === after.version) throw Error('Выберите две разные версии VINi');
  if (!isDeepStrictEqual(before.manifest, after.manifest) || !isDeepStrictEqual(before.lock, after.lock)) {
    throw Error('В контрольной сборке отличаются зависимости или команды помимо VINi');
  }
  return { control, from: before.version, to: after.version };
}
