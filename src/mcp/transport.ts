import { createMCPHandler, setMcpUserId, clearMcpUserId } from './server.js';
import express, { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { prisma } from '../lib/prisma.js';
import { customLogger } from '../lib/logger.js';

/**
 * Extract and verify JWT token from request headers
 */
async function extractUserFromRequest(req: Request): Promise<string> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new Error('Missing or invalid Authorization header');
  }

  const token = authHeader.substring(7);

  // Check if token is blacklisted
  const blacklistedToken = await prisma.blacklistedToken.findUnique({
    where: { token },
  });

  if (blacklistedToken) {
    throw new Error('Token has been revoked');
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_ACCESS_SECRET!) as {
      sub: string;
      [key: string]: any;
    };
    return decoded.sub;
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      throw new Error('Token has expired');
    }
    throw new Error('Invalid token');
  }
}

/**
 * Handle MCP request
 * This is a simple HTTP handler that processes MCP protocol requests
 */
async function handleMCPRequest(
  req: Request,
  res: Response,
  mcpHandler: any
) {
  try {
    // Ensure request has a body
    if (!req.body) {
      return res.status(400).json({ error: 'Request body is required' });
    }

    // Call the MCP handler
    const response = await mcpHandler(req.body);

    // Return response
    res.status(200).json(response);
  } catch (error: any) {
      customLogger.error(`MCP request handling error: ${error.message}`);
    res.status(500).json({
      error: error.message || 'Internal server error',
    });
  } finally {
    // Clear user context after request
    clearMcpUserId();
  }
}

/**
 * Mount MCP HTTP endpoint on Express app
 */
export function mountMCPTransport(app: express.Application) {
  const mcpHandler = createMCPHandler();

  app.post('/mcp', async (req: Request, res: Response) => {
    try {
      // Extract user ID from JWT
      const userId = await extractUserFromRequest(req);

      // Set the user context for MCP handlers
      setMcpUserId(userId);

      customLogger.info(`MCP request from user: ${userId}`);

      // Handle the MCP request
      await handleMCPRequest(req, res, mcpHandler);
    } catch (error: any) {
      customLogger.error(`MCP endpoint error: ${error.message}`);

      res.status(401).json({
        error: {
          code: 'UNAUTHORIZED',
          message: error.message || 'Authentication failed',
        },
      });
    }
  });

  // OPTIONS for CORS preflight
  app.options('/mcp', (req, res) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.sendStatus(204);
  });

  customLogger.info('MCP transport mounted on /mcp endpoint');
}

export default mountMCPTransport;
