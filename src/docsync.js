// Doc-Sync: catch the README lying about the code, and rebuild an honest one.
//
// A stale README is the second way repos die — someone clones it, runs the command
// the README promised, it fails, and they give up. Doc-Sync checks the README's
// concrete claims (npm scripts, file paths, a CI badge) against what the repo really
// has, and can regenerate an accurate skeleton from the manifest + structure.
//
// Pure and offline: file existence is injected, so tests never touch a real disk.

// A `foo` inline-code token that looks like a real file path (has a slash and either
// an extension or a known source dir), not a shell command with arguments.
function looksLikePath(tok) {
  if (!tok || /\s/.test(tok)) return false;
  if (!tok.includes('/')) return false;
  return /\.[a-z0-9]+$/i.test(tok) || /^(src|bin|test|tests|lib|dist|docs|scripts)\//.test(tok);
}

export function analyzeReadme(scan, readmeText, { fileExists = () => true } = {}) {
  if (readmeText == null) {
    return { hasReadme: false, findings: [{ kind: 'no-readme', severity: 'medium', detail: 'No README — new users have no way in.' }] };
  }

  const findings = [];
  const scripts = scan.manifest?.scripts ?? [];

  // 1. `npm run <script>` the README promises but the manifest does not define.
  const seenScript = new Set();
  for (const m of readmeText.matchAll(/\bnpm run ([a-z0-9:_-]+)/gi)) {
    const name = m[1];
    if (seenScript.has(name)) continue;
    seenScript.add(name);
    if (!scripts.includes(name)) {
      findings.push({ kind: 'missing-script', severity: 'high', detail: `README runs \`npm run ${name}\` but package.json has no "${name}" script.` });
    }
  }

  // 2. npm built-ins the README leans on that resolve to no real script.
  const builtins = { test: 'hasTest', start: 'hasStart', build: 'hasBuild' };
  for (const [word, flag] of Object.entries(builtins)) {
    if (new RegExp(`\\bnpm ${word}\\b`).test(readmeText) && scan.manifest && !scan.manifest[flag]) {
      findings.push({ kind: 'missing-script', severity: 'medium', detail: `README mentions \`npm ${word}\` but package.json has no ${word} script.` });
    }
  }

  // 3. Inline-code file paths the README points at that do not exist.
  const seenPath = new Set();
  for (const m of readmeText.matchAll(/`([^`\n]+)`/g)) {
    const tok = m[1].trim();
    if (!looksLikePath(tok) || seenPath.has(tok)) continue;
    seenPath.add(tok);
    if (!fileExists(tok)) {
      findings.push({ kind: 'missing-file', severity: 'medium', detail: `README references \`${tok}\`, which does not exist in the repo.` });
    }
  }

  // 4. A CI/build badge with no CI workflow behind it.
  if (/!\[[^\]]*\]\([^)]*(actions|workflow|\/ci|build|coverage)[^)]*\)/i.test(readmeText) && !scan.signals.hasCI) {
    findings.push({ kind: 'stale-ci-badge', severity: 'low', detail: 'README shows a CI/coverage badge but there is no CI workflow — the badge is stale.' });
  }

  return { hasReadme: true, findings };
}

// Rebuild an accurate README skeleton purely from what the repo actually declares.
// Never invents features — it states only what the manifest + structure prove.
export function regenerateReadme(scan) {
  const m = scan.manifest;
  const name = m?.name || scan.name;
  const binName = m?.bin ? (typeof m.bin === 'string' ? name : Object.keys(m.bin)[0]) : null;
  const lines = [];

  lines.push(`# ${name}`);
  lines.push('');
  lines.push(m?.description || '_One-line description of what this project does._');
  lines.push('');

  lines.push('## Install');
  lines.push('');
  lines.push('```');
  lines.push('npm install');
  lines.push('```');
  if (m?.engines?.node) {
    lines.push('');
    lines.push(`Requires Node ${m.engines.node}.`);
  }
  lines.push('');

  if (m?.scripts?.length) {
    lines.push('## Scripts');
    lines.push('');
    for (const s of m.scripts) lines.push(`- \`npm run ${s}\``);
    lines.push('');
  }

  if (binName) {
    lines.push('## Usage');
    lines.push('');
    lines.push('```');
    lines.push(`${binName} --help`);
    lines.push('```');
    lines.push('');
  }

  const topDirs = scan.structure.rows.map((r) => r.name).slice(0, 8);
  if (topDirs.length) {
    lines.push('## Layout');
    lines.push('');
    for (const d of topDirs) lines.push(`- \`${d}/\``);
    lines.push('');
  }

  lines.push('## License');
  lines.push('');
  lines.push(scan.signals.hasLicense ? 'See `LICENSE`.' : '_No license file yet._');
  lines.push('');

  return lines.join('\n');
}
