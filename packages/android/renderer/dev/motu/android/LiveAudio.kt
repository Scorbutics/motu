package dev.motu.android

import android.media.AudioFormat
import android.media.AudioTrack
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import org.json.JSONObject

/**
 * The app's sound, sent to the page that asked to hear it (NRP `audio {on}`): what every AudioTrack of the
 * app is given — its own, or the one under OpenSL ES and AAudio (see Ndk) — as it is written, which for a
 * native stream is at the hardware's pace. As on a phone, nothing is mixed here: each track is its own
 * stream, and the page plays them together.
 *
 * One binary message per ~20 ms of one track: `MOTA`, a u32 (big-endian) length, that many bytes of JSON —
 * `track` (an id), `rate`, `channels`, `seq` — then the samples, 16-bit little-endian, interleaved. Every
 * encoding is turned into 16-bit (float, 24- and 32-bit lose nothing a page's speaker plays).
 *
 * One page at a time hears it, the one holding the live phone or not: sound has no settled frame.
 */
object LiveAudio {
    @Volatile private var listener: Client? = null

    private class Pending(val id: Int, val format: AudioFormat) {
        val pcm = ByteArrayOutputStream()
        var frames = 0
        var seq = 0
    }
    private val tracks = java.util.WeakHashMap<AudioTrack, Pending>()
    private var nextId = 1

    /** The page that hears the app from now on, or none. */
    fun listen(client: Client?) = synchronized(tracks) {
        listener = client
        tracks.clear()
    }

    fun listening(client: Client) = listener === client

    /** A client went away: if it was listening, nobody is. */
    fun closed(client: Client) = synchronized(tracks) { if (listener === client) { listener = null; tracks.clear() } }

    /** What the app wrote to [track] (on the thread that wrote it). */
    fun heard(track: AudioTrack, data: ByteArray, format: AudioFormat) {
        val client = listener ?: return
        if (!client.isOpen) { closed(client); return }
        val out = mutableListOf<ByteArray>()
        synchronized(tracks) {
            var p = tracks.getOrPut(track) { Pending(nextId++, format) }
            if (p.format.sampleRate != format.sampleRate || p.format.channelCount != format.channelCount) {
                // The track was opened again with another shape: what it held goes first.
                message(p)?.let(out::add)
                p = Pending(nextId++, format).also { tracks[track] = it }
            }
            val samples = toShorts(data, format.encoding)
            p.pcm.write(samples)
            p.frames += samples.size / 2 / maxOf(1, format.channelCount)
            if (p.frames >= format.sampleRate / 50) message(p)?.let(out::add)
        }
        for (m in out) client.sendBinary(m)
    }

    private fun message(p: Pending): ByteArray? {
        if (p.frames == 0) return null
        val meta = JSONObject().put("track", p.id).put("rate", p.format.sampleRate)
            .put("channels", p.format.channelCount).put("seq", p.seq++).toString().toByteArray()
        val pcm = p.pcm.toByteArray()
        p.pcm.reset(); p.frames = 0
        return ByteBuffer.allocate(8 + meta.size + pcm.size).put(MAGIC).putInt(meta.size).put(meta).put(pcm).array()
    }

    /** [data] in [encoding] as 16-bit little-endian samples. */
    internal fun toShorts(data: ByteArray, encoding: Int): ByteArray {
        if (encoding == AudioFormat.ENCODING_PCM_16BIT) return data
        val src = ByteBuffer.wrap(data).order(ByteOrder.LITTLE_ENDIAN)
        val bytesPer = when (encoding) {
            AudioFormat.ENCODING_PCM_8BIT -> 1
            AudioFormat.ENCODING_PCM_24BIT_PACKED -> 3
            AudioFormat.ENCODING_PCM_FLOAT, AudioFormat.ENCODING_PCM_32BIT -> 4
            else -> return ByteArray(0) // compressed (AC3, …): not PCM, not playable as such
        }
        val dst = ByteBuffer.allocate(data.size / bytesPer * 2).order(ByteOrder.LITTLE_ENDIAN)
        while (src.remaining() >= bytesPer) {
            val s = when (encoding) {
                AudioFormat.ENCODING_PCM_8BIT -> ((src.get().toInt() and 0xff) - 128) shl 8
                AudioFormat.ENCODING_PCM_24BIT_PACKED ->
                    ((src.get().toInt() and 0xff) or ((src.get().toInt() and 0xff) shl 8) or (src.get().toInt() shl 16)) shr 8
                AudioFormat.ENCODING_PCM_32BIT -> src.int shr 16
                else -> Math.round(src.float.coerceIn(-1f, 1f) * 32767f)
            }
            dst.putShort(s.toShort())
        }
        return dst.array()
    }

    private val MAGIC = byteArrayOf(0x4d, 0x4f, 0x54, 0x41) // MOTA
}
