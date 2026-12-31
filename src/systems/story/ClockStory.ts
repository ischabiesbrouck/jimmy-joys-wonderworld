import { PEOPLE } from './People';
import type { Pick, Script, Spot, Stage } from './StoryTypes';

/** In front of the mountain chapel, and where everybody stands there. */
const CHAPEL = {
  lucas: { x: -16, z: -2580, facing: 0.3 },
  bell: { x: -13, z: -2583.5 },
  sam: { x: -19.5, z: -2578.5, facing: 0.9 },
  bram: { x: -12, z: -2579, facing: -0.3 },
  party: { x: -14, z: -2574 },
} as const satisfies Record<string, Spot>;
const FIELD = { x: 505, z: 1022, facing: Math.PI };
const WORKSHOP = { x: 248, z: -287.5, facing: 0 };

/** Two ways to begin. */
const search: readonly Pick[] = [
  { label: 'cHill', to: 'traces' },
  { label: 'cTown', to: 'mayor' },
];

const gather = (s: Stage): void => {
  s.follow('sam', false);
  if (s.has('friend')) s.put('sam', CHAPEL.sam);
  else s.gone('sam');
  s.gone('noor');
  s.gone('els');
  s.put('lucas', CHAPEL.lucas);
  s.prop('bell', CHAPEL.bell);
  s.hour(18.4);
};

/** Bell in the tower, everyone round it. */
const feast = (s: Stage): void => {
  s.prop('bell', null);
  s.bell(true);
  s.ring(22);
  s.put('sam', CHAPEL.sam);
  s.put('bram', CHAPEL.bram);
  s.crowd(CHAPEL.party);
};

/**
 * The bell of the mountain chapel is gone, on the day of the mountain feast.
 * Sam took it: not to steal it, but to have a crack mended without telling
 * anyone. How you go about it decides how the evening ends.
 */
export const CLOCK: Script = {
  id: 'clock', emoji: '🔔', title: 'cTitle', about: 'cAbout', giver: 'lucas', at: { x: 8, z: 32.5, facing: 0 }, intro: 'cIntro',
  people: { lucas: PEOPLE.lucas!, greet: PEOPLE.greet!, mayor: PEOPLE.mayor!, mila: PEOPLE.mila!, tim: PEOPLE.tim!, noor: PEOPLE.noor!, sam: PEOPLE.sam!, bram: PEOPLE.bram!, els: PEOPLE.els! },
  first: 'start',
  nodes: {
    // ---- 1. An empty tower ----
    start: {
      kind: 'talk', who: 'lucas', now: true, chapter: 'cCh1', task: 'cStartTask', text: 'cStart', enter: (s) => s.bell(false),
      picks: [...search, { label: 'cWhy', to: 'why' }],
    },
    why: { kind: 'talk', who: 'lucas', now: true, task: 'cStartTask', text: 'cWhyText', picks: search },
    traces: {
      kind: 'find', what: 'trace', task: 'cTraces', enter: (s) => s.put('greet', { x: -22, z: -2578, facing: 0.6 }),
      spots: [{ x: -38, z: -2588 }, { x: -26, z: -2603 }, { x: -44, z: -2606 }, { x: -30, z: -2590 }], to: 'greet',
    },
    greet: { kind: 'talk', who: 'greet', task: 'cGreetTask', text: 'cGreet', picks: [{ label: 'cToTrack', to: 'noor' }] },
    mayor: { kind: 'talk', who: 'mayor', task: 'cMayorTask', text: 'cMayor', enter: (s) => s.put('mayor', { x: -152, z: 112.5, facing: 0 }), picks: [{ label: 'cToMila', to: 'mila' }] },
    mila: { kind: 'talk', who: 'mila', task: 'cMilaTask', text: 'cMila', enter: (s) => s.put('mila', { x: 88, z: 32.5, facing: 0 }), picks: [{ label: 'cToTim', to: 'tim' }] },
    tim: { kind: 'talk', who: 'tim', task: 'cTimTask', text: 'cTim', enter: (s) => s.put('tim', { x: -72, z: 32.5, facing: 0 }), picks: [{ label: 'cToTrack', to: 'noor', flag: 'knowsSam' }] },

    // ---- 2. The race track ----
    noor: {
      kind: 'talk', who: 'noor', chapter: 'cCh2', task: 'cNoorTask', text: 'cNoor', enter: (s) => s.put('noor', { x: 530, z: 934, facing: 0 }),
      picks: [{ label: 'cNoorRace', to: 'race' }, { label: 'cNoorHelp', to: 'parts' }, { label: 'cNoorSam', to: 'noorTells', when: (s) => s.has('knowsSam') }],
    },
    race: { kind: 'race', only: 'raceNoor', task: 'cRaceTask', to: (won) => (won ? 'won' : 'lost'), back: 'noor' },
    won: { kind: 'talk', who: 'noor', now: true, task: 'cNoorTask', text: 'cWon', picks: [{ label: 'cTell', to: 'noorTells' }] },
    lost: { kind: 'talk', who: 'noor', now: true, task: 'cNoorTask', text: 'cLost', picks: [{ label: 'cTell', to: 'noorTells' }] },
    parts: { kind: 'find', what: 'part', task: 'cParts', spots: [{ x: 500, z: 941 }, { x: 470, z: 931 }, { x: 590, z: 942 }, { x: 620, z: 933 }], to: 'thanks' },
    thanks: { kind: 'talk', who: 'noor', task: 'cBackNoor', text: 'cThanks', picks: [{ label: 'cTell', to: 'noorTells' }] },
    noorTells: { kind: 'talk', who: 'noor', now: true, task: 'cNoorTask', text: 'cNoorTells', picks: [{ label: 'cToSam', to: 'sam' }] },

    // ---- 3. Sam ----
    sam: {
      kind: 'talk', who: 'sam', chapter: 'cCh3', mark: true, task: 'cSamTask', text: 'cSam', enter: (s) => { s.put('sam', FIELD); s.prop('bell', { x: 507.6, z: 1023 }); },
      picks: [{ label: 'cSamFriend', to: 'samFriend', flag: 'friend' }, { label: 'cSamHonest', to: 'samHonest', flag: 'honest' }, { label: 'cSamBribe', to: 'samBribe', flag: 'bribe', coins: 30 }, { label: 'cSamPolice', to: 'police' }],
    },
    samFriend: { kind: 'talk', who: 'sam', now: true, task: 'cSamTask', text: 'cSamThanks', enter: (s) => s.flag('friend'), picks: [{ label: 'cToBram', to: 'bram' }] },
    samHonest: { kind: 'talk', who: 'lucas', now: true, task: 'cSamTask', text: 'cLucasPhone', enter: (s) => { s.flag('friend'); s.gone('lucas'); }, picks: [{ label: 'cToBram', to: 'bram' }] },
    samBribe: { kind: 'talk', who: 'sam', now: true, task: 'cSamTask', text: 'cSamPays', picks: [{ label: 'cTakeBell', to: 'bram' }] },
    police: { kind: 'talk', who: 'els', now: true, task: 'cSamTask', text: 'cEls', enter: (s) => s.put('els', { x: 509, z: 1019, facing: -2.2 }), picks: [{ label: 'cElsSam', to: 'samFriend' }, { label: 'cElsAlone', to: 'bram' }] },

    // ---- 4. The bell maker ----
    bram: {
      kind: 'talk', who: 'bram', chapter: 'cCh4', mark: true, task: 'cBramTask', text: (s) => (s.has('friend') ? 'cBramSam' : 'cBram'),
      enter: (s) => { if (s.has('friend')) s.follow('sam', true); s.put('bram', WORKSHOP); s.prop('bell', { x: 251, z: -287.2 }); },
      picks: [{ label: 'cBronze', to: 'bronze' }, { label: 'cPayBronze', to: 'mended', coins: -25 }, { label: 'cLeaveCrack', to: 'load', flag: 'cracked' }],
    },
    bronze: { kind: 'find', what: 'bronze', task: 'cBronzeTask', spots: [{ x: 228, z: -287.5 }, { x: 272.5, z: -300 }, { x: 272.5, z: -335 }, { x: 240, z: -352.5 }, { x: 207.5, z: -330 }], to: 'mended' },
    mended: { kind: 'talk', who: 'bram', task: 'cBackBram', text: 'cMended', picks: [{ label: 'cTune', to: 'tune' }, { label: 'cTuneBram', to: 'load' }] },
    tune: { kind: 'game', id: 'bells', task: 'cTuneTask', to: (stars) => (stars > 0 ? 'tuned' : 'load'), back: 'mended' },
    tuned: { kind: 'talk', who: 'bram', now: true, task: 'cBackBram', text: 'cTuned', enter: (s) => s.flag('tuned'), picks: [{ label: 'cNext', to: 'load' }] },

    // ---- 5. Up the mountain ----
    load: { kind: 'talk', who: 'bram', now: true, chapter: 'cCh5', task: 'cLoadTask', text: 'cLoad', picks: [{ label: 'cDriveSelf', to: 'drive' }, { label: 'cLucasDrives', to: 'chapel' }] },
    drive: {
      kind: 'drive', car: 'jeep', paint: 0x3c7a4b, cargo: 'bell', emoji: '🔔', task: 'cDriveTask', from: { x: 235, z: -282, facing: -Math.PI / 2 }, spot: { x: -4, z: -2552 }, radius: 17,
      enter: (s) => s.prop('bell', null), to: ({ care }) => (care >= 40 ? 'chapel' : 'bumpy'),
    },
    bumpy: { kind: 'talk', who: 'bram', now: true, task: 'cDriveTask', text: 'cBumpy', enter: (s) => { s.gone('bram'); s.flag('tuned', false); }, picks: [{ label: 'cBumpyOk', to: 'chapel' }] },

    // ---- 6. The feast ----
    chapel: {
      kind: 'talk', who: 'lucas', chapter: 'cCh6', mark: true, task: 'cChapelTask', text: (s) => (s.has('honest') ? 'cChapelHonest' : 'cChapel'), enter: gather,
      picks: [
        { label: 'cTogether', to: 'judge', when: (s) => s.has('honest') },
        { label: 'cSamSpeaks', to: 'samTells', when: (s) => s.has('friend') && !s.has('honest') },
        { label: 'cTruth', to: 'truth', when: (s) => !s.has('honest') },
        { label: 'cLie', to: 'lie', when: (s) => !s.has('honest') },
      ],
    },
    samTells: { kind: 'talk', who: 'sam', now: true, task: 'cChapelTask', text: 'cSamTells', enter: (s) => s.flag('honest'), picks: [{ label: 'cProud', to: 'judge' }] },
    truth: {
      kind: 'talk', who: 'lucas', now: true, task: 'cChapelTask', text: (s) => (s.has('bribe') ? 'cTruthBribe' : 'cTruthText'), enter: (s) => s.flag('honest'),
      picks: [
        { label: 'cGiveBack', to: 'judge', coins: -30, when: (s) => s.has('bribe') },
        { label: 'cWorkBack', to: 'judge', when: (s) => s.has('bribe') },
        { label: 'cCallSam', to: 'judge', when: (s) => !s.has('bribe') },
      ],
    },
    lie: { kind: 'talk', who: 'lucas', now: true, task: 'cChapelTask', text: 'cLieText', picks: [{ label: 'cLieStay', to: 'judge' }, { label: 'cLieStop', to: 'truth' }] },
    // Everything you did comes together here.
    judge: {
      kind: 'talk', who: 'lucas', now: true, task: 'cChapelTask', text: 'cHang',
      picks: [
        { label: 'cPull', to: 'endSilent', when: (s) => s.has('cracked') },
        { label: 'cPull', to: 'endSecret', when: (s) => !s.has('cracked') && !s.has('honest') },
        { label: 'cPull', to: 'endHonest', when: (s) => !s.has('cracked') && s.has('honest') && s.has('bribe') },
        { label: 'cPull', to: 'endBest', when: (s) => !s.has('cracked') && s.has('honest') && !s.has('bribe') && s.has('friend') && s.has('tuned') },
        { label: 'cPull', to: 'endFeast', when: (s) => !s.has('cracked') && s.has('honest') && !s.has('bribe') && !(s.has('friend') && s.has('tuned')) },
      ],
    },
    endBest: { kind: 'end', id: 'best', task: 'cChapelTask', enter: feast },
    endFeast: { kind: 'end', id: 'feast', task: 'cChapelTask', enter: feast },
    endHonest: { kind: 'end', id: 'honest', task: 'cChapelTask', enter: feast },
    endSecret: { kind: 'end', id: 'secret', task: 'cChapelTask', enter: (s) => { s.prop('bell', null); s.bell(true); s.ring(12); s.gone('sam'); s.crowd(CHAPEL.party); } },
    endSilent: { kind: 'end', id: 'silent', task: 'cChapelTask', enter: (s) => { s.prop('bell', null); s.bell(true); } },
  },
  endings: [
    { id: 'best', emoji: '🌟', title: 'cEnd1', text: 'cEnd1Text', coins: 60 },
    { id: 'feast', emoji: '🔔', title: 'cEnd2', text: 'cEnd2Text', coins: 45 },
    { id: 'honest', emoji: '🤝', title: 'cEnd3', text: 'cEnd3Text', coins: 40 },
    { id: 'secret', emoji: '🤫', title: 'cEnd4', text: 'cEnd4Text', coins: 20 },
    { id: 'silent', emoji: '🔕', title: 'cEnd5', text: 'cEnd5Text', coins: 15 },
  ],
};
