/**
 * LLM Service — wraps Claude API calls with prompt templates,
 * structured output handling, and fallback to mock data.
 */

const { Anthropic } = require("@anthropic-ai/sdk");
const fs = require("fs");
const path = require("path");

// Lazy-init Anthropic client
let anthropic = null;
function getClient() {
  if (!anthropic && process.env.ANTHROPIC_API_KEY) {
    anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  }
  return anthropic;
}

// Load prompt templates
function loadPrompt(name) {
  try {
    return fs.readFileSync(
      path.join(__dirname, "..", "prompts", name),
      "utf-8"
    );
  } catch (e) {
    console.warn(`[LLM] Could not load prompt: ${name}`);
    return "";
  }
}

/**
 * Generate new building options based on player behavior.
 * This is the core AI feature.
 */
async function generateBuildings(playerData) {
  const client = getClient();
  const promptTemplate = loadPrompt("building_generation.txt");

  if (!client || !promptTemplate) {
    console.log("[LLM] Using mock building generation (no API key or prompt)");
    return mockGenerateBuildings(playerData);
  }

  try {
    const systemPrompt = promptTemplate
      .replace("{{PLAYER_PROFILE}}", JSON.stringify(playerData.profile, null, 2))
      .replace("{{EVENT_SUMMARY}}", JSON.stringify(playerData.event_summary, null, 2))
      .replace("{{KINGDOM_STATE}}", JSON.stringify(playerData.kingdom, null, 2));

    const response = await client.messages.create({
      model: process.env.AI_MODEL_PRIMARY || "claude-sonnet-4-6",
      max_tokens: 2048,
      temperature: 0.8,
      system: systemPrompt,
      messages: [
        {
          role: "user",
          content: `Generate 3 new building options for this player based on their playstyle and recent activity.

Recent events: ${JSON.stringify(playerData.recent_events?.slice(-10) || [])}

Existing buildings: ${JSON.stringify(playerData.existing_building_names || [])}

Respond with a JSON object containing a "buildings" array. Each building must have:
- name (string, creative and thematic)
- description (string, 1-2 sentences)
- category (string: residential|economic|military|cultural|magic|exploration)
- cost (object with gold, and optionally wood, stone, gems)
- effect (string, what gameplay benefit it provides)
- synergy_with (array of building names it works well with)
- rarity (string: common|uncommon|rare|epic)
- generated_because (string, explain WHY this building fits the player's style)`,
        },
      ],
    });

    // Extract JSON from response
    const text = response.content[0]?.text || "";
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      console.error("[LLM] Could not parse JSON from response:", text);
      return mockGenerateBuildings(playerData);
    }

    const result = JSON.parse(jsonMatch[0]);
    console.log(`[LLM] Generated ${result.buildings?.length || 0} buildings`);
    return result.buildings || [];
  } catch (error) {
    console.error("[LLM] Building generation failed:", error.message);
    return mockGenerateBuildings(playerData);
  }
}

/**
 * Analyze playstyle (lightweight — uses Haiku for cost efficiency).
 */
async function analyzePlaystyle(playerData) {
  const client = getClient();
  const promptTemplate = loadPrompt("personality_detect.txt");

  if (!client) {
    return { playstyle: "UNKNOWN", confidence: 0, archetypes: {} };
  }

  try {
    const response = await client.messages.create({
      model: process.env.AI_MODEL_LIGHT || "claude-haiku-4-5",
      max_tokens: 500,
      temperature: 0.3,
      system: promptTemplate,
      messages: [
        {
          role: "user",
          content: `Analyze this player's playstyle based on their behavior data:

Summary: ${JSON.stringify(playerData.summary)}
Local classification: ${JSON.stringify(playerData.local_classification)}

Respond with JSON:
{
  "playstyle": "AGGRESSIVE|PEACEFUL|TRADER|EXPLORER|MAGE|BUILDER|HYBRID",
  "confidence": 0.0-1.0,
  "archetypes": { "aggressive": 0.0-1.0, "peaceful": 0.0-1.0, "trader": 0.0-1.0, "explorer": 0.0-1.0, "mage": 0.0-1.0, "builder": 0.0-1.0 },
  "reasoning": "Brief explanation of classification"
}`,
        },
      ],
    });

    const text = response.content[0]?.text || "";
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return { playstyle: "UNKNOWN", confidence: 0, archetypes: {} };

    return JSON.parse(jsonMatch[0]);
  } catch (error) {
    console.error("[LLM] Playstyle analysis failed:", error.message);
    return { playstyle: "UNKNOWN", confidence: 0, archetypes: {} };
  }
}

// --- Mock Data (for development without API key) ---

function mockGenerateBuildings(playerData) {
  const profile = playerData.profile || {};
  const style = profile.playstyle || "UNKNOWN";
  const favoriteEffect = profile.favorite_effect || "";

  const mockPools = {
    AGGRESSIVE: [
      {
        name: "War Drums Tower",
        description: "A towering drum platform that rallies nearby troops and increases attack speed of adjacent military buildings by 20%.",
        category: "military",
        cost: { gold: 300, wood: 100, stone: 50 },
        effect: "+20% attack speed to adjacent military buildings",
        synergy_with: ["Barracks", "Archery Range"],
        rarity: "rare",
        generated_because: "Player shows aggressive playstyle and frequently chooses bomb effects.",
      },
      {
        name: "Siege Workshop",
        description: "Crafts devastating siege equipment for wall-breaking attacks against rival kingdoms.",
        category: "military",
        cost: { gold: 400, wood: 150, stone: 100 },
        effect: "Unlocks siege attacks against other kingdoms",
        synergy_with: ["Blacksmith", "Barracks"],
        rarity: "uncommon",
        generated_because: "Aggressive expansion pattern with military focus detected.",
      },
      {
        name: "Warlord's Throne",
        description: "A throne room that inspires fear. Reduces training time of military units by 30%.",
        category: "military",
        cost: { gold: 600, stone: 250 },
        effect: "-30% military unit training time",
        synergy_with: ["Barracks", "War Drums Tower"],
        rarity: "epic",
        generated_because: "Player consistently expands through military means.",
      },
    ],
    PEACEFUL: [
      {
        name: "Harmony Garden",
        description: "A tranquil garden that boosts happiness and attracts rare wildlife. Adjacent residential buildings gain +10% population.",
        category: "cultural",
        cost: { gold: 200, wood: 80 },
        effect: "+10% population in adjacent residential buildings, +5 happiness",
        synergy_with: ["Cottage", "Temple"],
        rarity: "uncommon",
        generated_because: "Player avoids conflict and prefers peaceful expansion.",
      },
      {
        name: "Artisans' Quarter",
        description: "A district of master craftsmen creating beautiful works. Generates gold and cultural influence.",
        category: "cultural",
        cost: { gold: 350, wood: 100, stone: 50 },
        effect: "+4 gold/min, unlocks unique decorations",
        synergy_with: ["Market", "Library"],
        rarity: "rare",
        generated_because: "Builder-focused player valuing quality and aesthetics.",
      },
      {
        name: "Meditation Grove",
        description: "Ancient trees where citizens find peace. Reduces all resource costs by 5% kingdom-wide.",
        category: "cultural",
        cost: { gold: 500, wood: 200, gems: 5 },
        effect: "-5% all building costs kingdom-wide",
        synergy_with: ["Harmony Garden", "Temple"],
        rarity: "epic",
        generated_because: "Deeply peaceful playstyle with focus on harmony.",
      },
    ],
    MAGE: [
      {
        name: "Frost Spire",
        description: "A towering ice crystal that mirrors your love of freeze effects. Slows all threats and creates beautiful auroras.",
        category: "magic",
        cost: { gold: 350, gems: 10 },
        effect: "Slows all enemy movement by 30% in kingdom radius",
        synergy_with: ["Crystal Garden", "Temple"],
        rarity: "rare",
        generated_because: `Player consistently chooses ${favoriteEffect || "control"} effects in mini-games.`,
      },
      {
        name: "Arcane Academy",
        description: "Where mages learn to bend reality. Unlocks magical building upgrades and spell research.",
        category: "magic",
        cost: { gold: 500, stone: 150, gems: 15 },
        effect: "Unlocks magical upgrade path for all buildings",
        synergy_with: ["Library", "Frost Spire"],
        rarity: "epic",
        generated_because: "Player shows strong affinity for magical and mystical gameplay.",
      },
      {
        name: "Prism Observatory",
        description: "A crystal dome that captures starlight. Reveals hidden resources and generates gems.",
        category: "magic",
        cost: { gold: 400, wood: 100, gems: 8 },
        effect: "Reveals hidden resources, +2 gems/day",
        synergy_with: ["Arcane Academy", "Library"],
        rarity: "rare",
        generated_because: "Exploration + magic hybrid playstyle detected.",
      },
    ],
    TRADER: [
      {
        name: "Grand Bazaar",
        description: "A sprawling marketplace attracting merchants from distant lands. Doubles trade route income.",
        category: "economic",
        cost: { gold: 400, wood: 150, stone: 100 },
        effect: "+100% trade route income",
        synergy_with: ["Market", "Road"],
        rarity: "rare",
        generated_because: "Player shows strong economic and trading preferences.",
      },
      {
        name: "Merchant Guild Hall",
        description: "HQ for the merchant guild. Unlocks special trade deals and reduces market prices by 15%.",
        category: "economic",
        cost: { gold: 300, wood: 120 },
        effect: "-15% market prices, unlocks special trade deals",
        synergy_with: ["Market", "Grand Bazaar"],
        rarity: "uncommon",
        generated_because: "Trade-focused playstyle with economic optimization.",
      },
      {
        name: "Harbor Office",
        description: "Manages maritime trade. Unlocks sea trade routes with 2x value.",
        category: "economic",
        cost: { gold: 500, wood: 200, stone: 150 },
        effect: "Unlocks sea trade routes (2x value)",
        synergy_with: ["Grand Bazaar", "Market"],
        rarity: "epic",
        generated_because: "Advanced economic playstyle ready for international trade.",
      },
    ],
    UNKNOWN: [
      {
        name: "Traveler's Rest",
        description: "A cozy inn that attracts wandering merchants and adventurers with unique goods.",
        category: "economic",
        cost: { gold: 150, wood: 100 },
        effect: "Attracts rare merchant visits with unique items",
        synergy_with: ["Market", "Road"],
        rarity: "common",
        generated_because: "New kingdom — versatile economic building to support growth.",
      },
      {
        name: "Scout's Lookout",
        description: "A tall watchtower revealing hidden resources and expanding visible territory.",
        category: "exploration",
        cost: { gold: 100, wood: 80, stone: 20 },
        effect: "+3 grid visibility range, reveals nearby resources",
        synergy_with: ["Road"],
        rarity: "common",
        generated_because: "Early game exploration to discover development opportunities.",
      },
      {
        name: "Town Square",
        description: "The heart of your growing settlement. Increases happiness and attracts new citizens.",
        category: "residential",
        cost: { gold: 120, wood: 60, stone: 40 },
        effect: "+5 happiness, +1 population growth per day",
        synergy_with: ["Cottage", "Market"],
        rarity: "common",
        generated_because: "Foundational building for a new kingdom's civic center.",
      },
    ],
  };

  const pool = mockPools[style] || mockPools["UNKNOWN"];
  // Return 2-3 random buildings from the appropriate pool
  const shuffled = [...pool].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, Math.min(3, shuffled.length));
}

module.exports = { generateBuildings, analyzePlaystyle };
