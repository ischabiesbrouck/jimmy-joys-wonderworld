import { CLOCK } from './ClockStory';
import { PEOPLE } from './People';
import type { Script } from './StoryTypes';

/** A cake for a birthday: drive gently, and be honest when it went wrong. */
const cake: Script = {
  id: 'cake', emoji: '🎂', title: 'mCake', about: 'mCakeAbout', giver: 'mila', at: { x: 88, z: 32.5, facing: 0 }, intro: 'mCakeIntro',
  people: { mila: PEOPLE.mila!, noa: PEOPLE.noa! },
  first: 'ride',
  nodes: {
    ride: {
      kind: 'drive', task: 'mCakeTask', car: 'van', paint: 0xe7dcc0, cargo: 'cake', emoji: '🎂', from: { x: 95, z: 42, facing: Math.PI / 2 }, spot: { x: 8, z: -282 }, radius: 11,
      enter: (s) => s.put('noa', { x: 8, z: -287.5, facing: 0 }),
      to: ({ care }) => (care >= 70 ? 'whole' : 'dented'),
    },
    whole: { kind: 'talk', who: 'noa', now: true, task: 'mCakeTask', text: 'mCakeWhole', picks: [{ label: 'mCakeStay', to: 'endWhole' }, { label: 'mCakeGo', to: 'endWhole' }] },
    dented: { kind: 'talk', who: 'noa', now: true, mark: true, task: 'mCakeTell', text: 'mCakeDented', picks: [{ label: 'mCakeHonest', to: 'endSorry' }, { label: 'mCakeFib', to: 'endFib' }] },
    endWhole: { kind: 'end', id: 'whole', task: 'mCakeTask', enter: (s) => { s.prop('cake', { x: 10, z: -287.2 }); s.crowd({ x: 9, z: -289 }); } },
    endSorry: { kind: 'end', id: 'sorry', task: 'mCakeTask', enter: (s) => { s.prop('cake', { x: 10, z: -287.2 }); s.crowd({ x: 9, z: -289 }); } },
    endFib: { kind: 'end', id: 'fib', task: 'mCakeTask' },
  },
  endings: [
    { id: 'whole', emoji: '🎂', title: 'mCakeEnd1', text: 'mCakeEnd1Text', coins: 22 },
    { id: 'sorry', emoji: '🍰', title: 'mCakeEnd2', text: 'mCakeEnd2Text', coins: 16 },
    { id: 'fib', emoji: '😕', title: 'mCakeEnd3', text: 'mCakeEnd3Text', coins: 4 },
  ],
};

/** Someone wants to see the race: in a hurry, or in comfort? */
const TAXI = { car: 'sedan', paint: 0xf0b429, cargo: null, emoji: '🏁', from: { x: -362, z: 16, facing: 0 }, spot: { x: 330, z: 940 }, radius: 15 } as const;
const taxi: Script = {
  id: 'taxi', emoji: '🧳', title: 'mTaxi', about: 'mTaxiAbout', giver: 'joris', at: { x: -367.5, z: 8, facing: Math.PI / 2 }, intro: 'mTaxiIntro',
  people: { joris: PEOPLE.joris! },
  first: 'how',
  nodes: {
    how: { kind: 'talk', who: 'joris', now: true, mark: true, task: 'mTaxiHow', text: 'mTaxiHowText', picks: [{ label: 'mTaxiSlow', to: 'slow' }, { label: 'mTaxiFast', to: 'fast' }] },
    slow: { ...TAXI, kind: 'drive', task: 'mTaxiTask', seconds: 270, enter: (s) => s.follow('joris', true), to: ({ inTime }) => (inTime ? 'calm' : 'late') },
    fast: { ...TAXI, kind: 'drive', task: 'mTaxiTask', seconds: 165, enter: (s) => s.follow('joris', true), to: ({ inTime }) => (inTime ? 'quick' : 'late') },
    calm: { kind: 'end', id: 'calm', task: 'mTaxiTask', enter: (s) => s.follow('joris', false) },
    quick: { kind: 'end', id: 'quick', task: 'mTaxiTask', enter: (s) => s.follow('joris', false) },
    late: { kind: 'end', id: 'late', task: 'mTaxiTask', enter: (s) => s.follow('joris', false) },
  },
  endings: [
    { id: 'calm', emoji: '😌', title: 'mTaxiEnd1', text: 'mTaxiEnd1Text', coins: 22 },
    { id: 'quick', emoji: '😵', title: 'mTaxiEnd2', text: 'mTaxiEnd2Text', coins: 18 },
    { id: 'late', emoji: '⏰', title: 'mTaxiEnd3', text: 'mTaxiEnd3Text', coins: 8 },
  ],
};

/** A wallet full of money, and nobody who sees what you do with it. */
const wallet: Script = {
  id: 'wallet', emoji: '👛', title: 'mWallet', about: 'mWalletAbout', giver: 'tim', at: { x: -72, z: 32.5, facing: 0 }, intro: 'mWalletIntro',
  people: { tim: PEOPLE.tim!, mila: PEOPLE.mila!, aad: PEOPLE.aad!, els: PEOPLE.els! },
  first: 'look',
  nodes: {
    look: {
      kind: 'talk', who: 'tim', now: true, mark: true, task: 'mWalletWhat', text: 'mWalletLook', enter: (s) => s.prop('wallet', { x: -73, z: 33.6 }),
      picks: [{ label: 'mWalletOwner', to: 'mila' }, { label: 'mWalletPolice', to: 'police' }, { label: 'mWalletKeep', to: 'aadHere', coins: 40, flag: 'kept' }],
    },
    mila: { kind: 'talk', who: 'mila', task: 'mWalletAsk', text: 'mWalletMila', enter: (s) => { s.prop('wallet', null); s.put('mila', { x: 88, z: 32.5, facing: 0 }); }, picks: [{ label: 'mWalletThanks', to: 'aad' }] },
    aad: { kind: 'talk', who: 'aad', task: 'mWalletBring', text: 'mWalletAad', enter: (s) => s.put('aad', { x: -84, z: -127.5, facing: 0 }), picks: [{ label: 'mWalletReward', to: 'endBack', coins: 8 }, { label: 'mWalletNoReward', to: 'endKind' }] },
    police: { kind: 'talk', who: 'els', task: 'mWalletToPolice', text: 'mWalletEls', enter: (s) => { s.prop('wallet', null); s.put('els', { x: -152, z: -47.5, facing: 0 }); }, picks: [{ label: 'mWalletGood', to: 'endBack' }] },
    aadHere: {
      kind: 'talk', who: 'aad', now: true, task: 'mWalletWhat', text: 'mWalletSeen', enter: (s) => { s.prop('wallet', null); s.put('aad', { x: -76, z: 34.5, facing: 1.2 }); },
      picks: [{ label: 'mWalletSorry', to: 'endSorry', coins: -40 }, { label: 'mWalletDeny', to: 'endKept' }],
    },
    endBack: { kind: 'end', id: 'back', task: 'mWalletWhat' },
    endKind: { kind: 'end', id: 'kind', task: 'mWalletWhat' },
    endSorry: { kind: 'end', id: 'sorry', task: 'mWalletWhat' },
    endKept: { kind: 'end', id: 'kept', task: 'mWalletWhat' },
  },
  endings: [
    { id: 'kind', emoji: '💛', title: 'mWalletEnd1', text: 'mWalletEnd1Text', coins: 18 },
    { id: 'back', emoji: '👛', title: 'mWalletEnd2', text: 'mWalletEnd2Text', coins: 12 },
    { id: 'sorry', emoji: '🤝', title: 'mWalletEnd3', text: 'mWalletEnd3Text', coins: 12 },
    { id: 'kept', emoji: '😔', title: 'mWalletEnd4', text: 'mWalletEnd4Text', coins: -40 },
  ],
};

/** Bobbie ran away, and he's frightened. */
const dog: Script = {
  id: 'dog', emoji: '🐕', title: 'mDog', about: 'mDogAbout', giver: 'noa', at: { x: -72, z: 192.5, facing: 0 }, intro: 'mDogIntro',
  people: { noa: PEOPLE.noa! },
  first: 'tracks',
  nodes: {
    tracks: { kind: 'find', what: 'paw', task: 'mDogTracks', spots: [{ x: -92, z: 192.5, facing: -1.4 }, { x: -112.5, z: 180, facing: Math.PI }, { x: -112.5, z: 150, facing: Math.PI }, { x: -100, z: 127.5, facing: 1.6 }], to: 'seen' },
    seen: {
      kind: 'talk', who: 'noa', now: true, mark: true, task: 'mDogWhat', text: 'mDogSeen', enter: (s) => { s.prop('dog', { x: -72, z: 127.5, facing: -1.6 }); s.follow('noa', true); },
      picks: [{ label: 'mDogRun', to: 'ran' }, { label: 'mDogWait', to: 'calm' }, { label: 'mDogSausage', to: 'calm', coins: -3 }],
    },
    ran: { kind: 'talk', who: 'noa', now: true, task: 'mDogWhat', text: 'mDogRan', enter: (s) => s.prop('dog', { x: -47.5, z: 150, facing: 0 }), picks: [{ label: 'mDogWait', to: 'calm' }] },
    calm: { kind: 'talk', who: 'noa', now: true, task: 'mDogCalm', text: 'mDogComes', enter: (s) => s.flag('dogAlong'), picks: [{ label: 'mDogKeep', to: 'endKind' }, { label: 'mDogPay', to: 'endPaid', coins: 5 }] },
    endKind: { kind: 'end', id: 'kind', task: 'mDogWhat' },
    endPaid: { kind: 'end', id: 'paid', task: 'mDogWhat' },
  },
  endings: [
    { id: 'kind', emoji: '🐕', title: 'mDogEnd1', text: 'mDogEnd1Text', coins: 18 },
    { id: 'paid', emoji: '🦴', title: 'mDogEnd2', text: 'mDogEnd2Text', coins: 10 },
  ],
};

/** Karel went for a walk in the mountains and didn't come back. */
const hiker: Script = {
  id: 'hiker', emoji: '🥾', title: 'mHiker', about: 'mHikerAbout', giver: 'greet', at: { x: 12, z: -2580, facing: 0 }, intro: 'mHikerIntro',
  people: { greet: PEOPLE.greet!, karel: PEOPLE.karel!, els: PEOPLE.els! },
  first: 'prints',
  nodes: {
    prints: { kind: 'find', what: 'print', task: 'mHikerPrints', spots: [{ x: -60, z: -2514, facing: -1.9 }, { x: -100, z: -2532, facing: -1.8 }, { x: -140, z: -2541, facing: -1.8 }, { x: -180, z: -2552, facing: -1.8 }], to: 'karel' },
    karel: {
      kind: 'talk', who: 'karel', mark: true, task: 'mHikerGo', text: 'mHikerKarel', enter: (s) => { if (!s.has('photo')) s.put('karel', { x: -250, z: -2584, facing: 1.2 }); },
      picks: [{ label: 'mHikerCall', to: 'rescue' }, { label: 'mHikerWalk', to: 'walk' }, { label: 'mHikerPhoto', to: 'photo', when: (s) => !s.has('photo') }],
    },
    photo: { kind: 'talk', who: 'karel', now: true, task: 'mHikerGo', text: 'mHikerNoPhoto', enter: (s) => s.flag('photo'), picks: [{ label: 'mHikerRight', to: 'karel' }] },
    walk: { kind: 'talk', who: 'greet', task: 'mHikerHome', text: 'mHikerGreet', enter: (s) => s.follow('karel', true), picks: [{ label: 'mHikerWelcome', to: 'endWalk' }] },
    rescue: { kind: 'talk', who: 'els', now: true, task: 'mHikerGo', text: 'mHikerRescue', enter: (s) => s.put('els', { x: -246, z: -2581, facing: -2 }), picks: [{ label: 'mHikerStay', to: 'endRescue' }] },
    endWalk: { kind: 'end', id: 'walk', task: 'mHikerGo', enter: (s) => s.follow('karel', false) },
    endRescue: { kind: 'end', id: 'rescue', task: 'mHikerGo' },
  },
  endings: [
    { id: 'rescue', emoji: '🚁', title: 'mHikerEnd1', text: 'mHikerEnd1Text', coins: 22 },
    { id: 'walk', emoji: '☕', title: 'mHikerEnd2', text: 'mHikerEnd2Text', coins: 16 },
  ],
};

export const SCRIPTS: readonly Script[] = [CLOCK, cake, taxi, wallet, dog, hiker];
