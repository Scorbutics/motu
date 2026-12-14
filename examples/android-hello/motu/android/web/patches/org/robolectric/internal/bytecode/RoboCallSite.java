package org.robolectric.internal.bytecode;

import java.lang.invoke.MethodHandle;
import java.lang.invoke.MethodHandles;
import java.lang.invoke.MethodType;
import java.lang.invoke.MutableCallSite;

/**
 * Browser-only replacement for Robolectric's RoboCallSite (same name, same API), put first on the
 * CheerpJ classpath by stage.mjs. Never used on a desktop JVM.
 *
 * <p>CheerpJ 5 takes a snapshot of a MutableCallSite's target when an invokedynamic is linked and
 * ignores setTarget after that, so Robolectric's bootstrap (construct, then setTarget) links to
 * "uninitialized call site". Here the target the JVM sees never changes: it is a trampoline that
 * reads the current target from a holder on every call, and setTarget writes the holder.
 */
public class RoboCallSite extends MutableCallSite {
  private static final MethodHandle HOLDER_GET;

  static {
    try {
      HOLDER_GET = MethodHandles.lookup()
          .findVirtual(Holder.class, "get", MethodType.methodType(MethodHandle.class));
    } catch (ReflectiveOperationException e) {
      throw new AssertionError(e);
    }
  }

  /**
   * Set by dev.motu.android.web.BrowserMain's watchdog: the next thread through any instrumented
   * framework call prints its own stack. A browser JVM cannot read another thread's stack, and every
   * call into the Android framework passes here, so this is how a stuck renderer says where it is.
   */
  public static volatile boolean sample;

  /** The last call sites passed through, newest at RING[(ringAt - 1) & 63]: what a silent thread did last. */
  public static final RoboCallSite[] RING = new RoboCallSite[64];
  public static int ringAt;
  /** The probes below cost a few writes per framework call: only with -Dmotu.watchdog. */
  static final boolean PROBE = Long.getLong("motu.watchdog", 0L) > 0;

  public static volatile long calls;
  /** The thread that last made an intercepted call: the one to stop when nothing moves. */
  public static volatile Thread lastThread;

  public static String recent() {
    StringBuilder b = new StringBuilder();
    int at = ringAt;
    for (int i = 1; i <= 64; i++) {
      RoboCallSite s = RING[(at - i) & 63];
      if (s == null) break;
      b.append("    ").append(s.describe()).append('\n');
    }
    return b.toString();
  }

  String describe() {
    String name = this instanceof MethodCallSite ? ((MethodCallSite) this).getName() : "<init>";
    return theClass.getName() + "." + name + type();
  }

  static final class Holder {
    volatile MethodHandle target;
    RoboCallSite site;

    MethodHandle get() {
      if (!PROBE) return target;
      RING[ringAt++ & 63] = site;
      calls++;
      lastThread = Thread.currentThread();
      if (sample) {
        sample = false;
        StringBuilder b = new StringBuilder("MOTU_SAMPLE [" + Thread.currentThread().getName() + "]\n");
        StackTraceElement[] st = new Throwable().getStackTrace();
        for (int i = 1; i < Math.min(st.length, 40); i++) b.append("    ").append(st[i]).append('\n');
        System.out.print(b);
      }
      return target;
    }
  }

  private final Class<?> theClass;
  private final Holder holder;

  public RoboCallSite(MethodType type, Class<?> theClass) {
    this(type, theClass, new Holder());
  }

  private RoboCallSite(MethodType type, Class<?> theClass, Holder holder) {
    super(MethodHandles.foldArguments(MethodHandles.exactInvoker(type), HOLDER_GET.bindTo(holder)));
    this.theClass = theClass;
    this.holder = holder;
    holder.site = this;
  }

  public Class<?> getTheClass() {
    return theClass;
  }

  @Override
  public void setTarget(MethodHandle target) {
    holder.target = target;
  }
}
