# A lagoon host on Oracle Cloud Always Free

Free, permanently, for a box far larger than this needs. What it costs instead is a
signup that asks for a card (never charged on Always Free), a scarce instance shape,
and two firewall layers that are famous for wasting an afternoon.

The host itself is undemanding: pure Node, no native dependencies, no browser, no
image diffing — the CLI does that client-side and only uploads the result. So the
smallest Always Free shape is already oversized, and the real constraint is **disk**.

## 1. Account

Sign up at <https://signup.cloud.oracle.com>. Two things that cannot be changed later:

- **Home region.** Always Free resources exist only there, and cannot cross regions
  later to find capacity. From Australia: **Sydney** (`ap-sydney-1`) — better
  international peering — or **Melbourne** (`ap-melbourne-1`), which sometimes has
  Ampere capacity when Sydney does not.

  Latency lands the right way round. You browsing the gallery and watching live
  reloads is the interactive loop and wants to be close (~10-30 ms). A Claude Code
  cloud session publishing from US infrastructure is one ~1 MB POST plus a 30 s
  heartbeat across a ~200 ms link, which nobody will notice.
- The card is for identity verification. Always Free stays free as long as you never
  click "Upgrade to Paid".

## 2. The instance

Compute → Instances → **Create instance**.

| Field | Value |
| --- | --- |
| Image | Canonical **Ubuntu 24.04** — see the warning below |
| Shape | **VM.Standard.A1.Flex** (Ampere, ARM) |
| OCPUs / memory | 2 OCPU / 12 GB — half the free allowance, leaving room for a second box |
| Boot volume | 50 GB (of the 200 GB free total) |
| SSH keys | paste your `~/.ssh/id_ed25519.pub` |

ARM is a non-issue here: nothing on this box compiles native code or runs Chromium.

**Change the image explicitly, and check it again after changing the shape.** The
wizard defaults to **Oracle Linux**, and the image and shape pickers re-render
together — so switching shape (which you will, when A1 has no capacity) can silently
put the image back. The symptom arrives two steps later and does not mention images:
`ssh ubuntu@…` gives `Permission denied (publickey)` because Oracle Linux's user is
`opc`, and once you are in, `git` and `apt` are both missing. `provision.sh` is
apt-based and does not run on Oracle Linux; recreating the instance with Ubuntu is
much cheaper than porting it, and the VCN, subnet, route table and security list
rules all survive the rebuild.

**"Out of host capacity" is the normal outcome, not an error on your side.** A1 is
oversubscribed in most regions. Options, in order of effort: try a different
availability domain in the same region; try again at a quiet hour; drop to 1 OCPU /
6 GB, which is still plenty; or fall back to the two Always Free AMD micro
instances (`VM.Standard.E2.1.Micro`, 1 GB RAM). That fallback is a real possibility
in the Australian regions, so `provision.sh` adds 2 GB of swap by itself on any box
under 2 GB — the host runs fine in 1 GB, but `tsc` across the workspace OOMs without
it, and the failure looks like an install that simply stopped.

## 3. Open the ports — BOTH layers

This is the step everyone loses an hour to. Oracle blocks inbound traffic in two
independent places and fixing one produces no visible change.

**Layer 1 — the VCN (web console).** Networking → Virtual Cloud Networks → your VCN
→ Subnets → your subnet → its Security List → **Add Ingress Rules**:

| Source | IP protocol | Destination port |
| --- | --- | --- |
| `0.0.0.0/0` | TCP | 80 |
| `0.0.0.0/0` | TCP | 443 |

**Layer 2 — the instance's own iptables.** Oracle's Ubuntu image ships an INPUT chain
that ends in REJECT. `provision.sh` handles this, including persisting it across
reboots with `netfilter-persistent` — without that, the rules vanish on the first
restart and the site goes dark for no visible reason.

## 4. A hostname, free

**If you already own a domain**, see [`CUTOVER.md`](CUTOVER.md) — it covers pointing a
subdomain at this box, and moving an existing duckdns host onto a real name without a window
where neither works. Read its step 0 before writing the A record: on Always Free the risk
that matters is Oracle's idle reclamation, not stop/start, and reserving the IP (free, two
minutes) is what makes a plain A record safe.

Caddy needs a real name to get a certificate. If you do not own a domain:

- **DuckDNS** — <https://www.duckdns.org>, sign in with GitHub, claim
  `something.duckdns.org`, point it at the instance's public IP. Free, no expiry.
- **sslip.io** — no signup at all: `1-2-3-4.sslip.io` resolves to `1.2.3.4`. Fine for
  a first test; the shared Let's Encrypt rate limits make it a poor permanent home.

## 5. Provision

```bash
ssh ubuntu@<public-ip>
git clone --depth 1 https://github.com/Scorbutics/motu.git /tmp/motu
sudo /tmp/motu/deploy/oracle/provision.sh your-name.duckdns.org
```

It installs Node 22, pnpm, Caddy, builds the workspace, generates an upload token,
and starts both services. It is idempotent — re-run it after any change.

Then, on your laptop, `~/.config/motu/host.json`:

```json
{ "url": "https://your-name.duckdns.org", "token": "<printed by provision.sh>" }
```

Verify: `curl -sS https://your-name.duckdns.org/api/live` → `{"live":[]}`.

## 6. Before pointing anything real at it

**Reads are open by default.** On a laptop behind a tunnel that was obscurity; on a
public domain it is publication. Close the door for everything at once — including
repos that do not exist yet, which is the only way to beat the window between an
agent's first publish and your marking it private:

```bash
sudo -u motu MOTU_HOST_DIR=/var/lib/motu-host \
  node /opt/motu/packages/host/src/cli.mjs access --default private
```

A publisher keeps full access to its own lagoon: the upload token reads as admin, so
an agent can read back what it published without holding a read secret. To read a
private lagoon in a BROWSER, mint one and visit it once — it becomes a cookie and the
secret is redirected out of the URL, so every later link is a plain one:

```bash
... access --read          # then open https://<host>/?k=<secret> once, per browser
```

Or decide per repo:

```bash
sudo -u motu MOTU_HOST_DIR=/var/lib/motu-host \
  node /opt/motu/packages/host/src/cli.mjs access --repo Scorbutics/motu --private
```

`MOTU_HOST_DIR` must be set in *your shell too* — the unit file's copy is not in your
environment, and `access` writing a correct policy into the wrong directory reports
success and changes nothing.

**Back up the store.** `/var/lib/motu-host` holds the snapshot baselines, and
accepting a baseline is a decision, not a computation — losing them throws away
judgment you would have to make again.

```bash
# from your laptop, nightly
rsync -az ubuntu@<ip>:/var/lib/motu-host/ ~/backups/motu-host/
```

## 7. Who opens it: `/_stats`

`provision.sh` also turns on a visits report, built from Caddy's access log by GoAccess every
10 minutes and served at `https://<host>/_stats/` behind a login:

```bash
sudo cat /etc/motu-stats.env        # STATS_USER / STATS_PASSWORD
```

No script in the page, no cookie, no consent banner. What it shows: visitors and page views
per day, referrers (`news.ycombinator.com` arrives as one; Discord and most apps send none),
countries, browsers, and — because every state loads as `…/__motu_frame?region=…&state=…` —
which states people actually opened.

**Tag the links you post**, since the referrer is often empty: `…/latest/all?via=discord`,
`?via=linkedin`, `?via=hn`. The lagoon ignores parameters it does not know, and each tag
shows up as its own line in the report.

What reaches the log is decided in the Caddyfile, before anything is written: `?k=` read
secrets are deleted, IPs are masked to /24 (IPv6 /48), and the API, the CLI's 30 s live
heartbeat, the reload stream and lagoon assets are not logged at all. Crawlers and link-preview
bots are filtered out of the counts. Countries come from DB-IP's free country database
(CC BY 4.0), refreshed monthly.

**Turning it on for a box provisioned before this existed** — re-run the provisioning with the
SAME names as before (a name left out loses its certificate):

```bash
scp deploy/oracle/provision.sh ubuntu@<ip>:/tmp/
ssh ubuntu@<ip> sudo /tmp/provision.sh lagoon.example.com    # plus any other names it serves
```

To change the password, edit `/etc/motu-stats.env` and re-run `provision.sh`. To reset the
counts: `sudo rm -rf /var/lib/motu-stats/db/*`.

## Updating the host

`update.sh` pulls `main`, rebuilds and restarts the host; the store is not touched. From GitHub, run the
`host-update` workflow (Actions → host-update → Run workflow); its header lists the one-time setup. Or
from a computer with the key:

```bash
ssh ubuntu@<ip> sudo bash /opt/motu/deploy/oracle/update.sh
```

## A renderer for the lagoon

A published lagoon's native islands can run in the viewer's browser (`--native-web`), which is slow to
start on a phone, or on a native renderer PROCESS that streams the frames. This host is too small to
run one, so another machine lends it through an SSH reverse tunnel:

    examples/android-hello/motu/android/run-renderer.sh -Pmotu.renderer.public=true   # on that machine
    deploy/oracle/renderer-tunnel.sh ubuntu@<host>                                     # same machine
    motu lagoon publish --remote --native-web motu/android/build/lagoon-web --native-server /__motu_renderer

The Caddyfile forwards `/__motu_renderer` to the tunnel's end (127.0.0.1:8788). The strip above the phone
then offers "Server" and "In this browser"; the browser is the default. "Server" is listed only while the
tunnel answers: with nothing behind it the strip says that server rendering is not available. On the server, one person can hold
the live phone at a time (a second is told it
is busy; a phone left idle for two minutes may be taken). A public renderer refuses `shutdown`,
`bench` and `frames`: stop it on its own machine.

### Several apps' renderers behind the one tunnel

A renderer process runs one app, and the host has one tunnel. The tunnel ends at a renderer HUB
(docs/16-android.md, "One port for every app"): every page says its app (`?app=<applicationId>`, the
host keeps the query), and the hub starts that app's renderer on its first connection, on a port of its
own. A page from before the hub names none and goes to `--default`:

    MOTU_RENDERER_PORT=8786 motu renderer hub --public --default dev.example.hello --warm dev.example.hello \
      examples/android-hello/motu examples/android-legacy/motu       # every app this machine serves
    deploy/oracle/renderer-tunnel.sh ubuntu@<host> 8786              # the tunnel ends at the hub
    motu lagoon publish --remote --native-server /__motu_renderer    # in each app: no port, no app to name

`--public` starts every renderer with `-Pmotu.renderer.public=true`. An app the hub does not know is
answered 404 with the ones it serves; a lagoon published as `?app=<slug>` reaches its app by its
`publishAs.slug`.

With `ffmpeg` (libvpx-vp9) on the renderer's machine, live frames go to a page that can decode them
(WebCodecs) as VP9: 10–35x fewer bytes than the PNG rectangles, which is what a phone's link waits for.
Without it, or in a browser without a VP9 decoder, they stay PNG rectangles (exact pixels).

## Living with Always Free

- **Idle reclamation.** Oracle may reclaim an Always Free compute instance that stays
  idle for 7 days (low CPU, low network). A lagoon host you publish to a few times a
  week is probably fine; a dormant one is not. The cheapest insurance is to keep
  using it, or a cron'd `curl` against your own host.
- **200 GB total block storage**, and the unit caps the store at 1 GB per repo
  (`--max-bytes`). The default is 4 GB per repo, which fills a 50 GB boot volume
  faster than you would expect.
- **No support and no SLA.** This is a preview host, so that is the right trade — but
  do not put anything on it you would be upset to re-create.

## Then: Claude Code cloud sessions

Once the host answers on a public name, cloud sessions can publish to it. In the
cloud environment settings at claude.ai/code:

- **Network access → Custom**, add `your-name.duckdns.org`, and keep the default
  package-manager list ticked or `pnpm install` fails.
- **Environment variables**: `MOTU_HOST_URL` and `MOTU_HOST_TOKEN`. They take
  precedence over `~/.config/motu/host.json`, so no setup script is needed for config.
- Ask the agent to `motu lagoon publish --remote` when it finishes UI work. Each cloud
  session works on its own branch, so each lands at its own URL in the same gallery.
