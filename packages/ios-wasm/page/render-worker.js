// The render worker: each frame the app worker writes into the shared buffer, decoded and drawn on the
// page's canvas (an OffscreenCanvas) with the CPU path, Canvas 2D: fills with their outline or path,
// colour or gradient, clips, shadows, text runs in the engine's font, symbols (path fills), images as
// placeholders. Correctness first: what the display list says, where it says, at the device's scale.
import { decodeDisplayList } from './display-list.js';
import { FrameBuffer } from './frame-buffer.js';

const FONT = 'MotuEngineFont';
let canvas = null, ctx = null, frames = null;
let drawnSeq = 0, last = null, focus = null;
const waiting = []; // {seq, resolve} for bitmaps asked for a frame not drawn yet

const css = (c, alpha = 1) => c ? `rgba(${Math.round(c.red * 255)}, ${Math.round(c.green * 255)}, ${Math.round(c.blue * 255)}, ${c.alpha * alpha})` : 'black';

/** CSS font weight for a Font.Weight value (0 regular, 0.3 semibold, 0.4 bold). */
function cssWeight(w) {
  if (w >= 0.62) return 900;
  if (w >= 0.56) return 800;
  if (w >= 0.4) return 700;
  if (w >= 0.3) return 600;
  if (w >= 0.23) return 500;
  if (w > -0.4) return 400;
  if (w > -0.6) return 300;
  return 200;
}

function shapePath(item) {
  const [x, y, w, h] = item.frame;
  if (item.outline === 'path' && item.path) return new Path2D(item.path);
  const p = new Path2D();
  if (item.outline === 'roundedRect') p.roundRect(x, y, w, h, Math.min(item.cornerRadius ?? 0, w / 2, h / 2));
  else if (item.outline === 'ellipse') p.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  else p.rect(x, y, w, h);
  return p;
}

function paint(item) {
  const g = item.gradient;
  if (!g) return css(item.color);
  let gradient;
  let span = 1;
  if (g.kind === 'linear') gradient = ctx.createLinearGradient(g.start[0], g.start[1], g.end[0], g.end[1]);
  else if (g.kind === 'radial') gradient = ctx.createRadialGradient(g.center[0], g.center[1], g.startRadius ?? 0, g.center[0], g.center[1], g.endRadius ?? 0);
  else {
    gradient = ctx.createConicGradient(g.startAngle ?? 0, g.center[0], g.center[1]);
    span = Math.min(1, ((g.endAngle ?? Math.PI * 2) - (g.startAngle ?? 0)) / (Math.PI * 2));
  }
  for (const stop of g.stops) gradient.addColorStop(Math.min(1, Math.max(0, stop.location * span)), css(stop.color));
  return gradient;
}

function drawItem(item, scale) {
  ctx.save();
  ctx.globalAlpha = item.opacity;
  for (const clip of item.clips ?? []) ctx.clip(new Path2D(clip.path), clip.evenOdd ? 'evenodd' : 'nonzero');
  const [x, y, w, h] = item.frame;
  if (item.kind === 'fill') {
    const path = shapePath(item);
    const rule = item.evenOdd ? 'evenodd' : 'nonzero';
    if (item.shadow) {
      // Only the shadow: the caster drawn far away, its shadow cast back where it belongs.
      const away = 100000;
      ctx.shadowColor = css(item.shadow.color);
      ctx.shadowBlur = item.shadow.radius * scale;
      ctx.shadowOffsetX = (item.shadow.offset[0] + away) * scale;
      ctx.shadowOffsetY = (item.shadow.offset[1] ?? 0) * scale;
      ctx.translate(-away, 0);
      ctx.fillStyle = 'black';
      ctx.fill(path, rule);
    } else {
      ctx.fillStyle = paint(item);
      ctx.fill(path, rule);
    }
  } else if (item.kind === 'text') {
    ctx.textBaseline = 'alphabetic';
    for (const run of item.glyphs ?? []) {
      ctx.font = `${run.italic ? 'italic ' : ''}${cssWeight(run.weight)} ${run.pointSize}px ${FONT}, sans-serif`;
      ctx.fillStyle = css(run.color ?? item.color);
      ctx.fillText(run.text, x + run.x, y + run.baseline);
    }
  } else if (item.kind === 'image') {
    // The image's file is the app's, on the module's file system: a placeholder of its frame.
    ctx.fillStyle = item.color ? css(item.color, 0.35) : 'rgba(128, 128, 128, 0.25)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(128, 128, 128, 0.6)';
    ctx.lineWidth = 1 / scale;
    ctx.strokeRect(x, y, w, h);
  }
  ctx.restore();
}

function draw(list) {
  const width = Math.round(list.width * list.scale), height = Math.round(list.height * list.scale);
  if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(list.scale, 0, 0, list.scale, 0, 0);
  for (const item of list.items) drawItem(item, list.scale);
  if (focus) {
    const [fx, fy, fw, fh] = focus;
    ctx.strokeStyle = 'rgba(0, 122, 255, 0.9)';
    ctx.lineWidth = 3 / list.scale * 2;
    ctx.strokeRect(fx - 2, fy - 2, fw + 4, fh + 4);
  }
}

async function loop() {
  for (;;) {
    const { seq, bytes } = await frames.read(drawnSeq);
    try {
      last = decodeDisplayList(bytes);
      draw(last);
      drawnSeq = seq;
      postMessage({
        type: 'drawn', seq, items: last.items.length, width: last.width, height: last.height, scale: last.scale,
        texts: last.items.filter((i) => i.kind === 'text').map((i) => i.text),
      });
      for (let i = waiting.length - 1; i >= 0; i--) {
        if (waiting[i].seq <= drawnSeq) { waiting[i].resolve(); waiting.splice(i, 1); }
      }
    } catch (error) {
      postMessage({ type: 'failed', message: `frame ${seq}: ${error && error.stack || error}` });
      drawnSeq = seq;
    }
  }
}

onmessage = async (e) => {
  const m = e.data;
  if (m.type === 'start') {
    canvas = m.canvas;
    ctx = canvas.getContext('2d');
    frames = new FrameBuffer(m.sab);
    if (m.fontUrl) {
      const face = new FontFace(FONT, `url(${m.fontUrl})`);
      self.fonts.add(await face.load());
    }
    postMessage({ type: 'started' });
    loop();
  } else if (m.type === 'focus') {
    focus = m.frame;
    if (last) draw(last);
  } else if (m.type === 'bitmap') {
    // The picture of frame `seq` (or a later one), as a bitmap the page can send on.
    if (drawnSeq < m.seq) await new Promise((resolve) => waiting.push({ seq: m.seq, resolve }));
    const bitmap = canvas.transferToImageBitmap ? await createImageBitmap(canvas) : null;
    postMessage({ type: 'bitmap', id: m.id, seq: drawnSeq, bitmap, width: canvas.width, height: canvas.height }, bitmap ? [bitmap] : []);
  }
};
