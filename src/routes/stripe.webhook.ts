import { Router, Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { prisma } from '../lib/prisma';
import { Queue } from 'bullmq';
import { redisConnection } from '../queues/connection';
import { logger as structuredLogger } from '../lib/structuredLogger';

// Create a BullMQ queue for Stripe webhook business logic
const stripeWebhookQueue = new Queue('stripe-webhook', { connection: redisConnection });

const router = Router();

/**
 * Verifies Stripe webhook signature using HMAC-SHA256
 * Implements timing-safe comparison to prevent timing attacks
 */
function verifyStripeSignature(rawBody: Buffer, signatureHeader: string, secret: string): boolean {
  if (!signatureHeader) {
    structuredLogger.warn('Stripe webhook verification failed: missing signature header');
    return false;
  }

  const elements = signatureHeader.split(',');
  const timestampPart = elements.find(e => e.startsWith('t='));
  const signaturePart = elements.find(e => e.startsWith('v1='));

  if (!timestampPart || !signaturePart) {
    structuredLogger.warn('Stripe webhook verification failed: missing timestamp or signature');
    return false;
  }

  const timestamp = timestampPart.replace('t=', '');
  const signature = signaturePart.replace('v1=', '');
  const signedPayload = `${timestamp}.${rawBody.toString('utf8')}`;

  const hmac = crypto.createHmac('sha256', secret);
  hmac.update(signedPayload);
  const expectedSignature = hmac.digest('hex');

  const signatureBuffer = Buffer.from(signature, 'hex');
  const expectedBuffer = Buffer.from(expectedSignature, 'hex');

  if (signatureBuffer.length !== expectedBuffer.length) {
    structuredLogger.warn('Stripe webhook verification failed: signature buffer length mismatch');
    return false;
  }

  try {
    return crypto.timingSafeEqual(signatureBuffer, expectedBuffer);
  } catch (error) {
    structuredLogger.warn('Stripe webhook verification failed: timing safe comparison error', { error });
    return false;
  }
}

/**
 * Middleware to capture raw body for signature verification
 * Required because Stripe signature validation needs the raw bytes
 */
function rawBodyMiddleware(req: Request, res: Response, next: NextFunction): void {
  const chunks: Buffer[] = [];

  req.on('data', (chunk: Buffer) => {
    chunks.push(chunk);
  });

  req.on('end', () => {
    try {
      (req as any).rawBody = Buffer.concat(chunks);
      // Parse JSON from raw body
      (req as any).body = JSON.parse((req as any).rawBody.toString('utf8'));
      next();
    } catch (error) {
      structuredLogger.error('Failed to parse webhook body', { error });
      res.status(400).json({
        status: 400,
        message: 'Invalid JSON in request body'
      });
    }
  });

  req.on('error', (error) => {
    structuredLogger.error('Request stream error', { error });
    res.status(400).json({
      status: 400,
      message: 'Failed to read request body'
    });
  });
}

/**
 * Stripe webhook endpoint
 * Handles webhook signature verification, idempotency, and queuing
 */
router.post('/api/v1/webhooks/stripe', rawBodyMiddleware, async (req: Request, res: Response) => {
  try {
    const rawBody = (req as any).rawBody as Buffer;
    const signatureHeader = req.headers['stripe-signature'] as string;
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET || '';

    // Verify webhook signature
    if (!webhookSecret) {
      structuredLogger.error('Stripe webhook secret not configured');
      return res.status(500).json({
        status: 500,
        message: 'Webhook configuration error'
      });
    }

    if (!verifyStripeSignature(rawBody, signatureHeader, webhookSecret)) {
      structuredLogger.warn('Stripe webhook signature verification failed', {
        ip: req.ip,
        userAgent: req.get('user-agent')
      });
      return res.status(401).json({
        status: 401,
        message: 'Webhook signature verification failed'
      });
    }

    const event = req.body;
    const eventId = event?.id;
    const eventType = event?.type;

    if (!eventId) {
      structuredLogger.warn('Stripe webhook missing event ID', { event });
      return res.status(400).json({
        status: 400,
        message: 'Missing event ID'
      });
    }

    // Check idempotency: skip if event already processed
    const existing = await prisma.webhookEvent.findUnique({
      where: { eventId }
    });

    if (existing) {
      structuredLogger.info('Stripe webhook already processed', {
        eventId,
        eventType,
        processedAt: existing.createdAt
      });
      return res.status(200).json({
        status: 200,
        message: 'Webhook already processed',
        data: { received: true }
      });
    }

    // Store event for idempotency and audit trail
    const webhookRecord = await prisma.webhookEvent.create({
      data: {
        eventId,
        eventType,
        payload: event,
        processed: false,
        source: 'stripe'
      }
    });

    // Queue business logic based on event type
    try {
      await stripeWebhookQueue.add('process-stripe-event', { event }, {
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 2000
        },
        removeOnComplete: true
      });

      structuredLogger.info('Stripe webhook queued successfully', {
        eventId,
        eventType,
        webhookRecordId: webhookRecord.id
      });
    } catch (queueError) {
      structuredLogger.error('Failed to queue Stripe webhook', {
        eventId,
        eventType,
        error: queueError
      });
      // Still return 200 to acknowledge receipt - event is in DB for retry
      return res.status(200).json({
        status: 200,
        message: 'Webhook received (queuing delayed)',
        data: { received: true }
      });
    }

    // Return 200 immediately per Stripe best practices
    return res.status(200).json({
      status: 200,
      message: 'Webhook received',
      data: { received: true }
    });
  } catch (error) {
    structuredLogger.error('Stripe webhook handler error', {
      error,
      ip: req.ip
    });

    // Always return 200 to prevent Stripe retries on unhandled errors
    return res.status(200).json({
      status: 200,
      message: 'Webhook received (processing error logged)',
      data: { received: true }
    });
  }
});

export default router;
