import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';

const scripts = fileURLToPath(new URL('../under-the-hood/scripts/', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'uth-test-')),
  repo = join(dir, 'shop');
after(() => rmSync(dir, { recursive: true, force: true }));
mkdirSync(repo);
const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
const run = (name, ...args) =>
  execFileSync(process.execPath, [join(scripts, name + '.mjs'), '--repo', repo, ...args], {
    encoding: 'utf8',
    stdio: 'pipe',
  });
const find = (...args) => JSON.parse(run('find', ...args));
const put = (file, data) => writeFileSync(join(repo, file), data);

git('init', '-q', '-b', 'main');
git('config', 'user.email', 'test@example.invalid');
git('config', 'user.name', 'Test');
git('config', 'commit.gpgsign', 'false');
put('store.ts', 'export const price = (market, sku) => index.get(market)?.get(sku) ?? null\n');
put('legacy.ts', 'export const getPrice = sku => prices.get(sku)\n');
put('store.test.ts', 'assert.equal(price("A", "10"), 0)\n');
put('cache.go', 'package cache\nfunc Increment() {}\n');
put('old.go', 'package cache\n');
put('two words.ts', 'const key = "data"\n');
put('index.ts', '// base\n');
git('add', '.');
git('commit', '-qm', 'base');
const base = git('rev-parse', 'HEAD');
git('switch', '-qc', 'feature');
put(
  'index.ts',
  'export const getPrice = (market, sku) => rows.find(r => r.sku === sku && r.market === market)?.price ?? null\n',
);
git('rm', '-q', 'old.go');
git('commit', '-qam', 'change');
const head = git('rev-parse', 'HEAD');
git('switch', '-q', 'main');
put('next.ts', 'export const other = 1\n');
git('add', '.');
git('commit', '-qm', 'later');
git('switch', '-q', 'feature');

test('compares from the merge base and surfaces untouched candidates, tests and deletions', () => {
  const r = find('--base', 'main', '--head', 'feature', 'market', 'sku', 'price');
  assert.equal(r.mergeBase, base);
  assert.equal(r.head, head);
  assert.deepEqual(r.changed, ['index.ts', 'old.go']);
  assert.equal(r.focus.matches[0].path, 'index.ts');
  assert.deepEqual(
    r.elsewhere.matches.map((x) => x.path),
    ['store.ts', 'legacy.ts'],
  );
  assert.equal(r.tests.matches[0].path, 'store.test.ts');
  assert.ok(!JSON.stringify(r).includes('rows.find'));
});
test('finds scoped Go lines, caches unchanged blobs, and ignores working edits', () => {
  const search = (ref) => find('--head', ref, '--cache-dir', dir, '--scope', 'cache.go', 'increment');
  const old = search(base),
    next = search(head);
  assert.deepEqual(old.focus.matches[0].lines.increment, [2]);
  assert.equal(next.scannedBlobs, 1);
  assert.equal(search(head).scannedBlobs, 0);
  assert.ok(next.reusedBlobs > 0);
  assert.equal(find('absentSymbol').elsewhere.total, 0);
  assert.ok(find().landmarks.includes('index.ts'));
  assert.throws(() => find('--cache-dir', repo, 'sku'), /outside/);
  assert.throws(() => find('--base', 'missing-branch', 'sku'));
});
const input = join(dir, 'model.json');
function render(model, name = 'view.html', args = []) {
  writeFileSync(input, JSON.stringify(model));
  const path = join(dir, name);
  run('render', ...args, input, path);
  return readFileSync(path, 'utf8');
}
const model = {
  title: 'Can we reuse the index?',
  revision: head,
  finding: 'Match on both market and SKU.',
  views: [
    {
      name: 'Delivery',
      tone: 'reuse',
      steps: ['Find shop', 'Read price'],
      result: 'Free items keep their price of zero.',
      sources: ['Quote', 'Old file'],
    },
  ],
  sources: [
    { id: 'Quote', path: 'store.ts', start: 1 },
    { id: 'Old file', path: 'old.go', start: 1, revision: base },
  ],
};
test('offline flow validates both revisions, escapes text and refuses overwrite', () => {
  const adjusted = { ...model, title: '</title><img src=x> {{views}}' };
  const page = render(adjusted, 'flow.html', ['--github', 'example/shop']);
  assert.ok(page.includes('&lt;/title&gt;&lt;img src=x&gt; {{views}}'));
  assert.ok(page.includes('/blob/' + base + '/old.go#L1'));
  assert.ok(page.includes('/blob/' + head + '/store.ts#L1'));
  assert.ok(!page.includes('<script src='));
  assert.throws(() => render(adjusted, 'flow.html'), /EEXIST/);
  assert.throws(() => render(model, 'shop/view.html'), /outside/);
});
test('invalid evidence, too much text and ambiguous diagrams fail explicitly', () => {
  for (const patch of [
    { start: 0 },
    { end: 99 },
    { path: 'missing.ts' },
    { path: '../store.ts' },
    { path: '.env' },
  ]) {
    assert.throws(() =>
      render({ ...model, sources: [{ ...model.sources[0], ...patch }, model.sources[1]] }),
    );
  }
  assert.throws(() => render({ ...model, finding: 'x'.repeat(181) }), /Finding/);
  assert.throws(() => render({ ...model, views: [{ ...model.views[0], events: [] }] }), /either/);
  assert.throws(() => render({ ...model, sources: [model.sources[0]] }), /Unknown source/);
  assert.throws(() => render(model, 'bad.html', ['--github', 'https://example.org']), /GitHub/);
});
test('simulations and working files have explicit labels and no remote link', () => {
  put('local.ts', 'one\ntwo\n');
  try {
    const page = render(
      {
        ...model,
        revision: 'WORKTREE',
        sources: [{ id: 'New code', path: 'local.ts', start: 2 }],
        views: [
          {
            name: 'Race',
            sources: ['New code'],
            simulated: true,
            events: [
              { actor: 'A', action: 'Read 1' },
              { actor: 'B', action: 'Write 2' },
            ],
            result: 'An example.',
          },
        ],
        check: { question: 'What does A see?', answer: 'One.' },
      },
      'local.html',
      ['--github', 'example/shop'],
    );
    assert.match(page, /Simulation/);
    assert.match(page, /working tree/);
    assert.ok(!page.includes('github.com'));
  } finally {
    rmSync(join(repo, 'local.ts'));
  }
  assert.equal(git('status', '--porcelain'), '');
});
