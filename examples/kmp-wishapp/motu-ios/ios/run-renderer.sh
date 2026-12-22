#!/usr/bin/env bash
# The lagoon's iOS renderer (roots/lagoon/lagoon.config.json): OpenSwiftUI on Linux, ../linux.
exec "$(dirname "$0")/../linux/run-renderer.sh"
