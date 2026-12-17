package dev.motu.android

import android.content.ContentResolver
import android.content.Context
import android.content.res.AssetFileDescriptor
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.media.MediaDataSource
import android.net.Uri
import java.io.File
import java.io.FileDescriptor
import java.io.FileInputStream
import java.io.IOException
import java.nio.ByteBuffer
import java.util.Collections
import java.util.WeakHashMap

/**
 * native/media.c: demuxing and decoding by the host's own FFmpeg, as Android's media framework does them below
 * MediaPlayer, SoundPool and MediaCodec. Unavailable (and those stay silent, as Robolectric leaves them) when
 * the renderer was built without it (no FFmpeg on the machine): [available] says which.
 */
object Media {
    val available: Boolean by lazy {
        val path = System.getProperty("motu.media") ?: return@lazy false
        runCatching { System.load(path) }.isSuccess
    }

    @JvmStatic external fun open(data: ByteArray): Long
    /** rate, channels (1 or 2), duration in ms (-1 when the file does not say). */
    @JvmStatic external fun info(handle: Long): IntArray
    /** 16-bit PCM, interleaved; 0 at the end. */
    @JvmStatic external fun read(handle: Long, out: ByteArray): Int
    @JvmStatic external fun seek(handle: Long, ms: Int): Boolean
    @JvmStatic external fun close(handle: Long)

    @JvmStatic external fun codecOpen(mime: String, rate: Int, channels: Int, sampleBytes: Int, csd0: ByteArray?, csd1: ByteArray?): Long
    @JvmStatic external fun codecDecode(handle: Long, input: ByteBuffer, offset: Int, size: Int, out: ByteBuffer, outOffset: Int, outCapacity: Int): Int
    @JvmStatic external fun codecFlush(handle: Long)
    @JvmStatic external fun codecClose(handle: Long)

    /** Which Java API a track plays for ("MediaPlayer", "SoundPool"), for the audio witness. */
    private val trackApis = Collections.synchronizedMap(WeakHashMap<AudioTrack, String>())
    fun apiOf(track: AudioTrack): String? = trackApis[track]

    /** A track for [api], as the media framework makes one: 16-bit PCM, streaming, media. */
    fun track(api: String, rate: Int, channels: Int): AudioTrack =
        AudioTrack.Builder()
            .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
            .setAudioFormat(AudioFormat.Builder().setSampleRate(rate).setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                .setChannelMask(if (channels == 1) AudioFormat.CHANNEL_OUT_MONO else AudioFormat.CHANNEL_OUT_STEREO).build())
            .setBufferSizeInBytes(rate / 10 * channels * 2)
            .setTransferMode(AudioTrack.MODE_STREAM)
            .build().also { trackApis[it] = api }

    // ---- what an app hands a player: the bytes behind it, read as Android's media framework would ---------------

    /** The bytes of a path or URI as MediaPlayer.setDataSource(String) takes it. Network streams are not fetched. */
    fun bytesOf(context: Context, path: String): ByteArray {
        val uri = Uri.parse(path)
        return when (uri.scheme) {
            null, "file" -> File(uri.path ?: path).readBytes()
            else -> bytesOf(context, uri)
        }
    }

    fun bytesOf(context: Context, uri: Uri): ByteArray = when (uri.scheme) {
        null, "file" -> File(uri.path!!).readBytes()
        ContentResolver.SCHEME_ANDROID_RESOURCE -> {
            // android.resource://<package>/<id> or /<type>/<name>
            val parts = uri.pathSegments
            val res = context.resources
            val id = if (parts.size == 1) parts[0].toInt() else res.getIdentifier(parts[1], parts[0], uri.authority)
            res.openRawResource(id).use { it.readBytes() }
        }
        "http", "https", "rtsp" -> throw IOException("a network stream ($uri) is not fetched")
        else -> context.contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: throw IOException("nothing at $uri")
    }

    /** [length] bytes of [fd] from [offset] (to its end when the length is unknown), leaving the fd as it was. */
    fun bytesOf(fd: FileDescriptor, offset: Long, length: Long): ByteArray {
        val channel = FileInputStream(fd).channel // not closed: the fd is the app's
        val end = if (length < 0 || length >= Long.MAX_VALUE / 2) channel.size() else minOf(channel.size(), offset + length)
        val out = ByteBuffer.allocate((end - offset).coerceAtLeast(0).toInt())
        var at = offset
        while (out.hasRemaining()) { val n = channel.read(out, at); if (n <= 0) break; at += n }
        return out.array().copyOf(out.position())
    }

    fun bytesOf(afd: AssetFileDescriptor): ByteArray =
        bytesOf(afd.fileDescriptor, afd.startOffset, if (afd.length == AssetFileDescriptor.UNKNOWN_LENGTH) -1 else afd.length)

    fun bytesOf(source: MediaDataSource): ByteArray {
        val out = java.io.ByteArrayOutputStream()
        val chunk = ByteArray(65536)
        var at = 0L
        while (true) { val n = source.readAt(at, chunk, 0, chunk.size); if (n <= 0) break; out.write(chunk, 0, n); at += n }
        return out.toByteArray()
    }

    /** A whole short sound, decoded: what SoundPool keeps in memory. Null when it cannot be decoded. */
    class Pcm(val rate: Int, val channels: Int, val bytes: ByteArray)

    fun decodeAll(data: ByteArray): Pcm? {
        if (!available) return null
        val h = open(data)
        if (h == 0L) return null
        try {
            val (rate, channels) = info(h)
            val out = java.io.ByteArrayOutputStream()
            val chunk = ByteArray(65536)
            while (true) { val n = read(h, chunk); if (n <= 0) break; out.write(chunk, 0, n) }
            return Pcm(rate, channels, out.toByteArray())
        } finally { close(h) }
    }
}
