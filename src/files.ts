import type { FileRef } from './types';

// File tabs: files opened from the explorer or from a search, next to the session tabs. As
// with sessions, one click previews a file and a double-click keeps it.

export const fileKey = (f: FileRef) => f.root + '/' + f.path;
export const sameFile = (a: FileRef | null, b: FileRef | null) => !!a && !!b && fileKey(a) === fileKey(b);
export const hasFile = (list: FileRef[], f: FileRef) => list.some((x) => sameFile(x, f));
