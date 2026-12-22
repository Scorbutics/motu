package dev.motu.android;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.UncheckedIOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.nio.file.StandardOpenOption;

/**
 * WjASM (robo/page-patches, PAGE=1): the natives of motu's page transport (PageTransport.kt), in Java,
 * so the renderer hands its frames over RAW, as it does to CheerpJ's page, instead of encoding a PNG,
 * hashing it and base64-ing it in the JVM and printing it on stdout (most of a live frame's time).
 *
 * Requests still come on stdin and replies still go out as "NRP " lines (small, and what the Node runner
 * reads). A frame is one record written to /dev/motu-frames, a device the page registers and reads on its
 * main thread: "MFRM" kind seq width height length (little-endian ints), then the pixels. Opened per
 * frame, so no snapshot ever holds it open.
 *
 * Same shape as the Kotlin object it replaces (static methods, INSTANCE), first on the classpath.
 */
public final class PageBridge {
    public static final PageBridge INSTANCE = new PageBridge();

    private PageBridge() {}

    private static final Path FRAMES = Paths.get("/dev/motu-frames");
    private static final Path GL = Paths.get("/dev/motu-gl");
    private static final Path LAYERS = Paths.get("/dev/motu-layers");
    private static final int MAGIC = 0x4D52464D; // "MFRM"
    private static final BufferedReader IN = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
    private static ByteBuffer out = ByteBuffer.allocateDirect(0);

    public static String poll() {
        try {
            while (true) {
                String line = IN.readLine();
                if (line == null) { Thread.sleep(Long.MAX_VALUE); continue; } // input closed: nothing more comes
                if (!line.isBlank()) return line;
            }
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException(e);
        }
    }

    public static void send(String message) {
        synchronized (System.out) {
            System.out.println("NRP " + message);
            System.out.flush();
        }
    }

    /** Unpremultiplied 0xAARRGGBB, a picture a reply names. */
    public static void frame(int seq, String slot, int width, int height, int[] pixels) {
        write(1, seq, width, height, pixels, null);
    }

    /**
     * A picture a reply names, as the bitmap holds it: B G R A bytes, premultiplied (Bitmap.copyPixelsToBuffer,
     * one copy; the page unpremultiplies). Written from [pixels] itself, after the record's head.
     */
    public static boolean framePremultiplied(int seq, String slot, int width, int height, ByteBuffer pixels) {
        writeBuffer(4, seq, width, height, pixels);
        return true;
    }

    /** A live frame: the surface's pixels, BGRA in memory, premultiplied (the window is opaque). */
    public static void frameRgba(int seq, int width, int height, int[] rgba) {
        write(2, seq, width, height, rgba, null);
    }

    public static void frameBytes(int seq, int width, int height, byte[] bytes) {
        write(3, seq, width, height, null, bytes);
    }

    /**
     * Whether the live view's renderer, made next, draws on the GPU: asked of the page (/dev/motu-gl,
     * snap/frames-device.js), which arms that pipeline when it answers yes. Its frames then reach the
     * page from hwui's render thread, and a tick names them "gl". No device (the Node runner): no.
     */
    public static boolean liveOnCanvas() {
        try (java.io.InputStream in = java.nio.file.Files.newInputStream(GL)) {
            return in.read() == '1';
        } catch (IOException | RuntimeException e) {
            return false;
        }
    }

    public static void mark(String phase) {}

    private static final ByteBuffer HEAD = ByteBuffer.allocateDirect(24).order(ByteOrder.LITTLE_ENDIAN);

    private static synchronized void writeBuffer(int kind, int seq, int width, int height, ByteBuffer pixels) {
        HEAD.clear();
        HEAD.putInt(MAGIC).putInt(kind).putInt(seq).putInt(width).putInt(height).putInt(pixels.remaining());
        HEAD.flip();
        try (FileChannel c = FileChannel.open(FRAMES, StandardOpenOption.WRITE)) {
            while (HEAD.hasRemaining()) c.write(HEAD);
            while (pixels.hasRemaining()) c.write(pixels);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    /**
     * Whether the page composites SurfaceView layers itself: asked of the page (/dev/motu-layers,
     * frames-device.js), which says yes when the lagoon page showing it does. No device: no.
     */
    public static boolean layers() {
        try (java.io.InputStream in = java.nio.file.Files.newInputStream(LAYERS)) {
            return in.read() == '1';
        } catch (IOException | RuntimeException e) {
            return false;
        }
    }

    /**
     * A layer's new buffer (record kind 8 when its queue is opaque, 9 when it has alpha; its id where a frame has
     * its sequence number), written from the producer's thread: [pixels] from its position, width x height x 4
     * bytes, in the live frames' order.
     */
    public static void layer(int id, int width, int height, ByteBuffer pixels, boolean opaque) {
        int n = width * height * 4;
        ByteBuffer head = ByteBuffer.allocate(24).order(ByteOrder.LITTLE_ENDIAN);
        head.putInt(MAGIC).putInt(opaque ? 8 : 9).putInt(id).putInt(width).putInt(height).putInt(n).flip();
        ByteBuffer body = pixels.duplicate();
        body.limit(body.position() + n);
        synchronized (PageBridge.class) { // not between the pieces of another record
            try (FileChannel c = FileChannel.open(FRAMES, StandardOpenOption.WRITE)) {
                while (head.hasRemaining()) c.write(head);
                while (body.hasRemaining()) c.write(body);
            } catch (IOException e) {
                throw new UncheckedIOException(e);
            }
        }
    }

    private static synchronized void write(int kind, int seq, int width, int height, int[] ints, byte[] bytes) {
        int n = ints != null ? ints.length * 4 : bytes.length;
        if (out.capacity() < 24 + n) out = ByteBuffer.allocateDirect(24 + n);
        out.clear();
        out.order(ByteOrder.LITTLE_ENDIAN);
        out.putInt(MAGIC).putInt(kind).putInt(seq).putInt(width).putInt(height).putInt(n);
        // One bulk copy each (no loop over pixels in the JVM).
        if (ints != null) out.asIntBuffer().put(ints);
        else out.put(bytes);
        out.position(24 + n);
        out.flip();
        try (FileChannel c = FileChannel.open(FRAMES, StandardOpenOption.WRITE)) {
            while (out.hasRemaining()) c.write(out);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
