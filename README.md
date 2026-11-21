# Debate Arena 3D

A 3D simulation of a debate between LLM agents. You type a motion; two teams argue it live in a 3D hall, with a jury moderating and an expert audience fact-checking them. Agents have personalities, different levels of knowledge, emotions that change during the debate, and grudges against each other, so most debates get tense.

Built on [The Delegation](https://github.com/arturitu/the-delegation) by Arturo Paracuellos. Its WebGPU character engine, pathfinding and state machine are reused here; the agency/kanban layer was replaced with a debate engine.

## The cast

| Seat | Default persona | Knowledge | Temper |
|---|---|---|---|
| Jury / Moderator | Judge Halvorsen: stern, fair | Expert | Low |
| Pro · Captain | Marcus Vale: charismatic orator | Intermediate | Medium |
| Pro · Analyst | Dr. Aiko Tanaka: data-driven | Expert | Low |
| Pro · Firebrand | Rico Banks: hot-headed, overclaims | Novice | High |
| Con · Captain | Victoria Crane: cold, sarcastic strategist | Expert | Low |
| Con · Idealist | Samuel Okafor: moral, passionate | Intermediate | Medium-high |
| Con · Rookie | Lily Chen: nervous first-timer | Novice | High |
| Audience | Prof. Elena Ruiz: fact-checker | Scholar | Low |
| Audience | Theo Marsh: journalist, calls out fallacies | Scholar | Low |

You can change names, personalities, knowledge levels and temper on the setup screen.

## How tension builds

- **Emotion model:** every agent has an emotion (calm, confident, smug, nervous, defensive, frustrated, angry, embarrassed…), an intensity and a stress level. Being attacked, publicly fact-checked or warned raises stress, depending on the agent's temper. Each agent also keeps a grudge list of who attacked them and what they said. All of this goes into the agent's next prompt.
- **Interruptions:** the person being attacked may cut in mid-speech. The chance depends on their stress × temper and on the room's tension. The original speaker may fire back.
- **Moderator:** when tension or anger gets too high, the jury calls the offender to order and issues formal warnings, which cost conduct points.
- **Audience fact-checks:** novice debaters are told to argue from gut feeling and sometimes get facts wrong. The expert audience catches it, which embarrasses them and swings momentum to the other team.
- **Visuals:**
  - facial expressions for each emotion;
  - bodies flush red when angry and pink when embarrassed;
  - reaction animations;
  - listeners turn to face whoever is speaking;
  - a tension ring on the floor that turns red and pulses as tension rises;
  - a live scoreboard screen;
  - a camera that follows the speaker.

Debate flow:
1. The jury opens.
2. The captains give opening statements.
3. 1–4 clash rounds, each ending with a jury ruling.
4. The audience gets the floor.
5. The captains give closing statements.
6. The jury gives the final verdict and names the MVP.

## v2 features

- **You are in the audience:** type in the bar at the bottom to **interrupt** (cuts the current speech) or **comment**, addressed to whoever is speaking or to any agent. The agent decides in character whether to **accept** or **refuse** your interjection. Agents can also refuse interruptions from the AI audience and from opponents.
- **The jury enforces the motion:** after each debater speech, the jury runs a relevance check on the local model. Drifting off-topic earns a warning and a strike for the team. Every team gets at least one warning; when it runs out of strikes, the jury stops the debate and the other team wins by forfeit. Policy per session: strict (2 strikes), normal (3) or lenient (warnings only).
- **Session history:** every debate is saved with its full configuration, progress and status (live, finished, stopped by jury, unfinished), transcript, stats and an LLM-written **recap in English and Bahasa Indonesia**.
- **New debate / session:** start one from the top bar, with title, motion, rounds, language, off-topic policy, your participation, models and personas. From History you can re-run a session or edit its configuration first.
- The UI is available in **EN / ID**. See `PROJECT-AUDIT-TRAIL.MD` for the full change log.

## Models: local Qwen + Gemini free tier, with fallback

Each agent is assigned **Gemini** or **local Qwen (Ollama)** on the setup screen. There are three presets:
- **Recommended split** (default): the jury, the two audience members and both captains use Gemini; the other four debaters use Qwen. Each team has one Gemini member.
- **All Gemini**
- **All local**

**Fallback chain for each call:** the model you picked → other models from the same provider → the other provider's models.

What happens on each kind of error:

| Error | What happens |
|---|---|
| Model not found or deprecated (HTTP 404, "not supported"…) | Marked dead and remembered across sessions. For Gemini, the live model list is fetched again and another free flash-lite model is picked automatically. |
| 429 or overloaded | That model waits out its cooldown (uses the retry-after delay from the response). |
| Ollama not running / network error | That provider is skipped and checked again after 30 s. |
| Bad or missing API key | Gemini is skipped. |
| Invalid JSON | Retried once on the same model with a "repair" prompt. |

Gemini only uses free-tier **flash-lite** models: `gemini-3.1-flash-lite` by default, falling back only to other flash-lite models (never flash/pro). A client-side rate limiter keeps it within the free tier (10 requests per minute by default, adjustable). The **model log** panel (activity icon in the top bar) and the agent cards show which model actually answered and whether a fallback happened.

## Getting started

```bash
# 1. Local model
ollama pull qwen3.5        # or any other model; choose it on the setup screen
ollama serve               # usually already running

# 2. App
npm install
npm run dev                # http://localhost:3000
```

Optional: paste a [Gemini API key](https://aistudio.google.com/app/apikey) on the setup screen. It is stored only in your browser's localStorage and sent only to Google's API. Without a key, Gemini-assigned agents fall back to local models automatically.

Requirements:
- **Browser:** a recent Chrome or Edge, because the renderer uses WebGPU.
- **Ollama connection:** the dev server proxies `/ollama` → `http://127.0.0.1:11434`, so the browser hits no CORS issues. If you deploy the built app somewhere else, set the Ollama URL on the setup screen and allow the page's origin with `OLLAMA_ORIGINS`.

## Project layout

```
src/
  debate/        DebateEngine (script + interruptions/warnings/fact-checks), EmotionModel,
                 prompts + JSON schemas, roster, DebateSession (playback, TTS), tts
  llm/           ModelRouter (fallback/health/rate limit), Gemini + Ollama providers
  simulation/    WebGPU engine from The Delegation + ArenaBuilder (debate hall, navmesh,
                 tension ring, scoreboard) + StageDirector (3D choreography)
  interface/     Setup, top bar, roster, transcript, 3D overlay bubbles, verdict, model log
  store/         Zustand stores (settings persisted to localStorage)
```

## License & credits

- **Code:** MIT. Based on The Delegation © Arturo Paracuellos.
- **3D models** (`public/models`): © Arturo Paracuellos ([unboring.net](https://unboring.net)), licensed **CC BY-NC 4.0**. You may use them for personal and educational purposes with credit; commercial use is not allowed.
