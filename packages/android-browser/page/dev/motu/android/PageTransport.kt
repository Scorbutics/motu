package dev.motu.android

import org.json.JSONObject

// The renderer's PAGE transport: the in-browser renderer (@motujs/android-browser, EXPERIMENTAL) hosts the
// renderer's JVM in a page, and these are the natives that page implements (index.html, by their JNI names
// — keep the class and package as they are). motu.gradle compiles this file into the renderer only when the
// app's motu project depends on @motujs/android-browser; the renderer loads it by name (Transports) and
// reaches the page only through [PageHost].

/** Implemented by the page that hosts a browser JVM (CheerpJ `natives`). Both are static natives. */
object PageBridge {
    /** The next message from the page; the native awaits until there is one. */
    @JvmStatic external fun poll(): String

    /** One message to the page. */
    @JvmStatic external fun send(message: String)

    /**
     * One frame, before the settled reply that names it: [pixels] are unpremultiplied 0xAARRGGBB, row by
     * row. The page receives them as a typed array over Java's own array, valid only during the call.
     */
    @JvmStatic external fun frame(seq: Int, slot: String, width: Int, height: Int, pixels: IntArray)

    /**
     * [PageHost.framePremultiplied]: false here, where the page has no such native (CheerpJ's). A page
     * that takes it replaces this object (WjASM's robo/page-patches PageBridge.java).
     */
    @JvmStatic fun framePremultiplied(seq: Int, slot: String, width: Int, height: Int, pixels: java.nio.ByteBuffer): Boolean = false

    /** One LIVE frame for the page: [rgba] in the surface's byte order (BGRA on the host build), premultiplied (see [LiveSurface]). Precedes the tick's settled. */
    @JvmStatic external fun frameRgba(seq: Int, width: Int, height: Int, rgba: IntArray)

    /** The same frame as bytes (4 per pixel, same order), when that is what the JVM already holds. */
    @JvmStatic external fun frameBytes(seq: Int, width: Int, height: Int, bytes: ByteArray)

    /**
     * The live view on the page's own WebGL2 canvas: true when the page has the GL native module
     * (`?gl`), which then gives the NEXT HardwareRenderer created the WebGL pipeline. Its frames are
     * on the canvas; nothing is read back.
     */
    @JvmStatic external fun liveOnCanvas(): Boolean

    /** -Dmotu.phases=true: the renderer enters the step [phase] ("" = between steps), for the page's counters. */
    @JvmStatic external fun mark(phase: String)

    /** Whether the page composites SurfaceView layers itself (see [PageHost.layers]). */
    @JvmStatic external fun layers(): Boolean

    /** Layer [id]'s new buffer, from the producer's thread (see [PageHost.layer]). */
    @JvmStatic external fun layer(id: Int, width: Int, height: Int, pixels: java.nio.ByteBuffer, opaque: Boolean)
}

object PageTransport : Transport {
    private val client = object : Client {
        override val isOpen = true
        override fun send(text: String) = PageBridge.send(text)
    }

    override fun start(onMessage: (Client, String) -> Unit, onClose: (Client) -> Unit, onReady: (String) -> Unit) {
        Thread({
            while (true) onMessage(client, PageBridge.poll())
        }, "motu-page").apply { isDaemon = true }.start()
        onReady("page")
    }

    override val page: PageHost = object : PageHost {
        override fun booted(sandboxMs: Long) = PageBridge.send(JSONObject().put("type", "booted").put("sandboxMs", sandboxMs).toString())
        override fun mark(phase: String) = PageBridge.mark(phase)
        override fun frame(seq: Int, slot: String, width: Int, height: Int, pixels: IntArray) = PageBridge.frame(seq, slot, width, height, pixels)
        override fun framePremultiplied(seq: Int, slot: String, width: Int, height: Int, pixels: java.nio.ByteBuffer) =
            PageBridge.framePremultiplied(seq, slot, width, height, pixels)
        override fun frameRgba(seq: Int, width: Int, height: Int, rgba: IntArray) = PageBridge.frameRgba(seq, width, height, rgba)
        override fun frameBytes(seq: Int, width: Int, height: Int, bytes: ByteArray) = PageBridge.frameBytes(seq, width, height, bytes)
        override fun liveOnCanvas(): Boolean = PageBridge.liveOnCanvas()
        // A page without these natives (an older one) composites nothing: the window draws its layers.
        override fun layers(): Boolean = try { PageBridge.layers() } catch (e: UnsatisfiedLinkError) { false }
        override fun layer(id: Int, width: Int, height: Int, pixels: java.nio.ByteBuffer, opaque: Boolean) = PageBridge.layer(id, width, height, pixels, opaque)
    }
}
