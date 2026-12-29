// `motu lagoon unpublish` — take a lagoon, or builds of it, off the lagoon host.
//
// Without --yes nothing is removed: it says which builds would go and how much room they hold. The host's
// own retention forgets old builds only when a repo passes its cap; this is the removal a person decides.
import { gitIdentity, loadHostConfig, prNumber } from '../lib/remote.mjs';
import { REPO_ROOT, color, paths } from '../lib/util.mjs';

const mb = (n) => `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0)} MB`;

/** Exit code: 0 done (or shown), 1 refused by the host, 2 could not ask it. */
export async function lagoonUnpublishCommand(argv) {
  const cfg = loadHostConfig();
  const base = String((typeof argv.remote === 'string' && argv.remote) || process.env.MOTU_HOST_URL || cfg.url || '').replace(/\/+$/, '');
  if (!/^https?:\/\//.test(base)) {
    console.error(color.red('✗ no lagoon host: pass --remote <url>, set MOTU_HOST_URL, or put {"url","token"} in ~/.config/motu/host.json'));
    return 2;
  }
  const token = (typeof argv.token === 'string' && argv.token) || process.env.MOTU_HOST_TOKEN || cfg.token;
  const auth = token ? { authorization: `Bearer ${token}` } : {};
  const fail = (code, message) => {
    if (argv.json) console.log(JSON.stringify({ ok: false, error: message }));
    else console.error(color.red(`✗ ${message}`));
    return code;
  };
  const slug = argv._?.[0];
  const named = typeof argv.repo === 'string' ? argv.repo : null;
  if (argv.old && argv.build !== undefined) return fail(1, '--old and --build are two different removals: pass one');
  if (argv.build !== undefined && typeof argv.build !== 'string') return fail(1, '--build needs a commit or a content hash');

  let pr;
  try {
    pr = prNumber(argv);
  } catch (err) {
    return fail(1, err.message);
  }
  if (pr && (argv.old || argv.build !== undefined)) return fail(1, '--pr takes every build of the pull request: no --old or --build with it');

  try {
    if (!slug && !pr) {
      const res = await fetch(`${base}/api/repos`, { headers: auth });
      if (!res.ok) return fail(2, `${base} answered ${res.status}`);
      const repos = (await res.json()).repos.filter((r) => !named || r.repo === named);
      if (argv.json) console.log(JSON.stringify({ ok: true, repos }, null, 2));
      else for (const r of repos) {
        console.log(`${color.bold(r.repo)} ${color.dim(`${r.records} build(s)`)}`);
        for (const s of r.slugs) console.log(`  ${s}`);
      }
      return 0;
    }
    const repo = named ?? paths.publishAs?.repo ?? gitIdentity(REPO_ROOT).repo;
    if (!repo) return fail(1, 'which repo? pass --repo <owner/name>');
    const builds = argv.old ? 'old' : argv.build ?? 'all';
    const what = pr ? { pr: String(pr), ...(slug ? { slug: String(slug) } : {}) } : { slug: String(slug), builds };
    const q = new URLSearchParams({ repo, ...what, ...(argv.yes ? {} : { dryRun: '1' }) });
    const res = await fetch(`${base}/api/unpublish?${q}`, { method: 'POST', headers: auth });
    const body = await res.json().catch(() => null);
    if (pr && res.status === 400 && /builds/.test(body?.error ?? '')) return fail(2, `${base} is a host from before --pr: update it first`);
    if (!body) return fail(2, `${base} answered ${res.status}: a host from before \`unpublish\`? Update it`);
    if (!res.ok) return fail(res.status >= 500 ? 2 : 1, body.error ?? `${base} answered ${res.status}`);
    if (argv.json) {
      console.log(JSON.stringify(body, null, 2));
      return 0;
    }
    for (const r of body.removed) console.log(`  ${r.hash.slice(0, 12)}  ${r.publishedAt.slice(0, 16).replace('T', ' ')}  ${r.sha.slice(0, 10)}${pr ? `  ${r.slug}` : ''}${r.branch ? `  ${r.branch}` : ''}`);
    const said = `${body.removed.length} build(s) of ${repo} ${[pr && `pull request ${pr}`, slug].filter(Boolean).join(', ')}, ${mb(body.bytes)} no other lagoon uses${body.kept ? `; ${body.kept} kept` : ''}`;
    if (!body.removed.length) console.log(`nothing to remove: ${said}`);
    else if (body.dryRun) console.log(`${color.yellow('would remove')} ${said}. ${pr || builds === 'all' ? 'Its URLs stop working. ' : ''}Add --yes to do it.`);
    else console.log(`${color.green('✓')} removed ${said}`);
    return 0;
  } catch (err) {
    return fail(2, `${base} could not be asked: ${err.message}`);
  }
}
