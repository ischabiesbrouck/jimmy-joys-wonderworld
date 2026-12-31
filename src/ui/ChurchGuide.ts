import { CHURCH_ART_BASE, type ChurchArt, type ChurchDef } from '../config/churches';
import type { I18n, StringKey } from '../core/I18n';
import { el, iconButton } from './dom';
import { ParentGate } from './ParentGate';
import { hoursText } from '../systems/ChurchHours';

export type GuideTab = 'story' | 'see' | 'art' | 'faith' | 'fact' | 'online';

const TABS: ReadonlyArray<[GuideTab, StringKey]> = [
  ['story', 'churchTabStory'],
  ['see', 'churchTabSee'],
  ['art', 'churchTabArt'],
  ['faith', 'churchTabFaith'],
  ['fact', 'churchTabFact'],
  ['online', 'churchTabOnline'],
];

/**
 * The church's "museum of God": its story, what you see inside, what
 * Christians believe here, a "did you know", the real artworks (open one
 * and zoom right into it: wheel or pinch to zoom, drag to look around),
 * and the real church online, behind a grown-up check.
 */
export class ChurchGuide {
  readonly root: HTMLDivElement;
  private readonly title: HTMLHeadingElement;
  private readonly place: HTMLParagraphElement;
  private readonly hours: HTMLParagraphElement;
  private readonly tabs: HTMLDivElement;
  private readonly body: HTMLDivElement;
  private readonly gate: ParentGate;
  private readonly i18n: I18n;
  private def: ChurchDef | null = null;
  private tab: GuideTab = 'story';
  private viewing: number | null = null;
  private onClose: (() => void) | null = null;
  /** Stops the art viewer's window listeners. */
  private stopViewer: (() => void) | null = null;
  /** Opens a URL (window.open by default; swapped in tests). */
  openUrl: (url: string) => void = (url) => {
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  constructor(parent: HTMLElement, i18n: I18n) {
    this.i18n = i18n;
    this.root = el('div', 'cpanel church-guide', parent);
    this.root.hidden = true;
    this.root.setAttribute('role', 'dialog');
    const card = el('div', 'cpanel__card church-guide__card', this.root);
    const head = el('div', 'cpanel__head', card);
    const titles = el('div', 'church-guide__titles', head);
    this.title = el('h2', 'cpanel__title', titles);
    this.place = el('p', 'church-guide__place', titles);
    this.hours = el('p', 'church-guide__hours', titles);
    const close = iconButton('map-btn cpanel__close', 'close', i18n.t('churchClose'), true, head);
    close.addEventListener('click', () => this.closeAndNotify());
    this.tabs = el('div', 'cpanel__tabs', card);
    this.tabs.setAttribute('role', 'tablist');
    for (const [id, key] of TABS) {
      const b = el('button', 'cpanel__tab', this.tabs);
      b.type = 'button';
      b.dataset.tab = id;
      b.setAttribute('role', 'tab');
      b.textContent = i18n.t(key);
      b.addEventListener('click', () => {
        this.tab = id;
        this.viewing = null;
        this.render();
      });
    }
    this.body = el('div', 'cpanel__body church-guide__body', card);
    this.gate = new ParentGate(this.root, i18n);
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  /** Open on a church; `art` opens that artwork straight in the viewer. */
  open(def: ChurchDef, onClose: () => void, tab: GuideTab = 'story', art: number | null = null): void {
    this.def = def;
    this.onClose = onClose;
    this.tab = art !== null ? 'art' : tab;
    this.viewing = art;
    this.title.textContent = `${def.emoji} ${this.i18n.t(def.name)}`;
    this.place.textContent = this.i18n.t(def.place);
    this.hours.textContent = hoursText(def.id, (key) => this.i18n.t(key));
    this.root.hidden = false;
    this.render();
  }

  close(): void {
    this.stopViewer?.();
    this.stopViewer = null;
    this.gate.close();
    this.root.hidden = true;
    this.onClose = null;
  }

  dispose(): void {
    this.close();
    this.gate.dispose();
    this.root.remove();
  }

  private closeAndNotify(): void {
    const cb = this.onClose;
    this.close();
    cb?.();
  }

  private t(key: StringKey): string {
    return this.i18n.t(key);
  }

  private render(): void {
    const def = this.def;
    if (!def) return;
    this.stopViewer?.();
    this.stopViewer = null;
    for (const b of Array.from(this.tabs.children) as HTMLButtonElement[]) {
      const on = b.dataset.tab === this.tab;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-selected', String(on));
    }
    this.body.replaceChildren();
    if (this.tab === 'art') {
      if (this.viewing !== null && def.art[this.viewing]) this.viewer(def.art[this.viewing] as ChurchArt);
      else this.gallery(def);
      return;
    }
    if (this.tab === 'online') {
      el('p', 'cpanel__p', this.body).textContent = this.t('churchOnlineIntro');
      const list = el('div', 'church-guide__links', this.body);
      for (const link of def.links) {
        const row = el('div', 'church-guide__link', list);
        el('span', 'church-guide__link-label', row).textContent = this.t(link.label);
        el('span', 'church-guide__link-url', row).textContent = new URL(link.url).hostname;
        const b = el('button', 'map-btn map-btn--primary', row);
        b.type = 'button';
        b.textContent = this.t('churchOnlineButton');
        b.addEventListener('click', () => this.gate.open(() => this.openUrl(link.url)));
      }
      return;
    }
    const key = this.tab === 'story' ? def.story : this.tab === 'see' ? def.see : this.tab === 'faith' ? def.faith : def.fact;
    for (const para of this.t(key).split('\n\n')) el('p', 'cpanel__p church-guide__text', this.body).textContent = para;
  }

  /** The artworks as cards; open one to zoom in. */
  private gallery(def: ChurchDef): void {
    const grid = el('div', 'church-guide__gallery', this.body);
    def.art.forEach((art, i) => {
      const card = el('button', 'church-guide__art', grid);
      card.type = 'button';
      const img = el('img', 'church-guide__thumb', card);
      img.loading = 'lazy';
      img.alt = this.t(art.title);
      img.src = `${CHURCH_ART_BASE}${art.file}`;
      el('strong', 'church-guide__art-title', card).textContent = this.t(art.title);
      el('span', 'church-guide__art-meta', card).textContent = `${art.artist} · ${art.year}`;
      card.addEventListener('click', () => {
        this.viewing = i;
        this.render();
      });
    });
  }

  /** Full view of one artwork with zoom (wheel, pinch, buttons) and drag to pan. */
  private viewer(art: ChurchArt): void {
    const top = el('div', 'church-guide__viewer-bar', this.body);
    const back = iconButton('map-btn', 'back', this.t('churchArtBack'), true, top);
    back.addEventListener('click', () => {
      this.viewing = null;
      this.render();
    });
    const zoomOut = iconButton('map-btn map-btn--icon', 'minus', this.t('churchZoomOut'), false, top);
    const zoomIn = iconButton('map-btn map-btn--icon', 'plus', this.t('churchZoomIn'), false, top);
    const fit = el('button', 'map-btn', top);
    fit.type = 'button';
    fit.textContent = this.t('churchZoomReset');

    const stage = el('div', 'church-guide__stage', this.body);
    const img = el('img', 'church-guide__full', stage);
    img.alt = this.t(art.title);
    img.draggable = false;
    const status = el('p', 'church-guide__loading', stage);
    status.textContent = this.t('churchArtLoading');
    img.addEventListener('load', () => {
      status.remove();
      reset();
    });
    img.addEventListener('error', () => {
      status.textContent = this.t('churchArtMissing');
    });
    img.src = `${CHURCH_ART_BASE}${art.file}`;

    const cap = el('div', 'church-guide__caption', this.body);
    el('strong', '', cap).textContent = this.t(art.title);
    el('span', '', cap).textContent = ` · ${art.artist} · ${art.year} · ${art.license}${art.credit ? ` · ${art.credit}` : ''}`;
    el('p', 'cpanel__note', this.body).textContent = this.t('churchZoomHint');

    // Zoom and pan: a transform on the image, kept inside the stage.
    let scale = 1;
    let minScale = 1;
    let tx = 0;
    let ty = 0;
    const apply = (): void => {
      const sw = stage.clientWidth;
      const sh = stage.clientHeight;
      const w = img.naturalWidth * scale;
      const h = img.naturalHeight * scale;
      tx = w <= sw ? (sw - w) / 2 : Math.min(0, Math.max(sw - w, tx));
      ty = h <= sh ? (sh - h) / 2 : Math.min(0, Math.max(sh - h, ty));
      img.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
    };
    const reset = (): void => {
      if (!img.naturalWidth) return;
      minScale = Math.min(stage.clientWidth / img.naturalWidth, stage.clientHeight / img.naturalHeight);
      scale = minScale;
      apply();
    };
    const zoomAt = (factor: number, cx: number, cy: number): void => {
      const next = Math.min(minScale * 12, Math.max(minScale, scale * factor));
      tx = cx - (cx - tx) * (next / scale);
      ty = cy - (cy - ty) * (next / scale);
      scale = next;
      apply();
    };
    const centre = (): [number, number] => [stage.clientWidth / 2, stage.clientHeight / 2];
    zoomIn.addEventListener('click', () => zoomAt(1.5, ...centre()));
    zoomOut.addEventListener('click', () => zoomAt(1 / 1.5, ...centre()));
    fit.addEventListener('click', reset);
    stage.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = stage.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });
    // Pointers: one drags, two pinch.
    const pts = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    stage.addEventListener('pointerdown', (e) => {
      stage.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2) {
        const [a, b] = [...pts.values()] as [{ x: number; y: number }, { x: number; y: number }];
        pinch = Math.hypot(a.x - b.x, a.y - b.y);
      }
    });
    stage.addEventListener('pointermove', (e) => {
      const prev = pts.get(e.pointerId);
      if (!prev) return;
      const cur = { x: e.clientX, y: e.clientY };
      pts.set(e.pointerId, cur);
      if (pts.size === 1) {
        tx += cur.x - prev.x;
        ty += cur.y - prev.y;
        apply();
      } else if (pts.size === 2) {
        const [a, b] = [...pts.values()] as [{ x: number; y: number }, { x: number; y: number }];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const r = stage.getBoundingClientRect();
        if (pinch > 0) zoomAt(d / pinch, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
        pinch = d;
      }
    });
    const up = (e: PointerEvent): void => {
      pts.delete(e.pointerId);
      pinch = 0;
    };
    stage.addEventListener('pointerup', up);
    stage.addEventListener('pointercancel', up);
    const onResize = (): void => reset();
    window.addEventListener('resize', onResize);
    this.stopViewer = () => window.removeEventListener('resize', onResize);
  }
}
