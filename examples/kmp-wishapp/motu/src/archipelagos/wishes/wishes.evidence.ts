// The new look's list, its FLOWS. Everything is host-fed (WishListViewModel answers every tap with the next
// state), so a flow provides what the host would then hold and asserts what each island makes of it.
import type { RegionScenario } from '@motujs/runtime/mock';
import { coffeeMachineCard, coffeeMachineInHome, smartSpeakerCard } from '../../shared/new-look';

export const scenarios: RegionScenario[] = [
  {
    name: 'each slot renders its own island',
    steps: [{ expectRender: { card: 'Wireless headphones, label Electronics, 2 links', row: 'Wireless headphones, label Electronics, 2 links', dock: 'Labels' } }],
  },
  {
    name: 'another wish is shown both ways',
    steps: [
      { provide: { wish: coffeeMachineCard }, expectRender: { card: 'Coffee machine', row: 'Coffee machine' } },
      // In the list of one label that label is the screen's title: the card says the others only.
      { provide: { wish: coffeeMachineInHome }, expectRender: { card: { text: 'Coffee machine', notText: 'label Home' } } },
      { provide: { wish: smartSpeakerCard }, expectRender: { card: 'Smart speaker', row: 'Smart speaker' } },
    ],
  },
  {
    name: 'the dock follows the place the list is at',
    steps: [
      { provide: { tab: 'Done', wish: smartSpeakerCard }, expectRender: { dock: 'Came true selected', card: 'Smart speaker' } },
      { provide: { tab: { $type: 'Tag', title: 'Home', tone: 'SKY' }, wish: coffeeMachineInHome }, expectRender: { dock: 'Home', card: { text: 'Coffee machine', notText: 'label Home' } } },
    ],
  },
  {
    name: 'the dock counts what came true',
    steps: [{ provide: { doneCount: 5 }, expectRender: { dock: '5' } }],
  },
];
