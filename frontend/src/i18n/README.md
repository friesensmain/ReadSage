# ReadSage UI internationalization (i18n)

ReadSage ships **9 interface languages**: English (`en`), Turkish (`tr`), German (`de`),
French (`fr`), Spanish (`es`), Portuguese (`pt`), Italian (`it`), Polish (`pl`) and Dutch (`nl`).
English is the source of truth; every other locale must provide the same keys.

## Files

- `languages.ts` — language metadata, browser-language detection. Shared with the document
  language selector (same codes as `backend/app/documentation/languages.py`).
- `translate.ts` — pure `translate(language, key, params)` helper and the merged dictionaries.
- `index.ts` — `useTranslation()` hook for components and imperative `t()` for helpers/stores.
- `locales/fragments/<area>.json` — English strings grouped by page/area. `locales/en.ts`
  merges all fragments into one flat dictionary (`TranslationKey` is derived from it).
- `locales/<code>.json` — flat translations for the other 8 languages. Partial dictionaries
  fall back to English at runtime; `src/i18n/i18n.test.ts` fails if keys are missing or extra.

## Usage in components

```tsx
import { useTranslation } from '@/i18n';

export function Example() {
  const { t } = useTranslation();
  return (
    <div>
      <h1>{t('projects.title')}</h1>
      <p>{t('projects.count', { shown: filtered.length, total: all.length })}</p>
    </div>
  );
}
```

- Keys are `namespace.camelCase` (for example `studio.form.language`, `projects.toast.deletedTitle`).
- Interpolation uses named placeholders: `"Showing {shown} of {total} projects"` →
  `t('projects.count', { shown: 3, total: 10 })`. Never build sentences by concatenating
  translated fragments; put the whole sentence in one key with placeholders.
- Use ICU-like neutral phrasing that works for all plural forms where possible
  (e.g. `"{count} files"`, `"{count} selected"`), or provide separate singular/plural keys.
- Inside non-React helpers use `t()` from `@/i18n` (reads the current language from the store),
  or `translate(language, key, params)` when the language is known.
- The imperative `toastError(error, t('...'))` helper takes an already-translated fallback title.
- Do not translate: code blocks, commands, file paths, env variable names, HTTP methods, URLs,
  product names (ReadSage, GitHub, OpenRouter, …), or content that comes from the backend/AI.
- Brand names and technical acronyms (README, API, ZIP, JSON, Markdown, GitHub, Docker, CI) stay as-is.

## Translation provenance

The 8 non-English dictionaries (`locales/<code>.json`) were produced with machine translation against the
English dictionary and then given hand-written overrides for navigation, buttons, themes and verification
statuses. Placeholders and brand/acronym tokens are protected during translation and enforced by `src/i18n/i18n.test.ts` (key parity and placeholder parity).
Corrections from native speakers are welcome; edit only the target key in the matching `<code>.json` and run
`npx vitest run src/i18n`.

## Adding or changing strings

1. Add the key to the matching English fragment in `locales/fragments/` and use it via `t()`.
2. Other locales are updated from the English dictionary; missing keys fall back to English
   and are reported by `i18n.test.ts`.

## Theme classes

Themes are applied to `<html>` as `theme-navy` (default), `theme-black`, `theme-white` and
`theme-darkred`. CSS variables live in `src/index.css`. `white` is the only light theme;
`colorScheme` is set accordingly in `src/stores/ui.ts`.
