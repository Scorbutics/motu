import java.io.ByteArrayOutputStream;
import java.io.DataOutputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import org.robolectric.internal.bytecode.MotuClassFix;

/**
 * Staging, on the desktop JDK: the boot class archive (see patches/…/MotuBootClasses). For every class in
 * the recorded list, the bytes the browser's SandboxClassLoader would define for it: looked up where the
 * loader looks — the framework jar first, then the classpath in order — and run through MotuClassFix
 * unless the framework jar was already prefixed (META-INF/MOTU-PREFIXED). A listed class found nowhere
 * (the app changed since the recording) is left out; the browser loads it the normal way.
 *
 * <p>usage: MotuBootArchive out.bin list.txt android-all.jar classpath.jar…
 */
public final class MotuBootArchive {
  public static void main(String[] args) throws Exception {
    long start = System.nanoTime();
    LinkedHashSet<String> names = new LinkedHashSet<>();
    for (String line : Files.readAllLines(Paths.get(args[1]))) if (!line.isBlank()) names.add(line.trim());
    List<ZipFile> jars = new ArrayList<>();
    for (int i = 2; i < args.length; i++) jars.add(new ZipFile(args[i]));
    boolean frameworkPrefixed = jars.get(0).getEntry("META-INF/MOTU-PREFIXED") != null;
    ByteArrayOutputStream body = new ByteArrayOutputStream();
    DataOutputStream out = new DataOutputStream(body);
    int count = 0, missing = 0, fixed = 0;
    for (String name : names) {
      String entryName = name.replace('.', '/') + ".class";
      byte[] bytes = null;
      boolean fromFramework = false;
      for (int j = 0; j < jars.size() && bytes == null; j++) {
        ZipEntry e = jars.get(j).getEntry(entryName);
        if (e == null) continue;
        try (InputStream s = jars.get(j).getInputStream(e)) {
          bytes = s.readAllBytes();
        }
        fromFramework = j == 0;
      }
      if (bytes == null) {
        missing++;
        continue;
      }
      if (!(fromFramework && frameworkPrefixed)) {
        bytes = MotuClassFix.fix(bytes);
        fixed++;
      }
      byte[] n = name.getBytes(StandardCharsets.UTF_8);
      out.writeShort(n.length);
      out.write(n);
      out.writeInt(bytes.length);
      out.write(bytes);
      count++;
    }
    for (ZipFile z : jars) z.close();
    try (DataOutputStream file = new DataOutputStream(new FileOutputStream(args[0]))) {
      file.write(new byte[] {'M', 'B', 'C', '1'});
      file.writeInt(count);
      body.writeTo(file);
    }
    System.out.println("boot class archive: " + count + " classes (" + fixed + " fixed here, " + missing
        + " listed but gone), " + (body.size() / 1024) + " KB in " + (System.nanoTime() - start) / 1_000_000 + " ms");
  }
}
