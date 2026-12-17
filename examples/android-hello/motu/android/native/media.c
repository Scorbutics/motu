// What Android's media framework does below MediaPlayer, SoundPool and MediaCodec — demux and decode — done
// by the host's own FFmpeg (libavformat, libavcodec, libswresample; headers by native/ffmpeg.sh). Decoded
// sound goes back to Java and is played on an AudioTrack of the app (MediaShadows.kt), so whatever listens to
// the app's AudioTracks hears it.
//
// Two shapes, as Android has both:
//   a FILE (what MediaPlayer and SoundPool are given): the app's bytes, demuxed and decoded to 16-bit PCM at
//     the file's rate, mono or stereo;
//   a CODEC (MediaCodec, what ExoPlayer drives): one access unit in, its PCM out, in the format the codec
//     was configured with.
#include <jni.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#include <libavcodec/avcodec.h>
#include <libavformat/avformat.h>
#include <libavutil/channel_layout.h>
#include <libavutil/opt.h>
#include <libswresample/swresample.h>

// ---- output: PCM in a growable buffer, what has been decoded and not yet taken --------------------------------

typedef struct { uint8_t *data; size_t size, start, capacity; } Pending;

static int reserve(Pending *p, size_t more) {
    if (p->start > 0 && p->start == p->size) p->start = p->size = 0;
    if (p->size + more <= p->capacity) return 1;
    if (p->start > 0) { memmove(p->data, p->data + p->start, p->size - p->start); p->size -= p->start; p->start = 0; }
    if (p->size + more <= p->capacity) return 1;
    size_t c = (p->size + more) * 2;
    uint8_t *d = realloc(p->data, c);
    if (!d) return 0;
    p->data = d; p->capacity = c;
    return 1;
}

/** Converts [frame] to the output format and appends it. */
static int convert(SwrContext *swr, AVFrame *frame, int outRate, int outChannels, int bytesPerSample, Pending *out) {
    int max = swr_get_out_samples(swr, frame ? frame->nb_samples : 0);
    if (max <= 0) return 0;
    if (!reserve(out, (size_t)max * outChannels * bytesPerSample)) return -1;
    uint8_t *dst = out->data + out->size;
    int n = swr_convert(swr, &dst, max, frame ? (const uint8_t **)frame->extended_data : NULL, frame ? frame->nb_samples : 0);
    if (n < 0) return -1;
    out->size += (size_t)n * outChannels * bytesPerSample;
    (void)outRate;
    return n;
}

static SwrContext *resampler(const AVCodecContext *c, int outRate, int outChannels, enum AVSampleFormat outFormat) {
    AVChannelLayout outLayout;
    av_channel_layout_default(&outLayout, outChannels);
    AVChannelLayout inLayout;
    if (c->ch_layout.nb_channels > 0) av_channel_layout_copy(&inLayout, &c->ch_layout);
    else av_channel_layout_default(&inLayout, outChannels);
    SwrContext *swr = NULL;
    if (swr_alloc_set_opts2(&swr, &outLayout, outFormat, outRate, &inLayout, c->sample_fmt, c->sample_rate, 0, NULL) < 0 || swr_init(swr) < 0) {
        swr_free(&swr);
        swr = NULL;
    }
    av_channel_layout_uninit(&inLayout);
    av_channel_layout_uninit(&outLayout);
    return swr;
}

// ---- a FILE ---------------------------------------------------------------------------------------------------

typedef struct {
    uint8_t *bytes; size_t length, at;          // the app's file, in memory
    AVIOContext *io; AVFormatContext *format; AVCodecContext *codec; SwrContext *swr;
    AVPacket *packet; AVFrame *frame;
    int stream, rate, channels, ended;
    int64_t skipUntil;                          // after a seek: samples before this pts (stream time base) are dropped
    Pending pcm;
} File;

static int readBytes(void *opaque, uint8_t *buf, int size) {
    File *f = opaque;
    size_t left = f->length - f->at;
    if (left == 0) return AVERROR_EOF;
    if ((size_t)size > left) size = (int)left;
    memcpy(buf, f->bytes + f->at, (size_t)size);
    f->at += (size_t)size;
    return size;
}

static int64_t seekBytes(void *opaque, int64_t offset, int whence) {
    File *f = opaque;
    if (whence & AVSEEK_SIZE) return (int64_t)f->length;
    int64_t base = (whence & 3) == SEEK_CUR ? (int64_t)f->at : (whence & 3) == SEEK_END ? (int64_t)f->length : 0;
    int64_t to = base + offset;
    if (to < 0 || to > (int64_t)f->length) return -1;
    f->at = (size_t)to;
    return to;
}

static void closeFile(File *f) {
    if (!f) return;
    swr_free(&f->swr);
    avcodec_free_context(&f->codec);
    if (f->format) avformat_close_input(&f->format);
    if (f->io) { av_freep(&f->io->buffer); avio_context_free(&f->io); }
    av_packet_free(&f->packet);
    av_frame_free(&f->frame);
    free(f->pcm.data);
    free(f->bytes);
    free(f);
}

JNIEXPORT jlong JNICALL Java_dev_motu_android_Media_open(JNIEnv *env, jclass c, jbyteArray data) {
    (void)c;
    File *f = calloc(1, sizeof *f);
    if (!f) return 0;
    f->length = (size_t)(*env)->GetArrayLength(env, data);
    f->bytes = malloc(f->length ? f->length : 1);
    if (!f->bytes) { free(f); return 0; }
    (*env)->GetByteArrayRegion(env, data, 0, (jsize)f->length, (jbyte *)f->bytes);
    uint8_t *buffer = av_malloc(32768);
    f->io = buffer ? avio_alloc_context(buffer, 32768, 0, f, readBytes, NULL, seekBytes) : NULL;
    f->format = avformat_alloc_context();
    f->packet = av_packet_alloc();
    f->frame = av_frame_alloc();
    if (!f->io || !f->format || !f->packet || !f->frame) { if (!f->io) av_free(buffer); closeFile(f); return 0; }
    f->format->pb = f->io;
    if (avformat_open_input(&f->format, NULL, NULL, NULL) < 0) { f->format = NULL; closeFile(f); return 0; }
    if (avformat_find_stream_info(f->format, NULL) < 0) { closeFile(f); return 0; }
    const AVCodec *decoder = NULL;
    f->stream = av_find_best_stream(f->format, AVMEDIA_TYPE_AUDIO, -1, -1, &decoder, 0);
    if (f->stream < 0 || !decoder) { closeFile(f); return 0; }
    f->codec = avcodec_alloc_context3(decoder);
    if (!f->codec || avcodec_parameters_to_context(f->codec, f->format->streams[f->stream]->codecpar) < 0 ||
        avcodec_open2(f->codec, decoder, NULL) < 0) { closeFile(f); return 0; }
    f->rate = f->codec->sample_rate;
    f->channels = f->codec->ch_layout.nb_channels >= 2 ? 2 : 1; // what a device's mixer plays: more is folded down
    f->swr = resampler(f->codec, f->rate, f->channels, AV_SAMPLE_FMT_S16);
    if (!f->swr || f->rate <= 0) { closeFile(f); return 0; }
    f->skipUntil = AV_NOPTS_VALUE;
    return (jlong)(intptr_t)f;
}

JNIEXPORT jintArray JNICALL Java_dev_motu_android_Media_info(JNIEnv *env, jclass c, jlong handle) {
    (void)c;
    File *f = (File *)(intptr_t)handle;
    AVStream *s = f->format->streams[f->stream];
    int64_t ms = s->duration != AV_NOPTS_VALUE ? av_rescale_q(s->duration, s->time_base, (AVRational){ 1, 1000 })
               : f->format->duration != AV_NOPTS_VALUE ? f->format->duration / 1000 : -1;
    jint v[3] = { f->rate, f->channels, (jint)ms };
    jintArray a = (*env)->NewIntArray(env, 3);
    if (a) (*env)->SetIntArrayRegion(env, a, 0, 3, v);
    return a;
}

/** Decodes until [want] bytes are pending or the file ends. */
static void decodeFile(File *f, size_t want) {
    while (f->pcm.size - f->pcm.start < want && !f->ended) {
        int r = avcodec_receive_frame(f->codec, f->frame);
        if (r == 0) {
            int64_t pts = f->frame->best_effort_timestamp;
            if (f->skipUntil != AV_NOPTS_VALUE && pts != AV_NOPTS_VALUE) {
                AVRational tb = f->format->streams[f->stream]->time_base;
                int64_t end = pts + av_rescale_q(f->frame->nb_samples, (AVRational){ 1, f->codec->sample_rate }, tb);
                if (end <= f->skipUntil) { av_frame_unref(f->frame); continue; } // wholly before the seek target
                f->skipUntil = AV_NOPTS_VALUE;
            }
            convert(f->swr, f->frame, f->rate, f->channels, 2, &f->pcm);
            av_frame_unref(f->frame);
            continue;
        }
        if (r == AVERROR_EOF) { convert(f->swr, NULL, f->rate, f->channels, 2, &f->pcm); f->ended = 1; break; }
        if (r != AVERROR(EAGAIN)) { f->ended = 1; break; }
        r = av_read_frame(f->format, f->packet);
        if (r < 0) { avcodec_send_packet(f->codec, NULL); continue; } // the end: drain what the decoder holds
        if (f->packet->stream_index == f->stream) avcodec_send_packet(f->codec, f->packet);
        av_packet_unref(f->packet);
    }
}

JNIEXPORT jint JNICALL Java_dev_motu_android_Media_read(JNIEnv *env, jclass c, jlong handle, jbyteArray out) {
    (void)c;
    File *f = (File *)(intptr_t)handle;
    size_t want = (size_t)(*env)->GetArrayLength(env, out);
    want -= want % ((size_t)f->channels * 2);
    decodeFile(f, want);
    size_t have = f->pcm.size - f->pcm.start;
    size_t n = have < want ? have : want;
    (*env)->SetByteArrayRegion(env, out, 0, (jsize)n, (const jbyte *)(f->pcm.data + f->pcm.start));
    f->pcm.start += n;
    return (jint)n;
}

JNIEXPORT jboolean JNICALL Java_dev_motu_android_Media_seek(JNIEnv *env, jclass c, jlong handle, jint ms) {
    (void)env; (void)c;
    File *f = (File *)(intptr_t)handle;
    AVRational tb = f->format->streams[f->stream]->time_base;
    int64_t target = av_rescale_q(ms, (AVRational){ 1, 1000 }, tb);
    if (av_seek_frame(f->format, f->stream, target, AVSEEK_FLAG_BACKWARD) < 0 &&
        av_seek_frame(f->format, f->stream, target, AVSEEK_FLAG_BACKWARD | AVSEEK_FLAG_ANY) < 0) return JNI_FALSE;
    avcodec_flush_buffers(f->codec);
    swr_close(f->swr);
    swr_init(f->swr);
    f->pcm.start = f->pcm.size = 0;
    f->ended = 0;
    f->skipUntil = target;
    return JNI_TRUE;
}

JNIEXPORT void JNICALL Java_dev_motu_android_Media_close(JNIEnv *env, jclass c, jlong handle) {
    (void)env; (void)c;
    closeFile((File *)(intptr_t)handle);
}

// ---- a CODEC --------------------------------------------------------------------------------------------------

typedef struct { AVCodecContext *codec; SwrContext *swr; AVPacket *packet; AVFrame *frame; int rate, channels, sampleBytes; Pending pcm; } Codec;

static enum AVCodecID codecOf(const char *mime) {
    static const struct { const char *mime; enum AVCodecID id; } known[] = {
        { "audio/mp4a-latm", AV_CODEC_ID_AAC }, { "audio/mpeg", AV_CODEC_ID_MP3 }, { "audio/mpeg-L1", AV_CODEC_ID_MP1 },
        { "audio/mpeg-L2", AV_CODEC_ID_MP2 }, { "audio/opus", AV_CODEC_ID_OPUS }, { "audio/vorbis", AV_CODEC_ID_VORBIS },
        { "audio/flac", AV_CODEC_ID_FLAC }, { "audio/3gpp", AV_CODEC_ID_AMR_NB }, { "audio/amr-wb", AV_CODEC_ID_AMR_WB },
        { "audio/g711-alaw", AV_CODEC_ID_PCM_ALAW }, { "audio/g711-mlaw", AV_CODEC_ID_PCM_MULAW },
        { "audio/ac3", AV_CODEC_ID_AC3 }, { "audio/eac3", AV_CODEC_ID_EAC3 }, { "audio/alac", AV_CODEC_ID_ALAC },
    };
    for (size_t i = 0; i < sizeof known / sizeof *known; i++) if (!strcmp(known[i].mime, mime)) return known[i].id;
    return AV_CODEC_ID_NONE;
}

static uint8_t *bytesOf(JNIEnv *env, jbyteArray a, int *n) {
    *n = a ? (*env)->GetArrayLength(env, a) : 0;
    if (!*n) return NULL;
    uint8_t *b = av_mallocz((size_t)*n + AV_INPUT_BUFFER_PADDING_SIZE);
    if (b) (*env)->GetByteArrayRegion(env, a, 0, *n, (jbyte *)b);
    return b;
}

/** Android hands Vorbis its identification (csd-0) and setup (csd-1) headers; FFmpeg wants all three, laced. */
static uint8_t *vorbisHeaders(const uint8_t *id, int idLen, const uint8_t *setup, int setupLen, int *n) {
    static const uint8_t comment[] = { 3, 'v', 'o', 'r', 'b', 'i', 's', 0, 0, 0, 0, 0, 0, 0, 0, 1 };
    int lacing = idLen / 255 + 1 + (int)sizeof comment / 255 + 1;
    *n = 1 + lacing + idLen + (int)sizeof comment + setupLen;
    uint8_t *b = av_mallocz((size_t)*n + AV_INPUT_BUFFER_PADDING_SIZE), *p = b;
    if (!b) return NULL;
    *p++ = 2;
    for (int v = idLen; ; v -= 255) { *p++ = (uint8_t)(v >= 255 ? 255 : v); if (v < 255) break; }
    for (int v = (int)sizeof comment; ; v -= 255) { *p++ = (uint8_t)(v >= 255 ? 255 : v); if (v < 255) break; }
    memcpy(p, id, (size_t)idLen); p += idLen;
    memcpy(p, comment, sizeof comment); p += sizeof comment;
    memcpy(p, setup, (size_t)setupLen);
    return b;
}

JNIEXPORT jlong JNICALL Java_dev_motu_android_Media_codecOpen(JNIEnv *env, jclass c, jstring mimeName, jint rate, jint channels,
                                                              jint sampleBytes, jbyteArray csd0, jbyteArray csd1) {
    (void)c;
    const char *mime = (*env)->GetStringUTFChars(env, mimeName, NULL);
    enum AVCodecID id = mime ? codecOf(mime) : AV_CODEC_ID_NONE;
    if (mime) (*env)->ReleaseStringUTFChars(env, mimeName, mime);
    const AVCodec *decoder = id != AV_CODEC_ID_NONE ? avcodec_find_decoder(id) : NULL;
    if (!decoder || rate <= 0 || channels <= 0) return 0;
    Codec *k = calloc(1, sizeof *k);
    k->codec = avcodec_alloc_context3(decoder);
    k->packet = av_packet_alloc();
    k->frame = av_frame_alloc();
    if (!k->codec || !k->packet || !k->frame) goto fail;
    k->codec->sample_rate = rate;
    av_channel_layout_default(&k->codec->ch_layout, channels);
    int n0, n1;
    uint8_t *a = bytesOf(env, csd0, &n0), *b = bytesOf(env, csd1, &n1);
    if (id == AV_CODEC_ID_VORBIS && a && b) {
        k->codec->extradata = vorbisHeaders(a, n0, b, n1, &k->codec->extradata_size);
        av_free(a);
    } else if (a) { k->codec->extradata = a; k->codec->extradata_size = n0; }
    av_free(b);
    if (avcodec_open2(k->codec, decoder, NULL) < 0) goto fail;
    k->rate = rate; k->channels = channels; k->sampleBytes = sampleBytes == 4 ? 4 : 2;
    return (jlong)(intptr_t)k;
fail:
    avcodec_free_context(&k->codec);
    av_packet_free(&k->packet);
    av_frame_free(&k->frame);
    free(k);
    return 0;
}

/** One input buffer: its PCM, in the configured format, as much as fits in [out]. */
JNIEXPORT jint JNICALL Java_dev_motu_android_Media_codecDecode(JNIEnv *env, jclass c, jlong handle, jobject in, jint offset, jint size,
                                                               jobject out, jint outOffset, jint outCapacity) {
    (void)c;
    Codec *k = (Codec *)(intptr_t)handle;
    uint8_t *src = (*env)->GetDirectBufferAddress(env, in), *dst = (*env)->GetDirectBufferAddress(env, out);
    if (!src || !dst) return -1;
    if (size > 0) {
        if (av_new_packet(k->packet, size) < 0) return -1;
        memcpy(k->packet->data, src + offset, (size_t)size);
        avcodec_send_packet(k->codec, k->packet);
        av_packet_unref(k->packet);
    }
    while (avcodec_receive_frame(k->codec, k->frame) == 0) {
        if (!k->swr) k->swr = resampler(k->codec, k->rate, k->channels, k->sampleBytes == 4 ? AV_SAMPLE_FMT_FLT : AV_SAMPLE_FMT_S16);
        if (k->swr) convert(k->swr, k->frame, k->rate, k->channels, k->sampleBytes, &k->pcm);
        av_frame_unref(k->frame);
    }
    size_t have = k->pcm.size - k->pcm.start, frame = (size_t)k->channels * k->sampleBytes;
    size_t n = have < (size_t)outCapacity ? have : (size_t)outCapacity;
    n -= n % frame;
    memcpy(dst + outOffset, k->pcm.data + k->pcm.start, n);
    k->pcm.start += n;
    return (jint)n;
}

JNIEXPORT void JNICALL Java_dev_motu_android_Media_codecFlush(JNIEnv *env, jclass c, jlong handle) {
    (void)env; (void)c;
    Codec *k = (Codec *)(intptr_t)handle;
    avcodec_flush_buffers(k->codec);
    if (k->swr) { swr_close(k->swr); swr_init(k->swr); }
    k->pcm.start = k->pcm.size = 0;
}

JNIEXPORT void JNICALL Java_dev_motu_android_Media_codecClose(JNIEnv *env, jclass c, jlong handle) {
    (void)env; (void)c;
    Codec *k = (Codec *)(intptr_t)handle;
    if (!k) return;
    swr_free(&k->swr);
    avcodec_free_context(&k->codec);
    av_packet_free(&k->packet);
    av_frame_free(&k->frame);
    free(k->pcm.data);
    free(k);
}
