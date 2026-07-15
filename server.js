/**
 * Kingdom Builder — Backend Server
 *
 * Handles AI content generation, player profile analysis,
 * and serves as the bridge between the Godot client and Claude API.
 */

require("dotenv").config();

const express = require("express");
const cors = require("cors");
const rateLimit = require("express-rate-limit");
const aiRoutes = require("./routes/ai");
const playerRoutes = require("./routes/player");
const authRoutes = require("./routes/auth");

const app = express();
const PORT = process.env.PORT || 3000;

// --- Middleware ---
app.use(express.json({ limit: "1mb" }));
app.use(
  cors({
    origin: (process.env.CORS_ORIGINS || "http://localhost:3000").split(","),
    methods: ["GET", "POST"],
    allowedHeaders: ["Content-Type", "x-api-key"],
  })
);

// Rate limiting — prevent abuse
const limiter = rateLimit({
  windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
  max: parseInt(process.env.RATE_LIMIT_MAX) || 30,
  message: { error: "Too many requests. Please slow down." },
});
app.use("/api/ai/", limiter);

// --- Routes ---
app.use("/api/ai", aiRoutes);
app.use("/api/player", playerRoutes);
app.use("/api/auth", authRoutes);

// Health check
app.get("/health", (_req, res) => {
  res.json({
    status: "ok",
    version: "0.1.0",
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
  });
});

// 404
app.use((_req, res) => {
  res.status(404).json({ error: "Not found" });
});

// Error handler
app.use((err, _req, res, _next) => {
  console.error("[Server] Unhandled error:", err);
  res.status(500).json({ error: "Internal server error" });
});

// --- Start ---
app.listen(PORT, () => {
  console.log(`[Server] Kingdom Builder backend running on port ${PORT}`);
  console.log(`[Server] AI model: ${process.env.AI_MODEL_PRIMARY || "claude-sonnet-4-6"}`);
  if (!process.env.ANTHROPIC_API_KEY) {
    console.warn("[Server] ⚠️  ANTHROPIC_API_KEY not set — AI endpoints will return mock data");
  }
});
