#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');

function parseAgentArg(argv) {
  for (let i = 2; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--agent' && i + 1 < argv.length) {
      return argv[i + 1];
    }
    if (arg.startsWith('--agent=')) {
      return arg.slice('--agent='.length);
    }
  }
  return '';
}

function readStdin() {
  return new Promise((resolve, reject) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', chunk => {
      data += chunk;
    });
    process.stdin.on('end', () => resolve(data));
    process.stdin.on('error', err => reject(err));
  });
}

function allow() {
  process.stdout.write(JSON.stringify({ decision: 'allow' }) + '\n');
}

function deny(reason) {
  process.stdout.write(JSON.stringify({ decision: 'deny', reason }) + '\n');
}

function normalizeSlashes(p) {
  return String(p || '').replace(/^file:\/\//, '').replace(/\\/g, '/');
}

function resolveRelativePath(rawPath, baseDir, workspaceRoot) {
  const clean = normalizeSlashes(rawPath);
  if (!clean) {
    return { absPath: '', relPath: '', isOutsideWorkspace: false };
  }
  const absPath = path.isAbsolute(clean) ? path.resolve(clean) : path.resolve(baseDir, clean);
  const normAbs = absPath.replace(/\\/g, '/');
  const normRoot = path.resolve(workspaceRoot).replace(/\\/g, '/');
  const relPath = path.relative(normRoot, normAbs).replace(/\\/g, '/');
  const isOutsideWorkspace = relPath === '..' || relPath.startsWith('../') || path.isAbsolute(relPath);
  return { absPath: normAbs, relPath, isOutsideWorkspace };
}

function isTestFile(targetPath) {
  const norm = normalizeSlashes(targetPath).toLowerCase();
  return /\.(test|spec)\.(ts|tsx|js|jsx|mts|cts|mjs|cjs)$/.test(norm);
}

function isGitPath(targetPath) {
  return /(^|\/)\.git(\/|$)/i.test(normalizeSlashes(targetPath));
}

function containsTestFilePattern(text) {
  const norm = normalizeSlashes(text).toLowerCase();
  return /\.(test|spec)\.(ts|tsx|js|jsx|mts|cts|mjs|cjs)(?:$|\s|['":;,)])/i.test(norm) || /\*\.(test|spec)\./i.test(norm);
}

function isExternalSkillOrConfig(absPath) {
  const norm = normalizeSlashes(absPath);
  return norm.includes('/.gemini/') || norm.includes('/.agents/');
}

function isAllowedTesterRelPath(relPath) {
  if (!relPath) return false;
  if (isTestFile(relPath)) return true;
  const patterns = [
    /^src\/shared(\/|$)/i,
    /^docs(\/|$)/i,
    /^\.agents(\/|$)/i,
    /^AGENTS\.md$/i,
    /^README\.md$/i,
    /^package\.json$/i,
    /^tsconfig(\.[^/]+)?\.json$/i,
    /^wrangler\.(jsonc|json|toml)$/i,
    /^vite\.config\.(ts|js|mjs|cjs|mts|cts)$/i,
    /^vitest\.config\.(ts|js|mjs|cjs|mts|cts)$/i,
    /^eslint\.config\.(ts|js|mjs|cjs|mts|cts)$/i,
    /^pnpm-workspace\.yaml$/i,
  ];
  return patterns.some(re => re.test(relPath));
}

function isAllowedTesterRead(relPath, absPath, isOutsideWorkspace) {
  if (isOutsideWorkspace) {
    return isExternalSkillOrConfig(absPath);
  }
  return isAllowedTesterRelPath(relPath);
}

function splitShellSegments(commandLine) {
  const segments = [];
  let current = '';
  let quote = null;
  let escaped = false;

  for (let i = 0; i < commandLine.length; i++) {
    const ch = commandLine[i];
    if (escaped) {
      current += ch;
      escaped = false;
      continue;
    }
    if (ch === '\\' && quote !== "'") {
      current += ch;
      escaped = true;
      continue;
    }
    if (ch === "'" || ch === '"') {
      if (quote === ch) {
        quote = null;
      } else if (!quote) {
        quote = ch;
      }
      current += ch;
      continue;
    }
    if (!quote) {
      if (ch === '\n' || ch === ';') {
        if (current.trim()) segments.push(current.trim());
        current = '';
        continue;
      }
      if (ch === '&' && commandLine[i + 1] === '&') {
        if (current.trim()) segments.push(current.trim());
        current = '';
        i++;
        continue;
      }
      if (ch === '|' && commandLine[i + 1] === '|') {
        if (current.trim()) segments.push(current.trim());
        current = '';
        i++;
        continue;
      }
      if (ch === '|') {
        if (current.trim()) segments.push(current.trim());
        current = '';
        continue;
      }
    }
    current += ch;
  }
  if (current.trim()) {
    segments.push(current.trim());
  }
  return segments;
}

function tokenizeSegment(segment) {
  const tokens = [];
  let current = '';
  let quote = null;
  let escaped = false;
  let hasContent = false;

  for (let i = 0; i < segment.length; i++) {
    const ch = segment[i];
    if (escaped) {
      current += ch;
      escaped = false;
      hasContent = true;
      continue;
    }
    if (ch === '\\' && quote !== "'") {
      escaped = true;
      hasContent = true;
      continue;
    }
    if (ch === "'" || ch === '"') {
      if (quote === ch) {
        quote = null;
      } else if (!quote) {
        quote = ch;
      }
      hasContent = true;
      continue;
    }
    if (!quote && /\s/.test(ch)) {
      if (hasContent) {
        tokens.push(current);
        current = '';
        hasContent = false;
      }
      continue;
    }
    current += ch;
    hasContent = true;
  }
  if (hasContent) {
    tokens.push(current);
  }
  return tokens;
}

function extractRedirectionTargets(tokens) {
  const targets = [];
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (/^(?:\d*)>>?&\d+$/.test(tok)) {
      continue;
    }
    const inlineMatch = tok.match(/^(?:\d*|&)>>?(.+)$/);
    if (inlineMatch) {
      const target = inlineMatch[1];
      if (!target.startsWith('&') && target !== '/dev/null') {
        targets.push(target);
      }
      continue;
    }
    if (/^(?:\d*|&)>>?$/.test(tok)) {
      if (i + 1 < tokens.length) {
        const nextTok = tokens[i + 1];
        if (!nextTok.startsWith('&') && nextTok !== '/dev/null') {
          targets.push(nextTok);
        }
        i++;
      }
    }
  }
  return targets;
}

function stripRedirectionTokens(tokens) {
  const clean = [];
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (/^(?:\d*|&)>>?$/.test(tok)) {
      i++;
      continue;
    }
    if (/^(?:\d*|&)>>?.+$/.test(tok)) {
      continue;
    }
    clean.push(tok);
  }
  return clean;
}

function unwrapCommand(tokens) {
  let idx = 0;
  while (idx < tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[idx])) {
    idx++;
  }
  while (idx < tokens.length && (tokens[idx] === 'env' || tokens[idx] === 'command')) {
    idx++;
    while (idx < tokens.length && (/^-/.test(tokens[idx]) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[idx]))) {
      idx++;
    }
  }
  const rest = tokens.slice(idx);
  if (rest.length === 0) {
    return { runner: '', cmd: '', args: [] };
  }
  const head = path.basename(rest[0]);
  if (head === 'pnpm' && rest[1] === 'exec' && rest.length > 2) {
    return { runner: 'pnpm exec', cmd: path.basename(rest[2]), args: rest.slice(3), raw: rest };
  }
  if (head === 'pnpm' && rest[1] === 'run' && rest.length > 2) {
    return { runner: 'pnpm run', cmd: rest[2], args: rest.slice(3), raw: rest };
  }
  if (head === 'npx' && rest.length > 1) {
    return { runner: 'npx', cmd: path.basename(rest[1]), args: rest.slice(2), raw: rest };
  }
  return { runner: '', cmd: head, args: rest.slice(1), raw: rest };
}

function isSafeRunnerSegment(unwrapped, allowBuildAndCheck) {
  const { runner, cmd, raw } = unwrapped;
  if (!raw || raw.length === 0) return false;
  const first = path.basename(raw[0]);
  if (runner === 'pnpm exec' || runner === 'npx') {
    return cmd === 'vitest';
  }
  if (runner === 'pnpm run') {
    if (cmd === 'test' || cmd === 'typecheck' || cmd === 'lint') return true;
    return allowBuildAndCheck && (cmd === 'build' || cmd === 'check' || cmd === 'cf-typegen');
  }
  if (first === 'pnpm') {
    const sub = raw[1] || '';
    if (sub === 'test' || sub === 'vitest' || sub === 'typecheck' || sub === 'lint') return true;
    return allowBuildAndCheck && (sub === 'build' || sub === 'check' || sub === 'cf-typegen');
  }
  return first === 'vitest';
}

function extractSearchArgs(args) {
  const positionals = [];
  const globs = [];
  const includes = [];
  const excludes = [];
  const valueFlags = new Set([
    '-g', '--glob', '--iglob', '--include', '--exclude', '--exclude-dir',
    '-t', '--type', '-T', '--type-not', '-e', '--regexp', '-f', '--file',
    '-A', '--after-context', '-B', '--before-context', '-C', '--context',
    '-m', '--max-count', '-d', '--max-depth', '-j', '--threads',
    '--color', '--colors', '--encoding', '-M', '--max-columns',
  ]);

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') {
      positionals.push(...args.slice(i + 1));
      break;
    }
    if (a.startsWith('--glob=') || a.startsWith('--iglob=')) {
      globs.push(a.split('=').slice(1).join('='));
      continue;
    }
    if (a.startsWith('--include=')) {
      includes.push(a.split('=').slice(1).join('='));
      continue;
    }
    if (a.startsWith('--exclude=')) {
      excludes.push(a.split('=').slice(1).join('='));
      continue;
    }
    if ((a === '-g' || a === '--glob' || a === '--iglob') && i + 1 < args.length) {
      globs.push(args[++i]);
      continue;
    }
    if (a === '--include' && i + 1 < args.length) {
      includes.push(args[++i]);
      continue;
    }
    if (a === '--exclude' && i + 1 < args.length) {
      excludes.push(args[++i]);
      continue;
    }
    if (valueFlags.has(a) && i + 1 < args.length) {
      i++;
      continue;
    }
    if (a.startsWith('-')) {
      continue;
    }
    positionals.push(a);
  }
  return {
    paths: positionals.slice(1),
    globs,
    includes,
    excludes,
  };
}

function hasPositiveTestGlob(globs, includes) {
  const candidates = [...globs, ...includes];
  if (candidates.length === 0) return false;
  return candidates.every(g => !g.startsWith('!') && /\.(test|spec)\./i.test(g));
}

function hasBuilderTestExclusions(globs, excludes) {
  const allExclusions = [
    ...globs.filter(g => g.startsWith('!')),
    ...excludes,
  ].join(' ').toLowerCase();
  return allExclusions.includes('test') && allExclusions.includes('spec');
}

function isRestrictedPathReference(token) {
  const norm = normalizeSlashes(token);
  return /(^|\/)(src\/worker|src\/react-app|dist|worker-configuration\.d\.ts)(\/|$)/i.test(norm);
}

function checkTesterSegment(segment, baseDir, workspaceRoot) {
  const tokens = tokenizeSegment(segment);
  if (tokens.length === 0) return null;

  const redirTargets = extractRedirectionTargets(tokens);
  for (const target of redirTargets) {
    const resolved = resolveRelativePath(target, baseDir, workspaceRoot);
    if (resolved.isOutsideWorkspace || !isTestFile(resolved.relPath)) {
      return 'Hard boundary enforced: tester can only write to *.test.* or *.spec.* files inside the workspace.';
    }
  }

  const cleanTokens = stripRedirectionTokens(tokens);
  const unwrapped = unwrapCommand(cleanTokens);
  const cmd = unwrapped.cmd;
  const args = unwrapped.args;

  if (!cmd) return null;

  if (isSafeRunnerSegment(unwrapped, false)) {
    return null;
  }

  const writeCommands = new Set(['tee', 'cp', 'mv', 'rm', 'touch', 'truncate', 'install']);
  if (writeCommands.has(cmd)) {
    const pathArgs = args.filter(a => !a.startsWith('-'));
    const targetsToCheck = cmd === 'cp' || cmd === 'mv' ? pathArgs.slice(-1) : pathArgs;
    for (const target of targetsToCheck) {
      const resolved = resolveRelativePath(target, baseDir, workspaceRoot);
      if (resolved.isOutsideWorkspace || !isTestFile(resolved.relPath)) {
        return `Hard boundary enforced: tester cannot modify or delete non-test file (${target}) via ${cmd}.`;
      }
    }
    return null;
  }

  if (cmd === 'sed' || cmd === 'perl') {
    const hasInPlace = args.some(a => a === '-i' || a.startsWith('-i') || a === '--in-place');
    if (hasInPlace) {
      const pathArgs = args.filter(a => !a.startsWith('-'));
      const nonTest = pathArgs.some(p => {
        const r = resolveRelativePath(p, baseDir, workspaceRoot);
        return r.isOutsideWorkspace || !isTestFile(r.relPath);
      });
      if (nonTest || pathArgs.length === 0) {
        return `Hard boundary enforced: tester cannot edit non-test files in-place via ${cmd}.`;
      }
    }
  }

  const searchCommands = new Set(['rg', 'grep', 'ag', 'ack']);
  if (searchCommands.has(cmd)) {
    const { paths, globs, includes } = extractSearchArgs(args);
    if (hasPositiveTestGlob(globs, includes)) {
      const badPath = paths.find(p => {
        const r = resolveRelativePath(p, baseDir, workspaceRoot);
        return r.isOutsideWorkspace && !isExternalSkillOrConfig(r.absPath);
      });
      if (badPath) {
        return `Hard boundary enforced: tester cannot search outside workspace (${badPath}).`;
      }
      return null;
    }
    if (paths.length === 0) {
      return `Hard boundary enforced: tester cannot run broad ${cmd} searches without targeting allowed contract paths or filtering to *.test.* / *.spec.* files.`;
    }
    for (const p of paths) {
      const resolved = resolveRelativePath(p, baseDir, workspaceRoot);
      if (isAllowedTesterRead(resolved.relPath, resolved.absPath, resolved.isOutsideWorkspace)) {
        continue;
      }
      return `Hard boundary enforced: tester cannot search internal code path (${p}) via ${cmd}.`;
    }
    return null;
  }

  const readCommands = new Set(['cat', 'head', 'tail', 'less', 'more', 'nl', 'bat', 'awk', 'sed', 'strings', 'xxd', 'od', 'base64']);
  if (readCommands.has(cmd)) {
    for (const arg of args) {
      if (arg.startsWith('-')) continue;
      if (isRestrictedPathReference(arg) && !isTestFile(arg)) {
        return `Hard boundary enforced: tester cannot inspect internal implementation file (${arg}) via ${cmd}.`;
      }
      if (/[/.]/.test(arg) && !arg.startsWith('s/')) {
        const resolved = resolveRelativePath(arg, baseDir, workspaceRoot);
        if (!isAllowedTesterRead(resolved.relPath, resolved.absPath, resolved.isOutsideWorkspace)) {
          return `Hard boundary enforced: tester cannot read non-contract file (${arg}) via ${cmd}.`;
        }
      }
    }
  }

  const runtimeCommands = new Set(['node', 'python', 'python3', 'perl', 'ruby']);
  if (runtimeCommands.has(cmd)) {
    const joined = args.join(' ');
    const referencesInternal = args.some(a => isRestrictedPathReference(a) && !isTestFile(a)) ||
      /(src\/worker|src\/react-app|dist\/|worker-configuration\.d\.ts)/i.test(joined) && !containsTestFilePattern(joined);
    const readsArbitraryFile = /(readFileSync|readFile|fs\.promises|open\s*\()/i.test(joined) && !hasPositiveTestGlob([], []);
    if (referencesInternal || (readsArbitraryFile && !isTestFile(joined))) {
      return `Hard boundary enforced: tester cannot inspect internal implementation files via ${cmd}.`;
    }
  }

  return null;
}

function hasDisallowedVitestFlags(rawTokens) {
  return (rawTokens || []).some(tok => {
    const t = String(tok || '');
    return (
      t === '--reporter' || t.startsWith('--reporter=') ||
      t === '--reporters' || t.startsWith('--reporters=') ||
      t === '--config' || t.startsWith('--config=') ||
      t === '-c' || t.startsWith('-c=') ||
      t === '--outputFile' || t.startsWith('--outputFile=') ||
      t === '--printConsoleTrace' || t.startsWith('--printConsoleTrace=') ||
      t === '--ui' || t.startsWith('--ui=')
    );
  });
}

function checkBuilderSegment(segment, baseDir, workspaceRoot) {
  const tokens = tokenizeSegment(segment);
  if (tokens.length === 0) return null;

  const redirTargets = extractRedirectionTargets(tokens);
  for (const target of redirTargets) {
    const resolved = resolveRelativePath(target, baseDir, workspaceRoot);
    if (isTestFile(resolved.relPath) || isTestFile(target)) {
      return `Hard boundary enforced: builder is strictly prohibited from modifying test file (${target}).`;
    }
  }

  const cleanTokens = stripRedirectionTokens(tokens);
  const unwrapped = unwrapCommand(cleanTokens);
  const cmd = unwrapped.cmd;
  const args = unwrapped.args;

  if (!cmd) return null;

  if (isSafeRunnerSegment(unwrapped, true)) {
    const first = unwrapped.raw && unwrapped.raw[0] ? path.basename(unwrapped.raw[0]) : '';
    const isVitestOrTest =
      cmd === 'vitest' ||
      cmd === 'test' ||
      (first === 'pnpm' && (unwrapped.raw[1] === 'test' || unwrapped.raw[1] === 'vitest'));
    if (isVitestOrTest && hasDisallowedVitestFlags(unwrapped.raw)) {
      return 'Hard boundary enforced: builder cannot override Vitest reporter or config flags.';
    }
    return null;
  }

  const searchCommands = new Set(['rg', 'grep', 'ag', 'ack']);
  if (searchCommands.has(cmd)) {
    const { paths, globs, includes, excludes } = extractSearchArgs(args);
    const explicitTestTarget = paths.some(p => isTestFile(p) || containsTestFilePattern(p));
    const explicitTestInclude = [...globs, ...includes].some(g => !g.startsWith('!') && /\.(test|spec)\./i.test(g));
    if (explicitTestTarget || explicitTestInclude) {
      return `Hard boundary enforced: builder cannot search inside *.test.* or *.spec.* files via ${cmd}.`;
    }
    if (!hasBuilderTestExclusions(globs, excludes)) {
      return `Hard boundary enforced: builder must exclude test files when searching via ${cmd}. Use -g '!*.test.*' -g '!*.spec.*' with rg (or --exclude='*.test.*' --exclude='*.spec.*' with grep).`;
    }
    return null;
  }

  const blockedCheckCommands = new Set([
    'cat', 'head', 'tail', 'less', 'more', 'nl', 'bat', 'sed', 'awk',
    'rm', 'mv', 'cp', 'tee', 'touch', 'truncate', 'install',
    'strings', 'xxd', 'od', 'base64',
    'node', 'python', 'python3', 'perl', 'ruby',
  ]);
  if (blockedCheckCommands.has(cmd)) {
    const joined = cleanTokens.join(' ');
    if (containsTestFilePattern(joined) || args.some(a => isTestFile(a))) {
      return `Hard boundary enforced: builder is strictly prohibited from accessing or modifying *.test.* / *.spec.* files via ${cmd}.`;
    }
  }

  const joined = cleanTokens.join(' ');
  if (args.some(a => isTestFile(a)) || containsTestFilePattern(joined)) {
    return `Hard boundary enforced: builder cannot access or modify test files via ${cmd}.`;
  }

  return null;
}

function extractInlineShellCommand(args) {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') break;
    if (/^-[a-z]*c[a-z]*$/i.test(a) && i + 1 < args.length) {
      return args[i + 1];
    }
  }
  return '';
}

function checkCommonCommandBoundaries(segment, agent, baseDir, workspaceRoot, depth) {
  const tokens = tokenizeSegment(segment);
  if (tokens.length === 0) return null;

  const redirTargets = extractRedirectionTargets(tokens);
  for (const target of redirTargets) {
    const resolved = resolveRelativePath(target, baseDir, workspaceRoot);
    if (isGitPath(target) || isGitPath(resolved.relPath)) {
      return `Hard boundary enforced: ${agent} is prohibited from accessing .git/ metadata or history.`;
    }
  }

  const cleanTokens = stripRedirectionTokens(tokens);
  for (const tok of cleanTokens) {
    if (isGitPath(tok)) {
      return `Hard boundary enforced: ${agent} is prohibited from accessing .git/ metadata or history.`;
    }
    if (/[/.]/.test(tok) && !tok.startsWith('-')) {
      const resolved = resolveRelativePath(tok, baseDir, workspaceRoot);
      if (isGitPath(resolved.relPath)) {
        return `Hard boundary enforced: ${agent} is prohibited from accessing .git/ metadata or history.`;
      }
    }
  }

  const unwrapped = unwrapCommand(cleanTokens);
  if (unwrapped.cmd === 'git') {
    return `Hard boundary enforced: ${agent} is prohibited from running git commands (history, diffs, status, logs).`;
  }

  if (['sh', 'bash', 'zsh', 'dash'].includes(unwrapped.cmd) && depth < 3) {
    const inlineCmd = extractInlineShellCommand(unwrapped.args);
    if (inlineCmd) {
      const innerDenial = checkCommandLine(inlineCmd, agent, baseDir, workspaceRoot, depth + 1);
      if (innerDenial) return innerDenial;
    }
  }

  return null;
}

function checkCommandLine(commandLine, agent, baseDir, workspaceRoot, depth = 0) {
  const segments = splitShellSegments(commandLine);
  for (const segment of segments) {
    const commonDenial = checkCommonCommandBoundaries(segment, agent, baseDir, workspaceRoot, depth);
    if (commonDenial) return commonDenial;

    const denialReason = agent === 'tester'
      ? checkTesterSegment(segment, baseDir, workspaceRoot)
      : checkBuilderSegment(segment, baseDir, workspaceRoot);
    if (denialReason) return denialReason;
  }
  return null;
}

async function main() {
  const agent = parseAgentArg(process.argv);
  if (agent !== 'tester' && agent !== 'builder') {
    allow();
    return;
  }

  let raw = '';
  try {
    raw = await readStdin();
    if (!raw.trim()) {
      allow();
      return;
    }

    const payload = JSON.parse(raw);
    const workspaceRoot = (Array.isArray(payload.workspacePaths) && payload.workspacePaths[0]) || payload.cwd || process.cwd();
    const baseDir = payload.cwd || workspaceRoot;
    const toolName = payload.toolCall?.name || '';
    const args = payload.toolCall?.args || {};

    if (toolName === 'read_file' || toolName === 'write_file' || toolName === 'edit_file') {
      const target = args.Path || args.path || '';
      const resolved = resolveRelativePath(target, baseDir, workspaceRoot);

      if (isGitPath(resolved.relPath) || isGitPath(target)) {
        deny(`Hard boundary enforced: ${agent} is prohibited from accessing .git/ metadata or history.`);
        return;
      }

      if (agent === 'tester') {
        if (toolName === 'write_file' || toolName === 'edit_file') {
          if (resolved.isOutsideWorkspace || !isTestFile(resolved.relPath)) {
            deny('Hard boundary enforced: tester is strictly limited to creating or modifying *.test.* / *.spec.* files inside the workspace.');
            return;
          }
        } else if (!isAllowedTesterRead(resolved.relPath, resolved.absPath, resolved.isOutsideWorkspace)) {
          deny('Hard boundary enforced: tester operates under black-box testing and cannot read internal implementation files outside src/shared/, docs/, root configs, or test files.');
          return;
        }
      }

      if (agent === 'builder') {
        if (isTestFile(resolved.relPath) || isTestFile(target)) {
          deny(`Hard boundary enforced: builder is strictly prohibited from ${toolName === 'read_file' ? 'reading' : 'modifying'} *.test.* or *.spec.* files.`);
          return;
        }
      }
    }

    if (toolName === 'run_command') {
      const commandLine = args.CommandLine || '';
      const denialReason = checkCommandLine(commandLine, agent, baseDir, workspaceRoot);
      if (denialReason) {
        deny(denialReason);
        return;
      }
    }

    allow();
  } catch {
    allow();
  }
}

main();
