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

  it('keep tests out of src/app: Expo Router bundles every file there into the app', () => {
    expect(screens().filter((f) => /\.test\.tsx$/.test(f))).toEqual([]);
    const all = (dir: string): string[] =>
      readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? all(join(dir, n)) : /\.test\.[jt]sx?$/.test(n) ? [join(dir, n)] : []));
    expect(all(join(__dirname, '..', 'app'))).toEqual([]);
  });
});

