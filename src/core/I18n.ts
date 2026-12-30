import enAdventure from '../config/i18n/adventure.en.json';
import nlAdventure from '../config/i18n/adventure.nl.json';
import enChurches from '../config/i18n/churches.en.json';
import nlChurches from '../config/i18n/churches.nl.json';
import enCommunity from '../config/i18n/community.en.json';
import nlCommunity from '../config/i18n/community.nl.json';
import enBase from '../config/i18n/en.json';
import nlBase from '../config/i18n/nl.json';

export type Lang = 'en' | 'nl';
// The neighbourhood (helping, forgiving, the Society Lab, faith facts and quotes) and the
// five real churches (their stories, art and links) have their own tables; so do driving, the race track, games and the story.
const en = { ...enBase, ...enCommunity, ...enChurches, ...enAdventure };
type Dictionary = typeof en;
export type StringKey = keyof Dictionary;

// Typing nl as Dictionary makes the compiler flag any key missing from the Dutch table.
const TABLES: Record<Lang, Dictionary> = { en, nl: { ...nlBase, ...nlCommunity, ...nlChurches, ...nlAdventure } };

/** Tiny translation helper. The full language picker arrives with Parent Settings (Phase 7). */
export class I18n {
  lang: Lang;

  constructor(lang?: Lang) {
    this.lang = lang ?? I18n.detect();
  }

  static detect(): Lang {
    const nav = typeof navigator !== 'undefined' ? navigator.language.toLowerCase() : 'en';
    return nav.startsWith('nl') ? 'nl' : 'en';
  }

  t(key: StringKey): string {
    return TABLES[this.lang][key] ?? TABLES.en[key] ?? key;
  }
}
