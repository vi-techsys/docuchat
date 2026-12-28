import { PrismaClient } from '@prisma/client';
import { RAG_SYSTEM_PROMPT, RAG_NO_CONTEXT_PROMPT, AGENT_SYSTEM_PROMPT, CONVERSATION_SUMMARY_PROMPT } from '../src/config/prompts';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding database...');

  // Seed default admin user
  console.log('Seeding admin user...');
  const adminPassword = await bcrypt.hash('admin123', 10);
  await prisma.user.upsert({
    where: { email: 'admin@docuchat.com' },
    update: {},
    create: {
      email: 'admin@docuchat.com',
      passwordHash: adminPassword,
      name: 'Admin User',
      role: 'admin',
      tier: 'enterprise',
      isActive: true,
    },
  });

  // Seed default test user
  console.log('Seeding test user...');
  const testPassword = await bcrypt.hash('test123', 10);
  await prisma.user.upsert({
    where: { email: 'test@docuchat.com' },
    update: {},
    create: {
      email: 'test@docuchat.com',
      passwordHash: testPassword,
      name: 'Test User',
      role: 'user',
      tier: 'free',
      isActive: true,
    },
  });

  // Seed default moderator user
  console.log('Seeding moderator user...');
  const moderatorPassword = await bcrypt.hash('moderator123', 10);
  await prisma.user.upsert({
    where: { email: 'moderator@docuchat.com' },
    update: {},
    create: {
      email: 'moderator@docuchat.com',
      passwordHash: moderatorPassword,
      name: 'Moderator User',
      role: 'moderator',
      tier: 'pro',
      isActive: true,
    },
  });

  console.log('Seeding prompt templates...');

  // Chat prompts
  await prisma.promptTemplate.upsert({
    where: { taskType_version: { taskType: 'chat', version: 'v1' } },
    update: {},
    create: {
      taskType: 'chat',
      version: 'v1',
      name: 'RAG Chat - Initial',
      content: RAG_SYSTEM_PROMPT,
      isActive: true,
      metadata: JSON.stringify({
        author: 'system',
        changelog: 'Initial version of RAG chat prompt',
      }),
    },
  });

  await prisma.promptTemplate.upsert({
    where: { taskType_version: { taskType: 'chat', version: 'v2' } },
    update: {},
    create: {
      taskType: 'chat',
      version: 'v2',
      name: 'RAG Chat - No Context',
      content: RAG_NO_CONTEXT_PROMPT,
      isActive: false,
      metadata: JSON.stringify({
        author: 'system',
        changelog: 'Fallback prompt when no context is available',
      }),
    },
  });

  // Agent prompts
  await prisma.promptTemplate.upsert({
    where: { taskType_version: { taskType: 'agent', version: 'v1' } },
    update: {},
    create: {
      taskType: 'agent',
      version: 'v1',
      name: 'Research Agent - Initial',
      content: AGENT_SYSTEM_PROMPT,
      isActive: true,
      metadata: JSON.stringify({
        author: 'system',
        changelog: 'Initial version of research agent prompt',
      }),
    },
  });

  // Summary prompts
  await prisma.promptTemplate.upsert({
    where: { taskType_version: { taskType: 'summary', version: 'v1' } },
    update: {},
    create: {
      taskType: 'summary',
      version: 'v1',
      name: 'Conversation Summary - Initial',
      content: CONVERSATION_SUMMARY_PROMPT,
      isActive: true,
      metadata: JSON.stringify({
        author: 'system',
        changelog: 'Initial version of conversation summary prompt',
      }),
    },
  });

  // Embedding prompts
  await prisma.promptTemplate.upsert({
    where: { taskType_version: { taskType: 'embedding', version: 'v1' } },
    update: {},
    create: {
      taskType: 'embedding',
      version: 'v1',
      name: 'Text Embedding - Initial',
      content: 'Text embedding operation for semantic search and vector similarity. Converts text input to numerical vector representations using OpenAI embedding models.',
      isActive: true,
      metadata: JSON.stringify({
        author: 'system',
        changelog: 'Initial version of text embedding configuration',
      }),
    },
  });

  console.log('Prompt templates seeded successfully!');
  console.log('Database seeded successfully!');
  console.log('');
  console.log('Default users created:');
  console.log('  Admin: admin@docuchat.com / admin123');
  console.log('  Test: test@docuchat.com / test123');
  console.log('  Moderator: moderator@docuchat.com / moderator123');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
