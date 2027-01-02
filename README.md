# Jimmy & Joy's Wonderworld

**[Play it in your browser](https://ischabiesbrouck.github.io/jimmy-joys-wonderworld/)** (on a laptop, a tablet or a phone; the first load is a few dozen MB).

A gentle 3D open-world exploration game for children aged 6–12. There is no violence and no crime, nothing can hurt you, and it runs fully offline (saves stay in the browser). Only [playing together](#playing-together) uses the internet, and only after you choose it.

Built with Vite, TypeScript (strict), Three.js and Rapier. Every model is procedural. The ground and the walls use seven photo-scanned texture packs (CC0, from [Poly Haven](https://polyhaven.com) and [ambientCG](https://ambientcg.com)) and the explorer moves with CC0 motion capture; all of it ships with the game, so nothing is ever downloaded while playing.

## Run

Requires **Node.js 18+**.

```bash
npm install
npm run dev
```

Then open http://localhost:5173. If PowerShell says *"running scripts is disabled on this system"*, use `npm.cmd` instead of `npm` (e.g. `npm.cmd run dev`); it does the same thing without changing any settings. No admin rights are needed: Node.js can be installed per user, and `npm install` only writes into the project folder.

- `npm run build`: type-check and create a production build in `dist/`
- `npm run typecheck`: type-check only

## Controls

| Action | Keyboard / mouse | Gamepad | Touch |
|---|---|---|---|
| Walk | W A S D / arrows | Left stick | Left-side joystick |
| Run (sprint after ~1 s straight) | Shift | B (or triggers) | Push the joystick further |
| Jump, double jump (flip), glider | Space (1×, 2×, 3× in the air) | A | Jump button |
| Jetpack on/off (then hold jump in the air to fly) | J | X | 🚀 button |
| Use: get in/out, go inside, sit, ride | E | Y | Use button |
| Phone (quests, work, map, bank, cars, taxi, 112) | F | — | 📱 button |
| Wave (people wave back; by a street it calls a taxi) | Q | D-pad ◀ | 👋 button |
| Dance (people nearby join in; again to stop) | B | — | 💃 button |
| Dodge roll | R | D-pad ▼ | Roll button |
| Backpack | I or Tab | D-pad ▲ | 🎒 button |
| Map (travel to visited places) | M | R3 | Map button |
| Mini map on/off (bottom right; shows your task) | O | — | 🧭 button |
| Day ⇄ night now | L | D-pad ▶ | — |
| Sound on/off (music has its own toggle in the menu) | V | — | Menu |
| Pause / resume the day-night cycle | T | — | — |
| Next weather (sun, clouds, rain, fog, snow, hail …) | N | — | — |
| Sled | type `slee` (or `sled`) quickly | — | — |
| Look | Mouse (click to capture) | Right stick | Drag on the right side |
| Zoom | Mouse wheel, `-` / `=` | LB / RB | Pinch with two fingers |
| First person ⇄ third person (or zoom all the way in / back out) | C | RB (zoom in fully) | 👁️ button |
| Web powers: swing (hold), trick in the air, powers on/off | X, Z, U | — | 🕸️ (hold), ⭐ |
| Graphics quality (★ / ★★ / ★★★ / ★★★★ ultra) | G | — | — |
| Drive | W / S gas and brake, A / D steer | Left stick | Gas and Brake buttons, two arrows to steer |
| Fly (helicopter, plane) | Space up, Shift down | A / B | Up and down buttons, joystick |
| Pause | Esc / P / pause button | Start | Pause button |
| Toggle help | H | Back / View | — |

**Settings** are in the menu and in the Settings app of the phone in the game: sound, picture, full screen, how fast you look round, whether the camera turns along by itself, up and down reversed, and on a touch screen the size of the buttons, left-handed, steering with the joystick and buzzing. They are remembered.

## Playing together

Up to eight people can walk round in the same city, each on their own computer. Choose **Play together** in the menu (or **Together** on your phone):

- **On the same wifi:** both press **Search**. The games recognise that they share an internet address and find each other. The first one opens the game, the next one asks to join, and the first one says yes or no.
- **Somewhere else:** type the five-character code that is on the other screen.

You see each other walk, wave, dance, drive, glide and sled, in your own clothes and with whatever you hold, and you share the time of day and the weather. Friends are on both maps, and "Go there" takes you to them. Stand next to a friend's car (or another vehicle with a free seat) and press E to ride along. Townspeople, traffic, coins and quests stay your own.

What to know as a parent:

- There is no chat and nobody can type a name: players get an animal name from a list. Nobody comes in without a yes from the one who opened the game.
- The computers connect to each other directly (WebRTC), so they can see each other's internet address. There is no server of our own. To find each other they use the free public [PeerJS](https://peerjs.com) server and address lookup by Google and Cloudflare (STUN); those see your internet address too, but no game data goes through them.
- On strict school or company networks the direct connection may be blocked. There is no relay server for that.

## What there is to do

- **A story with choices** (Story and missions in the menu, or Stories on the phone): the bell of the mountain chapel is gone, on the day of the mountain feast. Two ways to start looking, a race or a favour to get an answer, and then it is up to you: be a friend, tell the truth, pay to keep quiet or call the police. There are five endings, and you can go back to an earlier choice to see how it could have gone.
- **Five missions:** a birthday cake that mustn't slide about, a taxi ride, a wallet with nobody watching, a frightened dog and a hiker who didn't come back. What you do decides how they end.
- **The race track** south of Wonder City: talk to the marshal in the paddock, borrow a racing car and drive two laps against four others (easy, normal or fast), or do a time trial of three laps.
- **Ten small games**, each with one to three stars: collecting coins, popping balloons, catching fruit, penalties, a climbing course, jetpack rings and a cone slalom on the games field by the race track; a sledge run and bell tunes in the mountains; memory at the library.
- **The mountains** in the far north: a ring of snowy peaks round a village with a chapel and a lake, a road with hairpin bends to a viewpoint, and a cable car to the top.
- **Tidy driving earns points:** keep to the speed on the sign, drive on the right, wait at red lights and don't bump into things. The longer it goes well the more it counts, up to four times. Every hundred points pays 5 coins, and there are five driver's ranks.
- **Drive together:** call Jimmy or Joy (whichever you aren't) with Go together on the phone. They get in beside you and tell you what they think of your driving.
- **Prayer and Mass:** monks and sisters come walking to the five churches from all sides to pray together at 7:00, 12:30, 18:30 and 21:00, and every church has Mass every day, each at its own hour (the info stand says when). During Mass you can sit in a pew and follow along; you can't do anything else in the church then.
- **Something is always going on in the street:** a marching band, a guided tour, joggers, a wedding, a dance group, someone who drops their fruit, a dog on the run, a balloon that got away, a snowball fight when there's snow, a juggler and a painter. You can often lend a hand. People look at their phone, drink, sneeze, stretch and cheer.
- **Play as Jimmy or Joy.** Choose in the menu, and swap whenever you like. In the **wardrobe** each has their own clothes plus sport, rain, winter, Sunday and summer outfits, and the work clothes you earn with a job.
- **Get a job** (Vacancies on your phone, F): deliver newspapers, bring round bread (a tip if it is still warm), water flower pots or pick up litter. You get work clothes and tools, a golden beam shows the next stop, and you are paid at the end of the shift. The work clothes are yours to keep.
- **Snow and hail:** snow settles on the ground, roofs and trees. You leave the grip behind now and then and slip, and you can type `slee` to go sledding. People put up umbrellas when it rains.
- **Explore an 8 × 8 km island.** It has Wonder City, six towns (Maple, Dune, Seaside, Pinewood, Cactus Creek, Meadowbrook), an airport, forests, snowy mountains, a desert, beaches and a jungle island, all connected by highways. The **map** (M) shows everything; places you have visited can be reached in a flash. The round **mini map** (O or 🧭) sits in the bottom-right corner and turns with the camera (a little N marks north). It shows the streets around you and pins for your current task (yellow, pulsing), people who need help (red) and neighbours with a question (white). When the task is off the edge, an arrow on the rim points the way, with the distance. Tap it to open the big map, which shows the same pins.
- **Move around:**
  - Run, sprint, skid, jump, double-jump with a somersault, climb ledges and roll.
  - **Paraglide** from hills: golden sparkles show rising warm air. Fly circles in it to climb.
  - **Jetpack** (J): hold jump in the air to fly up, let go to drift down gently, hold Shift to fly faster. The fuel gauge empties while it fires and refills on the ground. It doesn't fire indoors.
  - Swim. Running tires you out; walk, sit on a **bench** (E) or eat a snack from your backpack to get your energy back.
- **Drive and ride:** cars, bikes, boats, a helicopter and a plane are parked around the island (E).
  - **Your own car:** take out your phone (F) and open **Cars**. The cars stand on the screen in 3D: pick one (family car, city car, sports car, jeep or van) and a color, and a few seconds later it floats down beside you under a bunch of balloons. The game remembers your car: tap **My car** to bring it back anywhere. No calls while driving!
  - **Police, fire brigade and ambulance:** now and then something happens near you in town: a cat stuck in a tree, a rubbish bin on fire, someone who fell off their bike, a lost child, a car that broke down. Call **112** on your phone (or a bystander will after a while) and the right service comes with lights and siren. The crew sorts it out: the ladder goes up for the cat, the hose puts the fire out, paramedics patch people up, an officer walks the child back to their parent. Nobody is ever really hurt. If you tumble after bumping into a car, an ambulance comes to check on you; call when all is quiet and a crew drops by to say hello.
  - **Car damage and garages:** bump into things too hard and your car gets dented (the 🔧 bar shows its condition). A badly damaged car smokes and wobbles, and a wrecked one won't drive. Drive into a bay at a **garage** (one in every town) and stop: the mechanics fix it. Or step out and call **Garage** on your phone: an orange roadside van comes to you.
  - **Thieves (cartoon style):** sometimes a thief grabs a handbag or runs out of a shop with a sack. **Bump into them** to stop them, or call the police. The officer makes them give everything back, and the thief rides off in the patrol car. No weapons, nobody hurt.
  - **Hospital and police station** (in Wonder City), both open: an info desk, waiting room, children's corner, treatment beds, X-ray and pharmacy; a front desk, lost-and-found, offices and a city map.
  - **Buses** stop at every bus stop: stand there and press E to ride along in first person.
  - **Wave** next to a street and a **taxi** comes; ride in the back and press E to ask the driver to stop, or press Q (wave) to go **to the airport**: the taxi drives on, a loading card covers the trip, then it pulls up at the terminal and you step out by the doors.
- **Go inside:** the school, museum, fire station, train station and airport terminal, plus every **shop front**. There are eight kinds of shop: toys, bakery, ice cream, books, greengrocer, pets, flowers and sport. Each shopkeeper gives you a present for your **backpack**.
  - **Bigger inside than outside:** take the **lift** by the entrance (E) to more floors: the mall's shopping floor and food court, the hospital wards, the museum's gallery and space hall with a rocket, classrooms, the airport's departure gates, offices, the firefighters' dorm with a fire pole, and an upstairs floor in every shop.
  - **Talk to staff** (E when you're close): ask what they do, get a tip, or hear a joke.
  - **Skyscrapers:** walk through the **revolving door** of any downtown tower into a huge company lobby (a bank, a phone company, a tech company, an insurer or a TV station). Inside: a 16 m high atrium with glass walls onto the real city, escalators to the mezzanine, reception desks, security gates, a lift bank, a café and the company's own corner. The lift goes to the offices and the sky lounge.
  - **Portals:** every town has a portal tower. Take its lift to **Roof (portal)** and walk into the swirling ring to travel to any town. Down again: the lift hut, or jump and glide!
  - **Flying:** at the airport, ask the staff "I'd like to fly!" and choose a town (or a sightseeing round trip). Walk around the cabin, sit down (E), use the toilet, chat with the crew, and watch the clouds go by until you land.
- **Getting in and out** is animated: you walk to the car door and climb in, and you step through doors into and out of buildings.
- **Your own home** (look for the yellow door and the HOME mailbox in Wonder City): a house with a garden and a swing. Inside are a living room, a kitchen with Mum or Dad (ask for something to eat, a story, or go to bed), and real stairs to your bedroom, the bathroom and a playroom with a ball pit.
- **Lifts:** the doors slide open, you step in, and you see yourself in the lift car while the display counts the floors. Then the doors open on the new floor.
- **Ask for things:** in every shop and building, staff can help you. Get bread at the bakery, an ice cream, a book, a check-up at the hospital, a lost teddy at the police station, or a drink on the plane.
- **Talk to anyone** in the street (E): ask how they are, ask the way (they point and say how far), or dance together. People react to you: they look up at your jetpack, hop aside when you sprint past, and come over to help when you fall.
- **Flying:** press 📷 during a flight to watch your plane from outside. Look out of the window to see the wing and the land below. Passengers buckle up for take-off and landing, and you hear the engines roar and the chime before each announcement.
- **Cleaning crews:** garbage trucks empty the wheelie bins and take the rubbish to the recycling centre and landfill. A sweeping machine and street sweepers keep the pavements clean.
- **Money 🪙:** your coins are shown under the clock (you start with 50).
  - **Earn:** pick up coins glinting in parks and on pavements, catch thieves, call for help when someone needs it, ask for pocket money at home, and save at the Wonder Bank (your savings grow a little every morning).
  - **Spend:** shops, cars, taxis and buses, plane tickets, and the garage.
  - **Bank:** pay in and take out at the bank counter; the 🏦 Bank app on your phone shows your statement. Short of coins? Buses and taxis let you ride free and the garage still helps: nobody gets stuck.
- **Web powers** (touch the giant spider web with the friendly spider in the big city park): web shooters on your wrists (U switches them on/off).
  - **Swing:** hold X to shoot a line at the nearest building ahead and above (out in the open it catches the sky) and swing through the city; let go to fly on, and shoot again before you land. Space + X reels you up the line, onto roofs.
  - **Tricks:** in the air, Z: a somersault, with ← → a pirouette, ↓ a backflip, ↑ a superhero dive. Tricks and big swings in a row multiply (×2, ×3…); landing banks the points. Every 500 points pays 5 coins.
  - **Help:** aim at a thief on the run and press X to web them to a stop; lower a cat out of its tree to its child; smother a bin fire in web. Now and then a balloon floats away from a child or a kitten gets stuck on a roof (look for the golden glow): fetch it and bring it back.
  - **People react:** they look up as you swing by, gasp "Ooooh!", clap, wave and take photos.
- **Quests** (on your phone): 51 quests with a sticker and coins for each (including one for every way of helping a neighbour): visit 3 or all 7 towns, ride the roller coaster and all six rides, adopt a pet, decorate your room, borrow a library book, give a present, have a dance party, stop a thief, call 112 for someone, travel through a portal, fly, get a car, save 100 coins, try first person. Two are little adventures:
  - **The lost teddy:** now and then a crying child stands in a park near you. A golden glow shows where their teddy lies; walk over it to pick it up and bring it back (E).
  - **Golden eggs:** five are hidden round the fun park.
- **Neighbours who need you** (❗ above their head, E to talk): twelve residents with their own home, daily routine and life story (Oma Truus, Opa Henk, Mevrouw Yilmaz, Lisa, Zuster Maria …). They're out and about in the day, at home in the evening, and throw a street party when the neighbourhood is doing well. Fourteen kinds of help:
  - walk Oma Truus home with her shopping, help someone cross the road, carry a heavy box, show the way to the park or the square;
  - help choose something in a shop, find Lisa's lost dog, fetch a pump for a flat tyre, pick up litter, water the plants, bring Zuster Maria's soup to Meneer Jansen;
  - keep a lonely neighbour company, read to Opa Henk, comfort a sad child, and help two neighbours make up after a quarrel.
- **😊 Feeling good and 🏘️ the neighbourhood** (two bars top right): helping makes you feel good (your explorer smiles more) and the neighbourhood stronger (people greet you more). Walking past someone in trouble without calling 112 makes both drop a little.
- **Thieves are people too:** when you stop a thief you know, you choose: call the police, forgive (they give it back and say sorry, and the owner forgives too), or let them make it right. Ask "why do you do this?" to hear their story. Every thief remembers what you chose; forgive or help them enough and they change, stop stealing and start helping. At 7, 77 and 100 times forgiven, there's a word about it. If a thief gets away, the owner is sad: comfort her, tell her why it happened, and she can forgive.
- **When it happens to you:** now and then a pickpocket takes a few coins from your pocket and runs. Catch up and you choose, as with any thief (you always get your coins back). If they get away, you choose too: report it (the police find them and bring your coins back), forgive (later they come back, give it back and say sorry), or say you're still angry. That's allowed: forgiving is a choice you can still make later.
- **After each choice** a card shows ⚖️ justice, ❤️ mercy and ✝️ how the two come together, with a "📖 Did you know…" from the Bible or Church history (always with its source) and how the same value shows up in another tradition.
- **Sharing texts:** Meneer Cohen (Jewish), Mevrouw Yilmaz (Muslim), Mei (Buddhist) and Meneer Jansen (humanist) like to share something from their faith or view. You share a Bible text first, they share theirs on the same theme. No debate, no winner; the pair goes in the 📒 quote book in your backpack.
- **🏘️ Neighbourhood app** (in the phone): everyone you know and how you helped them, every thief and what you decided, the **Society Lab** (choose what the world believes about people and how it answers theft, run a year and see safety, trust, wellbeing and how many people changed, as a chart and a table; with presets for a Christian, Jewish, Islamic, Buddhist and humanist accent, the rule of law and restorative justice), the perspectives behind them, and a timeline of every "Did you know" you've found.
- **Your pet:** at the pet shop, ask for a dog or a cat (🪙25) and choose its name. It follows you everywhere, into buildings too, and sits next to you in the car (in the basket on the bike). Press E next to it to stroke it, give it a bone or a snack from your backpack, and throw your ball: the dog brings it back.
- **Decorate your room:** the shops sell things for your room ("something for my room"): posters at the toy and book shops, a plant and fairy lights at the florist, a fish tank at the pet shop, a lamp, bean bag and rug at the mall, a bookcase, a giant teddy and a planet mobile. At home, glowing spots in your bedroom show where things can go: stand on one and press E to choose (or swap, or clear it). Ask Mum or Dad to paint your walls.
- **First person** (C, 👁️, or zoom all the way in): see the world through your explorer's own eyes, at a child's height. Look down and you see your own body; walk and the view bobs gently; A and D step sideways. In a car you sit behind the wheel: hood, pillars, roof, mirror, glowing gauges with a moving speedometer needle, and your hands on a steering wheel that turns as you steer. The helicopter and plane have a cockpit with a stick or yoke; on a bike you see the basket and handlebars; on the roller coaster you sit in the front car. Zoom out (or press C) to see yourself again. The game remembers your choice.
- **Your home on the map:** the map marks it with a golden 🏠 that is always there, and every place has its own little picture (🏙️ towns, 🏛️ museum, 📚 library, 🎢 fun park …).
- **Fun park** (south-west of Wonder City, at the end of its own road): a big gate, flags and lights along the avenue, food stands, a fountain, picnic tables and lots of visitors. Ride everything (E at the ride's sign, 🪙3, free if you're short of coins):
  - **Roller coaster:** wait for the train in the station, climb the lift hill, then whoosh down the drops (everyone's arms go up).
  - **Ferris wheel** with open gondolas and a view over the whole park, **carousel** with bobbing horses, **swing ride**, **drop tower** (up slowly… and down!).
  - **Bumper cars:** you steer yourself. Bump!
- **Library ("bieb")** in Wonder City: wall-to-wall bookcases with a rolling ladder, reading tables with green lamps, computers, and a story corner with bean bags. Ask the librarian to borrow a book (free), read you a story, tell you something amazing or a riddle. And no running: "Ssst!" 🤫
- **Dance party** (B): four dance moves, confetti and a little tune. People nearby dance along or clap.
- **Livelier people:** neighbours stop to wave when they pass each other (kids high-five), shop customers go to the counter to pay, staff say hello when you come in, families picnic in the parks and kids fly kites.
- **Moving vehicles:** cars, buses and trucks lean in corners and dip their nose when braking, emergency vehicles steer their front wheels, cyclists lean into turns, and the garbage truck's lifter rides up to tip each bin.
- **Loading:** a new start-up screen (sky, clouds, skyline, traffic and a runner on the progress bar), and going in or out of places closes a cartoon circle on your explorer and opens it again at the other side.
- **Every town is different:** a forest town with a giant treehouse, a desert town with a bazaar, a seaside town with a funfair and Ferris wheel, a pine-forest town with a castle, a wild-west town with a saloon, and a farm village with cows and sheep. Each has its own street plan, houses and trees. In the backpack you can hold things, eat and drink, throw the ball (walk over it to pick it up) or give presents to people.
- **A living town:**
  - **People:** walk to work, shops, parks and home, chat with emoji bubbles, wave at you, ride bikes, take buses and taxis, and walk dogs.
  - **Kids:** play catch and tag.
  - **On the squares:** a street musician with listeners, an ice cream cart with a queue, a balloon seller, and a living statue that winks when you come close.
  - **Animals:** ducks paddle on park ponds, pigeons flutter off when you come close, and flocks and seagulls circle overhead.
  - **Air traffic:** airliners cross the sky. At the airport they land, taxi to a free gate and park nose-in at a jet bridge; later a tug pushes them back, they taxi to the runway, wait until it is clear and take off.
- **The airport:** four gate stands with jet bridges, floodlight masts, the control tower, a spinning radar, a fire station with a striped watch tower, approach-light towers and two hangars you can walk into (one with an airliner being serviced). Ground crew are at work everywhere: cleaners with carts, technicians in hard hats, baggage handlers, a marshaller who waves each plane in, the fire crew and airport staff. Around the planes stand fuel trucks, catering trucks and belt loaders, and a baggage train loops along the terminal.
  - **Inside the terminal:** check-in desks with a baggage belt, shops, the security line with scanner arches, and the gate lounge with a big window onto the apron, a gate desk, a café and a play corner.
  - **Shopping mall** next to the terminal: ten shops, a fountain, a food court, and upstairs (take the stairs) an arcade, a soft-play corner and the cinema. You get a present on the way in.
  - **Bumps:** running into people startles them; bump someone with your car and they fall over like in a cartoon, then get up with a thumbs-up. Run into a car and *you* tumble (stars, no harm ever).
- **Sky and weather:** a 30-minute day-night cycle (T pauses it, L jumps to day or night), plus sun, clouds, rain, fog and rainbows.
- **Sound everywhere, all synthesized** (no audio files, works offline):
  - Footsteps that match the ground, plus jumps, flips, landings, splashes, the glider and its wind, panting when tired, and cartoon bonks.
  - Engines that rise with speed (car, boat, helicopter, plane), passing traffic, bus doors, taxi horns and bike bells.
  - People babble along with their speech bubbles (kids higher, laughs as giggles). Dogs, ducks, pigeons, songbirds by day, crickets at night and seagulls by the sea.
  - Wind, rain, waves, fountains, the hum of town and crowd murmur.
  - Gentle generated music that changes by day, night, indoors and while gliding.
  - Splashes, sparkles and hearts as visual effects.

  The first click or key press starts the sound (a browser rule).

- **Five real churches** ⛪: Sint-Baafs (Gent), the cathedral of Antwerp, Notre-Dame (Paris), St Peter's and St John Lateran (Rome), each built after the real church, outside and in.
  - **Inside:** sunlight falls through the windows in beams with dust in them, the stained glass paints coloured light on the floor, candles flicker, the marble floor mirrors the vaults (high/ultra), and the real masterpieces hang in gilt frames under picture lights: the Ghent Altarpiece, Rubens' *Raising* and *Descent from the Cross*, the Pietà and more.
  - **A priest** by the door welcomes you; ask him about the church. Light a candle at a candle stand.
  - **The "museum of God":** press E at the info stand or at an artwork. Story, what you see, art (zoom right into the paintings), faith, did you know, and **the real church online**: the link only opens after a grown-up answers a times-table question.
  - Quest: visit all five.
- **Light inside every building:** rooms with windows have real openings in the walls. By day the sun shines in low and paints window-shaped patches on the floor, with beams and dust in the sunny windows. Sky light comes in through the panes, and the sunlit floor lifts the ceiling. At night the lamps carry the room in warm light and the windows go dark. Big halls (museum, hospital, station, terminal, mall) get a softly mirroring floor on high and ultra. Paintings and notices never hang in front of a window.
- **City models:** cars have curved bodies with panel gaps, real glass with seats, a dashboard and a driver behind it, lamps with bowls and lenses, doors that open, spoked wheels with tyres and brake discs, and metallic paint under a clear coat that mirrors the street. At night their headlamps light the road. Police cars, ambulances, fire engines, buses, taxis, garbage trucks and bikes are built the same way. Trees have a trunk with bark, boughs and thousands of leaves that let the sun through and tremble in the wind: planes, oaks, birches, firs, palms, jungle giants and saguaros, and the huge treehouse tree. Street trees stand in an iron grate. Lampposts, traffic lights, benches and bins have their real parts, and bus shelters have a timetable, a map, departure times, a bench and a poster that lights up.
- **Your reflection:** walk or drive past a glass front and you see yourself in it (medium quality and up).
- **Streets and parks:** pavements of worn slabs with a strip of clinkers, granite kerbs that slope down at crossings, tactile paving, drains and manhole covers. Parks have gravel paths, flower beds, hedges, a playground, picnic tables and ponds with reeds and water lilies. The grass has blades, daisies and buttercups that move in the wind and bend away from your feet.
- **Buildings:** downtown has eight kinds of skyscraper after real ones: art deco limestone with a needle, a glass tower with a slanted top, a round one, a bronze slab, one held up by a white steel lattice, one with rippling balconies, a terracotta one with a heavy cornice and one that twists. Look through the windows and you see rooms with depth: desks, bookshelves, plants, curtains, and goods in the shops. The glass mirrors the sky and the skyline, and at night the offices light up. Streets have brick buildings with fire escapes, town houses with iron balconies and slate roofs, and flats with glass balconies; houses have dormers, shutters, gutters and panelled doors.
- **Getting into a car:** walk up to it and press E. The front door on your side swings open, you duck in and slide onto the seat, and the door swings shut behind you. Getting out works the same way in reverse.

### Secret (spoiler!)

Every park hides a little ring of standing stones with a glowing crystal floating above it. Jump three times in a row on the flat stone in the middle and you get a **lightsaber**. With it out, Q (wave) swings it; K switches it on and off once you've found it. Doing the three jumps again puts it away, and the next time it comes back in a new color. It's a toy: swings only make a whoosh and sparkles. The game remembers that you found it.

**Lightsaber show.** With the saber on, Z (⭐ on touch screens) does a trick: twirl it in your fist; ← or → + Z a pirouette; ↑ + Z throw it up spinning and catch it; ↓ + Z a figure of eight; jump + Z a somersault. Tricks close together make one show, and a mix of different tricks is worth more than the same one again. People nearby come over to watch (those on a bench watch from there), go "Ooh!" at your tricks and, when the show is over, clap and toss you coins: the more people, the more coins (up to 30 a show). Everyone tips once every 90 seconds, so a new crowd pays best; with nobody watching you get a hint to find an audience.

In dev mode the bottom-right overlay shows performance and streaming stats. The browser console has `__dev` helpers, e.g. `await __dev.tp(x, z)` to teleport.

## Project layout

```
src/
  main.ts          bootstrap and system order
  core/            Engine, EventBus, Prompts, StateMachine, Input, TouchInput, Controls (choices), Physics, SaveSystem,
                   AssetRegistry, CameraRig, I18n, Random, MathUtils
  entities/        Player, PlayerActions (stamina, roll, wave, sit), Locomotion, AvatarFactory,
                   AvatarAnimator, ItemModels, Mantle, LedgeProbe, Jetpack, Lightsaber, Sled,
                   JoyModel, Wardrobe + ClothesModel (outfits), JobModels, RemotePlayer (a friend)
    glider/        GliderFlight, GliderRig, GliderModel, ThermalField
    vehicles/      Vehicle, Boat, Aircraft, VehicleManager, VehicleModels, CraftModels,
                   TransitModels (bus, taxi), CabinModels (passenger views), AirlinerModel
    npc/           Pedestrian, NpcModel/Renderer, SidewalkNav, CrowdPlanner, CrowdSocial, CrowdPlay,
                   CrowdReactions, TransitRiders, Dogs, SpeechBubbles
    birds/         BirdMesh, Ducks
  interiors/       InteriorKit, InteriorPeople, Entrances, RoomTextures, RoomLight, rooms/ (School, Museum,
                   FireStation, Hall, Shops, Terminal, Mall, Church + ChurchLight + ChurchTextures)
  systems/         Traffic (+ TrafficRender, TrafficTransit), TransitRide, Pedestrians, Birds,
                   AirTraffic, AirportLife, Atmosphere, Weather, Interiors, Seats, Backpack,
                   WorldMap, MiniMap, SaberSecret, SaberShow, Jobs, Phone, Multiplayer,
                   MenuStage (scene behind the menu), Story, Minigames, Racing, DriveScore, RideAlong,
                   Buddy, ChurchHours, AlpsLife, StreetEvents
    story/         the story and the missions as data (nodes with choices), people, props
    play/          the ten small games and their card
    street/        what happens in the street, one by one
  audio/           AudioEngine (buses, listener, limiter), Synth (tones, noise, loops), Sfx, Voices, Music
  systems/sound/   PlayerSounds, WorldSounds (driven by systems/SoundSystem)
  net/             playing together: Signal (finding each other), Link (WebRTC, address), Session, protocol (checks)
  effects/         BumpStars, DustPuffs, ThermalSparkles, Bursts (splash, sparkles, hearts), SoftPoints
  render/          Graphics, CloudDome, NightSky, Precipitation, SnowCover, Rainbow, ProceduralTextures,
                   GroundTextures (paving), PlayerMirror (you in the glass), FigurePortraits,
                   PhoneModel + PhoneStage (the phone in 3D),
                   SurfaceLayers, CharacterShading, Finish (paint, glass, metal, lettering),
                   Foliage (leaves, bark), Parts (building models from finished parts)
  world/           WorldGenerator, ChunkManager, Chunk, ChunkGen, BiomeMap, Terrain, terrain.worker,
                   Vegetation, Trees, PropField, Grass, Water, PropColliders, …
    roads/         RoadNetwork (town grids, highways, traffic graph)
    city/          CityManager, SiteBuild, CityLayout, Blocks, Buildings, Landmarks, Parks,
                   Waterfront, Airport, Streets, MeshBuilder, CityMaterials, FacadeAtlas,
                   FacadeShader (glass, rooms, walls, stone), FacadeKit, Skyscrapers, Midrises,
                   Pavement (kerbs, corners, drains), ParkAssets (playground, flowers, hedges)
  ui/              HUD, GameMenu, SettingsRows, TogetherPage, PhonePanel, Meter, KeyList, LoadingScreen, BackpackPanel, map/ (MapBaker, MapView, MapGoals),
                   icons, dom, styles.css, overlays.css, adventure.css
  config/          gameplay, world, sites, city, places, items, biomes, palette, i18n/en|nl.json
  dev/             DevTools (dev builds only)
```

Design decisions are recorded in [DECISIONS.md](DECISIONS.md).

## Credits

Ground textures (1K JPG, CC0 public domain) from Poly Haven: `asphalt_02` (roads), `aerial_grass_rock` (grass), `coast_sand_01` (sand) and `rock_face` (rock). If a file is missing, the game falls back to its own procedural textures. Pavements, clinkers and gravel are generated by the game.

Wall textures (1K JPG, CC0 public domain) from [ambientCG](https://ambientcg.com): `Bricks105`, `PaintedPlaster017` and `Concrete034`, in `public/textures/facade_*`. They cover the plain wall of brick, stucco and concrete facades; frames, sills and shutters stay drawn by the game.

The movements of the explorer and the people are motion capture (CC0 public domain): the [Universal Animation Library](https://quaternius.com/packs/universalanimationlibrary.html) by Quaternius and [KayKit Character Animations](https://kaylousberg.itch.io/kaykit-character-animations) by Kay Lousberg. `scripts/bake-explorer-moves.mjs` converts them once into `public/anim/explorer-moves.json` (324 KB); the original packs are not shipped.

Church artworks (eight files from Wikimedia Commons: public domain, plus a CC BY-SA 3.0 photo of Notre-Dame's north rose by Julie Anne Workman and a CC BY 2.0 photo of the Pietà by Sonse) are listed with author, licence and source in [public/art/churches/CREDITS.md](public/art/churches/CREDITS.md); `scripts/fetch-church-art.ps1` fetches them again. The churches themselves are modelled in code, not downloaded.

Everything else is generated in the browser, in layers: building facades get a colour atlas plus a relief atlas (normal map and baked shadow in window reveals, under sills and in mortar), weathering (dirty plinth, rain streaks, stains per building) and a room with depth behind every window (furniture, blinds, curtains, lamps at night) under glass that mirrors the sky and the skyline. Roads, pavements and flat roofs get a large world-space variation layer (`render/SurfaceLayers.ts`) so the tiling never shows.

Characters share one shading layer (`render/CharacterShading.ts`): skin that lets light scatter a little (a soft, warm edge between light and shade), fabric relief for cotton, denim, knitwear, hair and leather that fades out with distance, and a soft rim of sky light so people stand out from the background. Heads, hands, shoes and hair are sculpted in code (`entities/BodyShapes.ts`), and faces are painted in the shader (`render/FaceShading.ts`): eyes with an iris, brows, lips, freckles, stubble and wrinkles. The explorer has a real skeleton: its trouser legs, sleeves and arms are one skinned surface each, so knees, elbows and hips bend smoothly, with shade baked into the creases. It stands, walks, jogs, sprints, jumps, swims, sits, dances, waves and cheers with motion capture, blended by speed and kept in step with its feet; leaning into turns, looking around and the stunts (web-swinging, jetpack, glider, salto) are added on top in code. Everyone else in the city moves with motion capture too: people walk, jog, stand, talk, sit and dance with captured moves, each with their own way of walking, and their feet keep pace with the ground. Their arms, legs, skirts and robes bend smoothly as well.
