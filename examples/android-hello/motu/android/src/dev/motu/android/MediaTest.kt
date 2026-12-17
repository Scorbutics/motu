package dev.motu.android

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.media.MediaCodec
import android.media.MediaCodecList
import android.media.MediaFormat
import android.media.MediaPlayer
import android.media.SoundPool
import android.os.Looper
import androidx.test.ext.junit.runners.AndroidJUnit4
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.time.Duration
import java.util.concurrent.TimeUnit
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowAudioTrack

/**
 * What an app plays through Android's Java media APIs (MediaShadows.kt), heard on its AudioTracks and in real
 * time (TimedAudioTrack). The media are made by the host's ffmpeg: a sine, so what is heard can be measured.
 * Runs with -Pmotu.native=true on a machine with FFmpeg (native/media.c); skipped otherwise.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], shadows = [TimedAudioTrack::class, MotuMediaPlayer::class, MotuSoundPool::class, MotuMediaCodec::class])
class MediaTest {
    private class Heard(val api: String, val rate: Int, val channels: Int) {
        var frames = 0L; var peak = 0.0; var firstNs = 0L; var lastNs = 0L
    }
    private val heard = java.util.concurrent.ConcurrentHashMap<AudioTrack, Heard>()
    private val listener = ShadowAudioTrack.OnAudioDataWrittenListener { track, data, format ->
        val h = heard.getOrPut(track) { Heard(Media.apiOf(track) ?: "AudioTrack", format.sampleRate, format.channelCount) }
        val now = System.nanoTime()
        if (h.firstNs == 0L) h.firstNs = now
        h.lastNs = now
        if (format.encoding == AudioFormat.ENCODING_PCM_16BIT) {
            h.frames += data.size / (2 * format.channelCount)
            val b = ByteBuffer.wrap(data).order(ByteOrder.LITTLE_ENDIAN)
            while (b.remaining() >= 2) h.peak = maxOf(h.peak, Math.abs(b.short.toInt()) / 32768.0)
        }
    }
    private lateinit var dir: File

    @Before fun setUp() {
        Assume.assumeTrue("needs -Pmotu.native=true and FFmpeg on this machine", Media.available)
        dir = java.nio.file.Files.createTempDirectory("motu-media").toFile()
        Decoders.install()
        ShadowAudioTrack.addAudioDataListener(listener)
    }

    @After fun tearDown() { if (::dir.isInitialized) dir.deleteRecursively() }

    /** A mono sine made by ffmpeg: [seconds] of [hz] at its default amplitude (1/8), in the file [name]'s format. */
    private fun sine(name: String, hz: Int, seconds: Double, vararg codec: String): File {
        val out = File(dir, name)
        val p = ProcessBuilder(listOf("ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=$hz:duration=$seconds:sample_rate=44100")
            + codec + out.absolutePath).redirectErrorStream(true).start()
        val log = p.inputStream.bufferedReader().readText()
        assertEquals("ffmpeg: $log", 0, p.waitFor())
        return out
    }

    private fun idle(ms: Long) = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms))

    @Test fun `a MediaPlayer plays its file on an AudioTrack, in real time, and completes`() {
        val file = sine("tone.mp3", 440, 1.0, "-c:a", "libmp3lame", "-b:a", "128k")
        val player = MediaPlayer()
        var completed = false
        player.setOnCompletionListener { completed = true }
        player.setDataSource(file.absolutePath)
        player.prepare()
        val duration = player.duration
        assertTrue("the file's own duration: $duration ms", duration in 1000..1100)
        player.start()
        Thread.sleep(1300)
        idle(1300)
        assertTrue("completed", completed)
        val h = heard.values.single { it.api == "MediaPlayer" }
        assertEquals(44100, h.rate)
        assertEquals(1, h.channels)
        assertTrue("heard ${h.frames} frames of a second at 44100 Hz", h.frames in 43000..47000)
        assertTrue("the sine's amplitude (1/8): ${h.peak}", h.peak in 0.10..0.14)
        val tookMs = TimeUnit.NANOSECONDS.toMillis(h.lastNs - h.firstNs)
        assertTrue("written as it played, not at once: ${tookMs} ms", tookMs >= 700)
        player.release()
    }

    @Test fun `a MediaPlayer paused stops sounding, and starts again where it was`() {
        val file = sine("long.ogg", 330, 2.0, "-c:a", "libvorbis")
        val player = MediaPlayer()
        player.setDataSource(file.absolutePath)
        player.prepare()
        player.start()
        Thread.sleep(400)
        idle(400)
        player.pause()
        val atPause = heard.values.sumOf { it.frames }
        Thread.sleep(400)
        val whilePaused = heard.values.sumOf { it.frames } - atPause
        assertTrue("silent while paused: $whilePaused frames", whilePaused < 4410)
        player.start()
        Thread.sleep(300)
        assertTrue("sounding again", heard.values.sumOf { it.frames } > atPause + 4410)
        player.release()
    }

    @Test fun `a SoundPool loads its sound, says so, and plays it as often as asked`() {
        val file = sine("click.ogg", 880, 0.3, "-c:a", "libvorbis")
        val pool = SoundPool.Builder().setMaxStreams(4)
            .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_GAME).build()).build()
        var loadedId = -1
        var status = -1
        pool.setOnLoadCompleteListener { _, id, s -> loadedId = id; status = s }
        val id = pool.load(file.absolutePath, 1)
        for (i in 0 until 100) { if (loadedId >= 0) break; Thread.sleep(20); idle(20) }
        assertEquals("onLoadComplete for the sound loaded", id, loadedId)
        assertEquals(0, status)
        val stream = pool.play(id, 1f, 1f, 1, 1, 1f) // loop once: twice in all
        assertTrue("a stream: $stream", stream > 0)
        Thread.sleep(900)
        val h = heard.values.single { it.api == "SoundPool" }
        assertTrue("heard twice 0.3 s at 44100 Hz: ${h.frames}", h.frames in 25000..28500)
        assertTrue("the sine's amplitude: ${h.peak}", h.peak in 0.10..0.14)
        pool.release()
    }

    @Test fun `MediaCodec has an AAC decoder that decodes`() {
        val file = sine("tone.aac", 440, 1.0, "-c:a", "aac", "-f", "adts")
        val data = file.readBytes()
        // ADTS frames: a 7-byte header (no CRC), the frame's length in bits 30..42.
        val frames = mutableListOf<ByteArray>()
        var at = 0
        var asc = ByteArray(0)
        while (at + 7 <= data.size) {
            val len = ((data[at + 3].toInt() and 3) shl 11) or ((data[at + 4].toInt() and 0xff) shl 3) or ((data[at + 5].toInt() and 0xff) shr 5)
            if (asc.isEmpty()) {
                val profile = ((data[at + 2].toInt() and 0xff) shr 6) + 1
                val freq = (data[at + 2].toInt() shr 2) and 0xf
                val channels = ((data[at + 2].toInt() and 1) shl 2) or ((data[at + 3].toInt() and 0xff) shr 6)
                asc = byteArrayOf(((profile shl 3) or (freq shr 1)).toByte(), (((freq and 1) shl 7) or (channels shl 3)).toByte())
            }
            frames += data.copyOfRange(at + 7, at + len)
            at += len
        }
        val format = MediaFormat.createAudioFormat("audio/mp4a-latm", 44100, 1).apply { setByteBuffer("csd-0", ByteBuffer.wrap(asc)) }
        val name = MediaCodecList(MediaCodecList.REGULAR_CODECS).findDecoderForFormat(format)
        assertEquals("c2.android.aac.decoder", name)
        val codec = MediaCodec.createByCodecName(name)
        codec.configure(format, null, null, 0)
        codec.start()
        var samples = 0L
        var peak = 0.0
        val info = MediaCodec.BufferInfo()
        for ((i, frame) in frames.withIndex()) {
            val inIndex = codec.dequeueInputBuffer(10_000)
            codec.getInputBuffer(inIndex)!!.put(frame)
            codec.queueInputBuffer(inIndex, 0, frame.size, i * 1024L * 1_000_000 / 44100, 0)
            while (true) {
                val out = codec.dequeueOutputBuffer(info, 0)
                if (out == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) continue
                if (out < 0) break
                val b = codec.getOutputBuffer(out)!!.order(ByteOrder.LITTLE_ENDIAN)
                samples += info.size / 2
                while (b.remaining() >= 2) peak = maxOf(peak, Math.abs(b.short.toInt()) / 32768.0)
                codec.releaseOutputBuffer(out, false)
            }
        }
        assertEquals("16-bit PCM out", AudioFormat.ENCODING_PCM_16BIT, codec.outputFormat.getInteger(MediaFormat.KEY_PCM_ENCODING))
        codec.release()
        assertTrue("a second of samples, the encoder's priming aside: $samples", samples in 43000..47000)
        assertTrue("the sine's amplitude: $peak", peak in 0.10..0.14)
    }

    @Test fun `an AudioTrack takes time, and short writes are heard`() {
        val rate = 48000
        val track = AudioTrack.Builder()
            .setAudioFormat(AudioFormat.Builder().setSampleRate(rate).setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                .setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
            .setBufferSizeInBytes(rate / 10 * 2).setTransferMode(AudioTrack.MODE_STREAM).build()
        val half = ShortArray(rate / 2) { (Math.sin(it * 2 * Math.PI * 440 / rate) * 8000).toInt().toShort() }
        track.play()
        val start = System.nanoTime()
        val wrote = track.write(half, 0, half.size, AudioTrack.WRITE_BLOCKING)
        val tookMs = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - start)
        assertEquals(half.size, wrote)
        // Half a second through a 100 ms buffer: the write returns once all but a buffer has played.
        assertTrue("a blocking write waits for the hardware: $tookMs ms", tookMs in 330..600)
        val head = track.playbackHeadPosition
        assertTrue("the head is where real time put it: $head", head in rate * 3 / 10..rate / 2)
        val h = heard.getValue(track)
        assertEquals(rate / 2L, h.frames)
        assertTrue("short[] samples arrive as they were: ${h.peak}", h.peak in 0.23..0.25)
        track.release()
    }
}
