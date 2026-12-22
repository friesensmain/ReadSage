/**
 * English translation dictionary — the source of truth for every UI string.
 *
 * Strings are split into per-area JSON fragments so pages can be edited in
 * parallel without merge conflicts. `en` merges them into one flat object;
 * every other locale must provide the same keys (checked by `i18n.test.ts`).
 */
import common from './fragments/common.json';
import dashboard from './fragments/dashboard.json';
import project from './fragments/project.json';
import explorer from './fragments/explorer.json';
import projects from './fragments/projects.json';
import providers from './fragments/providers.json';
import github from './fragments/github.json';
import connections from './fragments/connections.json';
import auditor from './fragments/auditor.json';
import studio from './fragments/studio.json';
import history from './fragments/history.json';
import skills from './fragments/skills.json';
import templates from './fragments/templates.json';
import settings from './fragments/settings.json';

export const en = {
  ...common,
  ...dashboard,
  ...project,
  ...explorer,
  ...projects,
  ...providers,
  ...github,
  ...connections,
  ...auditor,
  ...studio,
  ...history,
  ...skills,
  ...templates,
  ...settings,
};

export type TranslationKey = keyof typeof en;
