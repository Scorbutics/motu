// The app's screen, driven as a person drives it, in each state it opens in. What is expected with wishes is the
// author's screenshots' (upstream/README.md, "iOS app").
export const scenarios = [
  {
    name: 'the wishes are listed with their labels',
    screen: 'app',
    steps: [
      { expectLayout: ['Birthday', 'Technics'], within: 40 },
      { click: 'All', expectLayout: ['Macbook Pro 14″', 'Space Gray with 32 Gb of RAM', 'LEATHERMAN Multitool'], within: 10 },
      { click: 'Scarf', expectLayout: ['TITLE', 'Warm, neutral shades', 'Birthday'], within: 10 },
    ],
  },
  {
    name: 'a label lists its wishes',
    screen: 'app',
    steps: [
      { expectLayout: 'Technics', within: 40 },
      { click: 'Technics', expectLayout: ['Macbook Pro 14″', 'Robotic Vacuum'], within: 10 },
    ],
  },
  {
    name: 'nothing wished yet: the first wish',
    screen: 'fresh-install',
    steps: [
      { expectLayout: ['Completed', 'Tags'], within: 40 },
      { click: 'Compose', expectLayout: ['TITLE', 'COMMENT', 'Add tags'], within: 10 },
    ],
  },
];
