// SURVEY of the people screen (PeopleActivity, examples/android-hello/app/src/main/kotlin/dev/example/hello/PeopleActivity.kt):
//
//   region     the whole screen: PeopleActivity's content — PeopleScreen, two places.              stated (the app)
//   people     PeopleList — SHOWS the members and ACTS (this is me): an island.                    stated
//   add        AddPerson — ACTS (type a name, Add): an island. The name being typed is the field's  stated
//              own state, not the region's; a name already taken is refused there.
//   host       PeopleScreen — theme, bar — only ARRANGES: the region's ROOT.                       stated
//   members    HOST-FED: `add` is an output; PeopleActivity stores the member and reads the group   stated
//              again, so `members` moves — the host's doing.
//   me         OWNED by people: PeopleActivity's `onMe` is the only writer (and stores it).         stated
import { archipelago } from '@motujs/core';
import { nativeRoot } from '@motujs/native-islands';
import type { ElementTypes } from '../../islands/registry';
import type { PeopleRegion, ProducedPeopleKeys } from './people.region';

export const peopleArchipelago = archipelago<PeopleRegion, ElementTypes, ProducedPeopleKeys>()(
  {
    id: 'people',
    // PeopleScreen(people, add: @Composable () -> Unit), in .../PeopleScreen.kt.
    root: nativeRoot({ platform: 'android', target: 'dev.example.hello.PeopleScreenKt.PeopleScreen' }),
    slots: { people: 'people', add: 'add' },
    islands: [
      { slot: 'people', element: 'x-people-list', bind: ['members', 'me'], writes: { me: 'me' } },
      { slot: 'add', element: 'x-add-person', bind: ['members'] },
    ],
  } as const,
  { ownership: true, wiring: true, produced: true },
);
