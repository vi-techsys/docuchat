import { Router } from "express"
import type { Request, Response } from "express"
import { register, login, logout, refreshToken } from "../services/auth.services"
import { authenticate } from "../middleware/auths"
import { noCache } from "../middleware/cache.middleware"
import { authLimiter } from "../middleware/rateLimit.middleware"
import { prisma } from "../lib/prisma"

const router = Router()

// Apply rate limiting to all auth endpoints
router.use(authLimiter)

// Apply no-cache to all auth routes
router.use(noCache())

router.post("/register", async (req: Request, res: Response) => {
  try {
    const { name, email, password } = req.body

    if (!email || !password || !name) {
      return res.status(400).json({
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Name, email, and password are required"
        }
      })
    }

    const user = await register(email, password, name)

    res.status(201).json({
      success: true,
      message: "Account created successfully",
      data: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        tier: user.tier,
        createdAt: user.createdAt
      }
    })
  } catch (error) {
    // Ensure error payload is always structured
    const message = error instanceof Error ? error.message : "Registration failed"
    res.status(400).json({
      success: false,
      error: {
        code: "REGISTRATION_FAILED",
        message
      }
    })
  }
})

router.post("/login", async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body
    
    if (!email || !password) {
      return res.status(400).json({
        success: false,
        error: "Email and password are required"
      })
    }

    const ip = req.ip || req.connection.remoteAddress
    const userAgent = req.get('User-Agent')
    
    const tokens = await login(email, password, ip, userAgent)
    
    res.json({
      success: true,
      message: "Login successful",
      data: tokens
    })
  } catch (error) {
    res.status(401).json({
      success: false,
      error: error instanceof Error ? error.message : "Login failed"
    })
  }
})

router.post("/logout", authenticate, async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        error: "User not authenticated"
      })
    }

    const { refreshToken, logoutAll = false } = req.body

    if (!refreshToken) {
      return res.status(400).json({
        success: false,
        error: "Refresh token is required"
      })
    }

    await logout(req.user.sub, refreshToken, logoutAll)
    
    res.json({
      success: true,
      message: "Logged out successfully",
      data: null
    })
  } catch (error) {
    res.status(400).json({
      success: false,
      error: error instanceof Error ? error.message : "Logout failed"
    })
  }
})

router.post("/refresh", async (req: Request, res: Response) => {
  try {
    const { refreshToken: refreshTokenFromBody } = req.body
    
    if (!refreshTokenFromBody) {
      return res.status(400).json({
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Refresh token is required"
        }
      })
    }

    const tokens = await refreshToken(refreshTokenFromBody)
    
    res.json({
      success: true,
      message: "Token refreshed successfully",
      data: tokens
    })
  } catch (error) {
    res.status(401).json({
      success: false,
      error: {
        code: "REFRESH_FAILED",
        message: error instanceof Error ? error.message : "Token refresh failed"
      }
    })
  }
})

// Admin registration endpoint (for initial setup)
router.post("/register-admin", async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body
    
    if (!email || !password) {
      return res.status(400).json({
        success: false,
        error: "Email and password are required"
      })
    }

    // Check if any admin users already exist
    const existingAdmin = await prisma.user.findFirst({
      where: { 
        role: 'admin',
        deletedAt: null 
      }
    })

    if (existingAdmin) {
      return res.status(403).json({
        success: false,
        error: "Admin user already exists. Use regular registration and role update."
      })
    }

    // Create admin user
    const user = await prisma.user.create({
      data: {
        email,
        name: 'Admin',
        passwordHash: await (await import('bcryptjs')).hash(password, 12),
        role: 'admin',
        tier: 'enterprise'
      }
    })
    
    res.status(201).json({
      success: true,
      data: {
        id: user.id,
        email: user.email,
        role: user.role,
        tier: user.tier,
        message: "Admin user created successfully"
      }
    })
  } catch (error) {
    res.status(400).json({
      success: false,
      error: error instanceof Error ? error.message : "Admin registration failed"
    })
  }
})

export default router
