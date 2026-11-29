// Builds the agent service from this repository (src/Services/Browser) and stages a
// production copy in .stage/service: compiled code plus production dependencies only.
// The app runs that copy from source, and electron-builder ships it as Resources/service.
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

const desktop = resolve(__dirname, '..');
const service = resolve(desktop, '..', 'Services', 'Browser');
const stage = join(desktop, '.stage', 'service');
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';

function run(cwd: string, args: string[]): void {
  execFileSync(npm, args, { cwd, stdio: 'inherit' });
}

if (!existsSync(join(service, 'node_modules'))) run(service, ['ci']);
run(service, ['run', 'build']);

rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
cpSync(join(service, 'dist'), join(stage, 'dist'), {
  recursive: true,
  filter: (source) => !source.endsWith('.map') && !source.endsWith('.d.ts'),
});
for (const file of ['package.json', 'package-lock.json']) {
  copyFileSync(join(service, file), join(stage, file));
}
copyFileSync(resolve(desktop, '..', '..', 'LICENSE'), join(stage, 'LICENSE'));
run(stage, ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund']);

console.log(`Staged the agent service in ${stage}`);
