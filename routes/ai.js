/**
 * AI Routes — endpoints for content generation and playstyle analysis.
 */

const express = require("express");
const router = express.Router();
const { generateBuildings, analyzePlaystyle } = require("../services/llm_service");
const { validateBuildings } = require("../services/content_validator");
const { v4: uuidv4 } = require("uuid");

// In-memory store for generation cooldowns (per player)
const cooldowns = new Map();

const COOLDOWN_FREE_MS = 2 * 60 * 60 * 1000;    // 2 hours for free players
const COOLDOWN_PREMIUM_MS = 30 * 60 * 1000;      // 30 minutes for premium


/**
 * POST /api/ai/generate-buildings
 *
 * The core endpoint. Takes player data, returns AI-generated buildings.
 * Rate-limited per player to control API costs.
 */
router.post("/generate-buildings", async (req, res) => {
  try {
    const { player_id, profile, event_summary, recent_events, kingdom, existing_building_names } = req.body;

    if (!player_id) {
      return res.status(400).json({ error: "player_id is required" });
    }

    // Check cooldown
    const isPremium = req.headers["x-premium"] === "true";
    const cooldownMs = isPremium ? COOLDOWN_PREMIUM_MS : COOLDOWN_FREE_MS;
    const lastGeneration = cooldowns.get(player_id);

    if (lastGeneration && Date.now() - lastGeneration < cooldownMs) {
      const remainingMs = cooldownMs - (Date.now() - lastGeneration);
      const remainingMin = Math.ceil(remainingMs / 60000);
      return res.status(429).json({
        error: "Generation cooldown active",
        retry_after_minutes: remainingMin,
        is_premium: isPremium,
      });
    }

    // Validate we have enough data
    if (!recent_events || recent_events.length < 3) {
      return res.status(400).json({
        error: "Not enough player data",
        message: "Play a bit more before requesting AI content!",
        min_events: 3,
        current_events: recent_events?.length || 0,
      });
    }

    const playerData = {
      profile: profile || {},
      event_summary: event_summary || {},
      recent_events: recent_events || [],
      kingdom: kingdom || {},
      existing_building_names: existing_building_names || [],
    };

    // Generate buildings via Claude
    const buildings = await generateBuildings(playerData);

    // Validate and sanitize
    const validated = validateBuildings(buildings);

    // Add metadata
    const enriched = validated.map((b) => ({
      ...b,
      _id: uuidv4(),
      _generated_at: new Date().toISOString(),
      _player_id: player_id,
    }));

    // Set cooldown
    cooldowns.set(player_id, Date.now());

    console.log(
      `[AI] Generated ${enriched.length} buildings for player ${player_id} ` +
      `(${isPremium ? "premium" : "free"}, style: ${profile?.playstyle || "unknown"})`
    );

    res.json({
      buildings: enriched,
      generation_id: uuidv4(),
      cooldown_minutes: isPremium ? 30 : 120,
    });
  } catch (error) {
    console.error("[AI] /generate-buildings error:", error);
    res.status(500).json({ error: "Generation failed. Please try again." });
  }
});


/**
 * POST /api/ai/analyze-playstyle
 *
 * Lightweight analysis endpoint. Uses Haiku for cost efficiency.
 */
router.post("/analyze-playstyle", async (req, res) => {
  try {
    const { player_id, summary, local_classification } = req.body;

    if (!player_id) {
      return res.status(400).json({ error: "player_id is required" });
    }

    const analysis = await analyzePlaystyle({
      summary: summary || {},
      local_classification: local_classification || {},
    });

    res.json({
      player_id,
      analysis,
      analyzed_at: new Date().toISOString(),
    });
  } catch (error) {
    console.error("[AI] /analyze-playstyle error:", error);
    res.status(500).json({ error: "Analysis failed." });
  }
});


/**
 * GET /api/ai/cooldown/:player_id
 *
 * Check when a player can next request AI generation.
 */
router.get("/cooldown/:player_id", (req, res) => {
  const { player_id } = req.params;
  const isPremium = req.headers["x-premium"] === "true";
  const cooldownMs = isPremium ? COOLDOWN_PREMIUM_MS : COOLDOWN_FREE_MS;
  const lastGeneration = cooldowns.get(player_id);

  if (!lastGeneration) {
    return res.json({ can_generate: true, cooldown_minutes: 0 });
  }

  const elapsed = Date.now() - lastGeneration;
  if (elapsed >= cooldownMs) {
    return res.json({ can_generate: true, cooldown_minutes: 0 });
  }

  const remainingMs = cooldownMs - elapsed;
  res.json({
    can_generate: false,
    cooldown_minutes: Math.ceil(remainingMs / 60000),
    is_premium: isPremium,
  });
});

module.exports = router;
