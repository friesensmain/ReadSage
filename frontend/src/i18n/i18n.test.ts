import { beforeEach, describe, expect, it } from 'vitest';
import { LANGUAGE_CODES, LANGUAGES, dictionaries, en, translate } from '@/i18n';
import {
  detectBrowserLanguage,
  isLanguageCode,
  languageMeta,
  resolveInitialLanguage,
} from '@/i18n/languages';
import { THEME_IDS, applyTheme, useUiStore } from '@/stores/ui';

const englishKeys = Object.keys(en).sort();
const otherLanguages = LANGUAGE_CODES.filter((code) => code !== 'en');

function placeholders(template: string): string[] {
  return [...new Set([...template.matchAll(/\{(\w+)\}/g)].map((match) => match[1]))].sort();
}

describe('i18n dictionaries', () => {
  it('ships the 9 supported languages', () => {
    expect(LANGUAGE_CODES).toEqual(['en', 'tr', 'de', 'fr', 'es', 'pt', 'it', 'pl', 'nl']);
    expect(LANGUAGES).toHaveLength(9);
    expect(new Set(LANGUAGES.map((language) => language.code)).size).toBe(9);
  });

  it.each(otherLanguages)('%s has exactly the English keys with non-empty values', (code) => {
    const dictionary = dictionaries[code] as Record<string, string | undefined>;
    expect(Object.keys(dictionary).sort()).toEqual(englishKeys);
    for (const key of englishKeys) {
      expect(dictionary[key]?.trim(), `${code}:${key}`).toBeTruthy();
    }
  });

  it('keeps every interpolation placeholder in every translation', () => {
    for (const code of LANGUAGE_CODES) {
      const dictionary = dictionaries[code] as Record<string, string | undefined>;
      for (const key of englishKeys) {
        const expected = placeholders((en as Record<string, string>)[key]);
        const actual = placeholders(dictionary[key] ?? '');
        expect(actual, `${code}:${key}`).toEqual(expected);
      }
    }
  });

  it('interpolates named parameters', () => {
    expect(translate('en', 'common.qualityScore', { score: 87 })).toBe('Quality score 87 out of 100');
    expect(translate('en', 'time.minutesAgo', { count: 5 })).toBe('5m ago');
    expect(translate('en', 'palette.noMatches', { query: 'xyz' })).toBe('No matches for “xyz”.');
    expect(translate('en', 'common.retry', { unused: 'x' })).toBe('Retry');
  });

  it('falls back to English when a translation is missing and returns the key when unknown', () => {
    const dictionary = dictionaries.tr as Record<string, string | undefined>;
    const original = dictionary['common.cancel'];
    delete dictionary['common.cancel'];
    try {
      expect(translate('tr', 'common.cancel')).toBe('Cancel');
    } finally {
      dictionary['common.cancel'] = original;
    }
    // @ts-expect-error deliberately unknown key
    expect(translate('en', 'does.not.exist')).toBe('does.not.exist');
  });
});

describe('language and theme preferences', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useUiStore.setState({ language: 'en', theme: 'navy' });
  });

  it('switches the interface language, persists it and updates <html lang>', () => {
    useUiStore.getState().setLanguage('de');
    expect(useUiStore.getState().language).toBe('de');
    expect(window.localStorage.getItem('readsage.language')).toBe('de');
    expect(document.documentElement.lang).toBe('de');
    expect(translate(useUiStore.getState().language, 'common.retry')).toBe(dictionaries.de['common.retry']);
  });

  it('applies each theme class and the matching color scheme', () => {
    for (const theme of THEME_IDS) {
      applyTheme(theme);
      const root = document.documentElement;
      expect(root).toHaveClass(`theme-${theme}`);
      for (const other of THEME_IDS.filter((id) => id !== theme)) {
        expect(root).not.toHaveClass(`theme-${other}`);
      }
      expect(root.classList.contains('light')).toBe(theme === 'white');
      expect(root.style.colorScheme).toBe(theme === 'white' ? 'light' : 'dark');
      expect(root.dataset.theme).toBe(theme);
    }
    applyTheme('navy');
  });

  it('persists the selected theme', () => {
    useUiStore.getState().setTheme('darkred');
    expect(useUiStore.getState().theme).toBe('darkred');
    expect(window.localStorage.getItem('readsage.theme')).toBe('darkred');
    expect(document.documentElement).toHaveClass('theme-darkred');
    useUiStore.getState().setTheme('navy');
  });

  it('cycles through all four themes', () => {
    const seen = new Set<string>();
    for (let index = 0; index < THEME_IDS.length; index += 1) {
      useUiStore.getState().cycleTheme();
      seen.add(useUiStore.getState().theme);
    }
    expect([...seen].sort()).toEqual([...THEME_IDS].sort());
    useUiStore.getState().setTheme('navy');
  });

  it('resolves the initial language from a saved choice or the browser', () => {
    expect(resolveInitialLanguage('tr')).toBe('tr');
    expect(resolveInitialLanguage(null)).toBe(detectBrowserLanguage());
    expect(resolveInitialLanguage('xx')).toBe(detectBrowserLanguage());
    expect(isLanguageCode('nl')).toBe(true);
    expect(isLanguageCode('xx')).toBe(false);
    expect(languageMeta('de').nativeName).toBe('Deutsch');
    expect(languageMeta('unknown').code).toBe('en');
  });
});
