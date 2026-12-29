// Render only plain text and checked Git references. No templates or URLs from input.
import { readFileSync, writeFileSync, realpathSync, lstatSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { git, repository, revision, outside } from './git.mjs';

function requireThat(ok, message) {
  if (!ok) throw new Error(message);
}
function plain(value, max, label) {
  requireThat(
    typeof value === 'string' &&
      value.trim() &&
      value.length <= max &&
      !/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/u.test(value),
    label + ' needs 1–' + max + ' plain characters.',
  );
  return value.trim();
}
function fields(obj, allowed) {
  requireThat(obj && typeof obj === 'object' && !Array.isArray(obj), 'Expected an object.');
  for (const key of Object.keys(obj)) requireThat(allowed.includes(key), 'Unknown field: ' + key);
}
function list(arr, min, max, name) {
  requireThat(
    Array.isArray(arr) && arr.length >= min && arr.length <= max,
    name + ' needs ' + min + '–' + max + ' entries.',
  );
  return arr;
}
function escape(str) {
  return str
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function sources(root, data, github) {
  const refs = new Map(),
    bodies = new Map();
  const main = data.revision === 'WORKTREE' ? data.revision : revision(root, data.revision || 'HEAD');
  if (github)
    requireThat(
      /^[a-z0-9][a-z0-9-]*\/[a-z0-9_.-]+$/i.test(github) && !/\/\.{1,2}$/.test(github),
      'Expected GitHub owner/repository.',
    );
  for (const s of list(data.sources, 1, 18, 'sources')) {
    fields(s, ['id', 'path', 'start', 'end', 'revision']);
    const id = plain(s.id, 42, 'Source name');
    requireThat(!refs.has(id), 'Duplicate source: ' + id);
    const file = plain(s.path, 480, 'Source path');
    requireThat(
      !/[\\:]/.test(file) &&
        file.split('/').every((x) => x && !['.', '..', '.git'].includes(x.toLowerCase())),
      'Use a repository-relative source path.',
    );
    requireThat(
      !/(^|\/)(\.env(\..*)?|id_rsa|id_ed25519|\.npmrc|\.netrc|[^/]+\.(pem|key|p12))$/i.test(file),
      'Skip private configuration and key files.',
    );
    const ref = s.revision === 'WORKTREE' ? 'WORKTREE' : s.revision ? revision(root, s.revision) : main;
    const key = ref + ':' + file;
    if (!bodies.has(key)) {
      let text;
      if (ref === 'WORKTREE') {
        const path = join(root, file);
        requireThat(relative(root, realpathSync(path)).split(sep).join('/') === file, 'Skip symlinks.');
        const stat = lstatSync(path);
        requireThat(stat.isFile() && stat.size <= 4e6, 'Expected a small source file.');
        text = readFileSync(path, 'utf8');
      } else {
        const meta = git(root, ['ls-tree', '-z', ref, '--', file]);
        requireThat(
          meta.startsWith('100') && Number(git(root, ['cat-file', '-s', key])) <= 4e6,
          'Missing or oversized source: ' + key,
        );
        text = git(root, ['cat-file', 'blob', key]);
      }
      requireThat(!text.includes('\0'), 'Skip binary sources.');
      bodies.set(key, text ? text.replace(/\n$/, '').split('\n').length : 0);
    }
    const start = s.start,
      end = s.end ?? start;
    requireThat(
      Number.isInteger(start) &&
        Number.isInteger(end) &&
        start >= 1 &&
        end >= start &&
        end <= bodies.get(key),
      'Invalid line range in ' + file,
    );
    const lines = 'L' + start + (start === end ? '' : '-L' + end);
    const address =
      github && ref !== 'WORKTREE'
        ? 'https://github.com/' +
          github +
          '/blob/' +
          ref +
          '/' +
          file.split('/').map(encodeURIComponent).join('/') +
          '#' +
          lines
        : '';
    const place = escape(file) + '#' + lines;
    const anchor = address
      ? '<a href="' + escape(address) + '" rel="noopener noreferrer" target="_blank">' + place + '</a>'
      : place;
    refs.set(
      id,
      '<li><b>' +
        escape(id) +
        '</b><span>' +
        anchor +
        ' · ' +
        (ref === 'WORKTREE' ? 'working tree' : ref.slice(0, 8)) +
        '</span></li>',
    );
  }
  return refs;
}

function makeView(view, index, refs) {
  fields(view, ['name', 'tone', 'result', 'steps', 'events', 'simulated', 'sources']);
  requireThat(['flow', 'risk', 'reuse'].includes(view.tone || 'flow'), 'Invalid tone.');
  requireThat(
    view.simulated === undefined || typeof view.simulated === 'boolean',
    'simulated must be boolean.',
  );
  const ids = new Set(list(view.sources, 1, 6, 'View sources'));
  for (const id of ids) requireThat(refs.has(id), 'Unknown source ' + id);
  const result = escape(plain(view.result, 90, 'Outcome'));
  requireThat(Boolean(view.steps) !== Boolean(view.events), 'Pick either steps or events.');
  const attr = 'id="view-' + index + '" class="view ' + (view.tone || 'flow') + '"';
  let diagram;
  if (view.steps) {
    const nodes = list(view.steps, 2, 5, 'steps').map(
      (label, i) => '<li data-step="' + i + '">' + escape(plain(label, 26, 'Step')) + '</li>',
    );
    diagram = '<ol class="route" aria-label="Request path">' + nodes.join('') + '</ol>';
  } else {
    const events = list(view.events, 2, 6, 'events');
    const actors = [...new Set(events.map((e) => plain(e.actor, 16, 'Actor')))];
    requireThat(actors.length === 2 || actors.length === 3, 'A timeline needs two or three actors.');
    const heads = actors.map((name) => '<th scope="col">' + escape(name) + '</th>').join('');
    const rows = events.map((event, i) => {
      fields(event, ['actor', 'action']);
      const message = escape(plain(event.action, 24, 'Event'));
      return (
        '<tr data-step="' +
        i +
        '"><th scope="row">' +
        (i + 1) +
        '</th>' +
        actors
          .map(
            (name) =>
              '<td>' + (name === event.actor.trim() ? '<span>' + message + '</span>' : '') + '</td>',
          )
          .join('') +
        '</tr>'
      );
    });
    diagram =
      '<table aria-label="Actions in time order"><thead><tr><th scope="col">Step</th>' +
      heads +
      '</tr></thead><tbody>' +
      rows.join('') +
      '</tbody></table>';
  }
  return (
    '<section ' +
    attr +
    '><h2>' +
    escape(plain(view.name, 22, 'View name')) +
    '</h2>' +
    diagram +
    '<p class="result">' +
    (view.simulated ? '<small>Simulation</small>' : '') +
    result +
    '</p>' +
    '<details><summary>Source lines</summary><ul>' +
    [...ids].map((id) => refs.get(id)).join('') +
    '</ul></details></section>'
  );
}

function main() {
  const { values, positionals } = parseArgs({
    options: { repo: { type: 'string' }, github: { type: 'string' } },
    allowPositionals: true,
  });
  requireThat(
    positionals.length === 2,
    'Usage: node render.mjs --repo PATH [--github owner/repo] INPUT.json OUTPUT.html',
  );
  const [input, output] = positionals,
    root = repository(values.repo || '.');
  const path = outside(root, output);
  requireThat(path.endsWith('.html'), 'Use a new .html file.');
  const data = JSON.parse(readFileSync(input, 'utf8'));
  fields(data, ['title', 'revision', 'finding', 'tradeoff', 'sources', 'views', 'check']);
  const title = escape(plain(data.title, 52, 'Title'));
  const refs = sources(root, data, values.github);
  const views = list(data.views, 1, 3, 'views').map((v, i) => makeView(v, i, refs));
  requireThat(
    new Set(data.views.map((v) => v.name.trim())).size === views.length,
    'Use distinct view names.',
  );
  const cited = new Set(data.views.flatMap((view) => view.sources));
  requireThat(
    [...refs.keys()].every((id) => cited.has(id)),
    'Remove unused sources.',
  );
  let extra = '';
  if (data.tradeoff)
    extra +=
      '<details><summary>Trade-off</summary><p>' +
      escape(plain(data.tradeoff, 150, 'Trade-off')) +
      '</p></details>';
  if (data.check) {
    fields(data.check, ['question', 'answer']);
    extra +=
      '<details><summary>' +
      escape(plain(data.check.question, 100, 'Question')) +
      '</summary><p>' +
      escape(plain(data.check.answer, 140, 'Answer')) +
      '</p></details>';
  }
  const template = readFileSync(new URL('../assets/walkthrough.html', import.meta.url), 'utf8');
  const parts = {
    title,
    views: views.join(''),
    finding: escape(plain(data.finding, 120, 'Finding')),
    extra,
  };
  const html = template.replace(/\{\{(title|views|finding|extra)\}\}/g, (_, key) => parts[key]);
  writeFileSync(path, html, { flag: 'wx', mode: 0o600 });
  console.log(path);
}
try {
  main();
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
