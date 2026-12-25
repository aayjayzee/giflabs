import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOCS = path.join(ROOT, 'docs');
const WT = path.join(ROOT, '.pages-worktree');

const git = (args, cwd = ROOT) => execFileSync('git', args, { cwd, stdio: 'pipe', encoding: 'utf8' }).trim();

try { git(['worktree', 'remove', '--force', '.pages-worktree']); } catch {}
fs.rmSync(WT, { recursive: true, force: true });

let branchExists = true;
try { git(['ls-remote', '--exit-code', 'origin', 'refs/heads/gh-pages']); }
catch { branchExists = false; }

if (branchExists) {
  git(['fetch', 'origin', 'gh-pages']);
  git(['worktree', 'add', '.pages-worktree', 'origin/gh-pages']);
  git(['checkout', '-B', 'gh-pages', 'origin/gh-pages'], WT);
} else {
  git(['worktree', 'add', '--orphan', 'gh-pages', '.pages-worktree']);
}

for (const name of fs.readdirSync(WT)) {
  if (name !== '.git') fs.rmSync(path.join(WT, name), { recursive: true, force: true });
}
for (const name of fs.readdirSync(DOCS)) {
  fs.cpSync(path.join(DOCS, name), path.join(WT, name), { recursive: true });
}

git(['add', '-A'], WT);
const status = git(['status', '--porcelain'], WT);
if (status) {
  git(['-c', 'user.name=GitHub Pages Deploy', '-c', 'user.email=pages@localhost', 'commit', '-m', 'Deploy GifLab static site to GitHub Pages'], WT);
}
git(['push', 'origin', 'HEAD:gh-pages'], WT);
git(['worktree', 'remove', '--force', '.pages-worktree']);
console.log('Pushed static site to origin/gh-pages');
