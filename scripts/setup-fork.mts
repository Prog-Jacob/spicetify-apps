#!/usr/bin/env tsx
/** Points a fork at its new owner's repo. What it changes is under "Fork" in CONTRIBUTING.md. */

import { join, relative } from 'path';
import { execSync } from 'child_process';
import { readFileSync, writeFileSync, rmSync, existsSync } from 'fs';
import { ROOT, prompt, readPkg, listApps, APPS_DIR, readManifest, writeManifest } from './lib.mts';

const currentRepo = readPkg().repository;
const templatePath = join(import.meta.dirname, 'fork-readme.md');
// The template names the original repo. Later runs, and forks that merge it in, only rename.
const firstRun =
  existsSync(templatePath) && readFileSync(templatePath, 'utf-8').includes(currentRepo);

function repoFromRemote(): string | undefined {
  try {
    const url = execSync('git remote get-url origin', { cwd: ROOT, encoding: 'utf-8' }).trim();
    const match = url.match(/github\.com[/:]([\w._-]+\/[\w._-]+?)(?:\.git)?$/);
    return match?.[1];
  } catch {
    return undefined;
  }
}

const { ask, close } = prompt();

console.log('\n  Configure this fork\n');
console.log(`  Current repo: ${currentRepo}\n`);

const newRepo = await ask('Your GitHub repo (owner/name)', repoFromRemote());
if (!/^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/.test(newRepo)) {
  console.error('Invalid format. Use owner/repo-name.');
  process.exit(1);
}
if (newRepo === currentRepo) {
  console.log('\n  This repo already has that name. Nothing to do.\n');
  process.exit(0);
}

const apps = listApps();
const deleteApps =
  firstRun &&
  apps.length > 0 &&
  (await ask(`Delete existing apps (${apps.join(', ')})? y/N`, 'n')).toLowerCase() === 'y';
close();

const updated: string[] = [];
const rewrite = (file: string, edit: (content: string) => string) => {
  if (!existsSync(file)) return;
  const content = readFileSync(file, 'utf-8');
  const next = edit(content);
  if (next === content) return;
  writeFileSync(file, next);
  updated.push(relative(ROOT, file));
};

if (deleteApps) {
  for (const app of apps) rmSync(join(APPS_DIR, app), { recursive: true });
  writeManifest([]);
}

if (firstRun) {
  const list = readManifest().map(
    ({ name, readme, description }) =>
      `- [${name}](${readme})${description ? `: ${description}` : ''}`,
  );
  const template = readFileSync(templatePath, 'utf-8');
  rewrite(join(ROOT, 'README.md'), () =>
    template
      .replaceAll('{{NAME}}', newRepo.split('/')[1])
      .replace('{{APPS}}', () => list.join('\n') || '<!-- - [Name](apps/<app>/README.md) -->'),
  );
  rmSync(join(ROOT, '.github', 'FUNDING.yml'), { force: true });
  rmSync(join(ROOT, '.github', 'workflows', 'fork.yml'), { force: true });
}

const readmes = listApps().map((app) => join('apps', app, 'README.md'));
const targets = ['install.sh', 'install.ps1', ...readmes, ...(firstRun ? [] : ['README.md'])];
for (const target of targets)
  rewrite(join(ROOT, target), (c) => c.replaceAll(currentRepo, newRepo));

// Last, so a run that stops halfway starts over.
rewrite(join(ROOT, 'package.json'), (c) => c.replaceAll(currentRepo, newRepo));
rmSync(templatePath, { force: true });

console.log(`\n  Updated ${updated.length} files:\n`);
for (const file of updated) console.log(`    ${file}`);
if (deleteApps) {
  console.log(`\n  Deleted ${apps.join(', ')}\n`);
  execSync('pnpm install', { cwd: ROOT, stdio: 'inherit' });
}
console.log('\n  Next: review and commit these changes.\n');
