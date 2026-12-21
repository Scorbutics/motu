export const flows = {
  'warp lands on the requested tile': {
    enter: { state: 'warp', params: { map: 5, x: 10, y: 12 } },
    steps: [{ expect: { 'map.id': 5, 'player.position': { x: 10, y: 12 } } }],
  },
  'down moves the player one tile': {
    enter: { state: 'warp', params: { map: 2, x: 3, y: 3 } },
    steps: [{ fire: { action: 'press', params: { button: 'DOWN' } }, expect: { 'player.position': { x: 3, y: 4 } } }],
  },
  'a party of two': {
    enter: { state: 'party', params: { members: [{ species: 'a', level: 1 }, { species: 'b', level: 2 }] } },
    steps: [{ expect: { 'party.size': 2 } }],
  },
};
