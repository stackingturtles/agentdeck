import { accessSync, constants, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const INSTALLED_IN_HOME =
  'Library/Application Support/com.superlogical.rex/RexServer/Versions/Current/Rex Server.app/Contents/MacOS/rex';

export type RexLocation =
  { found: true; path: string } | { found: false; reason: 'rex-not-found'; tried: string[] };

export interface LocateOptions {
  /** The path given with `--rex`. When present it is the only place looked at. */
  override?: string | undefined;
  /** The value of the PATH environment variable. */
  searchPath?: string | undefined;
  home?: string;
}

/** Finds the `rex` program, which is not on the search path outside Rex terminals. */
export function locateRex({
  override,
  searchPath = '',
  home = homedir(),
}: LocateOptions): RexLocation {
  if (override !== undefined) {
    return isProgram(override) ? { found: true, path: override } : notFound([override]);
  }
  const installed = join(home, INSTALLED_IN_HOME);
  const onSearchPath = searchPath
    .split(':')
    .filter((folder) => folder !== '')
    .map((folder) => join(folder, 'rex'));
  const path = [...onSearchPath, installed].find(isProgram);
  return path === undefined
    ? notFound(['rex on the search path', installed])
    : { found: true, path };
}

function notFound(tried: string[]): RexLocation {
  return { found: false, reason: 'rex-not-found', tried };
}

function isProgram(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}
