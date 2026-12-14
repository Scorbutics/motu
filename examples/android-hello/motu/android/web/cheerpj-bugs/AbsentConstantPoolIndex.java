// CheerpJ: constant-pool index 0 ("absent") read as a real entry in InnerClasses / EnclosingMethod.
// Expected (HotSpot): null / null / "" / null for both anonymous classes.
public class AbsentConstantPoolIndex {
  static final Object IN_STATIC_INIT = new Object() {};   // EnclosingMethod.method_index == 0
  public static void main(String[] args) {
    Object inMethod = new Object() {};                     // InnerClasses outer_class_info_index == 0
    for (Object o : new Object[] {IN_STATIC_INIT, inMethod}) {
      Class<?> c = o.getClass();
      System.out.println("REPRO " + c.getName());
      for (String op : new String[] {"getDeclaringClass", "getEnclosingMethod", "getSimpleName", "getCanonicalName"}) {
        try {
          Object r = Class.class.getMethod(op).invoke(c);
          String s = String.valueOf(r).replaceAll("[^\\x20-\\x7e]", "?");
          System.out.println("REPRO   " + op + " = " + (s.length() > 80 ? s.substring(0, 80) + "...(" + s.length() + " chars)" : s));
        } catch (java.lang.reflect.InvocationTargetException e) {
          String s = String.valueOf(e.getCause()).replaceAll("[^\\x20-\\x7e]", "?");
          System.out.println("REPRO   " + op + " THREW " + (s.length() > 80 ? s.substring(0, 80) + "...(" + s.length() + " chars)" : s));
        } catch (Exception e) {
          System.out.println("REPRO   " + op + " THREW " + e);
        }
      }
    }
  }
}
