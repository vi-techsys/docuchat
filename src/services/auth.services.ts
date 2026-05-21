import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { prisma } from "../lib/prisma";
import { generateAccessToken, generateRefreshToken } from "../lib/tokens";
import { cacheGetOrSet, simpleKey, CACHE_TTL } from "../lib/cache";
import {
  trackFailedLoginAttempt,
  clearFailedLoginAttempts,
} from "../events/security.events";
import { recordAuthEvent, recordCacheOperation } from "../lib/metrics";
import {
  logAuthEvent,
  logCacheOperation,
  logPerformance,
} from "../lib/structuredLogger";

export async function register(email: string, password: string, name: string) {
  const startTime = Date.now();
  const passwordHash = await bcrypt.hash(password, 12)

  try {
    return await prisma.user.create({
      data: {
        email,
        passwordHash,
        name,
      },
    })
  } catch (error) {
    const duration = Date.now() - startTime;
    logPerformance("register", duration, {
      email,
      error: error instanceof Error ? error.message : "Unknown error",
    });
    throw error;
  }
}

export async function login(
  email: string,
  password: string,
  ip?: string,
  userAgent?: string,
) {
  const startTime = Date.now();

  try {
    const user = await prisma.user.findFirst({
      where: { email, deletedAt: null },
    });

    if (!user) {
      // Track failed login attempt
      if (ip) {
        await trackFailedLoginAttempt(ip, userAgent, undefined, email);
        recordAuthEvent("login", "failure", ip);
        logAuthEvent("login", "failure", { ip, userAgent, email });
      }
      throw Error("Invalid credentials");
    }

    const valid = await bcrypt.compare(password, user.passwordHash);

    if (!valid) {
      // Track failed login attempt
      if (ip) {
        await trackFailedLoginAttempt(ip, userAgent, user.id, email);
        recordAuthEvent("login", "failure", ip);
        logAuthEvent("login", "failure", {
          ip,
          userAgent,
          userId: user.id,
          email,
        });
      }
      throw Error("Invalid credentials");
    }

    // Clear failed login attempts on successful login
    if (ip) {
      await clearFailedLoginAttempts(ip);
    }

    const refreshToken = generateRefreshToken(user.id);

    // Store refresh token in database
    await prisma.refreshToken.create({
      data: {
        token: refreshToken,
        userId: user.id,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), // 7 days
      },
    });

    // Record successful login
    if (ip) {
      recordAuthEvent("login", "success", ip);
      logAuthEvent("login", "success", {
        ip,
        userAgent,
        userId: user.id,
        email,
      });
    }

    const duration = Date.now() - startTime;
    logPerformance("login", duration, { userId: user.id, email });

    return {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        tier: user.tier,
      },
      accessToken: generateAccessToken(user.id),
      refreshToken,
    };
  } catch (error) {
    const duration = Date.now() - startTime;
    logPerformance("login", duration, {
      email,
      error: error instanceof Error ? error.message : "Unknown error",
    });
    throw error;
  }
}

export async function logout(
  userId: string,
  refreshToken: string,
  logoutAll: boolean = false,
) {
  if (logoutAll) {
    // Revoke all refresh tokens across all devices
    await prisma.refreshToken.updateMany({
      where: { userId, deletedAt: null },
      data: { deletedAt: new Date() },
    });
  } else {
    // Revoke only the current refresh token
    await prisma.refreshToken.updateMany({
      where: { token: refreshToken, userId, deletedAt: null },
      data: { deletedAt: new Date() },
    });
  }

  // Access token naturally expires after 15 minutes - no blacklist needed for short-lived JWTs
  return { success: true };
}

export async function refreshToken(refreshToken: string) {
  // Find the refresh token in database
  const storedToken = await prisma.refreshToken.findFirst({
    where: {
      token: refreshToken,
      deletedAt: null,
      expiresAt: { gt: new Date() },
    },
    include: { user: true },
  });

  if (!storedToken) {
    throw new Error("Invalid or expired refresh token");
  }

  // Verify the refresh token signature
  try {
    const decoded = jwt.verify(
      refreshToken,
      process.env.JWT_REFRESH_SECRET!,
    ) as { sub: string };

    if (decoded.sub !== storedToken.userId) {
      throw new Error("Token mismatch");
    }
  } catch (error) {
    throw new Error("Invalid refresh token");
  }

  // Generate new access token
  const newAccessToken = generateAccessToken(storedToken.userId);

  // Optionally generate new refresh token for better security
  const newRefreshToken = generateRefreshToken(storedToken.userId);

  // Mark old refresh token as used
  await prisma.refreshToken.update({
    where: { id: storedToken.id },
    data: { deletedAt: new Date() },
  });

  // Store new refresh token
  await prisma.refreshToken.create({
    data: {
      token: newRefreshToken,
      userId: storedToken.userId,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), // 7 days
    },
  });

  return {
    accessToken: newAccessToken,
    refreshToken: newRefreshToken,
  };
}
export class ForbiddenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ForbiddenError';
  }
}

export async function softDeleteUser(userId: string, currentUserId: string) {
  if (userId === currentUserId) {
    throw new ForbiddenError('Cannot deactivate your own account');
  }

  const user = await prisma.user.update({
    where: { id: userId },
    data: { deletedAt: new Date(), isActive: false },
  });

  return user;
}


export async function updateUserRole(userId: string, role: string) {
  const user = await prisma.user.update({
    where: { id: userId },
    data: { role },
  });

  // Invalidate permissions cache on role change
  try {
    const { cacheInvalidators } = await import("../events/cache.events");
    await cacheInvalidators.invalidatePermissions(userId);
  } catch (error) {
    console.error(
      "Failed to invalidate permissions cache on role change:",
      error,
    );
  }

  return user;
}

export async function getUserById(userId: string) {
  return prisma.user.findFirst({
    where: { id: userId, deletedAt: null },
  });
}

export async function getUserPermissions(userId: string) {
  const cacheKey = simpleKey("permissions", userId);

  return cacheGetOrSet(
    cacheKey,
    async () => {
      console.log(`Fetching permissions for user ${userId} from database`);

      const user = await prisma.user.findFirst({
        where: { id: userId, deletedAt: null },
        select: {
          id: true,
          email: true,
          role: true,
          createdAt: true,
        },
      });

      if (!user) {
        throw new Error("User not found");
      }

      // Define permissions based on role
      const permissions = {
        // Basic permissions for all users
        read: true,
        write: true,

        // Role-specific permissions
        admin: user.role === "admin",
        moderator: user.role === "admin" || user.role === "moderator",

        // Resource-specific permissions
        canDeleteDocuments: user.role === "admin",
        canManageUsers: user.role === "admin",
        canViewAnalytics: user.role === "admin" || user.role === "moderator",

        // User metadata
        userId: user.id,
        userRole: user.role,
        userCreatedAt: user.createdAt,
      };

      return permissions;
    },
    CACHE_TTL.PERMISSIONS, // 5 minutes TTL
  );
}

export async function getUserProfile(userId: string) {
  const user = await prisma.user.findFirst({
    where: { id: userId, deletedAt: null },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      tier: true,
      avatar: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  if (!user) {
    throw new Error("User not found");
  }

  // Count documents for this user (excluding soft-deleted documents)
  const documentsCount = await prisma.document.count({
    where: { userId, deletedAt: null },
  });

  // Define document limits based on tier
  const documentLimits: Record<string, number> = {
    free: 5,
    pro: 50,
    enterprise: -1, // unlimited
  };

  const documentsLimit = documentLimits[user.tier] || 5;

  return {
    ...user,
    documentsUsed: documentsCount,
    documentsLimit,
  };
}

export async function updateUserProfile(
  userId: string,
  data: { name?: string; avatar?: string | null },
) {
  const user = await prisma.user.update({
    where: { id: userId },
    data: {
      ...(data.name !== undefined && { name: data.name }),
      ...(data.avatar !== undefined && { avatar: data.avatar }),
    },
    select: {
      id: true,
      email: true,
      name: true,
      avatar: true,
      updatedAt: true,
    },
  });

  return user;
}

export async function invalidateUserPermissionsCache(userId: string) {
  const cacheKey = simpleKey("permissions", userId);
  const { cacheDel } = await import("../lib/cache");

  const deleted = await cacheDel(cacheKey);
  console.log(
    `Invalidated permissions cache for user ${userId}: ${deleted ? "success" : "failed"}`,
  );

  return deleted;
}

export async function listUsers(
  page: number = 1,
  limit: number = 20,
  role?: string,
  tier?: string,
  search?: string,
) {
  // Build the where clause for filtering
  const whereClause: any = {
    deletedAt: null, // Exclude soft-deleted users
  };

  if (role) {
    whereClause.role = role;
  }

  if (tier) {
    whereClause.tier = tier;
  }

  if (search) {
    whereClause.OR = [
      { name: { contains: search, mode: "insensitive" } },
      { email: { contains: search, mode: "insensitive" } },
    ];
  }

  // Calculate pagination offsets
  const skip = (page - 1) * limit;

  // Fetch total count for pagination
  const total = await prisma.user.count({
    where: whereClause,
  });

  // Fetch paginated users
  const users = await prisma.user.findMany({
    where: whereClause,
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      tier: true,
      createdAt: true,
      documents: {
        where: { deletedAt: null },
        select: { id: true },
      },
    },
    skip,
    take: limit,
    orderBy: { createdAt: "desc" },
  });

  // Map users to include document count
  const mappedUsers = users.map((user) => ({
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    tier: user.tier,
    documentsCount: user.documents.length,
    createdAt: user.createdAt,
  }));

  const totalPages = Math.ceil(total / limit);

  return {
    users: mappedUsers,
    pagination: {
      page,
      limit,
      total,
      totalPages,
    },
  };
}
