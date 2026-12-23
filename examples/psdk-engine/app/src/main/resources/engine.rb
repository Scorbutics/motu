# What the engine draws: "quadrants", four coloured quadrants and a black bar going down, or "bounce", squares bouncing off
# the edges. SCENE_FILE (set before this file) names the scene; it is read again every half second, so the app changes it
# without a second interpreter (one Ruby VM, one window a process). RATE: frames a second (0: no limit). Every 60 frames it
# says how long they took.
require 'LiteRGSS'
W, H = 720, 400
window = LiteRGSS::DisplayWindow.new('psdk-engine', W, H, 1, 32, RATE, false, false, true)
box = lambda do |x, y, w, h, *color|
  image = LiteRGSS::Image.new(w, h)
  image.fill_rect(0, 0, w, h, LiteRGSS::Color.new(*color, 255))
  bitmap = LiteRGSS::Bitmap.new(w, h)  # (a sprite given an Image shows nothing)
  image.copy_to_bitmap(bitmap)
  LiteRGSS::Sprite.new(window).tap { |s| s.bitmap = bitmap; s.x = x; s.y = y }
end
scene_named = lambda do |name|  # [sprites, step]
  if name == 'bounce'
    back = box[0, 0, W, H, 24, 28, 48]
    squares = [[40, 255, 196, 0], [56, 0, 200, 255], [32, 255, 64, 128], [48, 120, 255, 80], [24, 255, 255, 255]]
      .each_with_index.map do |(size, *color), i|
        { sprite: box[0, 0, size, size, *color], x: 60.0 + 110 * i, y: 40.0 + 50 * i, dx: 3.0 + i, dy: 2.0 + i * 0.7, size: size }
      end
    step = lambda do |_n|
      squares.each do |q|
        q[:x] += q[:dx]; q[:y] += q[:dy]
        q[:dx] = -q[:dx] if q[:x] < 0 || q[:x] > W - q[:size]
        q[:dy] = -q[:dy] if q[:y] < 0 || q[:y] > H - q[:size]
        q[:sprite].x = q[:x].round; q[:sprite].y = q[:y].round
      end
    end
    [[back] + squares.map { |q| q[:sprite] }, step]
  else
    quads = [box[0, 0, 360, 200, 255, 0, 0], box[360, 0, 360, 200, 0, 255, 0], box[0, 200, 360, 200, 0, 0, 255], box[360, 200, 360, 200, 255, 255, 255]]
    bar = box[0, 0, W, 8, 0, 0, 0]
    [quads + [bar], ->(n) { bar.y = n * 8 % 192 }]
  end
end
wanted = -> { File.exist?(SCENE_FILE) ? File.read(SCENE_FILE).strip : 'quadrants' }
name = wanted.call
sprites, step = scene_named[name]
n = 0
clock = -> { Process.clock_gettime(Process::CLOCK_MONOTONIC) }
t = clock.call
loop do
  if n % 30 == 0 && (now_wanted = wanted.call) != name
    sprites.each(&:dispose)
    name = now_wanted
    sprites, step = scene_named[name]
  end
  step.call(n)
  window.update
  n += 1
  next unless n % 60 == 0
  now = clock.call
  puts "#{name}: drawn #{n}, #{((now - t) * 1000 / 60).round(1)} ms a frame"
  t = now
end
