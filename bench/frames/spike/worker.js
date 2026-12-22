// The drawing spike's render worker: plays a scenario's recorded frames (binary display lists) on an
// OffscreenCanvas at 30 FPS, drawn one of three ways, and reports what each frame cost.
//
//   webgl     CanvasKit (Skia) on WebGL: the interactive path the plan expects
//   sw        CanvasKit's CPU raster (Skia in WebAssembly), shown through a 2D context
//   canvas2d  the browser's own Canvas 2D, no Skia
//
// Per frame: `cpu`, the worker's time to decode and draw it (flushed); `interval`, the time since the
// frame before started: over 1.5 frames, the display dropped one (a GPU that cannot keep up shows here).
importScripts('dl.js', 'node_modules/canvaskit-wasm/bin/canvaskit.js');

const FRAME = 1000 / 30;

self.onmessage = async ({ data }) => {
  const { canvas, mode, scenario, dpr, passes = 2, textCache, cull } = data;
  try {
    const [framesBuf, fontBuf] = await Promise.all([
      fetch(`frames/${encodeURIComponent(scenario)}`).then((r) => { if (!r.ok) throw new Error(`frames ${r.status}`); return r.arrayBuffer(); }),
      fetch('font/Inter.ttf').then((r) => r.arrayBuffer()),
    ]);
    const index = OSDL.frames(framesBuf);
    const first = OSDL.decode(framesBuf, ...index[0]);
    canvas.width = Math.round(first.width * dpr);
    canvas.height = Math.round(first.height * dpr);
    const painter = mode === 'canvas2d' ? await canvas2d(canvas, fontBuf) : await canvaskit(canvas, mode, fontBuf, textCache !== false, !!cull);
    const lines = [];
    let frame = 0, pass = 0, last = 0, lastDraw = 0;
    const tick = (now) => {
      if (now - lastDraw >= FRAME - 4) {
        const t0 = performance.now();
        const dl = OSDL.decode(framesBuf, ...index[frame]);
        const t1 = performance.now();
        painter.draw(dl, dpr);
        const t2 = performance.now();
        lines.push({ pass, frame, decode: t1 - t0, draw: t2 - t1, cpu: t2 - t0, interval: last ? t0 - last : 0, items: dl.items.length });
        last = t0;
        lastDraw = now;
        if (++frame === index.length) { frame = 0; pass++; }
        if (pass === passes) {
          painter.dispose?.();
          self.postMessage({ done: true, lines, width: canvas.width, height: canvas.height, renderer: painter.renderer ?? null });
          return;
        }
      }
      self.requestAnimationFrame(tick);
    };
    self.requestAnimationFrame(tick);
  } catch (e) {
    self.postMessage({ error: String(e && e.stack || e) });
  }
};

// MARK: CanvasKit

async function canvaskit(canvas, mode, fontBuf, textCache, cull) {
  const CK = await CanvasKitInit({ locateFile: (f) => `node_modules/canvaskit-wasm/bin/${f}` });
  const surface = mode === 'webgl' ? CK.MakeWebGLCanvasSurface(canvas) : CK.MakeSWCanvasSurface(canvas);
  if (!surface) throw new Error(`CanvasKit: no ${mode} surface`);
  let renderer = mode;
  if (mode === 'webgl') {
    try {
      const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
      const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
      renderer = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'webgl';
    } catch { /* the renderer's name is a courtesy */ }
  }
  const sk = surface.getCanvas();
  const typeface = CK.Typeface.MakeTypefaceFromData(fontBuf) ?? CK.Typeface.MakeFreeTypeFaceFromData?.(fontBuf);
  const fonts = new Map();
  const font = (size) => { let f = fonts.get(size); if (!f) { f = new CK.Font(typeface, size); fonts.set(size, f); } return f; };
  const paths = new Map(); // SVG path data → CanvasKit path, kept across frames (the render worker's path cache)
  const path = (svg, evenOdd) => {
    const key = (evenOdd ? 'E' : 'N') + svg;
    let p = paths.get(key);
    if (!p) { p = CK.Path.MakeFromSVGString(svg) ?? new CK.Path(); p.setFillType(evenOdd ? CK.FillType.EvenOdd : CK.FillType.Winding); paths.set(key, p); }
    return p;
  };
  const blobs = new Map(); // size|text → shaped text blob, kept across frames
  const blurs = new Map(); // blur sigma → mask filter, kept across frames
  const paint = new CK.Paint();
  paint.setAntiAlias(true);
  const white = CK.Color4f(1, 1, 1, 1);

  const shader = (g, opacity) => {
    const colors = g.stops.map((s) => CK.Color4f(s.color[0], s.color[1], s.color[2], s.color[3] * opacity));
    const pos = g.stops.map((s) => s.location);
    if (g.kind === 0) return CK.Shader.MakeLinearGradient(g.start, g.end, colors, pos, CK.TileMode.Clamp);
    if (g.kind === 1) {
      const m = g.aspect !== 1 ? CK.Matrix.scaled(1, g.aspect, g.center[0], g.center[1]) : undefined;
      return CK.Shader.MakeTwoPointConicalGradient(g.center, g.startRadius, g.center, g.endRadius, colors, pos, CK.TileMode.Clamp, m);
    }
    const deg = (r) => (r * 180) / Math.PI;
    return CK.Shader.MakeSweepGradient(g.center[0], g.center[1], colors, pos, CK.TileMode.Clamp, undefined, 0, deg(g.startAngle), deg(g.endAngle));
  };

  const shape = (it) => {
    const [x, y, w, h] = it.frame;
    if (it.path) return sk.drawPath(path(it.path, it.evenOdd), paint);
    if (it.outline === 1) return sk.drawRRect(CK.RRectXY(CK.XYWHRect(x, y, w, h), it.cornerRadius, it.cornerRadius), paint);
    if (it.outline === 2) return sk.drawOval(CK.XYWHRect(x, y, w, h), paint);
    sk.drawRect(CK.XYWHRect(x, y, w, h), paint);
  };

  const item = (it) => {
    const [x, y, w, h] = it.frame;
    const op = it.opacity;
    paint.setShader(null);
    paint.setMaskFilter(null);
    if (it.shadow) {
      const c = it.shadow.color;
      paint.setColor(CK.Color4f(c[0], c[1], c[2], c[3] * op));
      const sigma = Math.max(0.01, it.shadow.radius / 2);
      let blur = blurs.get(sigma);
      if (!blur) { blur = CK.MaskFilter.MakeBlur(CK.BlurStyle.Normal, sigma, false); blurs.set(sigma, blur); }
      paint.setMaskFilter(blur);
      sk.save();
      sk.translate(it.shadow.offset[0] ?? 0, it.shadow.offset[1] ?? 0);
      if (it.kind === 1) sk.drawRect(CK.XYWHRect(x, y, w, h), paint); else shape(it);
      sk.restore();
      return;
    }
    switch (it.kind) {
      case 0: {
        let made = null;
        if (it.gradient) { paint.setColor(white); made = shader(it.gradient, op); paint.setShader(made); }
        else if (it.color) paint.setColor(CK.Color4f(it.color[0], it.color[1], it.color[2], it.color[3] * op));
        else return;
        shape(it);
        if (made) { paint.setShader(null); made.delete(); }
        break;
      }
      case 1: {
        for (const r of it.runs ?? []) {
          const c = r.color ?? it.color ?? [0, 0, 0, 1];
          paint.setColor(CK.Color4f(c[0], c[1], c[2], c[3] * op));
          // Shaped once, kept across frames (the render worker's text cache); ?textcache=0 turns it off.
          if (textCache) {
            const key = r.size + '|' + r.text;
            let blob = blobs.get(key);
            if (!blob) { blob = CK.TextBlob.MakeFromText(r.text, font(r.size)); blobs.set(key, blob); }
            sk.drawTextBlob(blob, x + r.x, y + r.baseline, paint);
          } else sk.drawText(r.text, x + r.x, y + r.baseline, paint, font(r.size));
        }
        break;
      }
      case 2: // images are not in the recordings' bytes: a placeholder of the same size
        paint.setColor(CK.Color4f(0.85, 0.85, 0.85, op));
        sk.drawRect(CK.XYWHRect(x, y, w, h), paint);
        break;
    }
  };

  return {
    renderer,
    draw(dl, dpr) {
      sk.clear(white);
      sk.save();
      sk.scale(dpr, dpr);
      for (const it of dl.items) {
        // ?cull=1: what lies wholly outside the screen is not drawn (a shadow's blur may reach 3 radii out).
        if (cull) {
          const [x, y, w, h] = it.frame, pad = it.shadow ? 3 * it.shadow.radius + Math.abs(it.shadow.offset[1] ?? 0) : 0;
          if (y + h + pad < 0 || y - pad > dl.height || x + w + pad < 0 || x - pad > dl.width) continue;
        }
        if (it.clips && it.clips.length) {
          sk.save();
          for (const c of it.clips) sk.clipPath(path(c.path, c.evenOdd), CK.ClipOp.Intersect, true);
          item(it);
          sk.restore();
        } else item(it);
      }
      sk.restore();
      surface.flush();
    },
    dispose() { surface.delete(); },
  };
}

// MARK: Canvas 2D

async function canvas2d(canvas, fontBuf) {
  const face = new FontFace('BenchInter', fontBuf);
  await face.load();
  self.fonts.add(face);
  const ctx = canvas.getContext('2d', { alpha: false });
  const paths = new Map();
  const path = (svg) => { let p = paths.get(svg); if (!p) { p = new Path2D(svg); paths.set(svg, p); } return p; };
  const css = (c, op) => `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${c[3] * op})`;
  const shape = (it) => {
    const [x, y, w, h] = it.frame;
    if (it.path) return ctx.fill(path(it.path), it.evenOdd ? 'evenodd' : 'nonzero');
    ctx.beginPath();
    if (it.outline === 1) ctx.roundRect(x, y, w, h, it.cornerRadius);
    else if (it.outline === 2) ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    else ctx.rect(x, y, w, h);
    ctx.fill();
  };
  const gradient = (g, op) => {
    let out;
    if (g.kind === 0) out = ctx.createLinearGradient(g.start[0], g.start[1], g.end[0], g.end[1]);
    else if (g.kind === 1) out = ctx.createRadialGradient(g.center[0], g.center[1], g.startRadius, g.center[0], g.center[1], g.endRadius);
    else out = ctx.createConicGradient(g.startAngle, g.center[0], g.center[1]);
    for (const s of g.stops) out.addColorStop(Math.min(1, Math.max(0, s.location)), css(s.color, op));
    return out;
  };
  const item = (it) => {
    const [x, y, w, h] = it.frame;
    const op = it.opacity;
    if (it.shadow) {
      ctx.save();
      ctx.filter = `blur(${it.shadow.radius / 2}px)`;
      ctx.fillStyle = css(it.shadow.color, op);
      ctx.translate(it.shadow.offset[0] ?? 0, it.shadow.offset[1] ?? 0);
      if (it.kind === 1) ctx.fillRect(x, y, w, h); else shape(it);
      ctx.restore();
      return;
    }
    if (it.kind === 0) {
      if (it.gradient) ctx.fillStyle = gradient(it.gradient, op);
      else if (it.color) ctx.fillStyle = css(it.color, op);
      else return;
      shape(it);
    } else if (it.kind === 1) {
      for (const r of it.runs ?? []) {
        ctx.fillStyle = css(r.color ?? it.color ?? [0, 0, 0, 1], op);
        ctx.font = `${r.italic ? 'italic ' : ''}${r.weight >= 0.3 ? 600 : 400} ${r.size}px BenchInter`;
        ctx.fillText(r.text, x + r.x, y + r.baseline);
      }
    } else if (it.kind === 2) {
      ctx.fillStyle = css([0.85, 0.85, 0.85, 1], op);
      ctx.fillRect(x, y, w, h);
    }
  };
  return {
    renderer: 'canvas2d',
    draw(dl, dpr) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      for (const it of dl.items) {
        if (it.clips && it.clips.length) {
          ctx.save();
          for (const c of it.clips) ctx.clip(path(c.path), c.evenOdd ? 'evenodd' : 'nonzero');
          item(it);
          ctx.restore();
        } else item(it);
      }
    },
  };
}
