package dev.motu.android.web;

import java.lang.reflect.Array;
import java.lang.reflect.Constructor;
import java.lang.reflect.Executable;
import java.lang.reflect.Field;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.nio.Buffer;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.List;

/**
 * The Java half of motu's JNI for native code compiled to wasm (web/native/jni/motu_jni.mjs).
 *
 * <p>CheerpJ's JS view of Java resolves classes through the application class loader and shows only
 * public members, while the native code being run expects JNI: the classes of whichever loader defined
 * the caller (Robolectric's sandbox), private members included, exact overloads, exact 64-bit values. So
 * the JS half does every class-level operation through these static helpers, with reflection.
 *
 * <p>Primitive arguments and results cross as raw 64-bit values, two ints each (low, high) in an int[],
 * because a JS number cannot carry a Java long exactly and CheerpJ accepts JS typed arrays as Java
 * arrays. Objects cross as themselves.
 */
public final class MotuJni {
  private MotuJni() {}

  public static Class<?> findClass(ClassLoader loader, String internalName) throws ClassNotFoundException {
    String name = internalName.replace('/', '.');
    switch (name) {
      case "Z": return boolean.class;
      case "B": return byte.class;
      case "C": return char.class;
      case "S": return short.class;
      case "I": return int.class;
      case "J": return long.class;
      case "F": return float.class;
      case "D": return double.class;
      case "V": return void.class;
      default: break;
    }
    return Class.forName(name, false, loader);
  }

  /** A Method or Constructor for a JNI method ID; null when there is none (JNI then reports NoSuchMethodError). */
  public static Object method(Class<?> c, String name, String sig, boolean isStatic) {
    try {
      Class<?>[] params = params(c.getClassLoader(), sig);
      if (name.equals("<init>")) {
        Constructor<?> k = c.getDeclaredConstructor(params);
        k.setAccessible(true);
        return k;
      }
      for (Class<?> k = c; k != null; k = k.getSuperclass()) {
        try {
          Method m = k.getDeclaredMethod(name, params);
          if (Modifier.isStatic(m.getModifiers()) != isStatic) continue;
          m.setAccessible(true);
          return m;
        } catch (NoSuchMethodException e) {
          // keep looking up the hierarchy, then the interfaces
        }
      }
      for (Class<?> i : allInterfaces(c)) {
        try {
          Method m = i.getDeclaredMethod(name, params);
          m.setAccessible(true);
          return m;
        } catch (NoSuchMethodException e) {
          // next
        }
      }
    } catch (ReflectiveOperationException | RuntimeException e) {
      // fall through: no such method
    }
    return null;
  }

  public static Object field(Class<?> c, String name, String sig, boolean isStatic) {
    for (Class<?> k = c; k != null; k = k.getSuperclass()) {
      try {
        Field f = k.getDeclaredField(name);
        if (Modifier.isStatic(f.getModifiers()) != isStatic) continue;
        // JNI ignores access; reflection does not, and Java 17 refuses setAccessible inside java.base
        // (java.io.FileDescriptor.fd, java.nio.Buffer.address). Those are read through Unsafe instead.
        f.trySetAccessible();
        return f;
      } catch (NoSuchFieldException | RuntimeException e) {
        // up the hierarchy
      }
    }
    return null;
  }

  /**
   * Calls a method (target null for a static one) or constructor. `prims` holds every parameter as raw
   * bits (two ints per parameter, whatever its type), `objs` the reference parameters at their index.
   * A primitive result is written to out[0..1]; a reference result is returned. Exceptions the call
   * throws propagate as themselves, for JNI to report as pending.
   */
  public static Object invoke(Object member, Object target, int[] prims, Object[] objs, int[] out)
      throws Throwable {
    Executable e = (Executable) member;
    Class<?>[] types = e.getParameterTypes();
    Object[] args = new Object[types.length];
    for (int i = 0; i < types.length; i++) {
      args[i] = types[i].isPrimitive() ? box(types[i], bits(prims, i)) : objs[i];
    }
    try {
      Object r = e instanceof Constructor
          ? ((Constructor<?>) e).newInstance(args)
          : ((Method) e).invoke(target, args);
      Class<?> ret = e instanceof Method ? ((Method) e).getReturnType() : Object.class;
      if (ret.isPrimitive()) {
        if (ret != void.class) unbox(ret, r, out);
        return null;
      }
      return r;
    } catch (InvocationTargetException ite) {
      throw ite.getCause();
    }
  }

  /** Reads a field; a primitive value is written to out[0..1] as raw bits, a reference is returned. */
  /**
   * A primitive array allocated by Java (kind: the JNI letter, as a char code). A typed array made in
   * JS passes for a Java array as a direct argument, but not as an element of an Object[] — which is
   * how invoke() receives reference arguments — so NewXxxArray has to come from here.
   */
  public static Object newPrimitiveArray(int kind, int n) {
    return Array.newInstance(descriptorPrimitive((char) kind), n);
  }

  private static Class<?> descriptorPrimitive(char k) {
    switch (k) {
      case 'Z': return boolean.class;
      case 'B': return byte.class;
      case 'C': return char.class;
      case 'S': return short.class;
      case 'I': return int.class;
      case 'J': return long.class;
      case 'F': return float.class;
      case 'D': return double.class;
      default: throw new IllegalArgumentException("not a primitive: " + k);
    }
  }

  public static Object get(Object field, Object target, int[] out) throws IllegalAccessException {
    Field f = (Field) field;
    Object v = f.canAccess(Modifier.isStatic(f.getModifiers()) ? null : target) ? f.get(target) : unsafeGet(f, target);
    if (f.getType().isPrimitive()) {
      unbox(f.getType(), v, out);
      return null;
    }
    return v;
  }

  public static void set(Object field, Object target, int lo, int hi, Object obj) throws IllegalAccessException {
    Field f = (Field) field;
    Object v = f.getType().isPrimitive() ? box(f.getType(), ((long) hi << 32) | (lo & 0xffffffffL)) : obj;
    if (f.canAccess(Modifier.isStatic(f.getModifiers()) ? null : target)) f.set(target, v);
    else unsafeSet(f, target, v);
  }

  private static final sun.misc.Unsafe UNSAFE;
  static {
    try {
      Field u = sun.misc.Unsafe.class.getDeclaredField("theUnsafe");
      u.setAccessible(true);
      UNSAFE = (sun.misc.Unsafe) u.get(null);
    } catch (ReflectiveOperationException e) {
      throw new ExceptionInInitializerError(e);
    }
  }

  @SuppressWarnings("deprecation")
  private static Object unsafeGet(Field f, Object target) {
    boolean st = Modifier.isStatic(f.getModifiers());
    Object base = st ? UNSAFE.staticFieldBase(f) : target;
    long off = st ? UNSAFE.staticFieldOffset(f) : UNSAFE.objectFieldOffset(f);
    Class<?> t = f.getType();
    if (t == int.class) return UNSAFE.getInt(base, off);
    if (t == long.class) return UNSAFE.getLong(base, off);
    if (t == boolean.class) return UNSAFE.getBoolean(base, off);
    if (t == byte.class) return UNSAFE.getByte(base, off);
    if (t == char.class) return UNSAFE.getChar(base, off);
    if (t == short.class) return UNSAFE.getShort(base, off);
    if (t == float.class) return UNSAFE.getFloat(base, off);
    if (t == double.class) return UNSAFE.getDouble(base, off);
    return UNSAFE.getObject(base, off);
  }

  @SuppressWarnings("deprecation")
  private static void unsafeSet(Field f, Object target, Object v) {
    boolean st = Modifier.isStatic(f.getModifiers());
    Object base = st ? UNSAFE.staticFieldBase(f) : target;
    long off = st ? UNSAFE.staticFieldOffset(f) : UNSAFE.objectFieldOffset(f);
    Class<?> t = f.getType();
    if (t == int.class) UNSAFE.putInt(base, off, (Integer) v);
    else if (t == long.class) UNSAFE.putLong(base, off, (Long) v);
    else if (t == boolean.class) UNSAFE.putBoolean(base, off, (Boolean) v);
    else if (t == byte.class) UNSAFE.putByte(base, off, (Byte) v);
    else if (t == char.class) UNSAFE.putChar(base, off, (Character) v);
    else if (t == short.class) UNSAFE.putShort(base, off, (Short) v);
    else if (t == float.class) UNSAFE.putFloat(base, off, (Float) v);
    else if (t == double.class) UNSAFE.putDouble(base, off, (Double) v);
    else UNSAFE.putObject(base, off, v);
  }

  public static String className(Class<?> c) {
    return c.getName().replace('.', '/');
  }

  public static Throwable newThrowable(Class<?> c, String message) throws ReflectiveOperationException {
    Constructor<?> k = c.getDeclaredConstructor(String.class);
    k.setAccessible(true);
    return (Throwable) k.newInstance(message);
  }

  public static Object newObjectArray(int n, Class<?> component, Object init) {
    Object[] a = (Object[]) Array.newInstance(component, n);
    if (init != null) java.util.Arrays.fill(a, init);
    return a;
  }

  public static Object getElement(Object[] a, int i) {
    return a[i];
  }

  // A Java primitive array reaches JS as a typed array, and CheerpJ hands a typed array back only to a
  // parameter of that array type, never to Object: one setter per kind (distinct names, because
  // CheerpJ picks overloads by JS type, and wrongly).
  public static void setZ(Object[] a, int i, boolean[] v) { a[i] = v; }
  public static void setB(Object[] a, int i, byte[] v) { a[i] = v; }
  public static void setC(Object[] a, int i, char[] v) { a[i] = v; }
  public static void setS(Object[] a, int i, short[] v) { a[i] = v; }
  public static void setI(Object[] a, int i, int[] v) { a[i] = v; }
  public static void setJ(Object[] a, int i, long[] v) { a[i] = v; }
  public static void setF(Object[] a, int i, float[] v) { a[i] = v; }
  public static void setD(Object[] a, int i, double[] v) { a[i] = v; }

  public static void setElement(Object[] a, int i, Object v) {
    a[i] = v;
  }

  public static int length(Object array) {
    return Array.getLength(array);
  }

  /** The bytes of a buffer's whole capacity, for native code that wants its address (a copy). */
  public static byte[] bufferBytes(Buffer b) {
    ByteBuffer bb = ((ByteBuffer) b).duplicate();
    bb.clear();
    byte[] out = new byte[bb.capacity()];
    bb.get(out);
    return out;
  }

  public static ByteBuffer wrap(byte[] bytes) {
    return ByteBuffer.wrap(bytes);
  }

  public static int capacity(Buffer b) {
    return b.capacity();
  }

  private static long bits(int[] prims, int i) {
    return ((long) prims[2 * i + 1] << 32) | (prims[2 * i] & 0xffffffffL);
  }

  private static Object box(Class<?> t, long v) {
    if (t == int.class) return (int) v;
    if (t == long.class) return v;
    if (t == boolean.class) return v != 0;
    if (t == float.class) return Float.intBitsToFloat((int) v);
    if (t == double.class) return Double.longBitsToDouble(v);
    if (t == byte.class) return (byte) v;
    if (t == char.class) return (char) v;
    if (t == short.class) return (short) v;
    throw new IllegalArgumentException("not a primitive: " + t);
  }

  private static void unbox(Class<?> t, Object r, int[] out) {
    long v;
    if (t == int.class) v = (Integer) r;
    else if (t == long.class) v = (Long) r;
    else if (t == boolean.class) v = ((Boolean) r) ? 1 : 0;
    else if (t == float.class) v = Float.floatToRawIntBits((Float) r) & 0xffffffffL;
    else if (t == double.class) v = Double.doubleToRawLongBits((Double) r);
    else if (t == byte.class) v = (Byte) r;
    else if (t == char.class) v = (Character) r;
    else if (t == short.class) v = (Short) r;
    else throw new IllegalArgumentException("not a primitive: " + t);
    out[0] = (int) v;
    out[1] = (int) (v >>> 32);
  }

  private static Class<?>[] params(ClassLoader loader, String sig) throws ClassNotFoundException {
    List<Class<?>> out = new ArrayList<>();
    int i = 1;
    while (sig.charAt(i) != ')') {
      int start = i;
      while (sig.charAt(i) == '[') i++;
      if (sig.charAt(i) == 'L') i = sig.indexOf(';', i);
      i++;
      String d = sig.substring(start, i);
      out.add(descriptorClass(loader, d));
    }
    return out.toArray(new Class<?>[0]);
  }

  private static Class<?> descriptorClass(ClassLoader loader, String d) throws ClassNotFoundException {
    if (d.length() == 1) return findClass(loader, d);
    if (d.charAt(0) == 'L') return Class.forName(d.substring(1, d.length() - 1).replace('/', '.'), false, loader);
    return Class.forName(d.replace('/', '.'), false, loader); // array: "[I", "[Ljava.lang.String;"
  }

  private static List<Class<?>> allInterfaces(Class<?> c) {
    List<Class<?>> out = new ArrayList<>();
    for (Class<?> k = c; k != null; k = k.getSuperclass()) {
      for (Class<?> i : k.getInterfaces()) {
        out.add(i);
        out.addAll(allInterfaces(i));
      }
    }
    return out;
  }
}
