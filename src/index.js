// server/src/index.js
import express from "express";
import dotenv from "dotenv";
import helmet from "helmet";
import cors from "cors";
import morgan from "morgan";
import path from "path";
import { fileURLToPath } from "url";

import connectDB from "./config/db.js";
import { ensureOnDisk } from "./utils/uploadStore.js";

// Routes (existing)
import authRoutes from "./routes/auth.js";
import postsRoutes from "./routes/posts.js";
import eventsRoutes from "./routes/events.js";
import reportsRoutes from "./routes/reports.js";
import membersRoutes from "./routes/members.js";
import filesRoutes from "./routes/files.js";

// E-Magazine route
import emagRoutes from "./routes/emagazines.js";

// Admin panel routes
import galleryRoutes from "./routes/gallery.js";
import registerMembersRoutes from "./routes/registerMembers.js";
import usersRoutes from "./routes/users.js";
import dashboardRoutes from "./routes/dashboard.js";
import chatRoutes from "./routes/chat.js";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

// Connect DB
connectDB();

// Security + parsing + logging
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "blob:"],
        frameSrc: ["'self'"],
      },
    },
  }),
);

const clientOrigins = (process.env.CLIENT_URL || "http://localhost:5174")
  .split(",")
  .map((origin) => origin.trim().replace(/\/+$/, ""))
  .filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || clientOrigins.includes(origin.replace(/\/+$/, ""))) {
        return callback(null, true);
      }

      return callback(null, false);
    },
    credentials: true,
  }),
);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(morgan(process.env.NODE_ENV === "development" ? "dev" : "combined"));

// ✅ Serve uploaded PDFs & images publicly (used by E-Magazines)
// The frontend embeds these in <iframe>s from a different origin, so helmet's
// default X-Frame-Options / frame-ancestors 'self' would block them. Allow
// framing by the client origins only. The site-wide CSP is also dropped here
// since its object-src 'none' can stop Chrome's built-in PDF viewer.
app.use("/uploads", (req, res, next) => {
  res.removeHeader("X-Frame-Options");
  res.setHeader(
    "Content-Security-Policy",
    `frame-ancestors 'self' ${clientOrigins.join(" ")}`,
  );
  next();
});
// Restore a file from the Mongo backup if the disk was wiped by a redeploy.
app.use("/uploads", async (req, res, next) => {
  if (req.method !== "GET" && req.method !== "HEAD") return next();
  try {
    const name = decodeURIComponent(req.path.replace(/^\/+/, ""));
    if (name) await ensureOnDisk(name);
  } catch (err) {
    console.error("Upload restore failed:", err.message);
  }
  next();
});
app.use(
  "/uploads",
  express.static(
    path.join(process.cwd(), process.env.UPLOAD_PATH || "uploads"),
  ),
);

// Mount all API routes
app.use("/api/auth", authRoutes);
app.use("/api/posts", postsRoutes);
app.use("/api/events", eventsRoutes);
app.use("/api/agm-reports", reportsRoutes);
app.use("/api/members", membersRoutes);
app.use("/api/emagazines", emagRoutes);
app.use("/api/files", filesRoutes);

// Admin panel routes
app.use("/api/gallery", galleryRoutes);
app.use("/api/register-members", registerMembersRoutes);
app.use("/api/users", usersRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/chat", chatRoutes);

// Health check
app.get("/api/health", (req, res) => res.json({ ok: true, ts: Date.now() }));

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: {
      code: "NOT_FOUND",
      message: "Endpoint not found",
      path: req.originalUrl,
    },
  });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error("GLOBAL ERROR:", err);
  res.status(err.status || 500).json({
    success: false,
    error: {
      code: err.code || "SERVER_ERROR",
      message: err.message || "Internal server error",
      ...(process.env.NODE_ENV === "development" ? { stack: err.stack } : {}),
    },
  });
});

// Start server
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`🚀 Server running on http://localhost:${PORT}`);
  console.log(`📦 Uploads served at /uploads`);
  console.log(`📚 E-Magazines route active at /api/emagazines`);
});
