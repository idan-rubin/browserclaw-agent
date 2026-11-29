// Copies the renderer's static files next to its compiled script.
import { copyFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const desktop = resolve(__dirname, '..');
const from = join(desktop, 'src', 'renderer');
const to = join(desktop, 'dist', 'web', 'renderer');

mkdirSync(to, { recursive: true });
for (const file of ['index.html', 'styles.css']) {
  copyFileSync(join(from, file), join(to, file));
}
