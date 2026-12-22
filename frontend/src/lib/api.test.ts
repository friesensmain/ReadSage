import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, streamGeneration, type StreamEvent } from '@/lib/api';
import { errorResponse, jsonResponse, mockFetch } from '@/test/utils';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('api client', () => {
  it('parses JSON responses', async () => {
    mockFetch([['/api/health', () => jsonResponse({ status: 'ok', name: 'ReadSage', version: '0.1.1' })]]);
    const health = await api.health();
    expect(health.status).toBe('ok');
  });

  it('turns backend error envelopes into ApiError with code and details', async () => {
    mockFetch([
      [
        '/api/projects/p1/generate/preview',
        () => errorResponse(409, 'provider_not_configured', 'No AI provider is configured.', { action: 'configure_provider' }),
      ],
    ]);
    await expect(api.previewTransmission('p1', { doc_type: 'readme' })).rejects.toMatchObject({
      name: 'ApiError',
      code: 'provider_not_configured',
      status: 409,
      details: { action: 'configure_provider' },
    });
  });

  it('reports a helpful network error when fetch rejects', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(api.projects()).rejects.toBeInstanceOf(ApiError);
    await expect(api.projects()).rejects.toThrow(/Cannot reach the ReadSage backend/);
  });

  it('saves provider configuration as JSON without putting the key in the URL', async () => {
    const { calls } = mockFetch([
      ['/api/providers', () => jsonResponse({ provider: { key: 'openai', label: 'OpenAI' } })],
    ]);
    await api.saveProvider({ provider: 'openai', api_key: 'sk-test-secret', default_model: 'gpt-x', is_default: true });
    expect(calls[0].url).toBe('/api/providers');
    expect(calls[0].init.method).toBe('POST');
    expect(JSON.parse(String(calls[0].init.body))).toMatchObject({ provider: 'openai', api_key: 'sk-test-secret', is_default: true });
  });

  it('parses SSE events split across chunks, including multi-line data and trailing frames', async () => {
    const encoder = new TextEncoder();
    const events: StreamEvent[] = [
      { type: 'start', doc_type: 'readme' },
      { type: 'stage_start', stage: 'brief', index: 0, total: 3, name: 'Brief', specialists: [], objective: 'Plan' },
      { type: 'delta', stage: 'draft', text: '# Hello\n' },
      { type: 'complete', content: '# Hello\n\nWorld\n' },
    ];
    const payload = events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('');
    const cut = Math.floor(payload.length / 2);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(payload.slice(0, cut)));
        controller.enqueue(encoder.encode(payload.slice(cut)));
        controller.close();
      },
    });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } })));

    const received: StreamEvent[] = [];
    await streamGeneration('p1', { doc_type: 'readme' }, (event) => received.push(event));
    expect(received).toEqual(events);
  });

  it('throws an ApiError when the stream request is rejected with JSON', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => errorResponse(400, 'validation_error', 'Bad request')));
    await expect(streamGeneration('p1', { doc_type: 'readme' }, () => undefined)).rejects.toMatchObject({
      code: 'validation_error',
      status: 400,
    });
  });
});
