package dev.motu.android.web;

import java.util.Map;

/**
 * The browser JVM's entry point: runs the renderer test with JUnit, and with -Dmotu.watchdog=<seconds>
 * prints every thread's top frames on that period, which is the only profiler a browser JVM has.
 */
public final class BrowserMain {
  public static void main(String[] args) {
    // JUnit, Robolectric and the Android sandbox's classes: the first stretch of the boot.
    MotuProgress.step("framework");
    long period = Long.getLong("motu.watchdog", 0L);
    if (period > 0) {
      org.robolectric.util.PerfStatsCollector.getInstance().setEnabled(true);
      Thread dog = new Thread(() -> {
        long start = System.currentTimeMillis();
        long lastCalls = -1;
        int still = 0;
        while (true) {
          try { Thread.sleep(period * 1000); } catch (InterruptedException e) { return; }
          org.robolectric.internal.bytecode.RoboCallSite.sample = true;
          System.out.print("MOTU_RECENT calls=" + org.robolectric.internal.bytecode.RoboCallSite.calls + "\n"
              + org.robolectric.internal.bytecode.RoboCallSite.recent());
          {
            StringBuilder c = new StringBuilder("MOTU_LOADER now=" + org.robolectric.internal.bytecode.SandboxClassLoader.motuLoading
                + " phase=" + org.robolectric.internal.bytecode.SandboxClassLoader.motuPhase + " for "
                + (System.currentTimeMillis() - org.robolectric.internal.bytecode.SandboxClassLoader.motuSince) + "ms; "
                + org.robolectric.internal.bytecode.SandboxClassLoader.motuLoaderStats() + "; recent:");
            int at = org.robolectric.internal.bytecode.SandboxClassLoader.motuRecentAt;
            for (int i = 1; i <= 8; i++) {
              String n = org.robolectric.internal.bytecode.SandboxClassLoader.MOTU_RECENT[(at - i) & 31];
              if (n != null) c.append(' ').append(n);
            }
            System.out.println(c);
          }
          long now = org.robolectric.internal.bytecode.RoboCallSite.calls;
          still = now == lastCalls ? still + 1 : 0;
          lastCalls = now;
          // -Dmotu.stopStuck=true: two silent periods in a row, and the renderer thread is stopped so
          // its ThreadDeath carries the stack of wherever it was looping.
          if (still >= 2 && Boolean.getBoolean("motu.stopStuck")) {
            Thread stuck = org.robolectric.internal.bytecode.RoboCallSite.lastThread;
            System.out.println("MOTU_STOPPING " + stuck);
            if (stuck != null) stuck.stop();
          }
          StringBuilder b = new StringBuilder("MOTU_WATCHDOG +" + (System.currentTimeMillis() - start) / 1000 + "s\n");
          for (Map.Entry<Thread, StackTraceElement[]> e : Thread.getAllStackTraces().entrySet()) {
            if (e.getKey() == Thread.currentThread()) continue;
            StackTraceElement[] st = e.getValue().length > 0 ? e.getValue() : e.getKey().getStackTrace();
            b.append("  [").append(e.getKey().getName()).append(" ").append(e.getKey().getState())
                .append(", ").append(st.length).append(" frames]\n");
            for (int i = 0; i < Math.min(st.length, 25); i++) b.append("    ").append(st[i]).append('\n');
          }
          // Robolectric times its own phases; with no stacks, that is where the time is visible.
          try {
            java.util.List<org.robolectric.pluginapi.perf.Metric> ms =
                new java.util.ArrayList<>(org.robolectric.util.PerfStatsCollector.getInstance().getMetrics());
            ms.sort((x, y) -> Long.compare(y.getElapsedNs(), x.getElapsedNs()));
            for (org.robolectric.pluginapi.perf.Metric m : ms.subList(0, Math.min(12, ms.size())))
              b.append("  perf ").append(m.getName()).append(" x").append(m.getCount())
                  .append(" ").append(m.getElapsedNs() / 1_000_000).append("ms\n");
          } catch (Throwable t) { b.append("  perf: ").append(t).append('\n'); }
          System.out.print(b);
        }
      }, "motu-watchdog");
      dog.setDaemon(true);
      dog.start();
    }
    // -Dmotu.sampleMs=<n> (with -Dmotu.watchdog): every n ms, the next thread through a framework call
    // prints its stack (MOTU_SAMPLE) — a sampling profiler for a JVM that cannot read other threads.
    long sampleMs = Long.getLong("motu.sampleMs", 0L);
    if (sampleMs > 0) {
      Thread sampler = new Thread(() -> {
        while (true) {
          try { Thread.sleep(sampleMs); } catch (InterruptedException e) { return; }
          org.robolectric.internal.bytecode.RoboCallSite.sample = true;
        }
      }, "motu-sampler");
      sampler.setDaemon(true);
      sampler.start();
    }
    // -Dmotu.timeBc=true: what Robolectric's AndroidTestEnvironment.<clinit> pays for its BouncyCastleProvider.
    if (Boolean.getBoolean("motu.timeBc")) {
      long t = System.nanoTime();
      new org.bouncycastle.jce.provider.BouncyCastleProvider();
      long t2 = System.nanoTime();
      new org.bouncycastle.jce.provider.BouncyCastleProvider();
      System.out.println("MOTU_BC first " + (t2 - t) / 1_000_000 + "ms, second " + (System.nanoTime() - t2) / 1_000_000 + "ms");
    }
    // AndroidJUnit4 delegates to the runner this names: Robolectric's, reading the app's resources
    // where the page is (MotuBrowserRunner).
    if (System.getProperty("android.junit.runner") == null)
      System.setProperty("android.junit.runner", "dev.motu.android.web.MotuBrowserRunner");
    org.junit.runner.JUnitCore.main("dev.motu.android.MotuRenderer");
  }
}
