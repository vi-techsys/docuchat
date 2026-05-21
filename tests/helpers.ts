import jwt from 'jsonwebtoken';

/**
 * Generate a valid JWT token for testing
 */
export function generateTestToken(userId: string = 'test-user-id'): string {
  const secret = process.env.JWT_ACCESS_SECRET || 'test-secret';
  return jwt.sign({ sub: userId }, secret, { expiresIn: '1h' });
}

/**
 * Generate an expired JWT token for testing
 */
export function generateExpiredToken(userId: string = 'test-user-id'): string {
  const secret = process.env.JWT_ACCESS_SECRET || 'test-secret';
  return jwt.sign({ sub: userId }, secret, { expiresIn: '0s' });
}
