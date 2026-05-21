import { Router } from "express";
import type { Request, Response } from "express";
import { prisma } from "../lib/prisma";
import { authenticate } from "../middleware/auths";
import { updateUserRole } from "../services/auth.services";
import { getUserProfile } from "../services/auth.services";
import { listUsers } from "../services/auth.services";
import { getUserPermissions } from "../services/auth.services";
import { noCache } from "../middleware/cache.middleware";
import { uploadLimiter } from "../middleware/rateLimit.middleware";

const router = Router();

// Apply rate limiting, authentication and no-cache to all admin routes
router.use(uploadLimiter);
router.use(authenticate);
router.use(noCache());

// Middleware to check if user is admin
const requireAdmin = (req: Request, res: Response, next: any) => {
  if (!req.user) {
    return res.status(401).json({
      success: false,
      error: { code: "UNAUTHORIZED", message: "Authentication required" },
    });
  }
  if (req.user.role !== "admin") {
    return res.status(403).json({
      success: false,
      error: { code: "FORBIDDEN", message: "Admin role required" },
    });
  }
  next();
};

// PUT /api/v1/admin/users/:userId/role - Update user role
router.put(
  "/users/:userId/role",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const { userId } = (req as any).sanitizedParams || req.params;
      const { role } = req.body;

      if (!role || !["user", "moderator", "admin"].includes(role)) {
        return res.status(400).json({
          success: false,
          error: {
            code: "VALIDATION_ERROR",
            message: "Invalid role. Must be one of: user, moderator, admin",
          },
        });
      }

      const updatedUser = await updateUserRole(userId as string, role);

      res.json({
        success: true,
        message: `User role updated to ${role}`,
        data: {
          userId: updatedUser.id,
          name: updatedUser.name,
          role: updatedUser.role,
          updatedAt: updatedUser.updatedAt,
        },
      });
    } catch (error: any) {
      console.error("Failed to update user role:", error);
      res.status(500).json({
        success: false,
        error: {
          code: "INTERNAL_ERROR",
          message: "Failed to update user role",
        },
      });
    }
  },
);

// get /api/v1/admin/users - List users with pagination and filtering
router.get("/users", requireAdmin, async (req: Request, res: Response) => {
  try {
    const { page = 1, limit = 20, role, tier, search } = req.query;

    const filters: any = {};
    if (role) filters.role = role;
    if (tier) filters.tier = tier;
    if (search) filters.search = search as string;

    const listUsersResult = await listUsers(
      parseInt(page as string),
      parseInt(limit as string),
      filters.role,
      filters.tier,
      filters.search,
    );
    const users = listUsersResult.users;
    const total = listUsersResult.pagination.total;

    res.json({
      success: true,
      data: {
        users,
        pagination: {
          total,
          page: parseInt(page as string),
          limit: parseInt(limit as string),
          totalPages: Math.ceil(total / parseInt(limit as string)),
        },
      },
    });
  } catch (error: any) {
    console.error("Failed to list users:", error);
    res.status(500).json({
      success: false,
      error: {
        code: "INTERNAL_ERROR",
        message: "Failed to list users",
      },
    });
  }
});

// GET /api/v1/admin/users/:userId/permissions - Get user permissions (for testing cache)
router.get(
  "/users/:userId/permissions",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const { userId } = (req as any).sanitizedParams || req.params;

      const permissions = await getUserPermissions(userId as string);

      res.json({
        success: true,
        data: permissions,
      });
    } catch (error: any) {
      console.error("Failed to get user permissions:", error);
      res.status(500).json({
        success: false,
        error: {
          code: "INTERNAL_ERROR",
          message: "Failed to get user permissions",
        },
      });
    }
  },
);

// GET /api/v1/admin/cache/stats - Get cache statistics (for testing)
router.get(
  "/cache/stats",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const { cacheRedis } = await import("../lib/cache");
      const { cacheDelPattern } = await import("../lib/cache");

      // Get Redis info
      const info = await cacheRedis.info("memory");
      const keyspace = await cacheRedis.info("keyspace");

      // Count cache keys
      const docKeys = await cacheRedis.keys("docuchat:doc:*");
      const permKeys = await cacheRedis.keys("docuchat:permissions:*");
      const allKeys = await cacheRedis.keys("docuchat:*");

      res.json({
        success: true,
        data: {
          redisInfo: {
            memory: info,
            keyspace: keyspace,
          },
          cacheStats: {
            totalKeys: allKeys.length,
            documentKeys: docKeys.length,
            permissionKeys: permKeys.length,
            otherKeys: allKeys.length - docKeys.length - permKeys.length,
          },
          sampleKeys: {
            documents: docKeys.slice(0, 5),
            permissions: permKeys.slice(0, 5),
            other: allKeys
              .filter(
                (k) => !k.includes(":doc:") && !k.includes(":permissions:"),
              )
              .slice(0, 5),
          },
        },
      });
    } catch (error: any) {
      console.error("Failed to get cache stats:", error);
      res.status(500).json({
        success: false,
        error: {
          code: "INTERNAL_ERROR",
          message: "Failed to get cache statistics",
        },
      });
    }
  },
);

// DELETE /api/v1/admin/cache/clear - Clear all cache (for testing)
router.delete(
  "/cache/clear",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const { cacheDelPattern } = await import("../lib/cache");

      const deletedCount = await cacheDelPattern("docuchat:*");

      res.json({
        success: true,
        data: {
          deletedKeys: deletedCount,
          message: "Cache cleared successfully",
        },
      });
    } catch (error: any) {
      console.error("Failed to clear cache:", error);
      res.status(500).json({
        success: false,
        error: {
          code: "INTERNAL_ERROR",
          message: "Failed to clear cache",
        },
      });
    }
  },
);

// ADD THIS to src/routes/admin.routes.ts before the export statement

// ==================== QUEUE MANAGEMENT ROUTES ====================

// GET /api/v1/admin/queue/stats - Get comprehensive queue statistics
router.get(
  "/queue/stats",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const { documentQueue } = await import("../queues/document.queue");

      const [waiting, active, completed, failed, delayed] = await Promise.all([
        documentQueue.getWaiting(),
        documentQueue.getActive(),
        documentQueue.getCompleted(),
        documentQueue.getFailed(),
        documentQueue.getDelayed(),
      ]);

      // Calculate stats
      const stats = {
        queue: {
          waiting: waiting.length,
          active: active.length,
          completed: completed.length,
          failed: failed.length,
          delayed: delayed.length,
          total:
            waiting.length +
            active.length +
            completed.length +
            failed.length +
            delayed.length,
        },
        worker: {
          concurrency: 3,
          processingCount: active.length,
        },
        performance: {
          avgCompletionTimeMs:
            completed.length > 0
              ? Math.round(
                  completed.reduce((sum, job) => {
                    const processingTime =
                      (job.finishedOn || 0) - (job.processedOn || 0);
                    return sum + processingTime;
                  }, 0) / completed.length,
                )
              : 0,
          successRate:
            completed.length + failed.length > 0
              ? (
                  (completed.length / (completed.length + failed.length)) *
                  100
                ).toFixed(2)
              : 0,
          totalProcessed: completed.length + failed.length,
        },
      };

      res.json({
        success: true,
        data: stats,
      });
    } catch (error: any) {
      console.error("Failed to get queue stats:", error);
      res.status(500).json({
        success: false,
        error: {
          code: "INTERNAL_ERROR",
          message: "Failed to get queue statistics",
        },
      });
    }
  },
);

// GET /api/v1/admin/jobs - List all jobs with filtering
router.get("/jobs", requireAdmin, async (req: Request, res: Response) => {
  try {
    const { documentQueue } = await import("../queues/document.queue");
    const state = (req.query.state as string) || "waiting"; // waiting, active, completed, failed, delayed
    const limit = Math.min(parseInt(req.query.limit as string) || 50, 500);
    const skip = (parseInt(req.query.page as string) || 1 - 1) * limit;

    let jobs = [];
    if (state === "all") {
      jobs = await documentQueue.getJobs([
        "waiting",
        "active",
        "completed",
        "failed",
        "delayed",
      ]);
    } else {
      jobs = await documentQueue.getJobs([state as any]);
    }

    const paginatedJobs = jobs.slice(skip, skip + limit);

    const jobsData = await Promise.all(
      paginatedJobs.map(async (job) => ({
        id: job.id,
        name: job.name,
        data: job.data,
        state: await job.getState(),
        progress: job.progress,
        attempts: job.attemptsMade,
        maxAttempts: job.opts.attempts,
        processedOn: job.processedOn,
        finishedOn: job.finishedOn,
        failedReason: job.failedReason,
        returningValue: job.returnvalue,
        delayedUntil: job.delay ? Date.now() + job.delay : null,
      })),
    );

    res.json({
      success: true,
      data: {
        jobs: jobsData,
        pagination: {
          total: jobs.length,
          page: parseInt(req.query.page as string) || 1,
          limit,
          totalPages: Math.ceil(jobs.length / limit),
        },
        state,
      },
    });
  } catch (error: any) {
    console.error("Failed to list jobs:", error);
    res.status(500).json({
      success: false,
      error: {
        code: "INTERNAL_ERROR",
        message: "Failed to list jobs",
      },
    });
  }
});

// GET /api/v1/admin/jobs/:jobId - Get specific job details
router.get(
  "/jobs/:jobId",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const { documentQueue } = await import("../queues/document.queue");
      const { jobId } = (req as any).sanitizedParams || req.params;

      const job = await documentQueue.getJob(jobId);
      if (!job) {
        return res.status(404).json({
          success: false,
          error: {
            code: "NOT_FOUND",
            message: "Job not found",
          },
        });
      }

      const state = await job.getState();
      const logs = await job.logs(0, -1); // Get all logs

      res.json({
        success: true,
        data: {
          id: job.id,
          name: job.name,
          data: job.data,
          state,
          progress: job.progress,
          attempts: job.attemptsMade,
          maxAttempts: job.opts.attempts,
          processedOn: job.processedOn,
          finishedOn: job.finishedOn,
          failedReason: job.failedReason,
          stacktrace: job.stacktrace,
          returningValue: job.returnvalue,
          logs: logs,
          createdAt: job.createdAt || new Date(),
          delayedUntil: job.delay ? Date.now() + job.delay : null,
          retryBackoff: job.opts.backoff,
        },
      });
    } catch (error: any) {
      console.error("Failed to get job details:", error);
      res.status(500).json({
        success: false,
        error: {
          code: "INTERNAL_ERROR",
          message: "Failed to get job details",
        },
      });
    }
  },
);

// DELETE /api/v1/admin/jobs/:jobId - Remove/cancel a job
router.delete(
  "/jobs/:jobId",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const { documentQueue } = await import("../queues/document.queue");
      const { jobId } = (req as any).sanitizedParams || req.params;

      const job = await documentQueue.getJob(jobId);
      if (!job) {
        return res.status(404).json({
          success: false,
          error: {
            code: "NOT_FOUND",
            message: "Job not found",
          },
        });
      }

      const state = await job.getState();
      await job.remove();

      res.json({
        success: true,
        data: {
          jobId,
          message: `Job ${jobId} (state: ${state}) removed successfully`,
        },
      });
    } catch (error: any) {
      console.error("Failed to remove job:", error);
      res.status(500).json({
        success: false,
        error: {
          code: "INTERNAL_ERROR",
          message: "Failed to remove job",
        },
      });
    }
  },
);

// ==================== DEAD-LETTER QUEUE ROUTES ====================

// GET /api/v1/admin/dead-letter - List dead-letter jobs
router.get(
  "/dead-letter",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const { deadLetterQueue } = await import("../queues/dead-letter.queue");
      const limit = Math.min(parseInt(req.query.limit as string) || 50, 500);
      const skip = (parseInt(req.query.page as string) || 1 - 1) * limit;

      const jobs = await deadLetterQueue.getJobs(["completed", "failed"]);
      const paginatedJobs = jobs.slice(skip, skip + limit);

      const dlJobs = await Promise.all(
        paginatedJobs.map(async (job) => ({
          id: job.id,
          originalJobData: job.data.originalJobData,
          error: job.data.error,
          attemptsMade: job.data.attemptsMade,
          failedAt: job.data.failedAt,
          state: await job.getState(),
          processedOn: job.processedOn,
          finishedOn: job.finishedOn,
          failedReason: job.failedReason,
        })),
      );

      res.json({
        success: true,
        data: {
          jobs: dlJobs,
          pagination: {
            total: jobs.length,
            page: parseInt(req.query.page as string) || 1,
            limit,
            totalPages: Math.ceil(jobs.length / limit),
          },
        },
      });
    } catch (error: any) {
      console.error("Failed to list dead-letter jobs:", error);
      res.status(500).json({
        success: false,
        error: {
          code: "INTERNAL_ERROR",
          message: "Failed to list dead-letter jobs",
        },
      });
    }
  },
);

// POST /api/v1/admin/dead-letter/:jobId/retry - Retry a dead-letter job
router.post(
  "/dead-letter/:jobId/retry",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const { retryDeadLetterJob } =
        await import("../queues/dead-letter.queue");
      const { jobId } = (req as any).sanitizedParams || req.params;

      const success = await retryDeadLetterJob(jobId);

      if (!success) {
        return res.status(404).json({
          success: false,
          error: {
            code: "NOT_FOUND",
            message: "Dead-letter job not found",
          },
        });
      }

      res.json({
        success: true,
        data: {
          jobId,
          message: `Dead-letter job ${jobId} re-queued for processing`,
        },
      });
    } catch (error: any) {
      console.error("Failed to retry dead-letter job:", error);
      res.status(500).json({
        success: false,
        error: {
          code: "INTERNAL_ERROR",
          message: "Failed to retry dead-letter job",
        },
      });
    }
  },
);

// DELETE /api/v1/admin/dead-letter/:jobId - Remove dead-letter job
router.delete(
  "/dead-letter/:jobId",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const { deadLetterQueue } = await import("../queues/dead-letter.queue");
      const { jobId } = (req as any).sanitizedParams || req.params;

      const job = await deadLetterQueue.getJob(jobId);
      if (!job) {
        return res.status(404).json({
          success: false,
          error: {
            code: "NOT_FOUND",
            message: "Dead-letter job not found",
          },
        });
      }

      await job.remove();

      res.json({
        success: true,
        data: {
          jobId,
          message: `Dead-letter job ${jobId} removed successfully`,
        },
      });
    } catch (error: any) {
      console.error("Failed to remove dead-letter job:", error);
      res.status(500).json({
        success: false,
        error: {
          code: "INTERNAL_ERROR",
          message: "Failed to remove dead-letter job",
        },
      });
    }
  },
);

// GET /api/v1/admin/jobs/:jobId/logs - Get job execution logs (if available)
router.get(
  "/jobs/:jobId/logs",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const { documentQueue } = await import("../queues/document.queue");
      const { jobId } = (req as any).sanitizedParams || req.params;

      const job = await documentQueue.getJob(jobId);
      if (!job) {
        return res.status(404).json({
          success: false,
          error: {
            code: "NOT_FOUND",
            message: "Job not found",
          },
        });
      }

      const logs = await job.logs(0, -1);

      res.json({
        success: true,
        data: {
          jobId,
          logs,
          count: logs.length,
        },
      });
    } catch (error: any) {
      console.error("Failed to get job logs:", error);
      res.status(500).json({
        success: false,
        error: {
          code: "INTERNAL_ERROR",
          message: "Failed to get job logs",
        },
      });
    }
  },
);

// GET /api/v1/admin/users/:id - Get full profile of a user by ID (admin only)

router.get("/users/:id", requireAdmin, async (req: Request, res: Response) => {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const userProfile = await getUserProfile(id);
    if (!userProfile) {
      return res.status(404).json({ status: 404, message: "User not found" });
    }
    const responseData = {
      id: userProfile.id,
      name: userProfile.name,
      email: userProfile.email,
      avatar: userProfile.avatar,
      updatedAt: userProfile.updatedAt
    };
    return res
      .status(200)
      .json({
        status: 200,
        message: "User retrieved successfully",
        data: responseData,
      });
  } catch (error) {
    if (error instanceof Error && error.message === "User not found") {
      return res.status(404).json({ status: 404, message: "User not found" });
    }
    console.error("Error retrieving user profile:", error);
    return res
      .status(500)
      .json({ status: 500, message: "Internal server error" });
  }
});

router.get("/users/:id", requireAdmin, async (req: Request, res: Response) => {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const user = await prisma.user.findFirst({
      where: { id, deletedAt: null },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        tier: true,
        lastLoginAt: true,
        createdAt: true,
        documents: {
          where: { deletedAt: null },
          select: { id: true },
        },
      },
    });
    if (!user) {
      return res.status(404).json({ status: 404, message: "User not found" });
    }
    return res.status(200).json({
      status: 200,
      message: "User retrieved successfully",
      data: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        tier: user.tier,
        documentsCount: user.documents.length,
        lastLoginAt: user.lastLoginAt,
        createdAt: user.createdAt,
      },
    });
  } catch (error) {
    console.error("Error retrieving user:", error);
    return res
      .status(500)
      .json({ status: 500, message: "Internal server error" });
  }
});
import { softDeleteUser, getUserById, logout } from "../services/auth.services";

// DELETE /api/v1/admin/users/:id - Soft delete user
router.delete(
  "/users/:id",
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const userIdToDelete = Array.isArray(req.params.id)
        ? req.params.id[0]
        : req.params.id;
      const currentUserId = req.user?.id;

      if (!userIdToDelete) {
        return res
          .status(400)
          .json({ status: 400, message: "User ID is required" });
      }

      if (userIdToDelete === currentUserId) {
        return res
          .status(403)
          .json({ status: 403, message: "Cannot deactivate your own account" });
      }

      const user = await getUserById(userIdToDelete);
      if (!user) {
        return res.status(404).json({ status: 404, message: "User not found" });
      }

      // Soft delete user
      const deletedUser = await softDeleteUser(userIdToDelete, currentUserId!);

      // Revoke all refresh tokens for the user
      await logout(userIdToDelete, "", true);

      return res.status(200).json({
        status: 200,
        message: "User deactivated successfully",
        data: {
          id: deletedUser.id,
          isActive: false,
          deletedAt: deletedUser.deletedAt,
        },
      });
    } catch (error) {
      console.error("Error deactivating user:", error);
      return res
        .status(500)
        .json({ status: 500, message: "Internal server error" });
    }
  },
);

export default router;
