package nativelib;

import android.content.res.AssetManager;
import android.view.Surface;

/** libandroid and JNI as an app's C code uses them (ndktest.c): every line must begin with "ok". */
public class NdkTest {
    static native String run(AssetManager am, Surface surface);

    final String name;
    final double sum;
    public NdkTest(String name, long a, double b) { this.name = name; sum = a + b; }
    public String mix(boolean z, byte b, char c, short s, int i, long j, float f, double d, String str, int[] array, float g, int last) {
        return name + " " + z + " " + b + " " + c + " " + s + " " + i + " " + j + " " + f + " " + d + " " + str + " " + array.length + " " + g + " " + last + " " + sum;
    }
    public static long add(int a, long b) { return a + b; }
    public static float half(float f) { return f / 2; }
    public static void fail(String why) { throw new IllegalStateException(why); }
    public static String threadName() { return Thread.currentThread().getName(); }

    public static void main(String[] args) {
        if (args.length > 0) System.load(args[0]); else System.loadLibrary("ndktest");
        AssetManager am = new AssetManager();
        byte[] text = new byte[1000];
        for (int i = 0; i < text.length; i++) text[i] = (byte) (i * 7);
        am.files.put("data/a.bin", text);
        am.files.put("data/b.txt", "hello".getBytes());
        am.files.put("empty", new byte[0]);
        Surface s = new Surface();
        System.out.print(run(am, s));
        // The library wrote red = x, green = y, blue = 7, R first; the stand-in says Bitmaps are B first.
        boolean right = s.posts == 1 && s.last.length == 64 * 48 * 4;
        for (int y = 0, p = 0; right && y < 48; y++)
            for (int x = 0; x < 64; x++, p += 4)
                right &= s.last[p] == 7 && s.last[p + 1] == y && s.last[p + 2] == x && s.last[p + 3] == -1;
        System.out.println((right ? "ok   " : "FAIL ") + "the picture posted");
        // ndktest.c's 20 buffers of 441 stereo frames: (i << 8 | k & 0xff) and its negation, little-endian.
        dev.motu.android.Ndk.Track t = dev.motu.android.Ndk.tracks.isEmpty() ? null : dev.motu.android.Ndk.tracks.get(0);
        byte[] b = t == null ? new byte[0] : t.bytes.toByteArray();
        boolean heard = t != null && t.api.equals("OpenSL ES") && t.rate == 44100 && t.channels == 2 && t.encoding == 2 && b.length == 20 * 441 * 4;
        for (int i = 0, p = 0; heard && i < 20; i++)
            for (int k = 0; k < 441; k++, p += 4) {
                short l = (short) ((b[p] & 0xff) | b[p + 1] << 8), r = (short) ((b[p + 2] & 0xff) | b[p + 3] << 8);
                heard &= l == (short) (i << 8 | (k & 0xff)) && r == (short) -l;
            }
        System.out.println((heard ? "ok   " : "FAIL ") + "the sound the track was given" + (heard ? "" : ": " + (t == null ? "no track" : t.api + " " + t.rate + " " + t.channels + " " + t.encoding + " " + b.length)));
        String calls = t == null ? "" : t.calls.toString();
        boolean told = calls.matches("volume 1\\.0 1\\.0 volume 0\\.501\\d* 0\\.501\\d* play stop release");
        System.out.println((told ? "ok   " : "FAIL ") + "the track told its volume, then -6 dB, to play, and released" + (told ? "" : ": " + calls));
        boolean said = dev.motu.android.Ndk.refused.size() == 1 && dev.motu.android.Ndk.refused.get(0).contains("decodes a file");
        System.out.println((said ? "ok   " : "FAIL ") + "the file player's refusal said" + (said ? "" : ": " + dev.motu.android.Ndk.refused));
        System.exit(0);
    }
}
