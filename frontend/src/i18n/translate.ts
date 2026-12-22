import type { LanguageCode } from './languages';
import { en, type TranslationKey } from './locales/en';
import tr from './locales/tr.json';
import de from './locales/de.json';
import fr from './locales/fr.json';
import es from './locales/es.json';
import pt from './locales/pt.json';
import it from './locales/it.json';
import pl from './locales/pl.json';
import nl from './locales/nl.json';

export type TranslationParams = Record<string, string | number>;
export type TranslateFn = (key: TranslationKey, params?: TranslationParams) => string;
export type TranslationDict = Partial<Record<TranslationKey, string>>;

/**
 * Locale dictionaries. Non-English locales may be partial; any missing key
 * falls back to English so the interface never shows a raw key. Completeness
 * is enforced by `i18n.test.ts`.
 */
export const dictionaries: Record<LanguageCode, TranslationDict> = {
  en,
  tr,
  de,
  fr,
  es,
  pt,
  it,
  pl,
  nl,
};

function interpolate(template: string, params?: TranslationParams): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match,
  );
}

/** Pure translation helper for a specific language. */
export function translate(language: LanguageCode, key: TranslationKey, params?: TranslationParams): string {
  const dictionary = dictionaries[language] ?? dictionaries.en;
  const template = dictionary[key] ?? en[key] ?? key;
  return interpolate(template, params);
}
