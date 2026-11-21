import type { ModelUsage, ProviderId } from '../debate/types';
import { useDebate } from '../store/debateStore';
import { useSettings } from '../store/settingsStore';
import { parseLenientJSON } from './jsonUtils';
import { GeminiProvider, isAllowedGeminiModel, rankGeminiModels } from './providers/GeminiProvider';
import { OllamaProvider } from './providers/OllamaProvider';
import { LLMError, LLMProvider, LLMRequest } from './types';

interface Candidate { provider: ProviderId; model: string }

const OFFLINE_RECHECK_MS = 30_000;
const AUTH_BLOCK_MS = 10 * 60_000;

/** Simple serial rate limiter (min spacing between calls). */
class RateLimiter {
  private next = 0;
  constructor(private readonly getRpm: () => number) {}
  async wait(signal?: AbortSignal) {
    const spacing = 60_000 / Math.max(1, this.getRpm());
    const now = Date.now();
    const at = Math.max(now, this.next);
    this.next = at + spacing;
    const delay = at - now;
    if (delay > 0) await sleep(delay, signal);
  }
}

export function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('Aborted', 'AbortError')); }, { once: true });
  });
}

const key = (c: Candidate) => `${c.provider}:${c.model}`;

/**
 * ModelRouter — picks a model for each agent and falls back automatically.
 *
 * Chain per call: assigned provider's configured model → that provider's other models
 * → the other provider's configured model → its other models.
 *
 * Error handling:
 *   deprecated   → mark model dead (persisted); for Gemini, refresh the live list and auto-switch
 *   rate_limited → cooldown until retry-after
 *   offline      → skip provider for 30 s
 *   auth         → skip provider until key changes (10 min)
 *   bad_output   → one repair retry on the same model, then next candidate
 */
export class ModelRouter {
  public readonly gemini: GeminiProvider;
  public readonly ollama: OllamaProvider;
  private cooldownUntil = new Map<string, number>();
  private providerBlockedUntil: Record<ProviderId, number> = { gemini: 0, ollama: 0 };
  private geminiLimiter = new RateLimiter(() => useSettings.getState().geminiRpm);
  private lastGeminiKey = '';

  constructor() {
    this.gemini = new GeminiProvider(() => useSettings.getState().geminiApiKey);
    this.ollama = new OllamaProvider(() => useSettings.getState().ollamaBaseUrl);
  }

  private provider(id: ProviderId): LLMProvider {
    return id === 'gemini' ? this.gemini : this.ollama;
  }

  // ── Health checks ────────────────────────────────────────────

  public async checkOllama(): Promise<boolean> {
    const dbg = useDebate.getState();
    try {
      const models = await this.ollama.listModels();
      const s = useSettings.getState();
      s.set({ ollamaModels: models });
      if (!models.includes(s.ollamaModel) && models.length) {
        const pick = models.find(m => /qwen3\.5/i.test(m)) ?? models.find(m => /qwen/i.test(m)) ?? models[0];
        s.set({ ollamaModel: pick });
      }
      this.providerBlockedUntil.ollama = 0;
      dbg.setHealth('ollama', { status: 'ok', detail: `${models.length} local model(s)` });
      return true;
    } catch (e: any) {
      dbg.setHealth('ollama', { status: 'offline', detail: e?.message ?? 'Unreachable' });
      return false;
    }
  }

  public async checkGemini(): Promise<boolean> {
    const dbg = useDebate.getState();
    const s = useSettings.getState();
    if (!s.geminiApiKey.trim()) {
      dbg.setHealth('gemini', { status: 'auth', detail: 'No API key — Gemini agents will fall back to local' });
      return false;
    }
    try {
      const models = await this.gemini.listModels();
      const alive = models.filter(m => !s.deadModels.includes(`gemini:${m}`));
      s.set({ geminiModels: alive.length ? alive : s.geminiModels });
      if (alive.length && !alive.includes(s.geminiModel)) {
        s.set({ geminiModel: alive[0] });
        dbg.log({ agentId: -1, provider: 'gemini', model: alive[0], ok: true, latencyMs: 0, note: `Configured model unavailable → auto-selected ${alive[0]}` });
      }
      this.providerBlockedUntil.gemini = 0;
      dbg.setHealth('gemini', { status: 'ok', detail: `${alive.length} model(s) available` });
      return true;
    } catch (e: any) {
      const kind = e instanceof LLMError ? e.kind : 'other';
      dbg.setHealth('gemini', { status: kind === 'auth' ? 'auth' : 'offline', detail: e?.message ?? 'Error' });
      return false;
    }
  }

  // ── Candidate chain ──────────────────────────────────────────

  private candidatesFor(preferred: ProviderId): Candidate[] {
    const s = useSettings.getState();
    const perProvider = (p: ProviderId): Candidate[] => {
      const configured = p === 'gemini' ? s.geminiModel : s.ollamaModel;
      const others = p === 'gemini'
        ? rankGeminiModels(s.geminiModels.filter(isAllowedGeminiModel)).filter(m => m !== configured).slice(0, 3)
        : s.ollamaModels.filter(m => m !== configured).slice(0, 2);
      return [configured, ...others].filter(Boolean).map(model => ({ provider: p, model }));
    };
    const other: ProviderId = preferred === 'gemini' ? 'ollama' : 'gemini';
    return [...perProvider(preferred), ...perProvider(other)]
      .filter(c => !s.deadModels.includes(key(c)));
  }

  // ── Main entry ───────────────────────────────────────────────

  public async generateJSON(
    agentId: number,
    preferred: ProviderId,
    req: LLMRequest,
    signal?: AbortSignal,
  ): Promise<{ data: any; usage: ModelUsage }> {
    // Changing the Gemini key unblocks the provider.
    const k = useSettings.getState().geminiApiKey;
    if (k !== this.lastGeminiKey) { this.lastGeminiKey = k; this.providerBlockedUntil.gemini = 0; }

    for (let attempt = 0; attempt < 2; attempt++) {
      const hops: string[] = [];
      const chain = this.candidatesFor(preferred);
      let earliestCooldown = Infinity;

      for (const cand of chain) {
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        const now = Date.now();
        const note = (h: string) => { if (!hops.includes(h)) hops.push(h); };
        if (this.providerBlockedUntil[cand.provider] > now) { note(`${cand.provider} unavailable`); continue; }
        if (cand.provider === 'gemini' && !useSettings.getState().geminiApiKey.trim()) { note('gemini: no API key'); continue; }
        const cd = this.cooldownUntil.get(key(cand)) ?? 0;
        if (cd > now) { earliestCooldown = Math.min(earliestCooldown, cd); hops.push(`${key(cand)} cooling down`); continue; }

        const result = await this.tryCandidate(agentId, cand, req, hops, signal);
        if (result) {
          const usage: ModelUsage = {
            provider: cand.provider,
            model: cand.model,
            fallback: cand.provider !== preferred || hops.length > 0,
            hops,
            latencyMs: result.latency,
          };
          useDebate.setState((s) => ({ agentModel: { ...s.agentModel, [agentId]: usage } }));
          return { data: result.data, usage };
        }
        const cdAfter = this.cooldownUntil.get(key(cand)) ?? 0;
        if (cdAfter > Date.now()) earliestCooldown = Math.min(earliestCooldown, cdAfter);
      }

      // Everything failed. If something is merely cooling down, wait for it once.
      if (attempt === 0 && earliestCooldown !== Infinity) {
        const wait = Math.min(65_000, earliestCooldown - Date.now() + 250);
        useDebate.getState().log({ agentId, provider: preferred, model: '-', ok: false, latencyMs: 0, note: `All models busy — waiting ${Math.round(wait / 1000)}s for cooldown` });
        await sleep(Math.max(0, wait), signal);
        continue;
      }
      // Re-probe offline providers once before giving up.
      if (attempt === 0) {
        await Promise.all([this.checkOllama(), this.checkGemini()]);
        continue;
      }
      throw new Error(`No model could answer for agent ${agentId}. Tried: ${hops.join(' → ') || 'nothing available'}`);
    }
    throw new Error('unreachable');
  }

  private async tryCandidate(
    agentId: number,
    cand: Candidate,
    req: LLMRequest,
    hops: string[],
    signal?: AbortSignal,
  ): Promise<{ data: any; latency: number } | null> {
    const dbg = useDebate.getState();
    const settings = useSettings.getState();

    for (let repair = 0; repair < 2; repair++) {
      const t0 = performance.now();
      try {
        if (cand.provider === 'gemini') await this.geminiLimiter.wait(signal);
        const r = await this.provider(cand.provider).generate(cand.model, repair === 0 ? req : {
          ...req,
          temperature: 0.6,
          prompt: req.prompt + '\n\nIMPORTANT: Your previous answer was not valid JSON. Reply with ONLY one JSON object matching the schema. No prose, no code fences.',
        }, signal);
        const latency = Math.round(performance.now() - t0);
        const data = parseLenientJSON(r.text);
        const rk = req.requiredKey ?? 'speech';
        const v = data?.[rk];
        if (!data || v === undefined || v === null || (typeof v === 'string' && !v.trim())) {
          throw new LLMError('bad_output', `Unparsable output: ${r.text.slice(0, 80)}`);
        }
        dbg.log({ agentId, provider: cand.provider, model: cand.model, ok: true, latencyMs: latency, note: hops.length ? `after fallback: ${hops.join(' → ')}` : 'ok' });
        if (cand.provider === 'ollama') dbg.setHealth('ollama', { status: 'ok', detail: 'Responding' });
        if (cand.provider === 'gemini') dbg.setHealth('gemini', { status: 'ok', detail: 'Responding' });
        return { data, latency };
      } catch (e: any) {
        if (e?.name === 'AbortError') throw e;
        const latency = Math.round(performance.now() - t0);
        const err: LLMError = e instanceof LLMError ? e : new LLMError('other', e?.message ?? String(e));
        dbg.log({ agentId, provider: cand.provider, model: cand.model, ok: false, latencyMs: latency, note: `${err.kind}: ${err.message.slice(0, 140)}` });

        switch (err.kind) {
          case 'bad_output':
            if (repair === 0) continue; // one repair retry on same model
            hops.push(`${key(cand)} bad output`);
            return null;
          case 'deprecated': {
            settings.markDead(key(cand));
            hops.push(`${key(cand)} deprecated`);
            if (cand.provider === 'gemini') {
              await this.checkGemini(); // refresh list + auto-switch configured model
            } else {
              await this.checkOllama();
            }
            return null;
          }
          case 'rate_limited': {
            const until = Date.now() + (err.retryAfterMs ?? 30_000);
            this.cooldownUntil.set(key(cand), until);
            hops.push(`${key(cand)} rate-limited`);
            if (cand.provider === 'gemini') dbg.setHealth('gemini', { status: 'cooldown', detail: `Rate limited, retry in ${Math.round((until - Date.now()) / 1000)}s`, until });
            return null;
          }
          case 'offline':
            this.providerBlockedUntil[cand.provider] = Date.now() + OFFLINE_RECHECK_MS;
            dbg.setHealth(cand.provider, { status: 'offline', detail: err.message });
            hops.push(`${cand.provider} offline`);
            return null;
          case 'auth':
            this.providerBlockedUntil[cand.provider] = Date.now() + AUTH_BLOCK_MS;
            dbg.setHealth(cand.provider, { status: 'auth', detail: err.message });
            hops.push(`${cand.provider} auth error`);
            return null;
          default:
            hops.push(`${key(cand)} error`);
            return null;
        }
      }
    }
    return null;
  }
}

export const modelRouter = new ModelRouter();
