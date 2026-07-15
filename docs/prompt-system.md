# Claude API Prompt System Design

## 1. Prompt Versioning

Every prompt template is versioned independently. Versions are tracked in the database alongside generated content for auditability and A/B testing.

- **Format**: `{prompt_type}_v{major}_{variant}` (e.g., `building_generation_v1_default`, `quest_generation_v2_creative`)
- **Storage**: Prompt templates are stored as YAML files in `/backend/prompts/`, keyed by version
- **History**: Previous major versions are retained for at least 90 days to support rollback
- **Changelog**: Each version update must document what changed, why, and the impact on output quality/cost

**Version lifecycle**:
| Stage | Description |
|-------|-------------|
| `draft` | In development, not served to players |
| `canary` | Served to 5% of players for validation |
| `stable` | Served to all players |
| `deprecated` | Still available for rollback, not served by default |
| `archived` | Removed from active rotation |

---

## 2. Template Variables

All prompts use Handlebars-style `{{VARIABLE_NAME}}` placeholders. The prompt system resolves these server-side before sending to the API.

### Available Variables

| Variable | Type | Source | Description |
|----------|------|--------|-------------|
| `{{PLAYER_PROFILE}}` | JSON | `players` table | username, playstyle, premium_tier, created_at |
| `{{EVENT_SUMMARY}}` | JSON | `events` table | Recent event_type, event_data (last 10 events) |
| `{{KINGDOM_STATE}}` | JSON | `kingdoms` table | era, reality, focus, gold, population |
| `{{EXISTING_BUILDINGS}}` | JSON | `buildings` table | Current buildings list (name, category, tier, grid_x, grid_y) |
| `{{TIME_CONTEXT}}` | derived | server clock | In-game day/night, season, time since last session |
| `{{PLAYER_HISTORY}}` | JSON | `content_cache` | Previously accepted/reviewed content for taste detection |
| `{{COHORT_ID}}` | string | config | A/B test cohort assignment for variant routing |

### Variable Resolution Order

1. Validate all required variables are present (fail fast if missing)
2. Truncate oversized variables (`{{EXISTING_BUILDINGS}}` capped at 20 buildings)
3. Sanitize for prompt injection (strip control characters, escape double braces)
4. Render into template

---

## 3. Output Schema Enforcement

Every prompt includes a structured JSON schema requirement. The system enforces parsing and validation on every response.

### Example Schema Block (appended to all generation prompts)

```
You must respond with ONLY valid JSON matching this schema:
{
  "data": { ... },
  "metadata": {
    "model_used": "string",
    "generation_time_ms": "number",
    "prompt_version": "string"
  }
}
```

### Validation Pipeline

1. **Parse check**: Attempt `JSON.parse()`. On failure, retry with a "Please respond with valid JSON" prompt (max 2 retries)
2. **Schema check**: Validate against a Zod schema for the prompt type
3. **Balance check**: Generated values must not exceed kingdom resource caps
4. **Uniqueness check**: Content must not duplicate existing items (fuzzy match on name/title)
5. **Safety check**: Reject content containing prohibited terms, overly violent themes, or NSFW material

---

## 4. Three-Tier Quality Routing

Routes requests to the appropriate Claude model based on task complexity and value to the player experience.

| Tier | Model | Cost | Use Case | Max Output |
|------|-------|------|----------|------------|
| **Haiku** | `claude-3-5-haiku-latest` | $0.25/M input, $1.25/M output | Classification, quick labels, personality detection, simple choices | 150 tokens |
| **Sonnet** | `claude-3-5-sonnet-latest` | $3/M input, $15/M output | Building generation, quest generation, dialogue | 500 tokens |
| **Opus** | `claude-3-opus-latest` | $15/M input, $75/M output | Complex narrative arcs, multi-turn NPC conversations, emergent storyline generation | 2000 tokens |

### Routing Logic

```javascript
function selectModel(task) {
  if (task.type === 'classification' || task.type === 'detection') return 'haiku';
  if (task.type === 'generation' && task.complexity < 0.7) return 'sonnet';
  if (task.type === 'narrative' || task.complexity >= 0.7) return 'opus';
  return 'sonnet'; // default
}
```

### Cost Tracking

Every API call logs model, token count, cost, prompt version, and latency to a `prompt_usage` table for cost analysis.

---

## 5. Prompt Library Organization

```
/backend/prompts/
|-- building_generation/
|   |-- v1_default.prompt.yaml
|   |-- v2_thematic.prompt.yaml
|   |-- README.md
|
|-- quest_generation/
|   |-- v1_default.prompt.yaml
|   |-- v2_role_based.prompt.yaml
|   |-- v3_dynamic_difficulty.prompt.yaml
|
|-- personality_detect/
|   |-- v1_classifier.prompt.yaml
|   |-- v2_detailed.prompt.yaml
|
|-- narrative/
|   |-- v1_event_description.prompt.yaml
|   |-- v2_emergent_story.prompt.yaml
|
|-- shared/
|   |-- schema_definitions.yaml
|   |-- output_constraints.yaml
|   |-- safety_filters.yaml
```

### Template File Format (YAML)

```yaml
# building_generation/v1_default.prompt.yaml
version: v1
tier: sonnet
description: Default building generation prompt
variables:
  required: [KINGDOM_STATE, EXISTING_BUILDINGS]
  optional: [PLAYER_PROFILE]
schema_ref: shared/schema_definitions.yaml#building
content: |
  You are managing a procedurally generated kingdom.

  Current kingdom state:
  {{KINGDOM_STATE}}

  Existing buildings:
  {{EXISTING_BUILDINGS}}

  Generate a new building that fits this kingdom.
  {{#if PLAYER_PROFILE}}
  Consider that the player prefers {{PLAYER_PROFILE.playstyle}} playstyle.
  {{/if}}
```

---

## 6. A/B Testing

Prompts support cohort-based A/B testing to iteratively improve generation quality.

### Configuration

```javascript
// config/ab_testing.json
{
  "building_generation": {
    "cohort_a":  { "version": "v1_default",  "weight": 0.5 },
    "cohort_b":  { "version": "v2_thematic", "weight": 0.5 }
  }
}
```

### Player Assignment

Players are assigned a cohort via `SELECT floor(random() * N)` on first session. The cohort ID is stored in their player profile and used consistently for all prompt routing. This ensures a given player always sees the same prompt version during a test, preventing confusing UX.

### Metrics Tracked per Cohort

- Player retention (7-day, 30-day)
- Content acceptance rate (how often players keep AI-generated content)
- Session length
- Generation request frequency (are they engaging with the feature?)
- Manual re-roll rate (are they rejecting AI output?)

---

## 7. Fallback Chain

If any tier fails, the system cascades through progressively cheaper/less capable alternatives.

```
[Standard Flow]
  Sonnet (primary)
    |
    v (on error/rate-limit/timeout)
  Haiku (fallback tier 1)
    |
    v (on error)
  Mock (fallback tier 2)

[Opus flow for narrative]
  Opus (primary)
    |
    v (on error)
  Sonnet (fallback)
    |
    v (on error)
  Haiku (fallback)
    |
    v (on error)
  Mock
```

### Fallback Triggers

| Condition | Action |
|-----------|--------|
| API returns 429 (rate limited) | Wait 1s with exponential backoff, fallback after 3 retries |
| API returns 500 or network error | Immediate fallback to next tier |
| Response exceeds 5s P95 latency | Log warning, continue (do not fallback on latency alone) |
| Parse/validation failure (3 attempts) | Fallback to next tier |
| Budget cap reached for current tier | Route to next cheapest tier |

### Mock Fallback

Each prompt type has a curated set of hand-written fallback responses stored in `/backend/data/mock_responses/`. These are simple, correct, and boring -- they keep the game functional during an outage but lack the depth of AI-generated content.

---

## 8. Content Validation Pipeline

Every generated item passes through a four-stage validation gate before being presented to the player.

```
Raw AI Output
    |
    v
[1. Schema Check] --- FAIL --> Retry or Fallback
    | PASS
    v
[2. Balance Check] --- FAIL --> Reject (re-route to regen with constraints)
    | PASS
    v
[3. Uniqueness Check] - FAIL --> Reject (re-route to regen)
    | PASS
    v
[4. Cache Check] ------ HIT --> Use cached version (skip generation cost)
    | MISS
    v
Present to Player
```

### 1. Schema Check
- Validates JSON structure matches expected schema using Zod
- Checks required fields exist and types are correct
- Verifies string lengths and number ranges are within bounds

### 2. Balance Check
- Building costs must not create negative gold
- Building tiers must be achievable for kingdom era
- Population requirements must be satisfied
- Resource costs must be within kingdom capacity

### 3. Uniqueness Check
- Building names are compared against existing buildings (case-insensitive, fuzzy)
- Quest titles checked against active and completed quests
- Threshold: >85% similarity triggers regeneration

### 4. Cache Check
- Before any generation call, check content_cache for existing valid content
- Cache key: `{player_id}:{content_type}:{context_hash}`
- Cache TTL: 1 hour for generic content, 24 hours for personalized content

---

## 9. Cost Optimization Strategy

### Cache Common Patterns

- **Contextual caching**: Identical kingdom states produce identical generation requests -- cache the output
- **Player-specific caching**: Same player requesting same content type within a session gets cached result
- **Session-based invalidation**: Cache invalidated when kingdom state changes (new building, gold change, etc.)

### Batch Similar Requests

- Queue generation requests for 500ms debounce window
- If 3+ requests with the same `content_type` arrive, batch them into a single request with multiple slots
- Reduces API calls by ~30% during burst activity

### Debounce Rapid Generations

```javascript
// Debounce configuration
const DEBOUNCE_CONFIG = {
  building_generation:  { window: 2000, max_calls: 1 }, // max 1 per 2s
  quest_generation:     { window: 5000, max_calls: 1 }, // max 1 per 5s
  personality_detect:   { window: 60000, max_calls: 1 }, // max 1 per 60s
  narrative:            { window: 3000, max_calls: 2 }, // max 2 per 3s
};
```

### Token Budget Tracking

- Daily token budget per player (e.g., free tier = 2000 tokens/day, premium = 10000 tokens/day)
- Budget resets at midnight UTC
- When budget is exhausted, route to mock responses and notify player

### Additional Savings

- Use prompt caching (`cache_control` parameter) for system prompts that repeat across requests
- Set appropriate `max_tokens` limits per task (don't request 500 tokens for a classification task)
- Monitor and alert when daily cost exceeds configured threshold ($5/day dev, $50/day prod)
