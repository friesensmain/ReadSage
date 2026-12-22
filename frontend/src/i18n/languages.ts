/**
 * UI and generated-document language registry.
 *
 * The codes match the backend's `app/documentation/languages.py`, so the same
 * code can be used for the interface language and for the language the AI is
 * asked to write documentation in.
 */

export type LanguageCode = 'en' | 'tr' | 'de' | 'fr' | 'es' | 'pt' | 'it' | 'pl' | 'nl';

export interface LanguageMeta {
  code: LanguageCode;
  /** English name of the language. */
  name: string;
  /** Name of the language in the language itself. */
  nativeName: string;
}

export const LANGUAGES: LanguageMeta[] = [
  { code: 'en', name: 'English', nativeName: 'English' },
  { code: 'tr', name: 'Turkish', nativeName: 'Türkçe' },
  { code: 'de', name: 'German', nativeName: 'Deutsch' },
  { code: 'fr', name: 'French', nativeName: 'Français' },
  { code: 'es', name: 'Spanish', nativeName: 'Español' },
  { code: 'pt', name: 'Portuguese', nativeName: 'Português' },
  { code: 'it', name: 'Italian', nativeName: 'Italiano' },
  { code: 'pl', name: 'Polish', nativeName: 'Polski' },
  { code: 'nl', name: 'Dutch', nativeName: 'Nederlands' },
];

export const LANGUAGE_CODES: LanguageCode[] = LANGUAGES.map((language) => language.code);

export const DEFAULT_LANGUAGE: LanguageCode = 'en';

export function isLanguageCode(value: unknown): value is LanguageCode {
  return typeof value === 'string' && (LANGUAGE_CODES as string[]).includes(value);
}

export function languageMeta(code: string | null | undefined): LanguageMeta {
  return LANGUAGES.find((language) => language.code === code) ?? LANGUAGES[0];
}

/** Best supported language for the browser, falling back to English. */
export function detectBrowserLanguage(): LanguageCode {
  try {
    const candidates = [
      ...(Array.isArray(navigator.languages) ? navigator.languages : []),
      navigator.language,
    ];
    for (const candidate of candidates) {
      if (!candidate) continue;
      const primary = candidate.toLowerCase().split('-')[0];
      if (isLanguageCode(primary)) return primary;
    }
  } catch {
    // navigator is unavailable in some test environments
  }
  return DEFAULT_LANGUAGE;
}

/**
 * Resolve the initial UI language: an explicit saved choice wins, otherwise
 * the browser language is used when ReadSage supports it.
 */
export function resolveInitialLanguage(stored: string | null): LanguageCode {
  if (isLanguageCode(stored)) return stored;
  return detectBrowserLanguage();
}
