// [CLAUDE] Level definitions. Add a level by adding an object here; nothing else needs to change.
// [CLAUDE] time: seconds allowed (0 = no limit). parTime / parBarks: thresholds for the time and quiet stars.
// [CLAUDE] sheep: how many of each personality. minPenned: fewer than this left alive = fail.
// [CLAUDE] wolves: how many wolves hunt this level. wolfDelay: seconds before the first one shows up.
// [CLAUDE] obstacles: bushes and rocks scattered with a fixed seed so each level is the same every time.

export const LEVELS = [
  {
    id: 'sandbox',
    name: 'test field',
    blurb: 'no timer. press [t] for tuning sliders, [w] for a wolf, [r] to reset.',
    sandbox: true,
    time: 0,
    night: false,
    sheep: { normal: 7, flighty: 1, stubborn: 1, lead: 1 },
    wolves: 0,
    obstacles: { bushes: 3, rocks: 2 },
    seed: 7,
  },
  {
    id: 'meadow',
    name: 'morning meadow',
    blurb: 'six calm sheep. get them in the pen.',
    time: 120,
    parTime: 60,
    parBarks: 4,
    night: false,
    sheep: { normal: 6 },
    wolves: 0,
    obstacles: { bushes: 2, rocks: 2 },
    seed: 11,
  },
  {
    id: 'brambles',
    name: 'bramble field',
    blurb: 'mixed flock. flighty ones bolt, stubborn ones need a bark. follow the bell.',
    time: 150,
    parTime: 85,
    parBarks: 6,
    night: false,
    sheep: { normal: 5, flighty: 2, stubborn: 2, lead: 1 },
    wolves: 0,
    obstacles: { bushes: 8, rocks: 4 },
    seed: 23,
  },
  {
    id: 'nightfall',
    name: 'nightfall',
    blurb: 'a wolf is out there. bark to drive it off, but keep the flock calm.',
    time: 180,
    parTime: 110,
    parBarks: 9,
    night: true,
    sheep: { normal: 6, flighty: 1, lead: 1 },
    wolves: 1,
    wolfDelay: 12,
    obstacles: { bushes: 5, rocks: 3 },
    seed: 41,
  },
];
