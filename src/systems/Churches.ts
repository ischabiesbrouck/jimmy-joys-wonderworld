import { CHURCHES, type ChurchDef, type ChurchId } from '../config/churches';
import type { Engine, GameSystem } from '../core/Engine';
import type { SaveProvider } from '../core/SaveSystem';
import { ChurchGuide } from '../ui/ChurchGuide';

const IDS: ReadonlySet<string> = new Set(CHURCHES.map((c) => c.id));

/**
 * The five real churches as places to visit: going in counts a visit (the
 * quest "visit all five churches"), and E at the info stand, an artwork or
 * the priest's "tell me about this church" opens the church's guide (the
 * game pauses meanwhile, like the map). Lighting a candle says a quiet word.
 */
export class Churches implements GameSystem {
  private readonly engine: Engine;
  private readonly guide: ChurchGuide;
  private readonly visited = new Set<ChurchId>();
  private readonly offs: Array<() => void>;
  private current: ChurchDef | null = null;

  constructor(engine: Engine) {
    this.engine = engine;
    this.guide = new ChurchGuide(engine.uiRoot, engine.i18n);
    const ev = engine.events;
    this.offs = [
      ev.on('interior:changed', ({ inside, key }) => {
        const id = inside && key?.startsWith('church:') ? key.slice(7) : null;
        this.current = id && IDS.has(id) ? (CHURCHES.find((c) => c.id === id) ?? null) : null;
        if (!this.current) {
          if (this.guide.isOpen) this.closeGuide();
          return;
        }
        const first = !this.visited.has(this.current.id);
        this.visited.add(this.current.id);
        if (first) ev.emit('ui:toast', { icon: 'pin', text: 'churchVisited' });
        ev.emit('church:visited', { id: this.current.id, count: this.visited.size });
      }),
      ev.on('interior:exhibit', ({ id }) => {
        const def = this.current;
        if (!def) return;
        if (id === 'info') this.openGuide(def, null);
        else if (id.startsWith('art:')) this.openGuide(def, Number(id.slice(4)));
        else if (id.startsWith('candle:')) ev.emit('ui:toast', { icon: 'hand', text: 'churchCandleLit' });
      }),
    ];
  }

  update(): void {
    // Esc (the engine leaves the paused state) closes the guide too.
    if (this.guide.isOpen && !this.engine.states.is('map')) this.closeGuide();
  }

  saveProvider(): SaveProvider {
    return {
      collect: () => ({ visited: [...this.visited] }),
      apply: (data) => {
        const list = (data as { visited?: unknown } | null)?.visited;
        if (!Array.isArray(list)) return;
        for (const id of list) if (typeof id === 'string' && IDS.has(id)) this.visited.add(id as ChurchId);
      },
    };
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.guide.dispose();
  }

  private openGuide(def: ChurchDef, art: number | null): void {
    this.engine.input.releasePointer();
    if (!this.engine.states.is('map')) this.engine.states.transition('map');
    this.guide.open(def, () => this.closeGuide(), 'story', art);
  }

  private closeGuide(): void {
    this.guide.close();
    if (this.engine.states.is('map')) this.engine.states.transition('playing');
  }
}
