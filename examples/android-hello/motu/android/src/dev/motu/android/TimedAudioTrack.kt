package dev.motu.android

import android.media.AudioFormat
import android.media.AudioTrack
import java.nio.ByteBuffer
import java.nio.ByteOrder
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements
import org.robolectric.annotation.RealObject
import org.robolectric.shadows.ShadowAudioTrack
import org.robolectric.util.ReflectionHelpers

/**
 * An AudioTrack that takes time, as a device's does. Robolectric's returns from every write at once and reports
 * as played everything written, so a player that paces itself by the track (ExoPlayer, a game's audio thread, an
 * app's own write loop) races through its media in an instant, and its position jumps to the end.
 *
 * Here the track is a hardware buffer that plays out at its sample rate in real time: a blocking write waits for
 * room, a non-blocking one takes what fits, the head position and timestamp say what has played, and running dry
 * is an underrun. Writes of short[] and float[], which Robolectric does not answer at all (an app writing them
 * heard nothing), are taken as bytes. A native stream's track (native/audio.c) is the exception: its stream
 * already keeps the hardware's clock, which drives its callbacks, and writes exactly what has played.
 */
@Implements(AudioTrack::class)
class TimedAudioTrack : ShadowAudioTrack() {
    @RealObject private lateinit var track: AudioTrack

    private val lock = Object()
    private var written = 0L
    private var played = 0.0
    private var playing = false
    private var stopping = false
    private var dry = false
    private var underruns = 0
    private var tickNs = 0L

    private val clocked: Boolean get() = Ndk.audioApiOf(track) == null
    private val static: Boolean get() = ReflectionHelpers.getField<Int>(track, "mDataLoadMode") == AudioTrack.MODE_STATIC
    private val rate: Int get() = track.sampleRate.coerceAtLeast(1)

    private val frameBytes: Int get() {
        val sample = when (track.audioFormat) {
            AudioFormat.ENCODING_PCM_8BIT -> 1
            AudioFormat.ENCODING_PCM_24BIT_PACKED -> 3
            AudioFormat.ENCODING_PCM_FLOAT, AudioFormat.ENCODING_PCM_32BIT -> 4
            else -> 2
        }
        return sample * track.channelCount.coerceAtLeast(1)
    }

    /** The buffer the app asked for, and never less than 100 ms (the size of a device's mixer period or two). */
    private val capacity: Long get() = maxOf(track.bufferSizeInFrames.toLong(), rate / 10L)

    /** Plays out what real time has played since the last look, up to what was written. Called locked. */
    private fun tick() {
        val now = System.nanoTime()
        if (playing) {
            val can = (now - tickNs) * rate / 1e9
            val have = written - played
            if (can >= have) {
                if (!dry && written > 0 && !stopping) underruns++
                dry = true
                played = written.toDouble()
                if (stopping) { playing = false; stopping = false }
            } else { played += can; dry = false }
        }
        tickNs = now
    }

    private fun room(): Long = if (static) Long.MAX_VALUE else capacity - (written - played.toLong())

    /** Hands [size] bytes from [offset] to the hardware as it makes room; returns how many it took. */
    private fun timedWrite(size: Int, blocking: Boolean, hand: (offset: Int, bytes: Int) -> Int): Int {
        val unit = frameBytes
        var done = 0
        while (done + unit <= size) {
            var frames: Long
            synchronized(lock) {
                tick()
                frames = minOf(room(), ((size - done) / unit).toLong())
            }
            if (frames > 0) {
                val took = hand(done, (frames * unit).toInt())
                if (took <= 0) break
                synchronized(lock) { written += took / unit }
                done += took
                continue
            }
            if (!blocking || track.state != AudioTrack.STATE_INITIALIZED) break
            synchronized(lock) { lock.wait(maxOf(1L, capacity * 250 / rate)) } // a quarter of the buffer's playing time
        }
        return done
    }

    @Implementation
    override fun native_write_byte(audioData: ByteArray, offsetInBytes: Int, sizeInBytes: Int, format: Int, isBlocking: Boolean): Int =
        if (!clocked) super.native_write_byte(audioData, offsetInBytes, sizeInBytes, format, isBlocking)
        else timedWrite(sizeInBytes, isBlocking) { at, n -> super.native_write_byte(audioData, offsetInBytes + at, n, format, isBlocking) }

    @Implementation(minSdk = 29)
    override fun native_write_native_bytes(audioData: ByteBuffer, positionInBytes: Int, sizeInBytes: Int, format: Int, blocking: Boolean): Int {
        if (!clocked) return super.native_write_native_bytes(audioData, positionInBytes, sizeInBytes, format, blocking)
        val start = audioData.position()
        return timedWrite(sizeInBytes, blocking) { at, n ->
            val part = audioData.duplicate().apply { position(start + at) }
            super.native_write_native_bytes(part, positionInBytes + at, n, format, blocking)
        }
    }

    @Implementation
    fun native_write_short(audioData: ShortArray, offsetInShorts: Int, sizeInShorts: Int, format: Int, isBlocking: Boolean): Int {
        val bytes = ByteBuffer.allocate(sizeInShorts * 2).order(ByteOrder.LITTLE_ENDIAN)
        bytes.asShortBuffer().put(audioData, offsetInShorts, sizeInShorts)
        return native_write_byte(bytes.array(), 0, sizeInShorts * 2, format, isBlocking) / 2
    }

    @Implementation
    fun native_write_float(audioData: FloatArray, offsetInFloats: Int, sizeInFloats: Int, format: Int, isBlocking: Boolean): Int {
        val bytes = ByteBuffer.allocate(sizeInFloats * 4).order(ByteOrder.LITTLE_ENDIAN)
        bytes.asFloatBuffer().put(audioData, offsetInFloats, sizeInFloats)
        return native_write_byte(bytes.array(), 0, sizeInFloats * 4, format, isBlocking) / 4
    }

    @Implementation
    fun native_start() { synchronized(lock) { tick(); playing = true; stopping = false; tickNs = System.nanoTime(); lock.notifyAll() } }

    @Implementation
    fun native_pause() { synchronized(lock) { tick(); playing = false; lock.notifyAll() } }

    /** A stream plays out what it holds, then stops; a static track stops where it is. */
    @Implementation
    fun native_stop() { synchronized(lock) { tick(); if (static || !playing) playing = false else stopping = true; lock.notifyAll() } }

    @Implementation
    override fun flush() {
        super.flush()
        synchronized(lock) { written = 0; played = 0.0; dry = false; lock.notifyAll() }
    }

    @Implementation
    override fun getPlaybackHeadPosition(): Int {
        if (!clocked) return super.getPlaybackHeadPosition()
        synchronized(lock) { tick(); return played.toLong().toInt() }
    }

    /** Where the hardware is, and when: what a player syncs its clock to. Nothing until something has played. */
    @Implementation
    fun native_get_timestamp(longArray: LongArray): Int {
        if (!clocked) return AudioTrack.ERROR
        synchronized(lock) {
            tick()
            if (played < 1) return AudioTrack.ERROR
            longArray[0] = played.toLong()
            longArray[1] = System.nanoTime()
            return AudioTrack.SUCCESS
        }
    }

    @Implementation
    fun native_get_underrun_count(): Int = synchronized(lock) { tick(); underruns }
}
