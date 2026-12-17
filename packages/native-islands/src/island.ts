// @motujs/native-islands — A native island: a motu island whose renderer is a platform process.
import { defineIsland, elementRoot, ROOT_SLOT_ATTRIBUTE, type ElementRoot, type IslandInstance, type MotuTheme } from '@motujs/core';
import { copied, DEVICE_CSS, DevicePanel, headsUp, SystemUi, systemBars, vibrate, type DeviceNotification, type DeviceOutside, type DevicePending, type DeviceState, type SystemBarsState } from './device-ui.js';
import { type NativeContract, type NativeElementSpec } from './protocol.js';
import { observed } from './screen.js';
import { mountNative } from './mount.js';


/** An input by Kotlin parameter name, or `{ name, default }` when the composable has no default of its own. */
/**
 * A native island as an element-registry entry. It registers itself (`define`), the way an AngularJS
 * island does, and carries its contract as a literal type so the archipelago's wiring check
 * (`RegionWiringOk`) sees the events it declares.
 */
export function nativeElement<const C extends NativeContract>(spec: NativeElementSpec<C>) {
  observed.set(spec.target, spec.tag);
  return {
    tag: spec.tag,
    platform: spec.platform,
    target: spec.target,
    define: (shared: { css?: string; defaultTheme?: MotuTheme }) =>
      defineIsland(spec.tag, (ctx) => mountNative(spec, ctx.container, ctx.props), {
        contract: {
          input: (spec.contract.input ?? []).map((i) => (typeof i === 'string' ? i : { ...i })),
          output: { ...(spec.contract.output ?? {}) },
        },
        css: shared.css,
        defaultTheme: shared.defaultTheme,
        isolation: 'light',
      }),
    options: { contract: spec.contract },
  };
}
