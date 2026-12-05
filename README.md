# simple-path-symlink-expander

Replaces symbolic link segments within a path with their resolved targets, preserving the non-symlink tail portions unchanged.

```js
import { expandSymlinks, expandSymlinksSync } from 'simple-path-symlink-expander';

// Suppose /tmp/real is a directory and /tmp/link is a symlink to it.
const expanded = await expandSymlinks('/tmp/link/a/b.txt');
// expanded === '/tmp/real/a/b.txt'

const same = expandSymlinksSync('/tmp/link/a/b.txt');
// same === '/tmp/real/a/b.txt'
```

Both functions accept an optional second argument with `maxDepth` (default 64) and a custom `fs` implementation for testing. `expandSymlinks` expects `fs.promises`-style methods (`lstat`, `readlink`); `expandSymlinksSync` expects the synchronous `node:fs` methods (`lstatSync`, `readlinkSync`).

## Why this exists

`fs.realpath` resolves the whole path, which also collapses `..`, drops redundant separators, and normalises the tail. That is often more than you want: if the tail names a file that does not exist yet — a destination you are about to create — realpath fails or rewrites it. This library resolves only the symlink segments and leaves the remaining segments exactly as written, so a non-existent tail survives untouched.

The trade-off is that the result is not guaranteed to be canonical. Two paths that differ only in `..` or duplicate separators will not be unified, because the tail is preserved verbatim. If you need a canonical path, use `fs.realpath`; if you need to expand links without disturbing the tail, use this.

## The awkward edge

Relative symlink targets are resolved against the directory containing the symlink, not against the current working directory. This matches what the kernel does when following a link, and it means the same path string can expand differently depending on where the link lives. Relative input paths are made absolute against `process.cwd()` before expansion, so the result is always absolute.

Symlink cycles are detected by depth: expansion stops with an error once `maxDepth` is exceeded. The default is high enough for realistic trees but low enough to fail fast on a loop.

## Performance

The window keeps a bounded buffer, so `push` is constant time and memory does not
grow with the length of the stream. `peak` and `trough` are linear in the window
size, which is the trade that keeps `push` cheap.

## Design notes

The window stores values eagerly rather than keeping running aggregates. Running
sums drift with floating point over long streams, and recomputing from a small
buffer is cheap enough that the drift is not worth the speed.

