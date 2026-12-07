import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Project } from 'ts-morph';

// Resolve exactly the package consumed by ts-morph, including nested installs.
const require = createRequire(import.meta.url);
const consumer = createRequire(require.resolve('@ts-morph/common'));
const { minimatch, Minimatch } = consumer('minimatch');
assert.equal(consumer('minimatch/package.json').version, '11.0.10');
const project = new Project({ useInMemoryFileSystem: true });
for (const file of ['/src/a.ts', '/src/b.tsx', '/src/deep/c.ts', '/src/a.test.ts',
  '/src/.hidden.ts', '/other/a.ts']) project.createSourceFile(file, 'export {};');
const matches = patterns => project.getSourceFiles(patterns).map(f => f.getFilePath()).sort();
assert.deepEqual(matches('/src/**/*.{ts,tsx}'),
  ['/src/a.test.ts', '/src/a.ts', '/src/b.tsx', '/src/deep/c.ts']);
assert.deepEqual(matches(['/src/**/*.{ts,tsx}', '!**/*.test.ts', '!**/deep/**']),
  ['/src/a.ts', '/src/b.tsx']);
assert.deepEqual(matches('/missing/**/*.ts'), []);
assert.equal(minimatch('src/a.ts', 'src/+(a|b).ts'), true);
assert.equal(minimatch('src/c.ts', 'src/+(a|b).ts'), false);
assert.equal(minimatch('src/.hidden.ts', 'src/*.ts'), false);
console.log('PASS ts-morph consumer globs: braces, globstar, exclusions, missing paths, extglobs, dotfiles');
const cachePattern = 'own-proto-key';
const uppercase = cachePattern.toUpperCase();
const poisonedOptions = JSON.parse('{"__proto__":{"nocase":true}}');
assert.equal(new Minimatch(cachePattern, poisonedOptions).match(uppercase), false);
assert.equal(minimatch(uppercase, cachePattern, poisonedOptions), false);
assert.equal(minimatch(uppercase, cachePattern), false);
console.log('PASS own __proto__ options cannot poison cached matcher');
if (process.argv.includes('--amplification-worker')) {
  const wildcard = Array(32_000).fill('*').join('/');
  const started = performance.now();
  assert.equal(new Minimatch(wildcard).set.length, 1);
  assert.ok(performance.now() - started < 2_000, 'wildcard compilation exceeded 2s');
  console.log('PASS 32000 wildcard segments compile within 2s');
  const pattern = Array(30).fill('**/../a/b').join('/');
  assert.throws(() => new Minimatch(pattern, { optimizationLevel: 2, braceExpandMax: 64 }), RangeError);
  assert.throws(() => new Minimatch(pattern, { optimizationLevel: 2 }), RangeError);
  const large = new Minimatch('{x,*}/{0..999}', { optimizationLevel: 2 });
  // Patched minimatch merges equivalent rows; assert behavior, not row count.
  for (const index of [0, 5, 999]) assert.equal(large.match(`y/${index}`), true);
  assert.equal(large.match('y/1000'), false);
  assert.equal(large.match('y/999'), true);
  assert.equal(large.match('.y/5'), false);
  console.log('PASS malicious optimizationLevel=2 pattern rejected at explicit/default limits; large-set matching');
} else {
  // A vulnerable implementation must fail within a bounded child, never hang CI.
  const result = spawnSync(process.execPath, ['--max-old-space-size=512', fileURLToPath(import.meta.url),
    '--amplification-worker'], { encoding: 'utf8', timeout: 15_000 });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  process.stdout.write(result.stdout);
}
