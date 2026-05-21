import type { Request, Response, NextFunction } from "express"
import { prisma } from "../lib/prisma"

/**
 * Middleware to check if user has the required role.
 * Verifies role from JWT payload and confirms against database to prevent stale token exploitation.
 */
export const authorize = (requiredRole: string | string[]) => {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "User not authenticated"
      })
    }

    const roles = Array.isArray(requiredRole) ? requiredRole : [requiredRole]
    const userRole = req.user.role

    // Check if user has required role from JWT
    if (!roles.includes(userRole)) {
      return res.status(403).json({
        success: false,
        message: `Access denied: ${roles.join(" or ")} role required`
      })
    }

    // Verify role against database to prevent stale token exploitation
    try {
      const user = await prisma.user.findFirst({
        where: { id: req.user.sub, deletedAt: null },
        select: { role: true }
      })

      if (!user) {
        return res.status(401).json({
          success: false,
          message: "User not found"
        })
      }

      // Check if database role matches JWT role
      if (!roles.includes(user.role)) {
        return res.status(403).json({
          success: false,
          message: `Access denied: ${roles.join(" or ")} role required`
        })
      }

      // All checks passed, proceed to next middleware/route handler
      next()
    } catch (error) {
      return res.status(500).json({
        success: false,
        message: "Authorization check failed"
      })
    }
  }
}
