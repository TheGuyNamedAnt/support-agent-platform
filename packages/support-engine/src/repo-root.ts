import { existsSync } from 'fs';
import path from 'path';

export function resolveRepoRoot(startPath = process.cwd()): string {
  let current = path.resolve(startPath);
  while (true) {
    if (existsSync(path.join(current, '.git'))) return current;
    const parent = path.dirname(current);
    if (parent === current) return path.resolve(startPath);
    current = parent;
  }
}
