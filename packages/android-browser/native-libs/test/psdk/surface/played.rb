# What drawing.rb draws, with sound and touch: a 440 Hz tone made here (a WAV in memory) plays in a loop through the engine's
# SFMLAudio (OpenAL Soft, on OpenSL ES), and each touch the window is given is logged as "touch <kind> <arguments>".
require 'LiteRGSS'
window = LiteRGSS::DisplayWindow.new('probe', 720, 400, 1, 32, 60, false, false, true)
%i[began moved ended].each { |kind| window.send(:"on_touch_#{kind}=", proc { |*a| puts "touch #{kind} #{a.inspect}" }) }
rate = 44_100
samples = (0...rate).map { |i| (Math.sin(2 * Math::PI * 440 * i / rate) * 12_000).round }
pcm = samples.pack('s<*')
wav = ['RIFF', 36 + pcm.bytesize, 'WAVE', 'fmt ', 16, 1, 1, rate, rate * 2, 2, 16, 'data', pcm.bytesize].pack('a4Va4a4VvvVVvva4V') + pcm
buffer = SFMLAudio::SoundBuffer.new
puts "sound loaded: #{buffer.load_from_memory(wav).inspect}, #{buffer.get_sample_rate} Hz, #{buffer.get_sample_count} samples"
sound = SFMLAudio::Sound.new
sound.set_buffer(buffer)
sound.set_loop(true)
sound.play
box = LiteRGSS::Image.new(720, 400)
box.fill_rect(0, 0, 720, 400, LiteRGSS::Color.new(0, 128, 255, 255))
bitmap = LiteRGSS::Bitmap.new(720, 400)
box.copy_to_bitmap(bitmap)
LiteRGSS::Sprite.new(window).bitmap = bitmap
n = 0
loop do
  window.update
  n += 1
  puts "drawn #{n}, sound playing: #{sound.playing?}" if n % 120 == 0
end
