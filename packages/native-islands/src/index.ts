// @motujs/native-islands — an island the browser does not render.
//
// A native island is a motu island like any other: a custom element with declared inputs and outputs,
// placed in a slot, fed by the region's store, writing through its declared events. Only its RENDERER
// differs. Where a React island hands props to React, a native island hands them, over the Native
// Renderer Protocol (NRP), to a platform process — for Android, a Robolectric sandbox running the app's
// own Compose code — and paints what comes back: one frame and the semantics tree.
//
// The semantics tree is drawn as REAL DOM TEXT, positioned over the frame: each node becomes an element
// at its bounds, carrying its text, with `role="button"` where the node is clickable. So everything
// motu already does with a slot's DOM works unchanged on a native island — `expectRender` reads the text,
// a flow's `click: 'Add'` finds the node, a person reads the picture and an agent reads the words.
//
// What it does NOT do: compute anything. A tap is forwarded to the renderer; the island's own lambda
// runs THERE; what it called comes back as an `event`, which is dispatched as the declared CustomEvent.
// The store write that follows is the archipelago's, exactly as for a React island.
//
// The parts: protocol (the messages), renderers (where Android runs), client (the connection),
// island (a native island), screen (the phone screen element), mount (an element on its connection).
export { type NativeBoot, type NativeCredit, type NativeDisplay, type NativeDisplayRequest, type NrpError, type NrpEvent, type SemanticsNode, type Settled, type NativeContract, type NativeElementSpec, type NativeInput, type NativeWitness, witnessEntries, witnessLines } from './protocol.js';
export { LOCAL_RENDERER_COMMAND, type RendererKind, chooseRenderer, expectedApp, pageDisplay, renderer, rendererUrl, renderers } from './renderers.js';
export { type AudioChunk, type NativeHealth, type StreamFrame, type StreamNotice } from './client.js';
export { nativeElement } from './island.js';
export { APP_COMPOSED_EVENT, type AppComposed, NATIVE_OUTPUT_EVENT, type NativeAppSpec, type NativeNote, type NativeOutputDetail, type NativeRootSpec, nativeApp, nativeRoot } from './screen.js';
