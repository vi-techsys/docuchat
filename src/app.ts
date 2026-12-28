import express from "express"
import cors from "cors"
import dotenv from "dotenv"
import documentRoutes from "./routes/documents.routes"
import authRoutes from "./routes/auth.routes"
import usersRoutes from "./routes/users.routes"
import conversationRoutes from "./routes/conversations.routes"
import messageRoutes from "./routes/messages.routes"
import webhookRoutes from "./routes/webhooks.routes"
import adminRoutes from "./routes/admin.routes"
import welcomeRoutes from "./routes/welcome.route"
import healthRoutes from "./routes/health.routes"
import ragRoutes from "./routes/rag.routes"
import agentRoutes from "./routes/agent.routes"
import reviewQueueRoutes from "./routes/review-queue.routes"
import { errorHandler } from "./middleware/errorHandler"
import { logger, customLogger } from "./lib/logger"
import { metricsHandler } from "./lib/metrics"
import { corsConfig, helmetMiddleware, sanitizeInput } from "./middleware/security.middleware"
import { mountMCPTransport } from "./mcp/transport"
import { authLimiter, apiLimiter, chatLimiter, webhookLimiter } from "./middleware/rateLimit.middleware"

// Import event listeners
import "./events/ingestion.events"

// Import and initialize queue workers
import "./queues/document-processing.worker"

dotenv.config()

const app = express()

customLogger.info("Server starting...")

// Security middleware (must be early)
app.use(helmetMiddleware)

// Basic middleware
app.use(cors(corsConfig))
app.use(express.json({ limit: '10mb' }))
app.use(express.urlencoded({ extended: true, limit: '10mb' }))

// Input sanitization
app.use(sanitizeInput)

// Request logging
app.use((req, res, next) => {
  console.log(`${req.method} ${req.path} - ${new Date().toISOString()}`);
  next();
});

// Health check endpoints (no authentication required, no rate limiting)
app.use("/health", healthRoutes)

// Metrics endpoint (no rate limiting)
app.get("/metrics", metricsHandler)

// Webhook routes (lenient rate limiting, before general API limiter)
app.use("/api/v1/webhooks", express.raw({ type: 'application/json' }));
app.use("/api/v1/webhooks", webhookLimiter);
app.use("/api/v1/webhooks", webhookRoutes)

// Welcome/info routes
app.use("/api/v1", welcomeRoutes)

// API routes with rate limiting

// Auth routes - strict limits (5/15min)
app.use("/api/v1/auth", authLimiter);
app.use("/api/v1/auth", authRoutes)

// General API routes - tier-based limits (100/min base)
app.use("/api/v1/documents", apiLimiter);
app.use("/api/v1/documents", documentRoutes)

app.use("/api/v1/rag", apiLimiter);
app.use("/api/v1/rag", ragRoutes)

// Chat/Agent routes - tier-based limits (10-1000/hour by tier)
app.use("/api/v1/agent", chatLimiter);
app.use("/api/v1/agent", agentRoutes)

// User routes
app.use("/api/v1/users", apiLimiter);
app.use("/api/v1/users", usersRoutes)

// Admin routes
app.use("/api/v1/admin", apiLimiter);
app.use("/api/v1/admin", adminRoutes)

// Review queue routes
app.use("/api/v1/review-queue", apiLimiter);
app.use("/api/v1/review-queue", reviewQueueRoutes)

// Conversation and message routes
app.use("/api/v1/conversations", apiLimiter);
app.use("/api/v1/conversations", conversationRoutes)
app.use("/api/v1/conversations", messageRoutes)

// Mount MCP endpoint (must be before error handler)
mountMCPTransport(app)

app.use(errorHandler)

export default app
