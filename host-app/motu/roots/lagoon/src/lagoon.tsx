// Lagoon overrides: what a JSON declaration cannot hold.
//
// Everything the lagoon DOES lives in @motujs/react (`startLagoon`), and everything it can be TOLD is in
// ../lagoon.config.json. This file is the MAP between them — ONE LINE PER REGION — and nothing else.
// Each region's own seed, arrangement and stand-ins live beside it in `regions/`, and its invented
// data lives with the rest of the evidence in `src/shared/`.
import type { LagoonOverrides } from '@motujs/react';
import { corpusRegion } from './regions/corpus.js';
import { harbourRegion } from './regions/harbour.js';
import { quayRegion } from './regions/quay.js';
import { indexRegion } from './regions/index.js';
import { lagoonViewRegion } from './regions/lagoon-view.js';
import { reviewRegion } from './regions/review.js';
import { signinRegion } from './regions/signin.js';
import { shareLinksRegion, shareLinksWorlds } from './regions/share-links.js';

/**
 * Every region this project previews — each entry BOUND to the archipelago it is about.
 *
 * An array, not a map: `overridesFor(signinArchipelago, …)` carries its own id, so the region's name
 * is written once, in the archipelago, and nothing here can disagree with it.
 */
export const regions: LagoonOverrides['regions'] = [
  corpusRegion,
  harbourRegion,
  indexRegion,
  quayRegion,
  lagoonViewRegion,
  reviewRegion,
  signinRegion,
  shareLinksRegion,
];

/** Worlds: named answers for states no flow reaches from the default one (share-links.req.toml [[world]]). */
export const worlds = shareLinksWorlds;
