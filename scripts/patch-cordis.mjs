#!/usr/bin/env node
/**
 * Safe, idempotent manager for ~/.dsh/profiles/desktop/cordis.patch.yml.
 * Never overwrites other user plugins; always creates a timestamped backup before writing.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MODE_ID = 'dsh-antigravity-mode-local';

function parseArgs(argv) {
  const opts = {
    action: 'status',
    hostPath: '',
    patchFile: path.join(os.homedir(), '.dsh/profiles/desktop/cordis.patch.yml'),
    dryRun: false
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--install') {
      opts.action = 'install';
      opts.hostPath = argv[++i] || '';
    } else if (a === '--uninstall') {
      opts.action = 'uninstall';
    } else if (a === '--status') {
      opts.action = 'status';
    } else if (a === '--patch-file') {
      opts.patchFile = argv[++i] || opts.patchFile;
    } else if (a === '--dry-run') {
      opts.dryRun = true;
    }
  }
  return opts;
}

function makeBackup(filePath) {
  if (!fs.existsSync(filePath)) return null;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = `${filePath}.bak.${stamp}`;
  fs.copyFileSync(filePath, backupPath);
  return backupPath;
}

function findEntryRange(lines) {
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(\s*)-\s+id:\s*["']?dsh-antigravity-mode-local["']?\s*$/);
    if (!m) continue;
    const indent = m[1].length;
    let end = i + 1;
    while (end < lines.length) {
      const line = lines[end];
      if (!line.trim()) {
        end++;
        continue;
      }
      const lead = line.match(/^(\s*)/)[1].length;
      if (lead <= indent) break;
      end++;
    }
    return { start: i, end, indent };
  }
  return null;
}

function getCurrentMountedPath(raw) {
  const lines = raw.split(/\r?\n/);
  const range = findEntryRange(lines);
  if (!range) return null;
  for (let i = range.start + 1; i < range.end; i++) {
    const m = lines[i].match(/^\s+name:\s*(.+?)\s*$/);
    if (m) return m[1].replace(/^["']|["']$/g, '');
  }
  return '';
}

function formatYamlValue(val) {
  if (/[\s:#"'{}[\],&*!|>%@`]/.test(val)) {
    return JSON.stringify(val);
  }
  return val;
}

function installEntry(raw, hostPath) {
  const yamlPath = formatYamlValue(hostPath);
  const block = `- insert:\n    - id: ${MODE_ID}\n      name: ${yamlPath}\n`;

  const nonComment = (raw || '')
    .split(/\r?\n/)
    .filter(l => !/^\s*#/.test(l))
    .join('\n')
    .trim();

  if (!nonComment || nonComment === '[]') {
    return { changed: true, content: block, mode: 'created' };
  }

  const lines = raw.split(/\r?\n/);
  const range = findEntryRange(lines);
  if (range) {
    const current = getCurrentMountedPath(raw);
    if (current === hostPath) {
      return { changed: false, content: raw, mode: 'unchanged' };
    }
    const propIndent = ' '.repeat(range.indent + 2);
    let updatedName = false;
    for (let i = range.start + 1; i < range.end; i++) {
      if (/^\s+name:\s*/.test(lines[i])) {
        lines[i] = `${propIndent}name: ${yamlPath}`;
        updatedName = true;
        break;
      }
    }
    if (!updatedName) {
      lines.splice(range.start + 1, 0, `${propIndent}name: ${yamlPath}`);
    }
    let out = lines.join('\n');
    if (!out.endsWith('\n')) out += '\n';
    return { changed: true, content: out, mode: 'updated' };
  }

  const trimmed = raw.replace(/\s+$/, '');
  return { changed: true, content: `${trimmed}\n${block}`, mode: 'appended' };
}

function uninstallEntry(raw) {
  if (!raw || !raw.trim()) {
    return { changed: false, content: raw };
  }
  const lines = raw.split(/\r?\n/);
  const range = findEntryRange(lines);
  if (!range) {
    return { changed: false, content: raw };
  }

  // Remove the entry itself
  lines.splice(range.start, range.end - range.start);

  // If the preceding "- insert:" block now has no remaining child entries, remove it too
  let prev = range.start - 1;
  while (prev >= 0 && !lines[prev].trim()) prev--;
  if (prev >= 0 && /^\s*-\s+insert:\s*$/.test(lines[prev])) {
    const insertIndent = lines[prev].match(/^(\s*)/)[1].length;
    let next = prev + 1;
    while (next < lines.length && !lines[next].trim()) next++;
    const hasChild = next < lines.length && lines[next].match(/^(\s*)/)[1].length > insertIndent;
    if (!hasChild) {
      lines.splice(prev, next - prev);
    }
  }

  let out = lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd();
  if (out) out += '\n';
  return { changed: true, content: out };
}

const opts = parseArgs(process.argv.slice(2));
const exists = fs.existsSync(opts.patchFile);
const raw = exists ? fs.readFileSync(opts.patchFile, 'utf8') : '';

if (opts.action === 'status') {
  const mounted = exists ? getCurrentMountedPath(raw) : null;
  if (mounted === null) {
    console.log(JSON.stringify({ mounted: false, patchFile: opts.patchFile, exists }));
    process.exit(1);
  }
  console.log(JSON.stringify({ mounted: true, hostPath: mounted, patchFile: opts.patchFile }));
  process.exit(0);
}

if (opts.action === 'install') {
  if (!opts.hostPath) {
    console.error('Error: --install requires <hostPath>');
    process.exit(2);
  }
  const absHost = path.resolve(opts.hostPath);
  const result = installEntry(raw, absHost);
  if (!result.changed) {
    console.log(`[OK] ${MODE_ID} 已挂载且路径一致: ${absHost}`);
    process.exit(0);
  }
  if (opts.dryRun) {
    console.log(`[DRY-RUN] 将以 ${result.mode} 方式写入 ${opts.patchFile}`);
    process.exit(0);
  }
  fs.mkdirSync(path.dirname(opts.patchFile), { recursive: true });
  const backup = makeBackup(opts.patchFile);
  fs.writeFileSync(opts.patchFile, result.content, { encoding: 'utf8', mode: 0o600 });
  if (backup) console.log(`[BACKUP] 已备份原配置至: ${backup}`);
  console.log(`[OK] 已挂载 ${MODE_ID} (${result.mode}) -> ${absHost}`);
  process.exit(0);
}

if (opts.action === 'uninstall') {
  if (!exists) {
    console.log(`[OK] 未找到 ${opts.patchFile}，无需卸载。`);
    process.exit(0);
  }
  const result = uninstallEntry(raw);
  if (!result.changed) {
    console.log(`[OK] ${opts.patchFile} 中未找到 ${MODE_ID}，无需修改。`);
    process.exit(0);
  }
  if (opts.dryRun) {
    console.log(`[DRY-RUN] 将从 ${opts.patchFile} 移除 ${MODE_ID}`);
    process.exit(0);
  }
  const backup = makeBackup(opts.patchFile);
  fs.writeFileSync(opts.patchFile, result.content, { encoding: 'utf8', mode: 0o600 });
  if (backup) console.log(`[BACKUP] 已备份原配置至: ${backup}`);
  console.log(`[OK] 已从 ${opts.patchFile} 安全移除 ${MODE_ID}（其他插件均完整保留）。`);
  process.exit(0);
}
