import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WORKBENCH_VERSION, WORKBENCH_RELEASE } from './web/version.js';

export { WORKBENCH_VERSION, WORKBENCH_RELEASE };

export const ROOT_DIR = fileURLToPath(new URL('.', import.meta.url));
export const HOME_DIR = homedir();
export const DATA_DIR = process.env.WORKBENCH_DATA || join(HOME_DIR, 'Library/Application Support/AI Workbench');
export const LOCAL_WORKSPACE = join(DATA_DIR, 'Workspace');
export const DRAFTS_DIR = join(DATA_DIR, 'drafts');
export const ATTACHMENTS_DIR = join(DATA_DIR, 'attachments');
export const BRIEFS_DIR = join(DATA_DIR, 'briefs');
export const STATE_FILE = join(DATA_DIR, 'conversations.json');
export const HISTORY_DB = join(DATA_DIR, 'history.sqlite');
export const GLOBAL_MEMORY_FILE = join(DATA_DIR, 'memory', 'global-cards.md');
export const CLI_STATE_DIR = join(DATA_DIR, 'CLI');
export const CLI_APP_DIR = join(CLI_STATE_DIR, 'antigravity-cli');
export const PROJECT_ROOT = process.env.WORKBENCH_PROJECTS || join(HOME_DIR, 'Antigravity');
export const SKILLS_DIR = join(HOME_DIR, '.gemini/antigravity-cli/skills');

function firstExisting(candidates, fallback) {
  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  return fallback;
}

export const CLI_INSTALL_DIR = firstExisting(
  [
    process.env.WORKBENCH_CLI_DIR,
    join(dirname(ROOT_DIR), 'antigravity-cli'),
    join(HOME_DIR, 'Tools/antigravity-cli')
  ],
  join(HOME_DIR, 'Tools/antigravity-cli')
);

export const USER_PATH = [
  join(HOME_DIR, '.local/bin'),
  '/opt/homebrew/bin',
  '/usr/local/bin',
  process.env.PATH || '/usr/bin:/bin'
].join(':');

function findInPath(binName) {
  for (const dir of USER_PATH.split(':')) {
    if (!dir) continue;
    const candidate = join(dir, binName);
    if (existsSync(candidate)) return candidate;
  }
  return '';
}

export const AGY_BIN = firstExisting(
  [
    process.env.WORKBENCH_AGY_BIN,
    join(CLI_INSTALL_DIR, 'bin/agy'),
    join(HOME_DIR, '.local/bin/agy'),
    '/opt/homebrew/bin/agy',
    '/usr/local/bin/agy',
    findInPath('agy')
  ],
  'agy'
);
