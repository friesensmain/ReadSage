import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ProvidersPage } from '@/pages/ProvidersPage';
import { errorResponse, jsonResponse, mockFetch, renderWithProviders, requestBody } from '@/test/utils';
import { healthEnvelope, providerState, providersEnvelope } from '@/test/fixtures';

describe('ProvidersPage', () => {
  it('lists all five provider families and only ever shows a masked key', async () => {
    mockFetch([
      ['/api/providers', () => jsonResponse(providersEnvelope())],
      ['/api/health', () => jsonResponse(healthEnvelope())],
    ]);
    renderWithProviders(<ProvidersPage />, { route: '/providers' });

    expect(await screen.findByRole('heading', { name: 'OpenRouter' })).toBeInTheDocument();
    for (const label of ['DeepSeek', 'OpenAI', 'Google Gemini', 'Anthropic Claude']) {
      expect(screen.getByRole('heading', { name: label })).toBeInTheDocument();
    }
    expect(screen.getByText('sk-or-…abcd')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('sk-or-secret-full-key');
    expect(screen.getByText('1 provider configured')).toBeInTheDocument();
    expect(screen.getByText('encrypted-file')).toBeInTheDocument();
  });

  it('tests the configured provider and renders the live result', async () => {
    const { calls } = mockFetch([
      [
        '/api/providers/openrouter/test',
        () => jsonResponse({ result: { ok: true, message: 'Test OK from fake provider', latency_ms: 42, model_count: 2 }, provider: providerState({ configured: true, has_api_key: true }) }),
      ],
      ['/api/providers', () => jsonResponse(providersEnvelope())],
      ['/api/health', () => jsonResponse(healthEnvelope())],
    ]);
    const user = userEvent.setup();
    renderWithProviders(<ProvidersPage />, { route: '/providers' });

    const testButtons = await screen.findAllByRole('button', { name: /Test/ });
    await user.click(testButtons[0]);
    const messages = await screen.findAllByText('Test OK from fake provider');
    expect(messages.length).toBeGreaterThan(0);
    expect(calls.some((call) => call.url === '/api/providers/openrouter/test' && call.init.method === 'POST')).toBe(true);
  });

  it('configures a provider by sending the key only in the JSON body', async () => {
    const { calls } = mockFetch([
      [
        '/api/providers',
        (_url, init) => {
          if (init.method === 'POST') {
            return jsonResponse({ provider: providerState({ key: 'deepseek', label: 'DeepSeek', configured: true, has_api_key: true, api_key_masked: 'sk-…9999' }) });
          }
          return jsonResponse(providersEnvelope());
        },
      ],
      ['/api/health', () => jsonResponse(healthEnvelope())],
    ]);
    const user = userEvent.setup();
    renderWithProviders(<ProvidersPage />, { route: '/providers' });

    await screen.findByRole('heading', { name: 'OpenRouter' });
    const configureButtons = screen.getAllByRole('button', { name: 'Configure' });
    await user.click(configureButtons[0]);

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Configure DeepSeek')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText(/API key/), 'sk-deepseek-secret-9999');
    await user.type(within(dialog).getByLabelText(/Default model/), 'deepseek-chat');
    await user.click(within(dialog).getByRole('button', { name: 'Save configuration' }));

    await waitFor(() => {
      const post = calls.find((call) => call.url === '/api/providers' && call.init.method === 'POST');
      expect(post).toBeTruthy();
      expect(requestBody(post!)).toMatchObject({ provider: 'deepseek', api_key: 'sk-deepseek-secret-9999', default_model: 'deepseek-chat', is_default: false });
    });
    expect(calls.every((call) => !call.url.includes('sk-deepseek-secret-9999'))).toBe(true);
    expect(await screen.findByText('DeepSeek saved')).toBeInTheDocument();
  });

  it('sends an explicit is_default=false when unchecking the global default on an existing provider', async () => {
    const { calls } = mockFetch([
      [
        '/api/providers/openrouter',
        (_url, init) => {
          if (init.method === 'PATCH') {
            return jsonResponse({
              provider: providerState({
                configured: true,
                has_api_key: true,
                default_model: 'acme/model-1',
                is_default: false,
              }),
            });
          }
          return undefined;
        },
      ],
      ['/api/providers', () => jsonResponse(providersEnvelope())],
      ['/api/health', () => jsonResponse(healthEnvelope())],
    ]);
    const user = userEvent.setup();
    renderWithProviders(<ProvidersPage />, { route: '/providers' });

    await screen.findByRole('heading', { name: 'OpenRouter' });
    await user.click(screen.getAllByRole('button', { name: 'Edit' })[0]);
    const dialog = await screen.findByRole('dialog');
    const toggle = within(dialog).getByRole('switch', { name: /global default/i });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    await user.click(within(dialog).getByRole('button', { name: 'Save configuration' }));

    await waitFor(() => {
      const patch = calls.find((call) => call.url === '/api/providers/openrouter' && call.init.method === 'PATCH');
      expect(patch).toBeTruthy();
      expect(requestBody(patch!)).toMatchObject({ is_default: false });
    });
  });

  it('shows an error state when the provider list cannot be loaded', async () => {
    mockFetch([['/api/providers', () => errorResponse(500, 'internal_error', 'Database unavailable')]]);
    renderWithProviders(<ProvidersPage />, { route: '/providers' });
    expect(await screen.findByText('Database unavailable')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Retry/ })).toBeInTheDocument();
  });
});
