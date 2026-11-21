import { LLMError, LLMProvider, LLMRawResult, LLMRequest } from '../types';

/**
 * Local Ollama provider (default model: qwen3.5).
 * Base URL defaults to `/ollama`, which the Vite dev server proxies to 127.0.0.1:11434.
 */
export class OllamaProvider implements LLMProvider {
  public readonly id = 'ollama' as const;
  private noThinkFlag = new Set<string>();

  constructor(private readonly getBaseUrl: () => string) {}

  private base(): string {
    return this.getBaseUrl().replace(/\/+$/, '');
  }

  public async generate(model: string, req: LLMRequest, signal?: AbortSignal): Promise<LLMRawResult> {
    const body: any = {
      model,
      stream: false,
      format: req.schema,
      messages: [
        { role: 'system', content: req.system },
        { role: 'user', content: req.prompt },
      ],
      options: {
        temperature: req.temperature ?? 0.9,
        num_predict: req.maxTokens ?? 700,
        num_ctx: 8192,
      },
    };
    // Qwen3.x thinks by default — disable it for speed (some models reject the flag).
    if (!this.noThinkFlag.has(model)) body.think = false;

    let res: Response;
    try {
      res = await fetch(`${this.base()}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal,
      });
    } catch (e: any) {
      if (e?.name === 'AbortError') throw e;
      throw new LLMError('offline', `Ollama unreachable: ${e?.message ?? e}`);
    }

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      if (res.status === 400 && /think/i.test(txt) && body.think !== undefined) {
        this.noThinkFlag.add(model);
        return this.generate(model, req, signal);
      }
      if (res.status === 404 || /not found|pull/i.test(txt)) {
        throw new LLMError('deprecated', `Ollama model "${model}" not available: ${txt.slice(0, 160)}`);
      }
      if (res.status >= 500 && (/ECONNREFUSED|connect/i.test(txt) || txt.trim() === '')) {
        throw new LLMError('offline', `Ollama not running (${res.status})`);
      }
      throw new LLMError('other', `Ollama HTTP ${res.status}: ${txt.slice(0, 200)}`);
    }

    const data = await res.json();
    const text: string = data?.message?.content ?? '';
    if (!text.trim()) throw new LLMError('bad_output', 'Ollama returned empty content');
    return { text };
  }

  public async listModels(): Promise<string[]> {
    let res: Response;
    try {
      res = await fetch(`${this.base()}/api/tags`);
    } catch (e: any) {
      throw new LLMError('offline', `Ollama unreachable: ${e?.message ?? e}`);
    }
    if (!res.ok) throw new LLMError('offline', `Ollama HTTP ${res.status}`);
    const data = await res.json();
    const names: string[] = (data?.models ?? [])
      .filter((m: any) => !(m?.details?.family ?? '').includes('bert') && !/embed/i.test(m?.name ?? ''))
      .map((m: any) => m.name);
    // qwen first, then the rest
    return names.sort((a, b) => Number(/qwen/i.test(b)) - Number(/qwen/i.test(a)));
  }
}
