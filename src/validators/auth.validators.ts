import { z } from 'zod'

export const updateUserProfileSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters').max(255, 'Name must be less than 255 characters').optional(),
  avatar: z.string().url('Avatar must be a valid URL').nullable().optional()
}).refine(data => Object.keys(data).length > 0, {
  message: 'At least one field must be provided for update'
})

export const listUsersSchema = z.object({
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().positive().max(100).optional().default(20),
  role: z.enum(['user', 'moderator', 'admin']).optional(),
  tier: z.enum(['free', 'pro', 'enterprise']).optional(),
  search: z.string().min(1).max(255).optional()
})

export type UpdateUserProfileInput = z.infer<typeof updateUserProfileSchema>
export type ListUsersInput = z.infer<typeof listUsersSchema>
