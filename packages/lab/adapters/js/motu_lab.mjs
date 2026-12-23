// What a JS product loads from `$MOTU_LAB_ADAPTERS/js`: the adapter of the motu driving it, as the Ruby
// and Python products do, for one that does not depend on `@motujs/lab`.
export { createLab, Refuse } from '../../src/adapter.mjs';
export { createBackendLab, KILLED, OUTCOMES } from '../../src/backend.mjs';
export { listen, stdioChannel } from '../../src/node.mjs';
