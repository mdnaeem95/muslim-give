// Builds `functions/` and lays out what Firebase uploads in `firebase/functions-deploy/`.
// The Firebase CLI only accepts a functions folder inside the folder that holds firebase.json,
// and Cloud Build installs from package.json, so only the compiled code, a trimmed package.json
// and the environment files for the chosen project go there. The CLI also loads the code to find
// the functions, so the dependencies are installed there too (they are not uploaded). Run it before
// every deploy.
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(root, 'functions');
const target = join(root, 'firebase', 'functions-deploy');

execFileSync('pnpm', ['--filter', '@muslim-give/functions', 'build'], {
  cwd: root,
  stdio: 'inherit',
});

rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });
cpSync(join(source, 'lib'), join(target, 'lib'), { recursive: true });

const pkg = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'));
const deployPackage = {
  name: pkg.name,
  version: pkg.version,
  private: true,
  type: pkg.type,
  main: pkg.main,
  engines: pkg.engines,
  dependencies: pkg.dependencies,
};
writeFileSync(join(target, 'package.json'), `${JSON.stringify(deployPackage, null, 2)}\n`);

for (const name of readdirSync(source)) {
  if (name.startsWith('.env.') && existsSync(join(source, name))) {
    cpSync(join(source, name), join(target, name));
  }
}

execFileSync('npm', ['install', '--omit=dev', '--no-audit', '--no-fund', '--package-lock=false'], {
  cwd: target,
  stdio: 'inherit',
});

process.stdout.write(`Ready to deploy: ${target}\n`);
