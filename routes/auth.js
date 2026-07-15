/**
 * Auth Routes — user registration, login, and profile retrieval.
 *
 * Uses bcryptjs for password hashing and jsonwebtoken for session management.
 * Stores users in-memory for now (array) — ready to swap to PostgreSQL.
 */

const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const router = express.Router();
const { authenticateToken, JWT_SECRET, JWT_EXPIRY } = require("../middleware/auth");
const { v4: uuidv4 } = require("uuid");

// In-memory user store (replace with PostgreSQL in production)
const users = [];

// Salt rounds for bcrypt hashing
const SALT_ROUNDS = 10;


// ──────────────────────────────────────────────
//  POST /api/auth/register
// ──────────────────────────────────────────────

/**
 * Create a new user account.
 *
 * Body: { username, email, password }
 * Returns: { user, token }
 */
router.post("/register", async (req, res) => {
  try {
    const { username, email, password } = req.body;

    // --- Validation ---
    if (!username || !email || !password) {
      return res.status(400).json({ error: "Username, email, and password are required." });
    }

    if (typeof username !== "string" || username.trim().length < 2) {
      return res.status(400).json({ error: "Username must be at least 2 characters." });
    }

    if (typeof password !== "string" || password.length < 6) {
      return res.status(400).json({ error: "Password must be at least 6 characters." });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({ error: "Invalid email format." });
    }

    // --- Duplicate check ---
    const existingUser = users.find(
      (u) => u.username.toLowerCase() === username.trim().toLowerCase()
    );
    if (existingUser) {
      return res.status(409).json({ error: "Username already taken." });
    }

    const existingEmail = users.find(
      (u) => u.email.toLowerCase() === email.trim().toLowerCase()
    );
    if (existingEmail) {
      return res.status(409).json({ error: "Email already registered." });
    }

    // --- Create user ---
    const hashedPassword = await bcrypt.hash(password, SALT_ROUNDS);

    const user = {
      id: uuidv4(),
      username: username.trim(),
      email: email.trim().toLowerCase(),
      password_hash: hashedPassword,
      created_at: new Date().toISOString(),
      last_login: null,
      role: "player",           // "player" | "admin" | "moderator"
      is_premium: false,
      total_generations: 0,
    };

    users.push(user);

    // --- Generate JWT ---
    const token = jwt.sign(
      { id: user.id, username: user.username, role: user.role },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRY }
    );

    console.log(`[Auth] Registered user: ${user.username} (${user.id})`);

    res.status(201).json({
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        role: user.role,
        is_premium: user.is_premium,
        created_at: user.created_at,
      },
      token,
    });
  } catch (error) {
    console.error("[Auth] Register error:", error);
    res.status(500).json({ error: "Registration failed. Please try again." });
  }
});


// ──────────────────────────────────────────────
//  POST /api/auth/login
// ──────────────────────────────────────────────

/**
 * Authenticate an existing user and return a JWT.
 *
 * Body: { email, password }
 * Returns: { user, token }
 */
router.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: "Email and password are required." });
    }

    // Find user by email
    const user = users.find(
      (u) => u.email.toLowerCase() === email.trim().toLowerCase()
    );

    if (!user) {
      return res.status(401).json({ error: "Invalid email or password." });
    }

    // Verify password
    const passwordMatch = await bcrypt.compare(password, user.password_hash);
    if (!passwordMatch) {
      return res.status(401).json({ error: "Invalid email or password." });
    }

    // Update last login
    user.last_login = new Date().toISOString();

    // Generate JWT
    const token = jwt.sign(
      { id: user.id, username: user.username, role: user.role },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRY }
    );

    console.log(`[Auth] Login: ${user.username}`);

    res.json({
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        role: user.role,
        is_premium: user.is_premium,
        created_at: user.created_at,
        last_login: user.last_login,
      },
      token,
    });
  } catch (error) {
    console.error("[Auth] Login error:", error);
    res.status(500).json({ error: "Login failed. Please try again." });
  }
});


// ──────────────────────────────────────────────
//  GET /api/auth/me
// ──────────────────────────────────────────────

/**
 * Get the currently authenticated user's details.
 * Protected by JWT middleware.
 *
 * Headers: Authorization: Bearer <token>
 * Returns: { user }
 */
router.get("/me", authenticateToken, (req, res) => {
  const user = users.find((u) => u.id === req.user.id);

  if (!user) {
    return res.status(404).json({ error: "User not found." });
  }

  res.json({
    user: {
      id: user.id,
      username: user.username,
      email: user.email,
      role: user.role,
      is_premium: user.is_premium,
      total_generations: user.total_generations,
      created_at: user.created_at,
      last_login: user.last_login,
    },
  });
});


// ──────────────────────────────────────────────
//  Helper: get user by ID (for internal use)
// ──────────────────────────────────────────────

function findUserById(userId) {
  return users.find((u) => u.id === userId) || null;
}

function findUserByEmail(email) {
  return users.find((u) => u.email.toLowerCase() === email.trim().toLowerCase()) || null;
}

module.exports = router;
module.exports.findUserById = findUserById;
module.exports.findUserByEmail = findUserByEmail;
module.exports._users = users; // Exposed for test access / future DB migration
