import { test } from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { mkdtemp, rm, symlink, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expandSymlinks, expandSymlinksSync } from '../src/core.js';

async function withTempDir(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'symlink-expander-'));
  try {
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('expands a single symlink segment', async () => {
  await withTempDir(async (dir) => {
    const real = join(dir, 'real');
    const link = join(dir, 'link');
    await mkdir(real);
    await symlink(real, link);

    const input = join(link, 'file.txt');
    const expected = join(real, 'file.txt');
    const got = await expandSymlinks(input);
    assert.equal(got, expected);
  });
});

test('sync expands a single symlink segment', async () => {
  await withTempDir(async (dir) => {
    const real = join(dir, 'real');
    const link = join(dir, 'link');
    await mkdir(real);
    await symlink(real, link);

    const input = join(link, 'file.txt');
    const expected = join(real, 'file.txt');
    const got = expandSymlinksSync(input);
    assert.equal(got, expected);
  });
});

test('leaves a real tail untouched', async () => {
  await withTempDir(async (dir) => {
    const input = join(dir, 'a', 'b', 'c.txt');
    const got = await expandSymlinks(input);
    assert.equal(got, input);
  });
});

test('resolves a relative symlink target against the link directory', async () => {
  await withTempDir(async (dir) => {
    const target = join(dir, 'target');
    const link = join(dir, 'sub', 'link');
    await mkdir(target);
    await mkdir(join(dir, 'sub'));
    await symlink('../target', link);

    const input = join(link, 'x.txt');
    const expected = join(target, 'x.txt');
    const got = await expandSymlinks(input);
    assert.equal(got, expected);
  });
});

test('resolves an absolute symlink target', async () => {
  await withTempDir(async (dir) => {
    const target = join(dir, 'absolute-target');
    const link = join(dir, 'link');
    await mkdir(target);
    await symlink(target, link);

    const input = join(link, 'y.txt');
    const expected = join(target, 'y.txt');
    const got = await expandSymlinks(input);
    assert.equal(got, expected);
  });
});

test('resolves chained symlinks', async () => {
  await withTempDir(async (dir) => {
    const final = join(dir, 'final');
    const mid = join(dir, 'mid');
    const link = join(dir, 'link');
    await mkdir(final);
    await symlink(final, mid);
    await symlink(mid, link);

    const input = join(link, 'z.txt');
    const expected = join(final, 'z.txt');
    const got = await expandSymlinks(input);
    assert.equal(got, expected);
  });
});

test('resolves a symlink in the middle of a path', async () => {
  await withTempDir(async (dir) => {
    const real = join(dir, 'real');
    const link = join(dir, 'link');
    await mkdir(real);
    await symlink(real, link);

    const input = join(dir, 'link', 'nested', 'file.txt');
    const expected = join(real, 'nested', 'file.txt');
    const got = await expandSymlinks(input);
    assert.equal(got, expected);
  });
});

test('preserves a non-existent tail verbatim', async () => {
  await withTempDir(async (dir) => {
    const real = join(dir, 'real');
    const link = join(dir, 'link');
    await mkdir(real);
    await symlink(real, link);

    const input = join(link, 'does', 'not', 'exist.txt');
    const expected = join(real, 'does', 'not', 'exist.txt');
    const got = await expandSymlinks(input);
    assert.equal(got, expected);
  });
});

test('throws when maxDepth is exceeded', async () => {
  await withTempDir(async (dir) => {
    const a = join(dir, 'a');
    const b = join(dir, 'b');
    await symlink(b, a);
    await symlink(a, b);

    await assert.rejects(
      () => expandSymlinks(join(a, 'x.txt'), { maxDepth: 5 }),
      /maxDepth/
    );
  });
});

test('sync throws when maxDepth is exceeded', async () => {
  await withTempDir(async (dir) => {
    const a = join(dir, 'a');
    const b = join(dir, 'b');
    await symlink(b, a);
    await symlink(a, b);

    assert.throws(
      () => expandSymlinksSync(join(a, 'x.txt'), { maxDepth: 5 }),
      /maxDepth/
    );
  });
});

test('accepts a relative path and makes it absolute', async () => {
  await withTempDir(async (dir) => {
    const real = join(dir, 'real');
    const link = join(dir, 'link');
    await mkdir(real);
    await symlink(real, link);

    const previous = process.cwd();
    process.chdir(dir);
    try {
      const got = await expandSymlinks('link/file.txt');
      assert.equal(got, join(real, 'file.txt'));
    } finally {
      process.chdir(previous);
    }
  });
});

test('does not collapse .. in the tail', async () => {
  await withTempDir(async (dir) => {
    const real = join(dir, 'real');
    const link = join(dir, 'link');
    await mkdir(real);
    await symlink(real, link);

    const input = join(link, '..', 'file.txt');
    const expected = join(real, '..', 'file.txt');
    const got = await expandSymlinks(input);
    assert.equal(got, expected);
  });
});
