/**
 * Player Routes — profile management, save sync, basic CRUD.
 */

const express = require("express");
const router = express.Router();

// In-memory player store (replace with PostgreSQL in production)
const players = new Map();


/**
 * POST /api/player/register
 */
router.post("/register", (req, res) => {
  const { player_id, name } = req.body;

  if (!player_id) {
    return res.status(400).json({ error: "player_id is required" });
  }

  if (players.has(player_id)) {
    return res.json({ player: players.get(player_id), is_new: false });
  }

  const player = {
    id: player_id,
    name: name || "New Ruler",
    created_at: new Date().toISOString(),
    total_generations: 0,
    total_buildings_placed: 0,
    premium: false,
  };

  players.set(player_id, player);
  console.log(`[Player] Registered: ${player_id}`);
  res.status(201).json({ player, is_new: true });
});


/**
 * GET /api/player/:id
 */
router.get("/:id", (req, res) => {
  const player = players.get(req.params.id);
  if (!player) {
    return res.status(404).json({ error: "Player not found" });
  }
  res.json({ player });
});


/**
 * PUT /api/player/:id/stats
 * Update player stats after a session.
 */
router.put("/:id/stats", (req, res) => {
  const player = players.get(req.params.id);
  if (!player) {
    return res.status(404).json({ error: "Player not found" });
  }

  const { generations, buildings_placed } = req.body;
  if (generations) player.total_generations += generations;
  if (buildings_placed) player.total_buildings_placed += buildings_placed;
  player.last_active = new Date().toISOString();

  res.json({ player });
});


/**
 * GET /api/player/:id/neighbors
 * Find nearby kingdoms on the shared plane (Phase 3 feature — placeholder).
 */
router.get("/:id/neighbors", (req, res) => {
  // Placeholder for the shared universe plane feature
  const allPlayers = Array.from(players.values()).filter(
    (p) => p.id !== req.params.id
  );

  res.json({
    player_id: req.params.id,
    total_kingdoms: players.size,
    neighbors: allPlayers.slice(0, 10).map((p) => ({
      id: p.id,
      name: p.name,
      similarity: Math.random().toFixed(2), // Will be real similarity in Phase 3
    })),
  });
});

module.exports = router;
