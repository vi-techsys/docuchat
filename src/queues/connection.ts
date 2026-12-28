import IORedis from 'ioredis';

// Create shared Redis connection with proper configuration for BullMQ
export const redisConnection = new IORedis(
  process.env.REDIS_URL || `redis://${process.env.REDIS_HOST || 'localhost'}:${process.env.REDIS_PORT || '6379'}`,
  {
    password: process.env.REDIS_PASSWORD,
    maxRetriesPerRequest: null, // Required by BullMQ
    enableReadyCheck: false,
    lazyConnect: true,
    connectTimeout: 10000,
    tls: process.env.REDIS_URL?.includes('upstash.io') ? {} : undefined,
    retryStrategy: (times) => {
      if (times > 5) return null;
      return Math.min(times * 500, 5000);
    },
  }
);

// Handle connection events
redisConnection.on('connect', () => {
  console.log('✅ Redis connected');
});

redisConnection.on('error', (err) => {
  console.error('❌ Redis connection error:', err);
  console.log('⚠️ Queue functionality will be limited without Redis');
});

redisConnection.on('close', () => {
  console.log('🔌 Redis connection closed');
});

// Graceful shutdown
process.on('SIGINT', async () => {
  try {
    await redisConnection.quit();
  } catch (error) {
    // Ignore errors during shutdown
  }
  process.exit(0);
});

process.on('SIGTERM', async () => {
  try {
    await redisConnection.quit();
  } catch (error) {
    // Ignore errors during shutdown
  }
  process.exit(0);
});

export default redisConnection;
