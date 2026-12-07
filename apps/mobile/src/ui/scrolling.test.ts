import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** Every screen file under src/app. */
function screens(dir = join(__dirname, '..', 'app')): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? screens(path) : name.endsWith('.tsx') ? [path] : [];
  });
}

describe('scrolling screens', () => {
  it('never give a ScrollView’s content the full-screen style, which stops long lists scrolling on Android', () => {
    const offenders = screens().filter((file) => /contentContainerStyle=\{\[?\s*ui\.screen\b/.test(readFileSync(file, 'utf8')));
    expect(offenders).toEqual([]);
  });
});
