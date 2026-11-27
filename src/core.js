import { promises as fs } from 'node:fs';
import { dirname, isAbsolute, join, normalize, parse, resolve, sep } from 'node:path';

/**
 * Splits a path into its non-empty segments, preserving the root marker.
 *
 * We cannot simply use path.split(sep) because on POSIX a leading slash
 * produces an empty first segment, and on Windows a drive root like `C:\`
 * is a single segment that must not be treated as a filename. Returning
 * the root separately keeps the join logic honest.
 */
function splitPath(inputPath) {
  const parsed = parse(inputPath);
  const root = parsed.root;
  const rest = inputPath.slice(root.length);
  const segments = rest.split(sep).filter((segment) => segment.length > 0);
  return { root, segments };
}

/**
 * Reassembles a root and a list of segments into a path. If segments is
 * empty we return the root itself; join('') would otherwise produce a
 * trailing separator in some cases.
 */
function joinPath(root, segments) {
  if (segments.length === 0) {
    return root;
  }
  return join(root, ...segments);
}

/**
 * Resolves symlink segments in a path, replacing each symlink with its
 * target and leaving the non-symlink tail untouched.
 *
 * The algorithm walks the path one segment at a time. A segment is tested
 * with lstat; if it is a symlink we read its target and splice the target
 * segments into the remaining work list. Relative targets are resolved
 * against the directory containing the symlink, which is what the kernel
 * does when following a link.
 *
 * We deliberately do not call realpath on the whole path: realpath also
 * collapses `..` and removes redundant separators, which would mutate the
 * caller's tail. The contract here is narrower: only symlink segments are
 * replaced.
 *
 * @param {string} inputPath
 * @param {{ fs?: typeof import('node:fs').promises, maxDepth?: number }} [options]
 * @returns {Promise<string>}
 */
export async function expandSymlinks(inputPath, options = {}) {
  const fsImpl = options.fs ?? fs;
  const maxDepth = options.maxDepth ?? 64;
  return expandWith(inputPath, fsImpl, maxDepth);
}

/**
 * Synchronous counterpart of expandSymlinks. Kept as a separate export
 * because callers that already have a synchronous pipeline should not be
 * forced into async just to expand a path.
 *
 * @param {string} inputPath
 * @param {{ fs?: typeof import('node:fs'), maxDepth?: number }} [options]
 * @returns {string}
 */
export function expandSymlinksSync(inputPath, options = {}) {
  const fsImpl = options.fs ?? fsSync;
  const maxDepth = options.maxDepth ?? 64;
  return expandWithSync(inputPath, fsImpl, maxDepth);
}

import * as fsSync from 'node:fs';

async function expandWith(inputPath, fsImpl, maxDepth) {
  if (!isAbsolute(inputPath)) {
    inputPath = resolve(inputPath);
  }
  let { root, segments } = splitPath(inputPath);
  const resolved = [];
  const queue = [...segments];
  let depth = 0;

  while (queue.length > 0) {
    if (depth++ > maxDepth) {
      throw new Error(`symlink expansion exceeded maxDepth (${maxDepth})`);
    }

    const segment = queue.shift();
    const candidate = joinPath(root, [...resolved, segment]);

    let stats;
    try {
      stats = await fsImpl.lstat(candidate);
    } catch (error) {
      if (error && error.code === 'ENOENT') {
        // The tail does not exist yet. Preserve it verbatim and stop
        // walking: there is nothing further to resolve.
        resolved.push(segment, ...queue);
        break;
      }
      throw error;
    }

    if (stats.isSymbolicLink()) {
      const target = await fsImpl.readlink(candidate);
      const targetIsAbsolute = isAbsolute(target);
      const targetSegments = splitPath(target).segments;

      if (targetIsAbsolute) {
        // An absolute target restarts resolution from the new root and
        // discards everything accumulated so far.
        resolved.length = 0;
        root = splitPath(target).root;
        queue.unshift(...targetSegments);
      } else {
        // Relative targets are resolved against the directory of the
        // symlink, i.e. the segments already resolved.
        queue.unshift(...targetSegments);
      }
      continue;
    }

    resolved.push(segment);
  }

  return joinPath(root, resolved);
}

function expandWithSync(inputPath, fsImpl, maxDepth) {
  if (!isAbsolute(inputPath)) {
    inputPath = resolve(inputPath);
  }
  let { root, segments } = splitPath(inputPath);
  const resolved = [];
  const queue = [...segments];
  let depth = 0;

  while (queue.length > 0) {
    if (depth++ > maxDepth) {
      throw new Error(`symlink expansion exceeded maxDepth (${maxDepth})`);
    }

    const segment = queue.shift();
    const candidate = joinPath(root, [...resolved, segment]);

    let stats;
    try {
      stats = fsImpl.lstatSync(candidate);
    } catch (error) {
      if (error && error.code === 'ENOENT') {
        resolved.push(segment, ...queue);
        break;
      }
      throw error;
    }

    if (stats.isSymbolicLink()) {
      const target = fsImpl.readlinkSync(candidate);
      const targetIsAbsolute = isAbsolute(target);
      const targetSegments = splitPath(target).segments;

      if (targetIsAbsolute) {
        resolved.length = 0;
        root = splitPath(target).root;
        queue.unshift(...targetSegments);
      } else {
        queue.unshift(...targetSegments);
      }
      continue;
    }

    resolved.push(segment);
  }

  return joinPath(root, resolved);
}
