import java.lang.invoke.*;

/** What each MethodHandle shape costs per call: the layers Robolectric's interception is built from. */
public class MhBench {
  static long sink;

  static int target(int i) { return i + 1; }

  interface Body { void run(int n) throws Throwable; }

  static final class Holder {
    volatile MethodHandle target;
    MethodHandle get() { return target; }
  }

  static void time(String name, Body b) throws Throwable {
    int n = 1;
    long took;
    while (true) {
      b.run(n);
      long t = System.nanoTime();
      b.run(n);
      took = System.nanoTime() - t;
      if (took >= 200_000_000L || n >= (1 << 26)) break;
      n = took < 1_000_000 ? n * 8 : Math.max(n + 1, (int) (n * (200_000_000.0 / took) * 1.1));
    }
    System.out.printf("%-28s %12.1f ns/op  (%d ops)%n", name, (double) took / n, n);
  }

  public static void main(String[] a) throws Throwable {
    MethodHandles.Lookup l = MethodHandles.lookup();
    MethodType t = MethodType.methodType(int.class, int.class);
    MethodHandle direct = l.findStatic(MhBench.class, "target", t);

    MutableCallSite mcs = new MutableCallSite(direct);
    MethodHandle mcsInvoker = mcs.dynamicInvoker();

    // Spike A's trampoline: the current target read from a holder on every call.
    Holder h = new Holder();
    h.target = direct;
    MethodHandle get = l.findVirtual(Holder.class, "get", MethodType.methodType(MethodHandle.class));
    MethodHandle tramp = MethodHandles.foldArguments(MethodHandles.exactInvoker(t), get.bindTo(h));

    // A Robolectric-like target: a guard plus an argument filter around the original.
    MethodHandle test = MethodHandles.dropArguments(MethodHandles.constant(boolean.class, true), 0, int.class);
    MethodHandle guarded = MethodHandles.guardWithTest(test, direct, direct);
    MethodHandle filtered = MethodHandles.filterArguments(guarded, 0, MethodHandles.identity(int.class));
    Holder h2 = new Holder();
    h2.target = filtered;
    MethodHandle trampChain = MethodHandles.foldArguments(MethodHandles.exactInvoker(t), get.bindTo(h2));

    time("direct call", n -> { int s = 0; for (int i = 0; i < n; i++) s += target(i); sink += s; });
    time("MH.invokeExact", n -> { int s = 0; for (int i = 0; i < n; i++) s += (int) direct.invokeExact(i); sink += s; });
    time("MutableCallSite invoker", n -> { int s = 0; for (int i = 0; i < n; i++) s += (int) mcsInvoker.invokeExact(i); sink += s; });
    time("trampoline (Spike A)", n -> { int s = 0; for (int i = 0; i < n; i++) s += (int) tramp.invokeExact(i); sink += s; });
    time("guard+filter chain", n -> { int s = 0; for (int i = 0; i < n; i++) s += (int) filtered.invokeExact(i); sink += s; });
    time("trampoline + chain", n -> { int s = 0; for (int i = 0; i < n; i++) s += (int) trampChain.invokeExact(i); sink += s; });
    System.out.println("done " + sink);
  }
}
