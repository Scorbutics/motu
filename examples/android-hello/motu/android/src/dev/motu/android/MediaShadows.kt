package dev.motu.android

import android.content.Context
import android.content.res.AssetFileDescriptor
import android.media.AudioTrack
import android.media.MediaCodec
import android.media.MediaCrypto
import android.media.MediaDataSource
import android.media.MediaFormat
import android.media.MediaPlayer
import android.media.SoundPool
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.view.Surface
import java.io.FileDescriptor
import java.io.FileNotFoundException
import java.io.IOException
import java.nio.ByteBuffer
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements
import org.robolectric.annotation.RealObject
import org.robolectric.shadows.MediaCodecInfoBuilder
import org.robolectric.shadows.ShadowMediaCodec
import org.robolectric.shadows.ShadowMediaCodecList
import org.robolectric.shadows.ShadowMediaPlayer
import org.robolectric.shadows.ShadowSoundPool
import org.robolectric.shadows.util.DataSource
import org.robolectric.util.ReflectionHelpers
import org.robolectric.annotation.ClassName

// What the app plays through Android's Java media APIs, heard. Robolectric's MediaPlayer, SoundPool and MediaCodec
// keep their state machines and callbacks (they are what the app's code sees, and they stay theirs); what they lack
// is the media itself. Here it is decoded by the host's FFmpeg (Media, native/media.c) and played on an AudioTrack
// of the app (TimedAudioTrack keeps its time), so the audio witness and the page's sound hear it like any other.

/** One sound playing: [next] fills a buffer with 16-bit PCM (0 at the end) on the voice's own thread. */
internal class Voice(api: String, rate: Int, private val channels: Int, private val next: (ByteArray) -> Int,
                     left: Float, right: Float, private val onEnd: () -> Unit = {}) {
    private val track = Media.track(api, rate, channels)
    @Volatile private var running = true
    @Volatile private var paused = false
    private val thread = Thread({ play() }, "motu-$api").apply { isDaemon = true }

    init {
        @Suppress("DEPRECATION") track.setStereoVolume(left, right)
        thread.start()
    }

    private fun play() {
        val buffer = ByteArray(maxOf(256, track.sampleRate / 50 * channels * 2)) // 20 ms
        var written = 0L
        try {
            track.play()
            while (running) {
                if (paused) { Thread.sleep(5); continue }
                val n = next(buffer)
                if (n <= 0) break
                track.write(buffer, 0, n, AudioTrack.WRITE_BLOCKING)
                written += n / (channels * 2)
            }
            // Played out before the track goes, as a device's does.
            while (running && track.playbackHeadPosition < written) Thread.sleep(5)
        } catch (_: InterruptedException) {
        } finally {
            runCatching { track.stop(); track.release() }
            if (running) onEnd()
        }
    }

    fun volume(left: Float, right: Float) { @Suppress("DEPRECATION") track.setStereoVolume(left, right) }
    fun pause() { paused = true; runCatching { track.pause() } }
    fun resume() { paused = false; runCatching { track.play() } }
    /** Silenced at once; the thread is gone when this returns, so whatever [next] reads is free again. */
    fun stop() {
        running = false
        runCatching { track.pause(); track.flush() }
        thread.join(2000)
    }
}

private val app: Context get() = RuntimeEnvironment.getApplication()

@Implements(MediaPlayer::class)
class MotuMediaPlayer : ShadowMediaPlayer() {
    private var bytes: ByteArray? = null
    private var unread: String? = null
    private var decoder = 0L
    private var rate = 0
    private var channels = 0
    private var voice: Voice? = null
    private var left = 1f
    private var right = 1f

    /** Reads the source as Android's setDataSource does: a file that is not there fails here, with an IOException. */
    private fun take(read: () -> ByteArray) {
        unread = null
        bytes = try { read() } catch (e: FileNotFoundException) { throw e } catch (e: IOException) { unread = e.message; null }
    }

    @Implementation override fun setDataSource(path: String) { take { Media.bytesOf(app, path) }; super.setDataSource(path) }
    @Implementation override fun setDataSource(context: Context, uri: Uri) { take { Media.bytesOf(context, uri) }; super.setDataSource(context, uri) }
    @Implementation override fun setDataSource(context: Context, uri: Uri, headers: MutableMap<String, String>?) {
        take { Media.bytesOf(context, uri) }; super.setDataSource(context, uri, headers)
    }
    @Implementation override fun setDataSource(context: Context, uri: Uri, headers: MutableMap<String, String>?, cookies: MutableList<java.net.HttpCookie>?) {
        take { Media.bytesOf(context, uri) }; super.setDataSource(context, uri, headers, cookies)
    }
    @Implementation override fun setDataSource(uri: String, headers: MutableMap<String, String>?) { take { Media.bytesOf(app, uri) }; super.setDataSource(uri, headers) }
    @Implementation override fun setDataSource(fd: FileDescriptor, offset: Long, length: Long) { take { Media.bytesOf(fd, offset, length) }; super.setDataSource(fd, offset, length) }
    @Implementation override fun setDataSource(mediaDataSource: MediaDataSource) { take { Media.bytesOf(mediaDataSource) }; super.setDataSource(mediaDataSource) }
    @Implementation override fun setDataSource(assetFileDescriptor: AssetFileDescriptor) { take { Media.bytesOf(assetFileDescriptor) }; super.setDataSource(assetFileDescriptor) }

    /** The media's own duration, for Robolectric's player, unless the app's tests declared one for this source. */
    override fun doSetDataSource(dataSource: DataSource) {
        closeDecoder()
        val data = bytes
        if (data != null && Media.available) {
            decoder = Media.open(data)
            if (decoder != 0L) Media.info(decoder).let { rate = it[0]; channels = it[1] }
        }
        if (getMediaInfo(dataSource) == null) {
            val ms = if (decoder != 0L) Media.info(decoder)[2] else -1
            addMediaInfo(dataSource, if (ms >= 0) MediaInfo(ms, 0) else MediaInfo())
            if (decoder == 0L) Ndk.audioRefused("MediaPlayer", when {
                unread != null -> "$unread: it plays silence"
                !Media.available -> "no FFmpeg on this machine: it plays silence"
                else -> "could not decode $dataSource: it plays silence"
            })
        }
        super.doSetDataSource(dataSource)
    }

    override fun doStart() {
        super.doStart()
        startVoice(currentPositionRaw)
    }

    override fun doStop() {
        stopVoice()
        super.doStop()
    }

    private fun startVoice(fromMs: Int) {
        stopVoice()
        val d = decoder
        if (d == 0L || rate <= 0) return
        Media.seek(d, fromMs)
        voice = Voice("MediaPlayer", rate, channels, { Media.read(d, it) }, left, right)
    }

    private fun stopVoice() { voice?.stop(); voice = null }

    private fun closeDecoder() { stopVoice(); if (decoder != 0L) Media.close(decoder); decoder = 0L }

    @Implementation override fun _release() { super._release(); closeDecoder() }
    @Implementation override fun _reset() { super._reset(); closeDecoder() }

    @Implementation override fun setVolume(left: Float, right: Float) {
        super.setVolume(left, right)
        this.left = left; this.right = right
        voice?.volume(left, right)
    }
}

@Implements(SoundPool::class)
class MotuSoundPool : ShadowSoundPool() {
    @RealObject private lateinit var pool: SoundPool
    private val sounds = ConcurrentHashMap<Int, Media.Pcm>()
    private val streams = ConcurrentHashMap<Int, Stream>()
    private val nextStream = AtomicInteger(1)
    private var maxStreams = 8
    private var listener: SoundPool.OnLoadCompleteListener? = null
    private val main = Handler(Looper.getMainLooper())

    private class Stream(val voice: Voice, val loops: AtomicInteger, val priority: Int)

    @Implementation
    fun native_setup(maxStreams: Int, attributes: Any?, opPackageName: String?): Int { this.maxStreams = maxOf(1, maxStreams); return 0 }

    @Implementation override fun setOnLoadCompleteListener(listener: SoundPool.OnLoadCompleteListener?) {
        super.setOnLoadCompleteListener(listener); this.listener = listener
    }

    /** Decoded off the app's thread, then onLoadComplete on the main thread, as SoundPool's loader does. */
    private fun loaded(id: Int, read: () -> ByteArray) {
        val data = runCatching(read)
        loader.execute {
            val pcm = data.getOrNull()?.let { Media.decodeAll(it) }
            if (pcm != null) sounds[id] = pcm
            val status = when {
                pcm != null -> 0
                data.isSuccess && !Media.available -> { Ndk.audioRefused("SoundPool", "no FFmpeg on this machine: its sounds stay silent"); 0 }
                else -> { Ndk.audioRefused("SoundPool", "could not load sound $id: ${data.exceptionOrNull()?.message ?: "not a sound FFmpeg decodes"}"); 1 }
            }
            main.post { listener?.onLoadComplete(pool, id, status) }
        }
    }

    @Implementation override fun load(path: String, priority: Int): Int =
        super.load(path, priority).also { id -> loaded(id) { Media.bytesOf(app, path) } }

    @Implementation override fun load(context: Context, resId: Int, priority: Int): Int =
        super.load(context, resId, priority).also { id -> loaded(id) { context.resources.openRawResource(resId).use { it.readBytes() } } }

    /** load(AssetFileDescriptor) and load(FileDescriptor, ...): read now, the fd is the app's to close. */
    @Implementation
    fun _load(fd: FileDescriptor, offset: Long, length: Long, priority: Int): Int {
        val id = ReflectionHelpers.getField<AtomicInteger>(this, "soundIds").getAndIncrement()
        val data = Media.bytesOf(fd, offset, length)
        loaded(id) { data }
        return id
    }

    @Implementation(minSdk = 34)
    override fun _play(soundID: Int, leftVolume: Float, rightVolume: Float, priority: Int, loop: Int, rate: Float, playerIId: Int): Int {
        super._play(soundID, leftVolume, rightVolume, priority, loop, rate, playerIId)
        val pcm = sounds[soundID] ?: return 0
        // Past maxStreams, the oldest of the lowest priority gives way, as SoundPool's does.
        while (streams.size >= maxStreams) {
            val (victim, s) = streams.entries.minWith(compareBy({ it.value.priority }, { it.key })).toPair()
            if (s.priority > priority) return 0
            streams.remove(victim)?.voice?.stop()
        }
        val id = nextStream.getAndIncrement()
        val loops = AtomicInteger(loop)
        var at = 0
        val voice = Voice("SoundPool", pcm.rate, pcm.channels, { out ->
            if (at >= pcm.bytes.size) {
                val left = loops.get()
                if (left == 0) return@Voice 0
                if (left > 0) loops.decrementAndGet()
                at = 0
            }
            val n = minOf(out.size, pcm.bytes.size - at)
            System.arraycopy(pcm.bytes, at, out, 0, n)
            at += n
            n
        }, leftVolume, rightVolume, onEnd = { streams.remove(id) })
        streams[id] = Stream(voice, loops, priority)
        return id
    }

    @Implementation fun stop(streamID: Int) { streams.remove(streamID)?.voice?.stop() }
    @Implementation fun pause(streamID: Int) { streams[streamID]?.voice?.pause() }
    @Implementation fun resume(streamID: Int) { streams[streamID]?.voice?.resume() }
    @Implementation fun autoPause() { streams.values.forEach { it.voice.pause() } }
    @Implementation fun autoResume() { streams.values.forEach { it.voice.resume() } }
    @Implementation fun _setVolume(streamID: Int, leftVolume: Float, rightVolume: Float) { streams[streamID]?.voice?.volume(leftVolume, rightVolume) }
    @Implementation fun setLoop(streamID: Int, loop: Int) { streams[streamID]?.loops?.set(loop) }
    @Implementation fun unload(soundID: Int): Boolean = sounds.remove(soundID) != null
    @Implementation fun native_release() { streams.values.forEach { it.voice.stop() }; streams.clear(); sounds.clear() }

    companion object {
        private val loader = Executors.newSingleThreadExecutor { Thread(it, "motu-SoundPool-loader").apply { isDaemon = true } }
    }
}

/**
 * MediaCodec's audio decoders, as Android's software ones are named, decoding for real. ExoPlayer (and any app
 * that drives MediaCodec itself) finds them in MediaCodecList, feeds them access units and writes their PCM to
 * an AudioTrack of its own: nothing else of its pipeline is replaced.
 */
@Implements(MediaCodec::class)
class MotuMediaCodec : ShadowMediaCodec() {
    private var handle = 0L

    @Implementation(minSdk = 27)
    override fun native_configure(keys: Array<String>?, values: Array<Any>?, surface: Surface?, crypto: MediaCrypto?,
                                  @ClassName("android.os.IHwBinder") descramblerBinder: Any?, flags: Int) {
        super.native_configure(keys, values, surface, crypto, descramblerBinder, flags)
        close()
        if (ReflectionHelpers.getField<Any>(this, "fakeCodec") !== Decoders.silent) return // not one of ours
        val format = ReflectionHelpers.getField<MediaFormat>(this, "pendingOutputFormat") ?: return
        val mime = format.getString(MediaFormat.KEY_MIME) ?: return
        val sampleBytes = if (format.containsKey(MediaFormat.KEY_PCM_ENCODING) &&
            format.getInteger(MediaFormat.KEY_PCM_ENCODING) == android.media.AudioFormat.ENCODING_PCM_FLOAT) 4 else 2
        fun csd(i: Int) = format.getByteBuffer("csd-$i")?.let { b -> ByteArray(b.remaining()).also { b.duplicate().get(it) } }
        handle = Media.codecOpen(mime, format.getInteger(MediaFormat.KEY_SAMPLE_RATE, 0), format.getInteger(MediaFormat.KEY_CHANNEL_COUNT, 0),
            sampleBytes, csd(0), csd(1))
        if (handle == 0L) { Ndk.audioRefused("MediaCodec", "could not open a $mime decoder: it decodes silence"); return }
        val h = handle
        ReflectionHelpers.setField(this, "fakeCodec", ShadowMediaCodec.CodecConfig.Codec { input, out ->
            val n = Media.codecDecode(h, input, input.position(), input.remaining(), out, out.position(), out.remaining())
            if (n > 0) out.position(out.position() + n)
        })
        // Its output is PCM, at the rate and channels it was configured with (media.c resamples to them).
        format.setString(MediaFormat.KEY_MIME, "audio/raw")
        format.setInteger(MediaFormat.KEY_PCM_ENCODING, if (sampleBytes == 4) android.media.AudioFormat.ENCODING_PCM_FLOAT else android.media.AudioFormat.ENCODING_PCM_16BIT)
    }

    @Implementation override fun native_flush() { super.native_flush(); if (handle != 0L) Media.codecFlush(handle) }
    @Implementation fun native_reset() { close() }
    @Implementation fun native_release() { close() }

    private fun close() {
        if (handle == 0L) return
        val h = handle
        handle = 0L
        ReflectionHelpers.setField(this, "fakeCodec", Decoders.silent)
        Media.codecClose(h)
    }
}

/** The decoders MotuMediaCodec plays, put in the app's MediaCodecList (once per sandbox, by Device.install). */
object Decoders {
    /** What one of ours decodes before it is configured, or when FFmpeg cannot: nothing. */
    val silent = ShadowMediaCodec.CodecConfig.Codec { _, _ -> }

    private val known = listOf(
        "c2.android.aac.decoder" to "audio/mp4a-latm", "c2.android.mp3.decoder" to "audio/mpeg",
        "c2.android.opus.decoder" to "audio/opus", "c2.android.vorbis.decoder" to "audio/vorbis",
        "c2.android.flac.decoder" to "audio/flac", "c2.android.amrnb.decoder" to "audio/3gpp",
        "c2.android.amrwb.decoder" to "audio/amr-wb", "c2.android.g711.alaw.decoder" to "audio/g711-alaw",
        "c2.android.g711.mlaw.decoder" to "audio/g711-mlaw",
    )

    fun install() {
        if (!Media.available) return
        val config = ShadowMediaCodec.CodecConfig(1 shl 18, 1 shl 20, silent)
        for ((name, mime) in known) {
            ShadowMediaCodec.addDecoder(name, config)
            ShadowMediaCodec.addDecoder(mime, config)
            val format = MediaFormat().apply { setString(MediaFormat.KEY_MIME, mime) }
            ShadowMediaCodecList.addCodec(MediaCodecInfoBuilder.newBuilder().setName(name).setIsEncoder(false).setIsSoftwareOnly(true)
                .setCapabilities(MediaCodecInfoBuilder.CodecCapabilitiesBuilder.newBuilder().setMediaFormat(format).setIsEncoder(false).build())
                .build())
        }
    }
}
