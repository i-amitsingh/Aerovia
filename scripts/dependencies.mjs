import { readFileSync, writeFileSync } from 'node:fs';
const packages = new Map();
for (const [area, file] of [
  ['Workspace', 'package.json'],
  ['API', 'apps/api/package.json'],
  ['Web', 'apps/web/package.json'],
]) {
  const manifest = JSON.parse(readFileSync(file, 'utf8'));
  for (const scope of ['dependencies', 'devDependencies']) {
    for (const name of Object.keys(manifest[scope] ?? {})) {
      const usage = packages.get(name) ?? [];
      usage.push(area + (scope === 'devDependencies' ? ' dev' : ''));
      packages.set(name, usage);
    }
  }
}
const section = readFileSync('pnpm-lock.yaml', 'utf8')
  .split('\npackages:\n')[1]
  .split('\nsnapshots:\n')[0];
const rows = section
  .split('\n')
  .filter((line) => /^  \S.*:$/.test(line))
  .map((line) => {
    const spec = line.trim().slice(0, -1).replaceAll("'", '');
    const split = spec.lastIndexOf('@');
    if (split < 1) throw Error('Unknown lockfile entry');
    const name = spec.slice(0, split),
      version = spec.slice(split + 1);
    return (
      '| [' +
      name +
      '](https://www.npmjs.com/package/' +
      name +
      '/v/' +
      version +
      ') | ' +
      version +
      ' | ' +
      (packages.get(name)?.join(', ') ?? 'Transitive') +
      ' |'
    );
  });
if (!rows.length) throw Error('Empty package inventory');
writeFileSync(
  'docs/DEPENDENCIES.md',
  '# AeroVia dependency inventory\n\n' +
    rows.length +
    ' locked package versions. Regenerate with `node scripts/dependencies.mjs`. Optional platform packages may be present even when unused on a specific host. These are package references, not external network calls made during checkout.\n\n| npm package | Version | Declared by |\n| --- | --- | --- |\n' +
    rows.join('\n') +
    '\n',
);
