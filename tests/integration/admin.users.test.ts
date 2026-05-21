import { describe, it, beforeAll, afterAll, expect } from 'vitest';
import request from 'supertest';
import app from '../../src/app';
import { prisma } from '../../src/lib/prisma';
import { generateTestToken } from '../helpers';

describe('GET /api/v1/admin/users/:id', () => {
  let adminToken: string;
  let userId: string;

  beforeAll(async () => {
    // Create an admin user and get token
    const admin = await prisma.user.create({
      data: {
        email: 'admin@example.com',
        name: 'Admin User',
        passwordHash: 'hashedpassword',
        role: 'admin',
        tier: 'enterprise',
      },
    });
    // Generate a valid JWT token for the admin user
    adminToken = `Bearer ${generateTestToken(admin.id)}`;

    // Create a normal user
    const user = await prisma.user.create({
      data: {
        email: 'john@example.com',
        name: 'John Doe',
        passwordHash: 'hashedpassword',
        role: 'user',
        tier: 'free',
      },
    });
    userId = user.id;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: { in: ['admin@example.com', 'john@example.com'] } } });
  });

  it('should return 404 for non-existent user', async () => {
    const res = await request(app)
      .get('/api/v1/admin/users/nonexistentid')
      .set('Authorization', adminToken);
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('User not found');
  });

  it('should return user profile for existing user', async () => {
    const res = await request(app)
      .get(`/api/v1/admin/users/${userId}`)
      .set('Authorization', adminToken);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveProperty('id', userId);
    expect(res.body.data).toHaveProperty('name', 'John Doe');
    expect(res.body.data).toHaveProperty('email', 'john@example.com');
    expect(res.body.data).toHaveProperty('role', 'user');
    expect(res.body.data).toHaveProperty('tier', 'free');
    expect(res.body.data).toHaveProperty('documentsCount');
    expect(res.body.data).toHaveProperty('lastLoginAt');
    expect(res.body.data).toHaveProperty('createdAt');
  });
});
