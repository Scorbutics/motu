package dev.motu.android

import java.io.DataInputStream
import java.io.EOFException
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

/**
 * Live frames as VP9 (screen-content mode), for a page that can decode it (WebCodecs): measured on a
 * tapping session, 10–35x fewer bytes than the changed-rectangle PNGs, and a first frame of ~11 KB
 * instead of ~41 KB — what a phone's slow link waits for. A live view only: lossy, where the settled
 * frames (the evidence) stay exact PNGs.
 *
 * One `ffmpeg` per stream and surface size, fed whole frames on stdin and read back as IVF on stdout.
 * Real-time settings (no lookahead, no alternate reference, one key frame): each frame written comes
 * back as its own packet in a few ms, so the last frame of an animation is never held back.
 */
class Vp9Encoder(val width: Int, val height: Int) : AutoCloseable {
    /** VP9 4:2:0 wants even sizes: an odd edge is padded, and the page crops it off. */
    val codedWidth = (width + 1) / 2 * 2
    val codedHeight = (height + 1) / 2 * 2
    private val process: Process = ProcessBuilder(
        listOf("ffmpeg", "-v", "error", "-hide_banner",
            "-f", "rawvideo", "-pix_fmt", "bgra", "-s", "${width}x$height", "-r", "60", "-i", "pipe:0") +
            (if (codedWidth != width || codedHeight != height) listOf("-vf", "pad=$codedWidth:$codedHeight:0:0") else emptyList()) +
            listOf("-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "8", "-row-mt", "1",
                "-tune-content", "screen", "-lag-in-frames", "0", "-auto-alt-ref", "0",
                "-g", "1000000", "-keyint_min", "1000000", "-crf", "$CRF", "-b:v", "0", "-pix_fmt", "yuv420p",
                "-flush_packets", "1", "-f", "ivf", "pipe:1"),
    ).redirectError(ProcessBuilder.Redirect.INHERIT).start()
    private val packets = LinkedBlockingQueue<ByteArray>()
    @Volatile private var ended: Throwable? = null
    private val frameBytes = ByteBuffer.allocate(width * height * 4).order(ByteOrder.LITTLE_ENDIAN)
    private val reader = Thread({
        try {
            val input = DataInputStream(process.inputStream.buffered())
            input.readFully(ByteArray(32)) // the IVF file header
            val head = ByteArray(12)
            while (true) {
                input.readFully(head)
                val size = ByteBuffer.wrap(head, 0, 4).order(ByteOrder.LITTLE_ENDIAN).int
                packets.put(ByteArray(size).also { input.readFully(it) })
            }
        } catch (e: EOFException) {
            ended = e
        } catch (e: Throwable) {
            ended = e
        }
    }, "motu-vp9").apply { isDaemon = true; start() }

    /** [pixels] (ARGB ints, as a surface holds them) in, one VP9 frame out. Throws when the encoder fails. */
    fun encode(pixels: IntArray): ByteArray {
        // An ARGB int written little-endian is B, G, R, A in memory: ffmpeg's `bgra`.
        frameBytes.clear()
        frameBytes.asIntBuffer().put(pixels, 0, width * height)
        process.outputStream.write(frameBytes.array(), 0, width * height * 4)
        process.outputStream.flush()
        return packets.poll(PACKET_TIMEOUT_MS, TimeUnit.MILLISECONDS)
            ?: throw IllegalStateException("the VP9 encoder gave no frame in $PACKET_TIMEOUT_MS ms" + (ended?.let { " (${it.javaClass.simpleName})" } ?: ""))
    }

    override fun close() {
        runCatching { process.outputStream.close() }
        process.destroy()
    }

    companion object {
        /** Quality, not a bit rate: the stream's own flow control decides how many frames go. */
        const val CRF = 30
        const val PACKET_TIMEOUT_MS = 2000L

        /** ffmpeg with libvpx-vp9 on this machine (looked up once). */
        val available: Boolean by lazy {
            runCatching {
                val p = ProcessBuilder("ffmpeg", "-hide_banner", "-encoders").redirectErrorStream(true).start()
                val out = p.inputStream.bufferedReader().readText()
                p.waitFor(10, TimeUnit.SECONDS)
                "libvpx-vp9" in out
            }.getOrDefault(false)
        }

        /** A VP9 frame's header says KEY_FRAME (profile 0–2: frame_marker, profile, show_existing, frame_type). */
        fun isKey(packet: ByteArray): Boolean {
            if (packet.isEmpty()) return false
            val b = packet[0].toInt() and 0xff
            val profile = ((b shr 5) and 1) or (((b shr 4) and 1) shl 1)
            val shift = if (profile == 3) 1 else 0
            val showExisting = (b shr (3 - shift)) and 1
            val frameType = (b shr (2 - shift)) and 1
            return showExisting == 0 && frameType == 0
        }
    }
}
