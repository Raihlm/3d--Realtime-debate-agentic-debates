# 3D AI Debate Arena — built on "The Delegation"

## Context
The project folder `c:\Users\PC\Documents\Projects\3d-agenticTeams` is empty. The goal: a 3D simulation of a debate on a topic the user types in, built from https://github.com/arturitu/the-delegation (MIT code; 3D models are CC BY-NC 4.0, fine for personal/educational use with credit in the README).

Participants (9 LLM agents):
- **Team Pro and Team Con**, 3 members each. Every member has a different personality and a different knowledge level.
- **1 Jury**, who also moderates.
- **2 Audience members** who know more than the teams and correct and criticize them.

Agents show emotions, and the debate has real tension. Two free LLMs are used: local **Qwen 3.5 through Ollama** and **Gemini free tier**. You can pick the model for each agent, and calls automatically fall back to another model when one is deprecated or unavailable.

Decisions you made:
- **Default model split:** the Jury, both Audience members and both team captains use Gemini. The other 4 debaters use Qwen, so each team has one Gemini member.
- **Language:** you pick it on the setup screen. The default is English.
- **Voice:** browser text-to-speech is available behind a toggle that starts off.

Environment checked: Node 20 and npm 10 are installed. Ollama is running with `qwen3.5:latest` (9.7B, Q4_K_M). There is no git repo yet.

## Approach
1. Copy the reference repo into the project folder.
2. Keep its 3D simulation core.
3. Delete its task/kanban/agency layer.
4. Add a debate engine, an emotion and tension model, a multi-provider LLM router, and a debate UI.

### 1. Keep from the reference (copy, then make small edits)
- `src/simulation/core/Engine.ts` and `Stage.ts`. Edit: a camera preset for the arena and a "director cam" that follows whoever is speaking (uses the existing `setFollowTarget`).
- `src/simulation/CharacterController.ts`: `moveTo`, `walkToPoi`, `play`, `setSpeaking`.
- `src/simulation/behavior/*`:
  - `CharacterStateMachine` gets new states such as `angry_talk` and `embarrassed`. They are built from the existing animations: Talk, Sad, Happy, LookAround, Wave, Pick.
  - `ExpressionBuffer.EXPRESSIONS` gets new emotion faces. Each face pairs one of the existing eye cells with one of the existing mouth cells, so no new art is needed. I will look at the atlas PNGs inside `character.glb` before choosing the pairs.
- `src/simulation/pathfinding/*`: `NavMeshManager.loadFromGeometry` and `PathAgent`, unchanged.
- `src/simulation/world/PoiManager.ts`: unchanged.
- `src/simulation/entities/CharacterManager.ts`:
  - The instance count comes from the roster (9 characters, no player avatar).
  - Characters start at their seat positions.
  - Team colors: blue shades for Pro, orange/red shades for Con, gold for the Jury, gray-green for the Audience.
  - Accessories: the Jury wears headphones and the debaters wear caps.
  - New `setEmotionTint(i, color, amount)` writes into `colorAttribute`. The body flushes red when angry and pale when nervous.
- `src/simulation/input/InputManager.ts`: trimmed to hover and select only. Clicking a character opens its inspector.
- `public/models/*.glb` and `public/vendor/draco/*`, plus the Tailwind, Inter and Zustand styling conventions.

### 2. Remove
Everything for kanban, tasks, team flow, React Flow, pricing, audit and BYOK, plus the `@google/genai` and `@xyflow/react` dependencies. Gemini is called directly over REST with `fetch`, so the model list can be fetched at runtime.

### 3. New: debate arena — `src/simulation/world/ArenaBuilder.ts`
- Loads `office.glb` and **reuses its furniture meshes** (chair, work-desk, board, plants, counter) by cloning them into a debate layout. This keeps the art style and the correct seat heights for the sit animation.
- The rest of the office is hidden.
- Layout:
  - Jury bench at the north end, raised desk.
  - Team Pro on the west and Team Con on the east: 3 desks and chairs each, angled toward the center.
  - Central lectern.
  - Audience gallery at the south end: 2 occupied chairs and a few empty ones for atmosphere.
- Registers POIs for each seat and for the lectern: `seat-<agentId>` with `sit_idle`, `lectern` with `idle`.
- Builds a procedural **grid navmesh** that leaves holes where the furniture is (cells of about 0.25 m, indexed geometry), so speakers walk around desks to reach the lectern.
- **Tension ring:** an emissive ring on the floor whose color goes from teal to red and pulses faster as tension rises.
- **Scoreboard screen:** a `CanvasTexture` on the board mesh showing the topic, phase, round scores and tension.

### 4. New: LLM layer — `src/llm/`
- `types.ts`: the `LLMProvider` interface, `generateJSON(prompt, schema)`, and error kinds (`deprecated`, `rate_limited`, `offline`, `bad_output`, `other`).
- `OllamaProvider.ts`:
  - `POST /api/chat` with `think: false`, `format: <JSON schema>` (structured output) and `stream: false`.
  - The base URL defaults to `/ollama`, which the Vite dev server proxies to `http://127.0.0.1:11434` so the browser hits no CORS problems.
  - The model defaults to `qwen3.5:latest` and can be changed. The "Test" button lists the installed models from `/api/tags`.
- `GeminiProvider.ts`:
  - REST `models/{m}:generateContent` with `responseMimeType: application/json` and `responseSchema`.
  - `listModels()` fetches the models that are currently available.
  - Seed list: `gemini-2.5-flash`, `gemini-2.5-flash-lite`, `gemini-3-flash-preview`. It is replaced by the live list once a key is entered.
- `ModelRouter.ts`, which handles the fallback:
  - Each agent gets an ordered candidate chain: the preferred model, then the other models from the same provider, then the other provider's models.
  - The error decides what happens:
    - **404, "not found", "deprecated" or "not supported":** the model is marked dead for the session (saved). For Gemini, the router refreshes `listModels()` and picks the closest flash model automatically.
    - **429:** the model cools down until the retry-after time passes.
    - **Network error (for example, Ollama not running):** the provider is marked offline and re-checked every 30 s.
    - **Bad JSON:** one retry with a "repair" prompt, then a lenient parse.
  - A per-provider rate limiter keeps Gemini under its free-tier requests-per-minute limit.
  - Every call is logged with agent, provider/model, latency and fallback hops. Agent cards show the model actually used, plus a fallback badge.
- `jsonUtils.ts`: lenient JSON extraction, plus stripping of `<think>` blocks.
- Settings are saved in `localStorage` through Zustand `persist`: provider config, Gemini key, per-agent assignment, and presets ("Recommended split", "All Gemini", "All local").

### 5. New: debate core — `src/debate/`
**`roster.ts`: default personas.** Names, personas and knowledge levels can be edited in setup.

| Seat | Persona | Mastery | Volatility |
|---|---|---|---|
| Pro captain | charismatic orator | broad / intermediate | medium |
| Pro analyst | calm, uses data | expert | low |
| Pro firebrand | hot-headed | novice; overclaims | high |
| Con captain | cold, sarcastic strategist | expert | low |
| Con idealist | passionate, argues from morals | intermediate | medium-high |
| Con rookie | nervous | novice; gets flustered | high under pressure |
| Jury | stern, fair moderator | expert | low |
| Audience: Professor | pedantic fact-checker | expert+ | low |
| Audience: Journalist | skeptical critic of logic and fallacies | expert+ | low |

**`EmotionModel.ts`**
- Each agent tracks `{emotion, intensity, stress}`. Emotions: calm, confident, smug, happy, amused, surprised, nervous, defensive, frustrated, angry, embarrassed, sad.
- A **grudge matrix** records how hostile each pair of agents has become.
- After each turn:
  - The person attacked gains stress in proportion to how hard the attack was and to their volatility.
  - A debater the audience corrects becomes embarrassed or defensive, and their teammates become slightly frustrated.
  - A speaker whose attack lands becomes confident or smug.
  - Everyone listening reacts (a face, sometimes an animation) without any LLM call.
  - Feelings decay back toward each agent's baseline.
- **Room tension (0–100)** = average stress + recent attack intensity.

**`prompts.ts`**
- Each prompt includes the persona, side, knowledge level, the agent's current emotion and stress, grudges ("you resent X for …"), room tension, the last ~10 transcript lines, instructions for the current phase, a word limit (40–90) and the language.
- Knowledge level is enforced in the prompt. Novices argue from intuition and are allowed to overstate or slip on facts, which gives the audience something real to correct. Experts cite specifics.
- JSON output per turn: `speech, emotion, intensity, target, attack_level(0-3), inner_thought`.
  - The Jury adds `warning`, `scores` and `ruling`.
  - The Audience adds `claim_checked`, `verdict` (correct/misleading/false) and `correction`.

**`DebateEngine.ts`: phase state machine**
1. Jury opens.
2. Captains give opening statements.
3. Clash rounds, 1–4 (default 2). Each round has 4 alternating speeches, rotating through the team members. The round ends with a short Jury ruling and a live score.
4. Audience floor: each Audience member critiques; anyone called out gets a one-line reply.
5. Captains give closing statements.
6. Verdict: scores on argument, evidence, rebuttal and conduct; the winner; the MVP; penalties. The winners play `happy_loop` and the losers play `sad`.

**How tension appears dynamically:**
- **Interruptions:** after an attack of level 2 or higher, the target cuts in with a short interjection. The chance is stress × volatility, capped at 0.7.
- **Moderator calls to order:** when tension goes above 75 or anyone's anger goes above 0.8, the Jury steps in. Warnings count against the conduct score.
- **Audience heckles and corrections:** these become more likely when a low-knowledge speaker makes confident claims.

**Pipelining:** the engine generates the next turn while the current one plays, so the wait for the model is mostly hidden. You can pause, resume, skip and set the speed (0.5×–2×).

**`TurnPlayer.ts`: plays each turn**
- **Bubble:** the speech bubble reveals its text as if being typed, with the mouth animated.
- **Stage directions** go to `DebateStageDirector.ts`, which replaces the task watcher in `SceneManager`: walk to the lectern for opening and closing statements, stand at the seat for rebuttals and interruptions, sit afterwards, and face the person being addressed.
- **Voice:** optional `speechSynthesis`, with pitch and rate set per agent and adjusted by emotion.

### 6. New: UI — `src/interface/`
- **SetupModal**
  - Topic, number of rounds, language, voice toggle.
  - Model settings: Ollama URL and model, Gemini key and model list, a Test button and health dot for each provider.
  - Model assignment: a preset picker and a dropdown for each agent.
  - Roster editor, collapsible.
- **TopBar:** topic, phase and round, an animated tension meter, a momentum bar between the teams, pause/skip/speed, settings.
- **RosterPanel (left):** one card per agent showing color, role, knowledge level, emotion chip with an intensity bar, stress bar and model badge.
- **TranscriptPanel (right):** a live transcript.
  - Interruptions, audience corrections and moderator warnings each have their own style.
  - A toggle reveals the agents' inner thoughts.
- **SpeechOverlay:** projected over the 3D view using the existing `npcScreenPositions` mechanism. The speaker gets a bubble; listeners get an emoji with an intensity ring.
- **ModelLogPanel:** each call with its latency and any fallback hops.
- **VerdictModal:** the scores, winner, MVP, highlights, and an "Export transcript (.md)" button.

### Config
- `vite.config.ts`: `base: '/'`, and `server.proxy['/ollama'] → http://127.0.0.1:11434` (rewrite strips the prefix).
- `package.json` is renamed. `README.md` gets setup steps, credit for the CC BY-NC assets, and a note that WebGPU needs Chrome or Edge.
- `git init` with a `.gitignore`. No commit unless you ask.

## Verification
1. `npm install`, `npm run lint` (tsc) and `npm run build` must pass.
2. Run `npm run dev` and open it in Chrome. The arena should render with 9 seated characters.
3. **Local only (no Gemini key):** start a debate on a sample topic. Every Gemini-assigned agent should fall back to Qwen, the log should show the fallback badges, and the debate should run through to the verdict.
4. **With a Gemini key:** check that the split is used.
5. **Deprecation test:** set the Gemini model to a fake or retired name. The router should mark it dead, refresh the model list and move on to a live model.
6. **Offline test:** stop Ollama in the middle of a debate. The Qwen agents should fall back to Gemini.
7. **Visual checks:** emotion faces and tint change, tension ring and meter rise during heated exchanges, at least one interruption and one Jury warning or Audience correction happens in a 2-round debate, the voice toggle works, and the transcript export downloads.
