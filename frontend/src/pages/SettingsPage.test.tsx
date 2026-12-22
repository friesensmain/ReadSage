import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SettingsPage } from '@/pages/SettingsPage';
import { translate } from '@/i18n';
import { jsonResponse, mockFetch, renderWithProviders, requestBody } from '@/test/utils';
import { settingsEnvelope } from '@/test/fixtures';
import { useUiStore } from '@/stores/ui';

function mockSettings() {
  return mockFetch([
    [
      '/api/settings',
      (_url, init) => {
        if (init.method === 'PATCH') {
          const body = requestBody({ init }) as { default_doc_language?: string };
          const base = settingsEnvelope();
          return jsonResponse({
            preferences: { ...base.preferences, default_doc_language: body.default_doc_language ?? base.preferences.default_doc_language },
          });
        }
        return jsonResponse(settingsEnvelope());
      },
    ],
  ]);
}

describe('SettingsPage appearance and language', () => {
  it('offers the four color themes, applies them immediately and persists the choice', async () => {
    mockSettings();
    const user = userEvent.setup();
    renderWithProviders(<SettingsPage />, { route: '/settings' });

    expect(await screen.findByRole('heading', { name: 'Settings' })).toBeInTheDocument();
    const group = screen.getByRole('group', { name: 'Color theme' });
    for (const label of ['Navy', 'Black', 'White', 'Dark red']) {
      expect(within(group).getByRole('button', { name: new RegExp(`^${label}`) })).toBeInTheDocument();
    }

    await user.click(within(group).getByRole('button', { name: /^White/ }));
    expect(useUiStore.getState().theme).toBe('white');
    expect(document.documentElement).toHaveClass('theme-white');
    expect(document.documentElement).not.toHaveClass('theme-navy');
    expect(window.localStorage.getItem('readsage.theme')).toBe('white');

    await user.click(within(group).getByRole('button', { name: /^Dark red/ }));
    expect(useUiStore.getState().theme).toBe('darkred');
    expect(document.documentElement).toHaveClass('theme-darkred');
    expect(window.localStorage.getItem('readsage.theme')).toBe('darkred');
  });

  it('saves the default document language together with the other preferences', async () => {
    const { calls } = mockSettings();
    const user = userEvent.setup();
    renderWithProviders(<SettingsPage />, { route: '/settings' });

    const select = await screen.findByLabelText('Default document language');
    await user.selectOptions(select, 'de');
    await user.click(screen.getByRole('button', { name: 'Save preferences' }));

    await waitFor(() => {
      const patch = calls.find((call) => call.url === '/api/settings' && call.init.method === 'PATCH');
      expect(patch).toBeTruthy();
      expect(requestBody(patch!)).toMatchObject({ default_doc_language: 'de' });
    });
    expect(await screen.findByText('Settings saved')).toBeInTheDocument();
  });

  it('switches the interface language immediately, re-renders and persists it', async () => {
    mockSettings();
    const user = userEvent.setup();
    renderWithProviders(<SettingsPage />, { route: '/settings' });

    const select = await screen.findByLabelText('Interface language');
    await user.selectOptions(select, 'tr');

    expect(useUiStore.getState().language).toBe('tr');
    expect(window.localStorage.getItem('readsage.language')).toBe('tr');
    expect(document.documentElement.lang).toBe('tr');
    expect(translate('tr', 'settings.title')).not.toBe('Settings');
    expect(screen.getByRole('heading', { name: translate('tr', 'settings.title') })).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText(translate('tr', 'settings.appearance.interfaceLanguage')), 'en');
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeInTheDocument();
  });
});
