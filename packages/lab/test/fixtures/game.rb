# A product answering the lab protocol from Ruby, over TCP — the shape `motu lab --spawn … --tcp`
# starts. Frame-driven like PSDK: a warp is a REQUEST the loop applies two frames later. It prints to
# stdout and reads stdin like PSDK's own terminal, which is why the protocol never uses either.
#   --ignore-y   `warp` ignores its declared `y` (a manifest that over-promises)
#   --no-reset   drops the capability
require File.join(ENV.fetch('MOTU_LAB_ADAPTERS', File.expand_path('../../adapters', __dir__)), 'ruby', 'motu_lab')

flags = ARGV
$stdout.sync = true
g = { map: 1, x: 0, y: 0, transfer: nil, frame: 0 }
lab = MotuLab::Lab.new(product: 'ruby-game', frame: -> { g[:frame] }, settle_deadline: 1.0)
lab.state('warp', { 'map' => 'int', 'x' => 'int', 'y' => 'int?' }) do |p, ctx|
  raise MotuLab::Refuse.new("no map #{p['map']}", 'map') unless [1, 2, 5, 6].include?(p['map'])

  g[:transfer] = { map: p['map'], x: p['x'], y: flags.include?('--ignore-y') ? 0 : (p['y'] || 0), due: g[:frame] + 2 }
  ctx.settled { g[:transfer].nil? }
end
lab.state('party', { 'members' => { 'list' => { 'species' => 'string', 'level' => 'int' } } }) { |p, _| g[:party] = p['members'] }
lab.action('press', { 'button' => %w[UP DOWN] }, 'one step', calls: ['GET a.test/b'], setting: 'map.id') { |p| g[:y] += p['button'] == 'DOWN' ? 1 : -1 }
lab.action('crash', {}) { raise 'boom' }
# Saves where the test says (a witness for `motu lab probe`): written aside, then renamed, as games do.
lab.action('save', {}) do
  path = ENV.fetch('RUBY_GAME_SAVE')
  File.write("#{path}.tmp", JSON.generate(g.slice(:map, :x, :y)))
  File.rename("#{path}.tmp", path)
end
lab.fact('map.id', 'int') { g[:map] }
lab.fact('player.position', { 'x' => 'int', 'y' => 'int' }) { { 'x' => g[:x], 'y' => g[:y] } }
lab.fact('party.size', 'int') { (g[:party] || []).size }
lab.reset { g.merge!(map: 1, x: 0, y: 0, transfer: nil, party: nil) } unless flags.include?('--no-reset')
lab.listen

puts 'Command: ' # PSDK's terminal prompt — on stdout, where the protocol is not
loop do
  g[:frame] += 1
  if g[:transfer] && g[:frame] >= g[:transfer][:due]
    g.merge!(map: g[:transfer][:map], x: g[:transfer][:x], y: g[:transfer][:y])
    g[:transfer] = nil
  end
  lab.frame
  sleep 0.005
end
