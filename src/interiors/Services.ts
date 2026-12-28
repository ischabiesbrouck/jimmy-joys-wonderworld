import { DECOR, type DecorId, PET_PRICE } from '../config/decor';
import type { ItemId } from '../config/items';
import type { StringKey } from '../core/I18n';
import { companyOf } from '../world/city/PortalTower';
import type { RoomKind } from './rooms/RoomTypes';

/**
 * Something you can ask the people working in a building: they answer, and
 * sometimes hand you something (for a price, in coins), help you (energy
 * back, a good night's sleep at home), or do your banking.
 */
export interface Service {
  ask: StringKey;
  answer: StringKey;
  item?: ItemId;
  /** What it costs (coins from your wallet). */
  price?: number;
  effect?: 'energy' | 'sleep' | 'hearts' | 'paint';
  /** Money matters: pay everything into the bank, take some out, see your balance, pocket money. */
  money?: 'deposit' | 'withdraw' | 'balance' | 'allowance';
  /** Something for your own room (bought once, placed at home). */
  decor?: DecorId;
  /** A pet to take home (you pick its name). */
  pet?: 'dog' | 'cat';
}

/** A thing for your room, as a shop service. */
const decor = (id: DecorId): Service => ({ ask: 'svcDecorAsk', answer: 'svcDecorDone', decor: id, price: DECOR[id].price });

const SERVICES: Partial<Record<RoomKind, Service[]>> = {
  bakery: [{ ask: 'svcBreadAsk', answer: 'svcBread', item: 'bread', price: 2 }, { ask: 'svcCookieAsk', answer: 'svcCookie', item: 'cookie', price: 1 }],
  icecream: [{ ask: 'svcIceAsk', answer: 'svcIce', item: 'icecream', price: 3 }],
  toyshop: [{ ask: 'svcTeddyAsk', answer: 'svcTeddy', item: 'teddy', price: 8 }, { ask: 'svcBalloonAsk', answer: 'svcBalloon', item: 'balloon', price: 2 }, decor('posterSpace'), decor('posterUnicorn'), decor('mobile'), decor('bigTeddy')],
  bookshop: [{ ask: 'svcBookAsk', answer: 'svcBook', item: 'book', price: 5 }, decor('posterDino'), decor('bookcase')],
  grocery: [{ ask: 'svcAppleAsk', answer: 'svcApple', item: 'apple', price: 1 }, { ask: 'svcWaterAsk', answer: 'svcWater', item: 'water', price: 1 }],
  petshop: [
    { ask: 'svcPetDogAsk', answer: 'svcPetAdopted', pet: 'dog', price: PET_PRICE },
    { ask: 'svcPetCatAsk', answer: 'svcPetAdopted', pet: 'cat', price: PET_PRICE },
    { ask: 'svcPetAsk', answer: 'svcPet', effect: 'hearts' },
    { ask: 'svcBoneAsk', answer: 'svcBone', item: 'bone', price: 2 },
    decor('aquarium'),
  ],
  flowers: [{ ask: 'svcFlowerAsk', answer: 'svcFlower', item: 'flower', price: 3 }, decor('plant'), decor('fairyLights')],
  sports: [{ ask: 'svcBallAsk', answer: 'svcBall', item: 'ball', price: 4 }],
  school: [{ ask: 'svcLessonAsk', answer: 'svcLesson' }],
  museum: [{ ask: 'svcTourAsk', answer: 'svcTour' }],
  library: [
    { ask: 'svcBorrowAsk', answer: 'svcBorrow', item: 'book' },
    { ask: 'svcStoryTimeAsk', answer: 'svcStoryTime', effect: 'hearts' },
    { ask: 'svcFactAsk', answer: 'svcFact' },
    { ask: 'svcRiddleAsk', answer: 'svcRiddle' },
  ],
  fire: [{ ask: 'svcTruckAsk', answer: 'svcTruck' }],
  station: [{ ask: 'svcTrainAsk', answer: 'svcTrain' }],
  terminal: [{ ask: 'svcBagAsk', answer: 'svcBag' }],
  mall: [{ ask: 'svcWayAsk', answer: 'svcWay' }, decor('lamp'), decor('beanbag'), decor('rug')],
  hospital: [{ ask: 'svcCheckAsk', answer: 'svcCheck', effect: 'energy' }],
  police: [{ ask: 'svcLostAsk', answer: 'svcLost', item: 'teddy' }],
  tower: [{ ask: 'svcVisitAsk', answer: 'svcVisit' }, { ask: 'svcWaterAsk', answer: 'svcWater', item: 'water', price: 1 }],
  cabin: [{ ask: 'svcJuiceAsk', answer: 'svcJuice', item: 'water' }, { ask: 'svcSnackAsk', answer: 'svcSnack', item: 'cookie' }],
  home: [
    { ask: 'svcPocketAsk', answer: 'svcPocket', money: 'allowance' },
    { ask: 'svcHungryAsk', answer: 'svcHungry', item: 'apple' },
    { ask: 'svcSleepAsk', answer: 'svcSleep', effect: 'sleep' },
    { ask: 'svcStoryAsk', answer: 'svcStory', effect: 'hearts' },
    { ask: 'svcPaintAsk', answer: 'svcPaintDone', effect: 'paint' },
  ],
};

/** The bank's counter: pay in, take out, how much have I got? */
const BANK: Service[] = [
  { ask: 'bankDepositAsk', answer: 'bankDeposit', money: 'deposit' },
  { ask: 'bankWithdrawAsk', answer: 'bankWithdraw', money: 'withdraw' },
  { ask: 'bankBalanceAsk', answer: 'bankBalance', money: 'balance' },
];

/** What you can ask for here (`seed`: the entrance's seed, which picks the company in a tower). */
export function servicesFor(room: RoomKind, seed = 0): Service[] {
  if (room === 'tower' && companyOf(seed) === 'bank') return BANK;
  return SERVICES[room] ?? [];
}
