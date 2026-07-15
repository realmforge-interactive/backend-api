/**
 * Auth Middleware — validates JWT tokens on protected routes.
 *
 * Extracts the Bearer token from the Authorization header,
 * verifies it with the secret, and attaches the decoded payload
 * to req.user. Responds 401 on missing/invalid/expired tokens.
 */

const jwt = require("jsonwebtoken");

const JWT_SECRET = process.env.JWT_SECRET || "realmforge-dev-secret-change-in-production";
const JWT_EXPIRY = process.env.JWT_EXPIRY || "7d";

/**
 * Verify the request carries a valid JWT.
 * Sets req.user on success; responds 401 on failure.
 */
function authenticateToken(req, res, next) {
  const authHeader = req.headers["authorization"];
  const token = authHeader && authHeader.startsWith("Bearer ")
    ? authHeader.slice(7)
    : null;

  if (!token) {
    return res.status(401).json({ error: "Access denied. No token provided." });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    next();
  } catch (err) {
    if (err.name === "TokenExpiredError") {
      return res.status(401).json({ error: "Token expired. Please log in again." });
    }
    return res.status(401).json({ error: "Invalid token." });
  }
}

/**
 * Optional auth — attaches req.user if a valid token is present,
 * but does NOT reject the request if no token is provided.
 * Useful for endpoints that behave differently for logged-in users
 * but still work for anonymous visitors.
 */
function optionalAuth(req, res, next) {
  const authHeader = req.headers["authorization"];
  const token = authHeader && authHeader.startsWith("Bearer ")
    ? authHeader.slice(7)
    : null;

  if (!token) {
    return next();
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
  } catch (_err) {
    // Token invalid or expired — silently continue as anonymous
  }
  next();
}

module.exports = { authenticateToken, optionalAuth, JWT_SECRET, JWT_EXPIRY };
