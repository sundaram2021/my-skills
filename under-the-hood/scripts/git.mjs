import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { resolve, relative, isAbsolute, sep, dirname } from 'node:path';

export function git(cwd, args, noMatches = false) {
  const result = spawnSync('git', ['--no-pager', '--literal-pathspecs', ...args], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    timeout: 45000,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0' },
  });
  if (result.error) throw result.error;
  if (result.status === 0 || (noMatches && result.status === 1)) return result.stdout;
  throw new Error(result.stderr.trim() || 'Git failed. Check local refs and history.');
}

export function repository(path) {
  return realpathSync(git(path, ['rev-parse', '--show-toplevel']).trimEnd());
}

export function revision(root, name) {
  if (typeof name !== 'string' || !name || name.startsWith('-') || /[\s\0:]/.test(name))
    throw new Error('Use a local branch, tag or commit ID.');
  return git(root, ['rev-parse', '--verify', '--end-of-options', name + '^{commit}']).trim();
}

export function outside(root, file) {
  const target = resolve(file);
  const rel = relative(root, realpathSync(dirname(target)));
  if (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep))
    throw new Error('Choose an output directory outside the repository.');
  return target;
}
