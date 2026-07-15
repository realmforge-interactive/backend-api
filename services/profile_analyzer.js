/**
 * Profile Analyzer — lightweight local playstyle classification.
 * Runs before cloud analysis to pre-filter and enrich prompts.
 * This is the "on-device" logic that would eventually run on the phone.
 */

/**
 * Classify player into archetypes based on event summary.
 * Runs locally — no API call needed.
 */
function classifyLocally(eventSummary) {
  if (!eventSummary || eventSummary.total_events < 5) {
    return {
      playstyle: "UNKNOWN",
      confidence: 0.0,
      archetypes: { aggressive: 0, peaceful: 0, trader: 0, explorer: 0, mage: 0, builder: 0 },
    };
  }

  const buildingCats = eventSummary.building_categories || {};
  const effectChoices = eventSummary.effect_choices || {};

  // Calculate archetype scores (0-100)
  const aggressiveScore = _scoreAggressive(buildingCats, effectChoices);
  const peacefulScore = _scorePeaceful(buildingCats, effectChoices);
  const traderScore = _scoreTrader(buildingCats, effectChoices);
  const mageScore = _scoreMage(buildingCats, effectChoices);
  const builderScore = _scoreBuilder(buildingCats, effectChoices);
  const explorerScore = _scoreExplorer(buildingCats, effectChoices);

  const archetypes = {
    aggressive: aggressiveScore,
    peaceful: peacefulScore,
    trader: traderScore,
    explorer: explorerScore,
    mage: mageScore,
    builder: builderScore,
  };

  // Find dominant archetype
  let dominant = "UNKNOWN";
  let maxScore = 0;
  for (const [arch, score] of Object.entries(archetypes)) {
    if (score > maxScore) {
      maxScore = score;
      dominant = arch.toUpperCase();
    }
  }

  // If top two are close, mark as HYBRID
  const scores = Object.values(archetypes).sort((a, b) => b - a);
  if (scores.length >= 2 && scores[1] > scores[0] * 0.7) {
    dominant = "HYBRID";
  }

  // Confidence based on total data points
  const confidence = Math.min(1.0, eventSummary.total_events / 30);

  return {
    playstyle: dominant,
    confidence: parseFloat(confidence.toFixed(2)),
    archetypes,
  };
}

function _scoreAggressive(buildingCats, effectChoices) {
  let score = 0;
  score += (buildingCats.military || 0) * 15;
  score += (effectChoices.bomb || 0) * 10;
  score += (effectChoices.lightning || 0) * 12;
  return Math.min(100, score);
}

function _scorePeaceful(buildingCats, effectChoices) {
  let score = 0;
  score += (buildingCats.cultural || 0) * 15;
  score += (effectChoices.freeze || 0) * 8;
  score += (effectChoices.vine_growth || 0) * 12;
  return Math.min(100, score);
}

function _scoreTrader(buildingCats, _effectChoices) {
  let score = 0;
  score += (buildingCats.economic || 0) * 20;
  return Math.min(100, score);
}

function _scoreMage(buildingCats, effectChoices) {
  let score = 0;
  score += (buildingCats.magic || 0) * 20;
  score += (effectChoices.freeze || 0) * 10;
  score += (effectChoices.color_shift || 0) * 8;
  return Math.min(100, score);
}

function _scoreBuilder(buildingCats, _effectChoices) {
  let score = 0;
  score += (buildingCats.residential || 0) * 15;
  score += (buildingCats.production || 0) * 12;
  // Many buildings across multiple categories = builder
  const totalBuildings = Object.values(buildingCats).reduce((a, b) => a + b, 0);
  score += Math.min(30, totalBuildings * 2);
  return Math.min(100, score);
}

function _scoreExplorer(buildingCats, _effectChoices) {
  let score = 0;
  score += (buildingCats.exploration || 0) * 25;
  return Math.min(100, score);
}

module.exports = { classifyLocally };
