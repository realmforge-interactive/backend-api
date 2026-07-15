/**
 * Content Validator — ensures AI-generated buildings are balanced and valid
 * before being sent to the player. Prevents OP content and broken stats.
 */

const VALID_CATEGORIES = [
  "residential", "economic", "military", "cultural",
  "magic", "exploration", "defense", "production",
];

const VALID_RARITIES = ["common", "uncommon", "rare", "epic", "legendary"];

// Max values by rarity to prevent overpowered content
const RARITY_CAPS = {
  common:    { gold_cost: 200,  production_bonus: 2,   percentage_bonus: 10 },
  uncommon:  { gold_cost: 400,  production_bonus: 4,   percentage_bonus: 15 },
  rare:      { gold_cost: 800,  production_bonus: 8,   percentage_bonus: 25 },
  epic:      { gold_cost: 1600, production_bonus: 15,  percentage_bonus: 40 },
  legendary: { gold_cost: 5000, production_bonus: 30,  percentage_bonus: 60 },
};

/**
 * Validate and sanitize an array of AI-generated buildings.
 * Returns only valid buildings.
 */
function validateBuildings(buildings) {
  if (!Array.isArray(buildings)) {
    console.warn("[Validator] Expected array, got:", typeof buildings);
    return [];
  }

  return buildings
    .map((b, i) => _validateOne(b, i))
    .filter((b) => b !== null);
}

function _validateOne(building, index) {
  if (!building || typeof building !== "object") {
    console.warn(`[Validator] Building ${index} is not an object`);
    return null;
  }

  const errors = [];

  // Required fields
  if (!building.name || typeof building.name !== "string" || building.name.length < 2) {
    errors.push("Invalid or missing name");
  }
  if (!building.description || typeof building.description !== "string" || building.description.length < 10) {
    errors.push("Description too short or missing");
  }
  if (!building.category || !VALID_CATEGORIES.includes(building.category)) {
    // Try to fix — default to "economic"
    building.category = "economic";
  }
  if (!building.cost || typeof building.cost !== "object") {
    errors.push("Missing cost");
  } else {
    if (!building.cost.gold || building.cost.gold < 0) {
      building.cost.gold = 50; // Default cost
    }
  }
  if (!building.rarity || !VALID_RARITIES.includes(building.rarity)) {
    building.rarity = "common"; // Default rarity
  }

  // Sanitize strings (prevent injection, limit length)
  building.name = _sanitizeString(building.name, 40);
  building.description = _sanitizeString(building.description, 200);
  building.effect = _sanitizeString(building.effect || "No special effect", 150);
  building.generated_because = _sanitizeString(
    building.generated_because || "AI-generated for your playstyle",
    200
  );

  // Balance check — cap costs by rarity
  const caps = RARITY_CAPS[building.rarity] || RARITY_CAPS["common"];
  if (building.cost.gold > caps.gold_cost) {
    console.warn(`[Validator] ${building.name} cost ${building.cost.gold} exceeds cap for ${building.rarity} (max: ${caps.gold_cost}), capping.`);
    building.cost.gold = caps.gold_cost;
  }

  // Ensure synergy_with is an array
  if (!Array.isArray(building.synergy_with)) {
    building.synergy_with = [];
  }
  building.synergy_with = building.synergy_with
    .filter((s) => typeof s === "string")
    .map((s) => _sanitizeString(s, 30))
    .slice(0, 5); // Max 5 synergies

  if (errors.length > 0) {
    console.warn(`[Validator] Building "${building.name || "unknown"}" has issues:`, errors);
    // If name is missing, drop it entirely
    if (errors.some(e => e.includes("name"))) {
      return null;
    }
  }

  return building;
}

function _sanitizeString(str, maxLength) {
  if (typeof str !== "string") return "";
  // Remove control characters, trim
  let cleaned = str.replace(/[\x00-\x1F\x7F]/g, "").trim();
  if (cleaned.length > maxLength) {
    cleaned = cleaned.substring(0, maxLength - 3) + "...";
  }
  return cleaned;
}

module.exports = { validateBuildings };
