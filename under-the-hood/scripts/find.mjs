// Literal matches are leads. Verify every call and every reuse decision in the source.
import { parseArgs } from 'node:util';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, renameSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { git, repository, revision, outside } from './git.mjs';

const ignored =
  /(^|\/)(node_modules|dist|vendor|target|out|build|generated|__pycache__|\.next|coverage|third_party)(\/|$)|\.min\.|\.pb\.go$|\.gen\./;
const source =
  /\.(?:[cm]?[jt]sx?|css|vue|svelte|go|pyi?|php|rb|rs|java|kt[s]?|cs|fs|scala|swift|m|mm|c|cc|cpp|h|hpp|lua|sql|graphql|proto|exs?|erl|clj|dart|zig|sh|html|tf|yaml|yml|toml|gradle)$/i;
const isTest = /(^|[._/-])(tests?|specs?|__tests__|fixtures?)([._/-]|$)|Test\.java$/i;
const entry = /(^|\/)(main|index|server|app|router|routes|cli|worker|__main__)\.[^.]+$/i;
const manifest =
  /(^|\/)(README\.md|package\.json|go\.mod|Cargo\.toml|pyproject\.toml|pom\.xml|Gemfile|Dockerfile|Makefile)$/i;

function main() {
  const options = Object.fromEntries(
    ['repo', 'base', 'head', 'scope', 'cache-dir'].map((k) => [k, { type: 'string' }]),
  );
  const { values: opt, positionals } = parseArgs({ options, allowPositionals: true });
  const terms = [...new Set(positionals.map((x) => x.toLowerCase()))].sort();
  if (terms.length > 12 || terms.some((x) => !x.trim() || x.length > 100 || /[\x00-\x1f]/.test(x)))
    throw new Error('Use up to 12 short, literal search terms.');
  const root = repository(opt.repo || '.');
  const head = revision(root, opt.head || 'HEAD');
  const base = opt.base && revision(root, opt.base);
  const fork = base && git(root, ['merge-base', base, head]).trim();
  const diff = fork
    ? git(root, ['diff', '--name-only', '-z', '--no-renames', '--no-ext-diff', fork, head, '--'])
    : '';
  const changed = new Set(diff.split('\0').filter(Boolean));
  const scope = opt.scope?.replace(/^\.\//, '').replace(/\/$/, '');
  const inFocus = (path) => (scope ? path === scope || path.startsWith(scope + '/') : changed.has(path));
  const files = new Map(),
    landmarks = [];
  for (const row of git(root, ['ls-tree', '-rz', head]).split('\0')) {
    if (!row.startsWith('100')) continue;
    const [meta, ...rest] = row.split('\t');
    const path = rest.join('\t');
    if (ignored.test(path) || /[\x00-\x1f]/.test(path)) continue;
    if (manifest.test(path) || entry.test(path)) landmarks.push(path);
    if (source.test(path)) files.set(path, meta.split(' ')[2]);
  }
  const report = {
    head,
    base,
    mergeBase: fork,
    changedCount: changed.size,
    changed: [...changed].slice(0, 60),
    landmarks: landmarks.slice(0, 32),
    sourceFiles: files.size,
  };
  if (!terms.length) return report;

  let cache,
    old = {};
  if (opt['cache-dir']) {
    const key = createHash('sha256')
      .update(JSON.stringify([1, root, terms]))
      .digest('hex');
    cache = outside(root, join(realpathSync(opt['cache-dir']), 'uth-' + key + '.json'));
    try {
      old = JSON.parse(readFileSync(cache, 'utf8'));
    } catch (e) {
      if (e.code !== 'ENOENT' && !(e instanceof SyntaxError)) throw e;
    }
  }
  // A changed or renamed path only needs scanning if its Git blob is new.
  const byId = new Map(),
    fresh = [];
  for (const [path, id] of files) {
    if (byId.has(id)) continue;
    const hit = old?.[id];
    if (
      Array.isArray(hit) &&
      hit.length === terms.length &&
      hit.every(
        (arr) =>
          Array.isArray(arr) && arr.length <= 3 && arr.every((n) => Number.isSafeInteger(n) && n > 0),
      )
    ) {
      byId.set(id, hit);
    } else {
      byId.set(
        id,
        terms.map(() => []),
      );
      fresh.push(path);
    }
  }
  // Bounded arguments keep searches usable on Windows and large checkouts.
  for (let i = 0; i < fresh.length; ) {
    const paths = [];
    let length = 0;
    while (i < fresh.length && length < 16000 && paths.length < 180) {
      const file = fresh[i++];
      paths.push(file);
      length += file.length + 3;
    }
    const found = git(
      root,
      [
        'grep',
        '--no-textconv',
        '-I',
        '-n',
        '-z',
        '-i',
        '-o',
        '-F',
        ...terms.flatMap((t) => ['-e', t]),
        head,
        '--',
        ...paths,
      ],
      true,
    );
    for (const row of found.split('\n')) {
      if (!row) continue;
      const [name, line, word] = row.split('\0');
      const id = files.get(name.slice(head.length + 1));
      const bucket = byId.get(id)?.[terms.indexOf(word?.toLowerCase())];
      if (bucket && bucket.length < 3 && !bucket.includes(+line)) bucket.push(+line);
    }
  }
  if (cache) {
    const tmp = cache + '.' + process.pid;
    writeFileSync(tmp, JSON.stringify(Object.fromEntries(byId)), { flag: 'wx', mode: 0o600 });
    renameSync(tmp, cache);
  }
  const groups = { focus: [], elsewhere: [], tests: [] };
  for (const [path, id] of files) {
    const hits = byId.get(id);
    const lines = Object.fromEntries(
      terms.flatMap((term, i) => (hits[i].length ? [[term, hits[i]]] : [])),
    );
    if (!Object.keys(lines).length) continue;
    const group = isTest.test(path) ? 'tests' : inFocus(path) ? 'focus' : 'elsewhere';
    groups[group].push({ path, lines });
  }
  report.scannedBlobs = fresh.length;
  report.reusedBlobs = byId.size - fresh.length;
  for (const [group, rows] of Object.entries(groups)) {
    rows.sort(
      (a, b) =>
        Object.keys(b.lines).length - Object.keys(a.lines).length || a.path.localeCompare(b.path),
    );
    report[group] = { total: rows.length, matches: rows.slice(0, 12) };
  }
  return report;
}
try {
  console.log(JSON.stringify(main(), null, 2));
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
