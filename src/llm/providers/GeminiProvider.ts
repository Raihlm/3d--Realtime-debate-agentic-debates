import { JsonSchema, LLMError, LLMProvider, LLMRawResult, LLMRequest } from '../types';

const API = 'https://generativelanguage.googleapis.com/v1beta';

/** Only free-tier "flash-lite" models are used. Default first. */
export const GEMINI_DEFAULT_MODEL = 'gemini-3.1-flash-lite';
export const GEMINI_SEED_MODELS = [GEMINI_DEFAULT_MODEL, 'gemini-3.1-flash-lite-preview', 'gemini-2.5-flash-lite'];

/** Restrict to flash-lite models so fallback never jumps to heavier/paid models. */
export function isAllowedGeminiModel(m: string): boolean {
  return /flash-lite/.test(m);
}

/** Convert our JSON schema subset to Gemini's OpenAPI-style schema. */
function toGeminiSchema(s: JsonSchema): any {
  const out: any = { type: s.type.toUpperCase() };
  if (s.description) out.description = s.description;
  if (s.enum) { out.enum = s.enum; out.format = 'enum'; }
  if (s.items) out.items = toGeminiSchema(s.items);
  if (s.properties) {
    out.properties = Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, toGeminiSchema(v)]));
    out.propertyOrdering = Object.keys(s.properties);
  }
  if (s.required) out.required = s.required;
  return out;
}

function parseRetryDelay(body: any): number | undefined {
  const details: any[] = body?.error?.details ?? [];
  for (const d of details) {
    if (typeof d?.retryDelay === 'string') {
      const sec = parseFloat(d.retryDelay);
      if (!isNaN(sec)) return Math.ceil(sec * 1000);
    }
  }
  return undefined;
}

/**
 * Rank Gemini model ids for "best free-tier text model":
 * newest version first, stable before preview, flash > flash-lite > pro (pro has tiny free quotas).
 */
export function rankGeminiModels(models: string[]): string[] {
  const score = (m: string) => {
    if (m === GEMINI_DEFAULT_MODEL) return 1e6;
    const v = parseFloat(m.match(/gemini-(\d+(?:\.\d+)?)/)?.[1] ?? '0');
    let s = v * 100;
    if (/flash-lite/.test(m)) s -= 15;
    else if (/flash/.test(m)) s += 0;
    else if (/pro/.test(m)) s -= 40;
    if (/preview|exp/.test(m)) s -= 8;
    if (/latest/.test(m)) s -= 2;
    if (/\d{3,}$/.test(m)) s -= 3; // dated snapshots like -001
    return s;
  };
  return [...models].sort((a, b) => score(b) - score(a));
}

export class GeminiProvider implements LLMProvider {
  public readonly id = 'gemini' as const;
  /** Models that rejected our thinkingConfig — don't send it again. */
  private noThinkingConfig = new Set<string>();

  constructor(private readonly getApiKey: () => string) {}

  public async generate(model: string, req: LLMRequest, signal?: AbortSignal): Promise<LLMRawResult> {
    const key = this.getApiKey().trim();
    if (!key) throw new LLMError('auth', 'No Gemini API key configured');

    const generationConfig: any = {
      temperature: req.temperature ?? 0.95,
      maxOutputTokens: req.maxTokens ?? 1024,
      responseMimeType: 'application/json',
      responseSchema: toGeminiSchema(req.schema),
    };
    if (!this.noThinkingConfig.has(model)) {
      if (/gemini-2\.5-flash/.test(model)) generationConfig.thinkingConfig = { thinkingBudget: 0 };
      else if (/gemini-3/.test(model)) generationConfig.thinkingConfig = { thinkingLevel: 'low' };
    }

    const body = {
      systemInstruction: { parts: [{ text: req.system }] },
      contents: [{ role: 'user', parts: [{ text: req.prompt }] }],
      generationConfig,
      safetySettings: [
        { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_ONLY_HIGH' },
        { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_ONLY_HIGH' },
      ],
    };

    let res: Response;
    try {
      res = await fetch(`${API}/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify(body),
        signal,
      });
    } catch (e: any) {
      if (e?.name === 'AbortError') throw e;
      throw new LLMError('offline', `Gemini unreachable: ${e?.message ?? e}`);
    }

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      let json: any = null;
      try { json = JSON.parse(txt); } catch { /* ignore */ }
      const msg: string = json?.error?.message ?? txt.slice(0, 200);

      if (res.status === 400 && /thinking/i.test(msg) && generationConfig.thinkingConfig) {
        this.noThinkingConfig.add(model);
        return this.generate(model, req, signal);
      }
      if (res.status === 404 || /not found|deprecated|no longer (available|supported)|not supported for generateContent|retired|shut ?down/i.test(msg)) {
        throw new LLMError('deprecated', `Gemini model "${model}" unavailable: ${msg}`);
      }
      if (res.status === 429 || res.status === 503 || res.status === 500) {
        const retry = parseRetryDelay(json) ?? (res.status === 429 ? 30_000 : 8_000);
        throw new LLMError('rate_limited', `Gemini ${res.status}: ${msg}`, retry);
      }
      if (res.status === 401 || res.status === 403 || /API key/i.test(msg)) {
        throw new LLMError('auth', `Gemini auth error: ${msg}`);
      }
      throw new LLMError('other', `Gemini HTTP ${res.status}: ${msg}`);
    }

    const data = await res.json();
    const cand = data?.candidates?.[0];
    const text: string = (cand?.content?.parts ?? []).map((p: any) => (p.thought ? '' : p.text ?? '')).join('');
    if (!text.trim()) {
      const reason = cand?.finishReason ?? data?.promptFeedback?.blockReason ?? 'empty';
      throw new LLMError('bad_output', `Gemini returned no text (${reason})`);
    }
    return { text };
  }

  /** Live list of text models usable with generateContent. */
  public async listModels(): Promise<string[]> {
    const key = this.getApiKey().trim();
    if (!key) throw new LLMError('auth', 'No Gemini API key configured');
    let res: Response;
    try {
      res = await fetch(`${API}/models?pageSize=1000`, { headers: { 'x-goog-api-key': key } });
    } catch (e: any) {
      throw new LLMError('offline', `Gemini unreachable: ${e?.message ?? e}`);
    }
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new LLMError(res.status === 400 || res.status === 403 ? 'auth' : 'other', `Gemini list models HTTP ${res.status}: ${txt.slice(0, 160)}`);
    }
    const data = await res.json();
    const names: string[] = (data?.models ?? [])
      .filter((m: any) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
      .map((m: any) => String(m.name).replace(/^models\//, ''))
      .filter((n: string) => /^gemini-/.test(n) && isAllowedGeminiModel(n) && !/(image|tts|audio|live|embedding|robotics|computer-use|native|thinking-exp|learnlm)/i.test(n));
    return rankGeminiModels(Array.from(new Set(names)));
  }
}
