import './ui/styles.css';
import './ui/overlays.css';
import './ui/adventure.css';
import { inCircuit } from './config/circuit';
import { CameraRig } from './core/CameraRig';
import { Engine } from './core/Engine';
import { I18n } from './core/I18n';
import { registerAvatarAssets } from './entities/AvatarFactory';
import { Player } from './entities/Player';
import { Atmosphere } from './systems/Atmosphere';
import { Bursts } from './effects/Bursts';
import { SoundSystem } from './systems/SoundSystem';
import { AirportLife } from './systems/AirportLife';
import { AirTraffic } from './systems/AirTraffic';
import { AlpsLife } from './systems/AlpsLife';
import { Backpack } from './systems/Backpack';
import { Birds } from './systems/Birds';
import { Buddy } from './systems/Buddy';
import { Interiors } from './systems/Interiors';
import { Seats } from './systems/Seats';
import { TransitRide } from './systems/TransitRide';
import { Jobs } from './systems/Jobs';
import { MenuStage } from './systems/MenuStage';
import { Multiplayer } from './systems/Multiplayer';
import { Minigames } from './systems/Minigames';
import { MiniMap } from './systems/MiniMap';
import { WorldMap } from './systems/WorldMap';
import { LoadingScreen } from './ui/LoadingScreen';
import { Churches } from './systems/Churches';
import { ChurchHours } from './systems/ChurchHours';
import { Community } from './systems/Community';
import { Emergencies } from './systems/Emergencies';
import { Garages } from './systems/Garages';
import { Pedestrians } from './systems/Pedestrians';
import { Phone } from './systems/Phone';
import { SaberSecret } from './systems/SaberSecret';
import { SaberShow } from './systems/SaberShow';
import { StreetEvents } from './systems/StreetEvents';
import { StreetLife } from './systems/StreetLife';
import { Money } from './systems/Money';
import { CityServices } from './systems/CityServices';
import { ThemePark } from './systems/ThemePark';
import { FirstPersonView } from './systems/FirstPersonView';
import { HomeDecor } from './systems/HomeDecor';
import { Pet } from './systems/Pet';
import { Cast } from './systems/play/Cast';
import { Story } from './systems/Story';
import { Quests } from './systems/Quests';
import { Racing } from './systems/Racing';
import { WebHero } from './systems/WebHero';
import { StreetTalk } from './systems/StreetTalk';
import { Portals } from './systems/Portals';
import { RevolvingDoors } from './systems/RevolvingDoors';
import { Traffic } from './systems/Traffic';
import { BumpStars } from './effects/BumpStars';
import { DriveScore } from './systems/DriveScore';
import { DustPuffs } from './effects/DustPuffs';
import { ThermalSparkles } from './effects/ThermalSparkles';
import { registerGliderAssets } from './entities/glider/GliderModel';
import { VehicleManager } from './entities/vehicles/VehicleManager';
import { HUD } from './ui/HUD';
import { GameMenu } from './ui/GameMenu';
import { TogetherPage } from './ui/TogetherPage';
import { el } from './ui/dom';
import { icon } from './ui/icons';
import { PlayerMirror } from './render/PlayerMirror';
import { loadTexturePacks } from './render/TexturePacks';
import { registerCityAssets } from './world/city/CityAssets';
import { registerParkAssets } from './world/city/ParkAssets';
import { registerPropAssets } from './world/Props';
import { registerVegetationAssets } from './world/VegetationAssets';
import { WorldGenerator } from './world/WorldGenerator';

function byId(id: string): HTMLElement {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id} in index.html`);
  return node;
}

/** Friendly full-screen message when the device can't run the game. */
function showFatal(error: unknown): void {
  console.error('[Wonderworld] failed to start', error);
  const i18n = new I18n();
  document.getElementById('loading')?.remove();
  const screen = el('div', 'fatal', document.body);
  screen.setAttribute('role', 'alert');
  screen.innerHTML = icon('sad');
  const title = el('div', '', screen);
  title.textContent = i18n.t('errorTitle');
  const body = el('p', '', screen);
  body.textContent = i18n.t('errorBody');
}

async function bootstrap(): Promise<void> {
  const loading = byId('loading');
  const initialI18n = new I18n();
  const loadingText = loading.querySelector('.loading__text');
  if (loadingText) loadingText.textContent = initialI18n.t('loading');
  document.documentElement.lang = initialI18n.lang;
  // The bar on the start-up screen moves along as each stage finishes.
  const progress = (p: number): void => loading.style.setProperty('--p', `${p}%`);
  progress(12);

  const engine = await Engine.create(byId('app'), byId('ui'));
  progress(30);

  // Every mesh goes through the registry so glTF assets can replace them later.
  registerAvatarAssets(engine.assets);
  registerGliderAssets(engine.assets);
  registerPropAssets(engine.assets);
  registerVegetationAssets(engine.assets);
  registerCityAssets(engine.assets);
  registerParkAssets(engine.assets);
  // Photo-scanned ground textures (local files) must be ready before the terrain and city materials are made.
  await loadTexturePacks(engine.renderer);
  progress(55);

  const world = new WorldGenerator(engine);
  const cameraRig = new CameraRig(engine);
  cameraRig.setWorld(world);
  const player = new Player(engine, cameraRig, world, world.spawnPoint());
  cameraRig.setTarget(player);
  world.follow(player);

  const atmosphere = new Atmosphere(engine, world);
  atmosphere.follow(player);
  // Getting in/out of a vehicle moves the camera, streaming and weather focus to it.
  const vehicles = new VehicleManager(engine, world, player, (target) => {
    cameraRig.setTarget(target, false);
    world.follow(target);
    atmosphere.follow(target);
  });

  // Standing still while a small game counts down comes before anything reads the keys.
  let minigames: Minigames | null = null;
  let churchHours: ChurchHours | null = null;
  engine.addSystem({ frameStart: () => {
    minigames?.hold();
    churchHours?.hush();
  } });
  // Order matters: world streams, player and vehicles move, then the camera follows.
  engine.addSystem(world);
  engine.addSystem(player);
  engine.addSystem(vehicles);
  const traffic = new Traffic(engine, world);
  engine.addSystem(traffic);
  const pedestrians = new Pedestrians(engine, world, player, traffic, atmosphere);
  engine.addSystem(pedestrians);
  const emergencies = new Emergencies(engine, world, player, traffic);
  emergencies.vehicles = vehicles;
  engine.addSystem(emergencies);
  const birds = new Birds(engine, world, player, atmosphere);
  engine.addSystem(birds);
  const air = new AirTraffic(engine, world, atmosphere);
  engine.addSystem(air);
  engine.addSystem(new AirportLife(engine, world, player, air));
  const saberSecret = new SaberSecret(engine, world, player);
  engine.addSystem(saberSecret);
  // The fun park moves riders before the camera follows them.
  const themePark = new ThemePark(engine, world, player, cameraRig);
  engine.addSystem(themePark);
  // The cable car in the mountains and the races on the track, too.
  const cast = new Cast(engine, world, player);
  const alps = new AlpsLife(engine, world, player, cameraRig);
  engine.addSystem(alps);
  const racing = new Racing(engine, world, player, vehicles, cameraRig, cast);
  engine.addSystem(racing);
  const games = new Minigames(engine, world, player, vehicles, cameraRig, cast, alps);
  minigames = games;
  engine.addSystem(games);
  // Web powers (found at the shrine in the city park): swinging, tricks, rescues.
  const webHero = new WebHero(engine, world, player, emergencies, cameraRig);
  engine.addSystem(webHero);
  // Lightsaber tricks as a street show: people gather round, clap and toss coins.
  engine.addSystem(new SaberShow(engine, player, pedestrians));
  // Friends you play with move before the camera too (you may be sitting in their car).
  let multiplayer: Multiplayer | null = null;
  engine.addSystem({ update: (dt) => multiplayer?.beforeCamera(dt) });
  // People with a name and a part to play.
  engine.addSystem(cast);
  // First person: hides your head, builds the cockpit and supplies the eyes, just before the camera moves.
  engine.addSystem(new FirstPersonView(engine, player, cameraRig));
  engine.addSystem(cameraRig);
  engine.addSystem(new BumpStars(engine));
  engine.addSystem(new DustPuffs(engine));
  engine.addSystem(new ThermalSparkles(engine, world, player, atmosphere));
  engine.addSystem(atmosphere);
  // Buildings and the map run after the world systems (they may teleport the explorer).
  const loadingScreen = new LoadingScreen(engine);
  loadingScreen.focus = () => player.renderPosition;
  const interiors = new Interiors(engine, world, player, cameraRig, atmosphere, loadingScreen);
  engine.addSystem(interiors);
  engine.addSystem(new Portals(engine, world, player, cameraRig, loadingScreen));
  engine.addSystem(new RevolvingDoors(engine, world, player));
  // Riding buses/taxis (first person) sets the camera itself, so it runs after the camera rig.
  const transitRide = new TransitRide(engine, player, traffic, cameraRig, world, loadingScreen, () => !interiors.isInside);
  engine.addSystem(transitRide);
  engine.addSystem(new Seats(engine, world, player));
  const worldMap = new WorldMap(engine, world, player, cameraRig, loadingScreen, interiors);
  engine.addSystem(worldMap);
  // Coins: earned around town, spent in shops, on rides, cars and repairs.
  const money = new Money(engine, world, player, atmosphere);
  engine.addSystem(money);
  interiors.money = money;
  transitRide.money = money;
  themePark.money = money;
  const garages = new Garages(engine, player, vehicles);
  garages.money = money;
  engine.addSystem(garages);
  engine.addSystem(new StreetLife(engine, world, player));
  engine.addSystem(new CityServices(engine, world, player, traffic));
  const talk = new StreetTalk(engine, player, pedestrians, atmosphere);
  engine.addSystem(talk);
  const phone = new Phone(engine, world, player, vehicles, traffic, atmosphere, emergencies);
  phone.money = money;
  engine.addSystem(phone);
  // Presents go to your pet first (if it's next to you and it's food), else to the people around.
  let pet: Pet | null = null;
  const backpack = new Backpack(engine, world, player, (at, emoji) => (pet?.feed(at, emoji) ?? false) || pedestrians.receiveGift(at, emoji));
  engine.addSystem(backpack);
  // Your pet, your room, and the quest book.
  pet = new Pet(engine, world, player, backpack, interiors);
  engine.addSystem(pet);
  const homeDecor = new HomeDecor(engine, player, interiors);
  engine.addSystem(homeDecor);
  const quests = new Quests(engine, world, player);
  quests.visited = () => worldMap.visitedIds;
  phone.quests = quests;
  engine.addSystem(quests);
  // Work: found in the phone or by asking around, paid in coins.
  const jobs = new Jobs(engine, world, player);
  phone.jobs = jobs;
  talk.jobs = jobs;
  engine.addSystem(jobs);
  // The neighbours: people to help, robbers to forgive (or not), and the Society Lab in the phone.
  const community = new Community(engine, world, player, atmosphere, emergencies);
  phone.community = community;
  community.money = money;
  backpack.quoteBook = () => community.quoteBook();
  engine.addSystem(community);
  // The five real churches: visits (a quest) and each church's guide ("museum of God").
  const churches = new Churches(engine);
  engine.addSystem(churches);
  // Monks and sisters come to pray at the old hours, and every church has Mass every day.
  churchHours = new ChurchHours(engine, world, player, { atmosphere, interiors, pedestrians, traffic });
  engine.addSystem(churchHours);
  // The story of the bell that went missing, and the missions around it.
  const story = new Story(engine, world, player, { cast, alps, vehicles, cameraRig, racing, games, money, atmosphere, interiors, loading: loadingScreen });
  engine.addSystem(story);
  phone.story = story;
  // Every now and then something happens in the street around you.
  const streetEvents = new StreetEvents(engine, world, player, { pedestrians, traffic, atmosphere });
  streetEvents.quiet = () => racing.active || games.active || story.engaged;
  engine.addSystem(streetEvents);
  // Points for driving tidily.
  const driveScore = new DriveScore(engine, world, player, traffic);
  driveScore.free = () => racing.active || games.active || inCircuit(player.renderPosition.x, player.renderPosition.z);
  engine.addSystem(driveScore);
  // The round mini map (compass button / O): your task and people who need you, on both maps.
  const miniMap = new MiniMap(engine, world, player, cameraRig, worldMap);
  miniMap.addSource(() => community.goals());
  miniMap.addSource(() => story.goals());
  miniMap.addSource(() => games.goals());
  miniMap.addSource(() => jobs.goals());
  miniMap.addSource(() => quests.goals());
  miniMap.addSource(() => webHero.goals());
  miniMap.addSource(() => emergencies.goals());
  // Friends: on the same wifi they find each other by themselves.
  const together = new Multiplayer(engine, world, player, { vehicles, interiors, atmosphere, backpack, cameraRig, loading: loadingScreen });
  multiplayer = together;
  miniMap.addSource(() => together.goals());
  engine.addSystem(together);
  // Jimmy or Joy, whichever you're not: comes along when you ask.
  const buddy = new Buddy(engine, player);
  buddy.crowded = () => together.session.together && together.session.members.length > 1;
  buddy.across = () => alps.across();
  phone.buddy = buddy;
  phone.games = games;
  pet.seatTaken = () => buddy.inCar || together.hasPassenger;
  engine.addSystem(buddy);
  worldMap.goals = () => miniMap.goals();
  engine.addSystem(miniMap);
  const hud = new HUD(engine);
  hud.energy = () => ({ value: player.actions.stamina, tired: player.actions.tired });
  hud.snowy = () => player.onSnow;
  hud.fuel = () => (player.jetpack.equipped ? player.jetpack.fuel : null);
  hud.carHealth = () => (player.driving?.spec.kind === 'car' ? player.driving.health : null);
  engine.addSystem(hud);
  // The menu moves the camera to the front of you, so it comes after everything that moves.
  const menu = new GameMenu(engine, player, new MenuStage(engine, player, world));
  menu.quests = quests;
  menu.story = story;
  new TogetherPage(menu, engine, together);
  phone.openMap = () => worldMap.open();
  phone.openTogether = () => menu.showTogether();
  phone.friendWaiting = () => together.session.waiting.length > 0;
  menu.coins = () => money.wallet;
  engine.addSystem(menu);
  // Your reflection in the windows, once the camera is where it will be.
  engine.addSystem(new PlayerMirror(engine, player));
  // Effects and sound listen to everything above, so they come last.
  engine.addSystem(new Bursts(engine, player));
  const sound = new SoundSystem(engine, { world, player, atmosphere, traffic, pedestrians, birds, air, emergencies });
  menu.audio = phone.audio = sound.audio;
  engine.addSystem(sound);

  engine.save.register('audio', sound.saveProvider());
  engine.save.register('controls', engine.input.controls.saveProvider());
  engine.save.register('map', worldMap.saveProvider());
  engine.save.register('minimap', miniMap.saveProvider());
  engine.save.register('backpack', backpack.saveProvider());
  engine.save.register('player', player.saveProvider());
  engine.save.register('figure', player.figureSaveProvider());
  engine.save.register('camera', cameraRig.saveProvider());
  engine.save.register('atmosphere', atmosphere.saveProvider());
  engine.save.register('secret', saberSecret.saveProvider());
  engine.save.register('garage', phone.saveProvider());
  engine.save.register('money', money.saveProvider());
  engine.save.register('pet', pet.saveProvider());
  engine.save.register('decor', homeDecor.saveProvider());
  engine.save.register('quests', quests.saveProvider());
  engine.save.register('jobs', jobs.saveProvider());
  engine.save.register('together', together.saveProvider());
  engine.save.register('driving', driveScore.saveProvider());
  engine.save.register('games', games.saveProvider());
  engine.save.register('racing', racing.saveProvider());
  engine.save.register('story', story.saveProvider());
  engine.save.register('buddy', buddy.saveProvider());
  engine.save.register('hero', webHero.saveProvider());
  engine.save.register('community', community.saveProvider());
  engine.save.register('churches', churches.saveProvider());
  await engine.save.loadAll();
  progress(70);

  // Stream in the ground and nearby town under the explorer before the first step.
  await world.preload(player.renderPosition.x, player.renderPosition.z);
  progress(96);
  // Saves from before the city existed may now sit inside a building: start at the plaza instead.
  const p = player.renderPosition;
  if (world.city.isInsideSolid(p.x, p.y - 0.7, p.z) || world.city.isInsideSolid(p.x, p.y, p.z)) {
    player.respawn();
    await world.preload(player.renderPosition.x, player.renderPosition.z);
  }

  // The title screen opens behind the loading screen, once Jimmy and Joy are standing there.
  engine.start();
  await menu.title();
  progress(100);
  loading.classList.add('is-done');
  window.setTimeout(() => loading.remove(), 520);
  window.addEventListener('pagehide', () => void engine.save.saveAll());

  // Dev-only console tools (teleport, frame stepping, captures). Never included in production builds.
  if (import.meta.env.DEV) {
    const { installDevTools } = await import('./dev/DevTools');
    installDevTools(engine, world, player, cameraRig);
  }
}

bootstrap().catch(showFatal);
