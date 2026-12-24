// [CLAUDE] Level list, in play order. Finishing one unlocks the next (saved in localStorage).
// [CLAUDE] kind: which rules run the level (see modes.js). map: 'farm' (field + pen) or 'trail' (long walk).
// [CLAUDE] daylight: 0 day, 0.5 dusk, 1 night (the follow level animates it).
// [CLAUDE] sheep: how many of each personality. obstacles: bushes/rocks scattered with a fixed seed.
// [CLAUDE] time: seconds allowed (0 = none). par*: thresholds for the stars.

export const LEVELS = [
  {
    id: 'tutorial',
    name: 'tutorial',
    blurb: 'learn the ropes.',
    kind: 'tutorial',
    map: 'farm',
    daylight: 0,
    sheep: { normal: 3 },
    obstacles: { bushes: 0, rocks: 0 },
    seed: 3,
  },
  {
    id: 'out',
    name: '1 · morning: out to pasture',
    blurb: 'get the flock out of the pen and into the meadow.',
    kind: 'unpen',
    map: 'farm',
    daylight: 0,
    penAttract: false,
    sheep: { normal: 7, stubborn: 1 },
    obstacles: { bushes: 3, rocks: 2 },
    time: 120,
    parTime: 50,
    parBarks: 4,
    seed: 11,
  },
  {
    id: 'walk',
    name: '2 · the long walk',
    blurb: 'keep the flock with the shepherd. he won\'t wait.',
    kind: 'follow',
    map: 'trail',
    daylight: 0,
    sheep: { normal: 7, flighty: 1 },
    obstacles: { bushes: 10, rocks: 6 },
    walkTime: 90,        // [CLAUDE] seconds for the shepherd to walk the whole trail
    nightAt: 0.8,        // [CLAUDE] fraction of the walk by which it's fully night
    wolvesAt: [56, 68],  // [CLAUDE] when each wolf arrives
    groupRadius: 13,     // [CLAUDE] sheep within this of the shepherd count as "with him"
    strayRadius: 26,     // [CLAUDE] farther than this...
    strayTime: 6,        // [CLAUDE] ...for this long, and the sheep is left behind (lost)
    follow: 1.1,         // [CLAUDE] how strongly sheep trail the shepherd on their own
    minSafe: 5,
    parBarks: 6,
    seed: 23,
  },
  {
    id: 'home',
    name: '3 · nightfall: bring them home',
    blurb: 'night is here. get every sheep back into the pen before the wolf does.',
    kind: 'pen',
    map: 'farm',
    daylight: 1,
    sheep: { normal: 6, flighty: 2, stubborn: 2 },
    // [CLAUDE] One wolf arrives (with a howl) this many seconds in and comes back if driven off.
    wolvesAt: [25],
    obstacles: { bushes: 6, rocks: 4 },
    time: 150,
    parTime: 85,
    parBarks: 6,
    seed: 31,
  },
  {
    id: 'night',
    name: '4 · night watch',
    blurb: 'guard the pen until dawn. the wolves come quietly.',
    kind: 'watch',
    map: 'farm',
    daylight: 1,
    wolvesJumpPen: true,
    sheep: { normal: 7, flighty: 1 },
    obstacles: { bushes: 5, rocks: 3 },
    time: 45,            // [CLAUDE] seconds until dawn
    // [CLAUDE] Wolf arrival times, each announced by a howl. Each wolf comes once; driven off, it stays gone.
    // [CLAUDE] The last one arrives with ~12 s left, enough to reach the pen and grab a sheep.
    wolvesAt: [10, 14, 17, 21, 24, 27, 30, 33],
    maxLost: 3,          // [CLAUDE] losing more than this many fails the night
    parBarks: 12,
    seed: 41,
  },
];

// [CLAUDE] Developer sandbox, listed only with ?dev in the URL.
export const SANDBOX = {
  id: 'sandbox',
  name: 'test field',
  blurb: 'no timer. press [t] for tuning sliders, [w] for a wolf, [r] to reset.',
  kind: 'sandbox',
  map: 'farm',
  daylight: 0,
  sheep: { normal: 8, flighty: 1, stubborn: 1 },
  obstacles: { bushes: 3, rocks: 2 },
  seed: 7,
};
