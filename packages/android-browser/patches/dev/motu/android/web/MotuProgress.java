package dev.motu.android.web;

/**
 * How far the browser JVM's boot has come, told to the page that booted it (index.html implements the
 * native): the page relays each step to the lagoon, which shows it on the phone's screen until the
 * first frame. Reporting only — nothing here changes what Android does or when. A JVM that is not on a
 * page (no -Dmotu.transport=page) reports nothing.
 */
public final class MotuProgress {
  private static final boolean ON = "page".equals(System.getProperty("motu.transport"));

  private MotuProgress() {}

  public static void step(String id) {
    if (!ON) return;
    try {
      report(id);
    } catch (Throwable t) {
      // A page without the native: the boot goes on unannounced.
    }
  }

  private static native void report(String id);
}
