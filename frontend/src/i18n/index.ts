import { useCallback } from 'react';
import { useUiStore } from '@/stores/ui';
import type { LanguageCode } from './languages';
import { en, type TranslationKey } from './locales/en';
import { translate, type TranslateFn, type TranslationParams } from './translate';

export type { LanguageCode, LanguageMeta } from './languages';
export { LANGUAGES, LANGUAGE_CODES, DEFAULT_LANGUAGE, isLanguageCode, languageMeta } from './languages';
export type { TranslationKey } from './locales/en';
export type { TranslateFn, TranslationParams, TranslationDict } from './translate';
export { dictionaries, translate } from './translate';

/**
 * Imperative translation using the current UI language. Use this from helpers,
 * store actions and event handlers; components should prefer `useTranslation`.
 */
export function t(key: TranslationKey, params?: TranslationParams): string {
  return translate(useUiStore.getState().language, key, params);
}

/** React hook: returns a `t` function bound to the current UI language. */
export function useTranslation(): { t: TranslateFn; language: LanguageCode } {
  const language = useUiStore((s) => s.language);
  const translateFn = useCallback<TranslateFn>(
    (key, params) => translate(language, key, params),
    [language],
  );
  return { t: translateFn, language };
}

// Re-exported so callers can `import { en } from '@/i18n'` without reaching into locales.
export { en };
