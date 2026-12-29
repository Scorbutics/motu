// A product that answers the lab protocol on stdio — the shape `motu lab --spawn` starts. Frame-driven
// like a game: a warp is a REQUEST the loop applies two frames later. `--no-reset` drops the
// capability; `--ignore-y` makes `warp` ignore its declared `y` (a manifest that over-promises).
import { createLab, Refuse } from '../../src/index.mjs';
import { stdioChannel } from '../../src/node.mjs';

const flags = new Set(process.argv.slice(2));
const g = { map: 1, x: 0, y: 0, transfer: null, frame: 0 };
const lab = createLab({ product: 'stdio-game', frameDriven: true, frame: () => g.frame, settleDeadlineMs: 1000 });
lab
  .state('warp', { map: 'int', x: 'int', y: 'int?' }, ({ map, x, y }, { settled }) => {
    if (![1, 2, 5, 6].includes(map)) throw new Refuse(`no map ${map}`, 'map');
    g.transfer = { map, x, y: flags.has('--ignore-y') ? 0 : (y ?? 0), due: g.frame + 2 };
    settled(() => !g.transfer);
  })
  .action('press', { button: ['UP', 'DOWN'] }, ({ button }) => { g.y += button === 'DOWN' ? 1 : -1; }, { note: 'one step', calls: ['GET a.test/b'], setting: 'map.id' })
  .fact('map.id', 'int', () => g.map)
  .fact('player.position', { x: 'int', y: 'int' }, () => ({ x: g.x, y: g.y }));
if (!flags.has('--no-reset')) lab.reset(() => Object.assign(g, { map: 1, x: 0, y: 0, transfer: null }));
lab.serve(stdioChannel());
setInterval(() => {
  g.frame++;
  if (g.transfer && g.frame >= g.transfer.due) { Object.assign(g, g.transfer); delete g.due; g.transfer = null; }
  lab.frame();
}, 5);
process.stdin.on('end', () => process.exit(0));
