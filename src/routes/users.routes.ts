import { Router } from "express"
import type { Request, Response } from "express"
import { getUserProfile, updateUserProfile } from "../services/auth.services"
import { updateUserProfileSchema } from "../validators/auth.validators"
import { authenticate } from "../middleware/auths"
import { noCache } from "../middleware/cache.middleware"

const router = Router()

// Apply no-cache to all user routes
router.use(noCache())

// GET /me - Returns the authenticated user's full profile
router.get("/me", authenticate, async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "User not authenticated"
      })
    }

    const profile = await getUserProfile(req.user.sub)

    res.status(200).json({
      success: true,
      message: "Profile retrieved successfully",
      data: profile
    })
  } catch (error) {
    res.status(404).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to retrieve profile"
    })
  }
})

// PUT /me - Updates the authenticated user's profile
router.put("/me", authenticate, async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "User not authenticated"
      })
    }

    // Validate input with Zod
    const validation = updateUserProfileSchema.safeParse(req.body)

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: `Validation failed: ${validation.error.errors[0].message}`
      })
    }

    const updatedUser = await updateUserProfile(req.user.sub, validation.data)

    res.status(200).json({
      success: true,
      message: "Profile updated successfully",
      data: updatedUser
    })
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "Failed to update profile"
    })
  }
})

export default router
