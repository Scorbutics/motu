package dev.motu.android.web;

import java.lang.reflect.Method;
import java.util.Properties;
import org.junit.runners.model.FrameworkMethod;
import org.junit.runners.model.InitializationError;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.internal.bytecode.Sandbox;

/**
 * The browser JVM's runner (BrowserMain installs it as AndroidJUnit4's delegate): Robolectric's own,
 * except that the app's resources named by test_config.properties (staged as /app/res/…) are read
 * under -Dmotu.root — where the page that booted this JVM actually is. CheerpJ's /app/ is the root of
 * the server, and a published copy of the page does not live at the root.
 *
 * It also tells the page how far the boot has come (MotuProgress): Android's application state is set
 * up in beforeTest (the native runtime loads there), and the test's rules launch the activity after it.
 */
public final class MotuBrowserRunner extends RobolectricTestRunner {
  public MotuBrowserRunner(Class<?> testClass) throws InitializationError {
    super(testClass);
  }

  @Override
  protected Properties getBuildSystemApiProperties() {
    Properties p = super.getBuildSystemApiProperties();
    String root = System.getProperty("motu.root", "/app/");
    if (p == null || root.equals("/app/")) return p;
    Properties moved = new Properties();
    for (String key : p.stringPropertyNames()) {
      String v = p.getProperty(key);
      moved.setProperty(key, v.startsWith("/app/") ? root + v.substring("/app/".length()) : v);
    }
    return moved;
  }

  @Override
  protected void beforeTest(Sandbox sandbox, FrameworkMethod method, Method bootstrappedMethod) throws Throwable {
    MotuProgress.step("setup");
    super.beforeTest(sandbox, method, bootstrappedMethod);
    MotuProgress.step("activity");
  }
}
