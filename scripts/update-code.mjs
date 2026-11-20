// One double-click plays the newest code: before the launcher builds, it brings this folder up
// to date the same way a person would by hand, and only when that is safe.
//   1. A bundle Claude left in <main folder>/.claude-transfer for this branch → fast-forward.
//   2. Otherwise the branch's GitHub upstream → git pull --ff-only.
// Never when the folder has uncommitted changes, never a merge commit, never a force; any
// failure (offline, no git, diverged) only prints a line and the launch goes on.
import { execFile } from 'node:child_process';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';

const git = (root, args) =>
  new Promise((resolve) =>
    execFile('git', args, { cwd: root, windowsHide: true, timeout: 60000 }, (error, stdout) =>
      resolve(error ? undefined : String(stdout).trim()),
    ),
  );

/** The newest *.bundle in the main checkout's .claude-transfer folder, if any. */
async function newestBundle(root) {
  const common = await git(root, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  if (!common) return undefined;
  const folder = path.join(path.dirname(common), '.claude-transfer');
  let names;
  try {
    names = (await readdir(folder)).filter((n) => n.endsWith('.bundle'));
  } catch {
    return undefined;
  }
  const dated = await Promise.all(
    names.map(async (n) => ({
      file: path.join(folder, n),
      at: (await stat(path.join(folder, n))).mtimeMs,
    })),
  );
  return dated.sort((a, b) => b.at - a.at)[0]?.file;
}

export async function updateCode(root) {
  if (process.env.CI || process.argv.includes('--no-update')) return;
  const branch = await git(root, ['rev-parse', '--abbrev-ref', 'HEAD']);
  if (!branch || branch === 'HEAD') return;
  const dirty = await git(root, ['status', '--porcelain', '--untracked-files=no']);
  if (dirty === undefined) return;
  if (dirty) {
    console.log('고친 파일이 있어 최신 코드 받기는 건너뜁니다.');
    return;
  }
  const before = await git(root, ['rev-parse', 'HEAD']);
  const bundle = await newestBundle(root);
  if (bundle) {
    const heads = (await git(root, ['bundle', 'list-heads', bundle])) ?? '';
    if (heads.includes('refs/heads/' + branch)) {
      await git(root, ['fetch', '--quiet', bundle, `+${branch}:refs/claude/incoming`]);
      await git(root, ['merge', '--ff-only', '--quiet', 'refs/claude/incoming']);
    }
  }
  if ((await git(root, ['rev-parse', 'HEAD'])) === before) {
    const upstream = await git(root, ['rev-parse', '--abbrev-ref', '@{upstream}']);
    if (upstream) await git(root, ['pull', '--ff-only', '--quiet']);
  }
  const after = await git(root, ['rev-parse', 'HEAD']);
  if (after && after !== before) {
    const log = await git(root, ['log', '--oneline', `${before}..${after}`]);
    console.log('최신 코드를 받았습니다:\n' + (log ?? '').split('\n').slice(0, 8).join('\n'));
  }
}
