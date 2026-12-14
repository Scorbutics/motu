// CheerpJ 5: a MutableCallSite target set after construction is ignored once the invokedynamic is linked.
// Expected (HotSpot): every line prints "hello a / hello b" (retarget cases: "hello a / other b").
// Needs ASM on the classpath (it generates the invokedynamic). Robolectric workaround: web/patches/.../RoboCallSite.java
import java.lang.invoke.*;
import org.objectweb.asm.*;
public class MutableCallSiteSetTarget {
  public static String hello(String s) { return "hello " + s; }
  public static String other(String s) { return "other " + s; }
  // bootstrap: MutableCallSite(type) then setTarget — Robolectric's shape
  public static CallSite bsmLate(MethodHandles.Lookup l, String n, MethodType t) throws Exception {
    MutableCallSite cs = new MutableCallSite(t);
    cs.setTarget(l.findStatic(MutableCallSiteSetTarget.class, "hello", t));
    return cs;
  }
  public static CallSite bsmEarly(MethodHandles.Lookup l, String n, MethodType t) throws Exception {
    return new MutableCallSite(l.findStatic(MutableCallSiteSetTarget.class, "hello", t));
  }
  static MutableCallSite kept;
  static final class Holder { volatile MethodHandle target; MethodHandle get() { return target; } }
  static final class Tramp extends MutableCallSite {
    final Holder h;
    Tramp(MethodType t) { this(t, new Holder()); }
    private Tramp(MethodType t, Holder h) { super(tramp(t, h)); this.h = h; }
    static MethodHandle tramp(MethodType t, Holder h) {
      try {
        MethodHandle get = MethodHandles.lookup().findVirtual(Holder.class, "get", MethodType.methodType(MethodHandle.class)).bindTo(h);
        return MethodHandles.foldArguments(MethodHandles.exactInvoker(t), get);
      } catch (ReflectiveOperationException e) { throw new AssertionError(e); }
    }
    @Override public void setTarget(MethodHandle m) { h.target = m; }
  }
  public static CallSite bsmTramp(MethodHandles.Lookup l, String n, MethodType t) throws Exception {
    Tramp cs = new Tramp(t);
    cs.setTarget(l.findStatic(MutableCallSiteSetTarget.class, "hello", t));
    kept = cs;
    return cs;
  }
  public static CallSite bsmRetarget(MethodHandles.Lookup l, String n, MethodType t) throws Exception {
    kept = new MutableCallSite(l.findStatic(MutableCallSiteSetTarget.class, "hello", t));
    return kept;
  }
  // generate a class with an invokedynamic to the given bootstrap
  static Class<?> gen(String name, String bsm) throws Exception {
    ClassWriter cw = new ClassWriter(ClassWriter.COMPUTE_FRAMES | ClassWriter.COMPUTE_MAXS);
    cw.visit(Opcodes.V11, Opcodes.ACC_PUBLIC, name, null, "java/lang/Object", null);
    MethodVisitor mv = cw.visitMethod(Opcodes.ACC_PUBLIC | Opcodes.ACC_STATIC, "run", "(Ljava/lang/String;)Ljava/lang/String;", null, null);
    mv.visitCode(); mv.visitVarInsn(Opcodes.ALOAD, 0);
    Handle h = new Handle(Opcodes.H_INVOKESTATIC, "MutableCallSiteSetTarget", bsm,
      "(Ljava/lang/invoke/MethodHandles$Lookup;Ljava/lang/String;Ljava/lang/invoke/MethodType;)Ljava/lang/invoke/CallSite;", false);
    mv.visitInvokeDynamicInsn("x", "(Ljava/lang/String;)Ljava/lang/String;", h);
    mv.visitInsn(Opcodes.ARETURN); mv.visitMaxs(0, 0); mv.visitEnd(); cw.visitEnd();
    byte[] b = cw.toByteArray();
    return new ClassLoader(MutableCallSiteSetTarget.class.getClassLoader()) {
      Class<?> d() { return defineClass(name, b, 0, b.length); } }.d();
  }
  static void t(String label, String bsm) {
    try {
      Class<?> c = gen("G_" + bsm, bsm);
      String r1 = (String) c.getMethod("run", String.class).invoke(null, "a");
      if (kept != null && (bsm.equals("bsmRetarget") || bsm.equals("bsmTramp"))) kept.setTarget(MethodHandles.lookup().findStatic(MutableCallSiteSetTarget.class, "other", MethodType.methodType(String.class, String.class)));
      String r2 = (String) c.getMethod("run", String.class).invoke(null, "b");
      System.out.println("INDY " + label + ": " + r1 + " / " + r2);
    } catch (Throwable e) { System.out.println("INDY " + label + ": FAIL " + e + " / " + e.getCause()); }
  }
  public static void main(String[] a) {
    t("ctor-target", "bsmEarly");
    t("setTarget-in-bsm", "bsmLate");
    t("retarget-after-link", "bsmRetarget");
    t("trampoline", "bsmTramp");
  }
}
