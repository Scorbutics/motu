// One frame's binary display list in a SharedArrayBuffer, from the app worker to the render worker,
// with no copy through postMessage. A sequence lock: the writer makes the sequence odd while it
// writes and even when the frame is whole; a reader copies the frame out and keeps it only if the
// sequence did not move meanwhile. The writer wakes a waiting reader on the sequence word.
//
// Layout: Int32 [0] sequence, [1] length in bytes; the frame from byte 64.
export const HEADER = 64;
const SEQ = 0, LENGTH = 1;

export class FrameBuffer {
  static create(capacity = 8 << 20) {
    return new SharedArrayBuffer(HEADER + capacity);
  }

  constructor(sab) {
    this.sab = sab;
    this.words = new Int32Array(sab, 0, HEADER / 4);
    this.data = new Uint8Array(sab, HEADER);
  }

  /** Writes a frame; its sequence number (even). */
  write(bytes) {
    if (bytes.length > this.data.length) throw new Error(`frame of ${bytes.length} bytes in a buffer of ${this.data.length}`);
    Atomics.add(this.words, SEQ, 1); // odd: writing
    this.data.set(bytes);
    Atomics.store(this.words, LENGTH, bytes.length);
    const seq = Atomics.add(this.words, SEQ, 1) + 1; // even: whole
    Atomics.notify(this.words, SEQ);
    return seq;
  }

  get seq() { return Atomics.load(this.words, SEQ); }

  /** The whole frame with a sequence other than `after`, once there is one: {seq, bytes}. */
  async read(after) {
    for (;;) {
      const seq = Atomics.load(this.words, SEQ);
      if (seq % 2 === 0 && seq !== after) {
        const length = Atomics.load(this.words, LENGTH);
        const bytes = this.data.slice(0, length);
        if (Atomics.load(this.words, SEQ) === seq) return { seq, bytes };
        continue;
      }
      const wait = Atomics.waitAsync(this.words, SEQ, seq);
      if (wait.async) await wait.value;
    }
  }
}
