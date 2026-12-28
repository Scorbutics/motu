// Publishing a lagoon to a host instead of to a file.
//
// Two shapes. `uploadManifest` is the default: the lagoon as content-addressed chunks plus a manifest,
// so a republish sends only what changed (lib/lagoon-bundle.mjs). `uploadLagoon` is the one-file shape
// (`--single`): the same self-contained fragment `publish` writes for an Artifact, POSTed as is.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { sendMissingChunks, MANIFEST_TYPE } from './lagoon-bundle.mjs';

/**
 * ONE host for every agent on this machine.
 *
 * The point of a long-running host is that nobody has to be told where it is: an agent runs
 * `motu lagoon publish --remote` with no argument, in whatever project it happens to be working on,
 * and lands in the same place as every other agent. So the URL and token have a well-known home,
 * and the flag and the environment variable stay available to override it.
 *
 * Precedence: an explicit flag, then $MOTU_HOST_URL / $MOTU_HOST_TOKEN, then this file.
 */
export function loadHostConfig() {
  const file = resolve(process.env.MOTU_CONFIG_HOME || resolve(homedir(), '.config/motu'), 'host.json');
  if (!existsSync(file)) return {};
  try {
    const cfg = JSON.parse(readFileSync(file, 'utf8'));
    return { url: typeof cfg.url === 'string' ? cfg.url : undefined, token: typeof cfg.token === 'string' ? cfg.token : undefined, file };
  } catch {
    // A malformed file must not stop a publish that also has a flag or an env var.
    return {};
  }
}

/** Run git, quietly. Absence of git, or of a repo, is a normal case here — not an error. */
function git(cwd, args) {
  const res = spawnSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  return res.status === 0 ? res.stdout.trim() : null;
}

/** Trim a host-safe segment out of a git ref or a directory name. */
function segment(raw, max = 64) {
  const s = String(raw ?? '')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max);
  return /^[A-Za-z0-9]/.test(s) ? s : null;
}

/**
 * WHO IS PUBLISHING? With no accounts yet, the repo id has to come from the repo itself, and the git
 * remote is the only name that is stable across machines and clones — a directory name is whatever
 * someone typed when they cloned. Falls back to the directory when there is no remote (or no git),
 * because a project that has not been pushed anywhere must still be publishable.
 */
export function gitIdentity(cwd) {
  const origin = git(cwd, ['remote', 'get-url', 'origin']);
  let repo = null;
  if (origin) {
    // Both spellings of a remote: git@host:owner/name.git and https://host/owner/name.git
    const m = origin.replace(/\.git$/, '').match(/[:/]([^/:]+)\/([^/]+)$/);
    if (m) {
      const owner = segment(m[1]);
      const name = segment(m[2]);
      if (owner && name) repo = `${owner}/${name}`;
    }
  }
  if (!repo) repo = segment(basename(cwd));

  const sha = git(cwd, ['rev-parse', 'HEAD']);
  const branchRaw = git(cwd, ['rev-parse', '--abbrev-ref', 'HEAD']);
  const dirty = git(cwd, ['status', '--porcelain']);
  return {
    repo,
    // A dirty tree's HEAD sha would be a LIE about what those bytes are: the immutable URL would name
    // a commit that does not contain what you are looking at. Let the host fall back to the content
    // hash instead — it is always true, and it is what content addressing is for.
    sha: sha && !dirty ? sha.slice(0, 12) : null,
    branch: branchRaw && branchRaw !== 'HEAD' ? segment(branchRaw) : null,
    dirty: !!dirty,
  };
}

/** `--pr 12` as a number; null when it was not passed. Throws on anything else. */
export function prNumber(argv) {
  if (argv.pr === undefined || argv.pr === false) return null;
  if (!/^[1-9][0-9]{0,9}$/.test(String(argv.pr)) || argv.pr === true) throw new Error('--pr needs a pull request number, e.g. --pr 12');
  return Number(argv.pr);
}

/**
 * Does this host know pull requests? Asked BEFORE anything is sent: a host from before them ignores the
 * parameter and would move `latest` to the pull request's build.
 */
export async function assertHostTakesPr(url) {
  const res = await fetch(`${String(url).replace(/\/+$/, '')}/api/health`);
  const health = await res.json().catch(() => null);
  if (!res.ok || !health) throw new Error(`could not ask ${url} what it supports (${res.status})`);
  if (!health.features?.includes('pr')) throw new Error(`${url} is a host from before --pr: it would move \`latest\` to this build. Update it first`);
}

/** POST the fragment. Gzipped: ~430 kB of inlined bundle goes over the wire at roughly a quarter. */
export async function uploadLagoon({ url, token, repo, slug, title, sha, branch, brand, body, pr }) {
  const base = String(url).replace(/\/+$/, '');
  const qs = new URLSearchParams({ repo, slug, title });
  if (sha) qs.set('sha', sha);
  if (branch) qs.set('branch', branch);
  if (pr) qs.set('pr', String(pr));
  // The project's own colour, so tools that list repositories can be the right one. Kept off the
  // record and on the repo by the host: it describes the project, not this build.
  if (brand) qs.set('brand', brand);

  const gz = gzipSync(Buffer.from(body, 'utf8'));
  const res = await fetch(`${base}/api/publish?${qs}`, {
    method: 'POST',
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'content-encoding': 'gzip',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: gz,
  });

  const text = await res.text();
  let payload = null;
  try {
    payload = JSON.parse(text);
  } catch {
    /* a non-JSON body means a proxy answered, not the host — report it verbatim below */
  }
  if (!res.ok) {
    const detail = payload?.error ?? text.slice(0, 200).replace(/\s+/g, ' ').trim();
    throw new Error(`host refused the upload (${res.status}): ${detail || 'no detail'}`);
  }

  // DID IT STORE WHAT WE SENT? A 200 with a URL in it is not an answer to that question, and for a
  // while it was the only one we had: the CLI printed the host's URLs as fact and never checked one.
  // When a publish then looked wrong, there was nothing to distinguish "the host mis-stored it" from
  // "you are looking at the wrong thing" — which cost an afternoon of diagnosing a host bug that did
  // not exist.
  //
  // Hashing costs nothing over the wire, which is why it is the check rather than fetching the page
  // back: both sides hold the bytes, so both can name them. A host that returns no hash is older than
  // this and is simply unverified — say that, never silently pass.
  const sentHash = createHash('sha256').update(body, 'utf8').digest('hex');
  const verified = payload?.hash ? payload.hash === sentHash : null;
  if (verified === false) {
    throw new Error(
      `host stored different bytes than were sent (sent ${sentHash.slice(0, 12)}, host has ${String(payload.hash).slice(0, 12)}) — ` +
      `the URLs it returned would show someone else's build`,
    );
  }

  return { ...payload, base, sentBytes: gz.length, verified };
}

/**
 * Publish a CHUNKED lagoon: the chunks the host lacks, then the manifest as the record.
 *
 * Verified the same way the single file is: the host names the content it stored, and that must be
 * the manifest's own hash — which pins every chunk, because the manifest names each one by its hash.
 */
export async function uploadManifest({ url, token, repo, slug, title, sha, branch, brand, bundle, manifest, pr }) {
  const base = String(url).replace(/\/+$/, '');
  // Only the bundle's own files: a manifest's other refs were sent by whoever added them.
  const own = Object.fromEntries(Object.entries(manifest.hashes).filter(([name]) => bundle.files.has(name)));
  const chunks = await sendMissingChunks({ base, token, files: bundle.files, hashes: own });
  const qs = new URLSearchParams({ repo, slug, title });
  if (sha) qs.set('sha', sha);
  if (branch) qs.set('branch', branch);
  if (pr) qs.set('pr', String(pr));
  if (brand) qs.set('brand', brand);
  const gz = gzipSync(Buffer.from(manifest.json, 'utf8'));
  const res = await fetch(`${base}/api/publish?${qs}`, {
    method: 'POST',
    headers: { 'content-type': MANIFEST_TYPE, 'content-encoding': 'gzip', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: gz,
  });
  const text = await res.text();
  let payload = null;
  try {
    payload = JSON.parse(text);
  } catch {
    /* reported below */
  }
  if (!res.ok) throw new Error(`host refused the manifest (${res.status}): ${payload?.error ?? text.slice(0, 200)}`);
  const verified = payload?.hash ? payload.hash === manifest.hash : null;
  if (verified === false) {
    throw new Error(`host stored a different manifest than was sent (sent ${manifest.hash.slice(0, 12)}, host has ${String(payload.hash).slice(0, 12)})`);
  }
  return { ...payload, base, chunks, sentBytes: chunks.sentBytes + gz.length, verified };
}
