// @motujs/native-islands — Whose app the phone shows: its name and its icon, read from the app's own files by the lagoon build.

/** An app as a phone's home screen shows it. */
export interface AppIdentity {
  name?: string;
  /** A `data:` image. Absent: the app ships none of its own, and motu's mark stands in for it. */
  icon?: string;
}

declare const __MOTU_NATIVE_IDENTITY__: (AppIdentity & { apps?: Record<string, AppIdentity> }) | undefined;

/**
 * The app of a screen. One lagoon can show several (each iOS example is its own app): `apps` then names each
 * by where it starts, which for iOS is `<module>.<App>`, so the module's name serves when nothing else does.
 */
export function appIdentity(start: string | null, platform: string | null,
  baked: (AppIdentity & { apps?: Record<string, AppIdentity> }) | undefined = typeof __MOTU_NATIVE_IDENTITY__ === 'object' ? __MOTU_NATIVE_IDENTITY__ : undefined): AppIdentity {
  const own = start ? baked?.apps?.[start] : undefined;
  const module = platform === 'ios' && start?.includes('.') ? start.split('.')[0] : undefined;
  const name = own?.name ?? baked?.name ?? module;
  // An app named in `apps` never wears another's icon.
  const icon = own ? own.icon : baked?.icon;
  return { ...(name ? { name } : {}), ...(icon?.startsWith('data:image/') ? { icon } : {}) };
}
