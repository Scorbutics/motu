#!/usr/bin/env bash
# Serve THIS machine's native renderer to a published lagoon, through the lagoon host.
#
#   deploy/oracle/renderer-tunnel.sh ubuntu@<host> [local port, default 8787]
#
# An SSH reverse tunnel puts the renderer on the host's loopback (127.0.0.1:8788); the host's caddy
# forwards wss://<host>/__motu_renderer there (see README.md, "A renderer for the lagoon"). The host
# itself is too small to run one. Reconnects by itself; stop it with Ctrl-C (or kill it).
#
# Start the renderer in PUBLIC mode for this — anyone who opens the lagoon can reach it, and a public
# renderer refuses what only its operator may ask (shutdown, bench, frames):
#
#   examples/android-hello/motu/android/run-renderer.sh -Pmotu.renderer.public=true
set -u
target=${1:?usage: renderer-tunnel.sh <ssh target> [local port]}
port=${2:-8787}
while true; do
  ssh -N -o ExitOnForwardFailure=yes -o ServerAliveInterval=15 -o ServerAliveCountMax=3 \
    -R "127.0.0.1:8788:127.0.0.1:${port}" "$target"
  echo "renderer-tunnel: the tunnel closed ($?); again in 5 s" >&2
  sleep 5
done
