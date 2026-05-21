// Global test setup
// Remove import of '@jest/globals' to avoid 'exports is not defined' error
// This file can be used for global setup if needed

// Remove all content to avoid 'exports is not defined' error
// This file can be used for global setup if needed
export {};

// Mock the global types for Jest
declare global {
  namespace Express {
    interface Request {
      user?: {
        sub: string
        [key: string]: any
      }
    }
  }
}

export {};
