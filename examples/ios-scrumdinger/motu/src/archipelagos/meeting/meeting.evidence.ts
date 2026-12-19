// The meeting region's FLOWS. The coupling is `activeSpeaker`: the footer's skip moves it, the timer shows who
// speaks. The meetings are the app's own (../../shared/scrums.ts): its previews' three speakers, the UI tests'
// "Design Meeting", and the two who met in History.mock().
import type { RegionScenario } from '@motujs/runtime/mock';
import { bob, designMeeting, jane, john, mockHistory } from '../../shared/scrums';

const starting = (speakers: typeof designMeeting.attendees, scrumTheme: string, length: number) => ({
  speakers, scrumTheme, secondsElapsed: 0, secondsRemaining: length, activeSpeaker: speakers[0],
});

export const scenarios: RegionScenario[] = [
  {
    name: 'each slot renders its own island',
    seed: starting([john, jane, bob], 'yellow', 180),
    steps: [{ expectRender: { header: 'Time remaining, 3 minutes', timer: 'John', footer: 'Speaker 1 of 3' } }],
  },
  {
    name: 'skipping moves the timer to the next speaker',
    seed: starting([john, jane, bob], 'yellow', 180),
    steps: [
      { click: 'Next speaker', expectRender: { timer: 'Jane', footer: 'Speaker 2 of 3' } },
      { click: 'Next speaker', expectRender: { timer: 'Bob', footer: 'Last Speaker' } },
    ],
  },
  {
    name: 'the design meeting runs through its attendees',
    seed: starting(designMeeting.attendees, designMeeting.theme, designMeeting.length),
    steps: [
      { click: 'Next speaker', expectRender: { timer: 'Alice' } },
      { click: 'Next speaker', expectRender: { timer: 'Bob', footer: 'Last Speaker' } },
    ],
  },
  {
    name: 'a meeting of two hands over once',
    seed: starting(mockHistory.attendees, 'bubblegum', 300),
    steps: [{ click: 'Next speaker', expectRender: { timer: 'Darla', footer: 'Last Speaker' } }],
  },
];
