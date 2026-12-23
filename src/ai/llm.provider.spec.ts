import { AiConfig, loadAiConfig } from './ai.config';
import { AiProviderError, OpenAiCompatibleProvider } from './llm.provider';

const ok = (content: string) =>
  new Response(
    JSON.stringify({
      choices: [{ message: { content } }],
      usage: { prompt_tokens: 1, completion_tokens: 1 },
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
const fail = (status: number) =>
  new Response(JSON.stringify({ error: { code: status } }), { status });

function provider(env: NodeJS.ProcessEnv) {
  const p = new OpenAiCompatibleProvider();
  (p as unknown as { config: AiConfig }).config = loadAiConfig({
    AI_PROVIDER: 'custom',
    AI_BASE_URL: 'http://fake',
    AI_API_KEY: 'x',
    AI_MODEL: 'principal',
    ...env,
  });
  return p;
}

describe('loadAiConfig: modelo de respaldo', () => {
  it('Gemini trae un respaldo por defecto, distinto del principal', () => {
    const c = loadAiConfig({ AI_PROVIDER: 'gemini', AI_API_KEY: 'x' });
    expect(c.fallbackModel).toBeTruthy();
    expect(c.fallbackModel).not.toBe(c.model);
  });

  it('AI_FALLBACK_MODEL lo reemplaza y "none" lo desactiva', () => {
    const base = { AI_PROVIDER: 'gemini', AI_API_KEY: 'x' };
    expect(
      loadAiConfig({ ...base, AI_FALLBACK_MODEL: 'otro' }).fallbackModel,
    ).toBe('otro');
    expect(
      loadAiConfig({ ...base, AI_FALLBACK_MODEL: 'none' }).fallbackModel,
    ).toBeNull();
  });

  it('un proveedor custom no tiene respaldo salvo que se configure', () => {
    expect(
      loadAiConfig({ AI_PROVIDER: 'custom', AI_BASE_URL: 'http://x' })
        .fallbackModel,
    ).toBeNull();
  });
});

describe('OpenAiCompatibleProvider: reintentos y respaldo', () => {
  let fetchMock: jest.SpyInstance;
  const sentModels = () =>
    fetchMock.mock.calls.map(
      ([, init]) => (JSON.parse(String(init.body)) as { model: string }).model,
    );

  beforeEach(() => {
    fetchMock = jest.spyOn(global, 'fetch');
  });
  afterEach(() => fetchMock.mockRestore());

  it.each([503, 429])(
    'si el principal responde %i pasa al respaldo sin esperar',
    async (status) => {
      fetchMock
        .mockResolvedValueOnce(fail(status))
        .mockResolvedValueOnce(ok('hola'));
      const started = Date.now();
      const res = await provider({ AI_FALLBACK_MODEL: 'respaldo' }).chat({
        messages: [{ role: 'user', content: 'hola' }],
      });
      expect(res.content).toBe('hola');
      expect(sentModels()).toEqual(['principal', 'respaldo']);
      expect(Date.now() - started).toBeLessThan(500);
    },
  );

  it('un pedido con modelo propio (tickets) también pasa al respaldo', async () => {
    fetchMock.mockResolvedValueOnce(fail(503)).mockResolvedValueOnce(ok('{}'));
    await provider({ AI_FALLBACK_MODEL: 'respaldo' }).chat({
      model: 'vision',
      messages: [{ role: 'user', content: 'ticket' }],
    });
    expect(sentModels()).toEqual(['vision', 'respaldo']);
  });

  it('si el respaldo también falla, corta después de los reintentos', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(fail(503)));
    await expect(
      provider({ AI_FALLBACK_MODEL: 'respaldo' }).chat({
        messages: [{ role: 'user', content: 'hola' }],
      }),
    ).rejects.toMatchObject({ kind: 'upstream', status: 503 });
    expect(sentModels()).toEqual(['principal', 'respaldo', 'respaldo']);
  });

  it('un error que no es de capacidad (400) no reintenta ni cambia de modelo', async () => {
    fetchMock.mockResolvedValueOnce(fail(400));
    const err = await provider({ AI_FALLBACK_MODEL: 'respaldo' })
      .chat({ messages: [{ role: 'user', content: 'hola' }] })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiProviderError);
    expect((err as AiProviderError).kind).toBe('bad_response');
    expect(sentModels()).toEqual(['principal']);
  });
});
