import { TOOL_REGISTRY, getToolSchemas, isMCPTool, getMCPTool } from './tools/registry';
import { openaiWithBreaker } from '../lib/http/openai.breaker';
import { customLogger } from '../lib/logger';
import { appEvents } from '../lib/events';
import { AGENT_SYSTEM_PROMPT } from '../config/prompts';
import { callExternalTool } from '../mcp/client.js';
import { prisma } from '../lib/prisma';

interface AgentConfig {
  maxIterations: number;
  timeoutMs: number;
  costCeilingUsd: number;
  model: string;
  actionWhitelist: string[];  // Explicit list of allowed tools
}

interface AgentResult {
  answer: string;
  sources: string[];
  confidence: string;
  iterations: number;
  costUsd: number;
  terminationReason: 'completed' | 'iteration_limit' | 'timeout' | 'cost_limit' | 'error' | 'cancelled';
  trace: TraceStep[];
}

interface TraceStep {
  step: number;
  phase: 'think' | 'act' | 'observe';
  tool?: string;
  input?: any;
  output?: any;
  durationMs: number;
  costUsd: number;
}

const DEFAULT_CONFIG: AgentConfig = {
  maxIterations: 10,
  timeoutMs: 30_000,  // 30 seconds
  costCeilingUsd: 0.50,
  model: 'gpt-4o',
  actionWhitelist: Object.keys(TOOL_REGISTRY).filter(name => name !== 'final_answer'),  // All registered tools except final_answer
};

export async function runAgent(options: {
  question: string;
  userId: string;
  correlationId: string;
  executionId?: string;
  config?: Partial<AgentConfig>;
}): Promise<AgentResult> {
  const config = { ...DEFAULT_CONFIG, ...options.config };
  const { question, userId, correlationId, executionId = `exec-${Date.now()}` } = options;

  const trace: TraceStep[] = [];
  let totalCostUsd = 0;
  let iteration = 0;
  const startTime = Date.now();
  const sourcesSet = new Set<string>();

  // Create AgentExecution record for kill switch support
  const agentExecution = await prisma.agentExecution.create({
    data: {
      executionId,
      userId,
      question,
      status: 'running',
      cancelled: false,
    }
  });

  // Build initial conversation with LLM
  const messages: any[] = [
    { role: 'system', content: AGENT_SYSTEM_PROMPT },
    { role: 'user', content: question },
  ];

  // Filter tool schemas by action whitelist
  const allToolSchemas = getToolSchemas(true);
  const toolSchemas = allToolSchemas.filter(schema => 
    config.actionWhitelist.includes(schema.function.name)
  );

  customLogger.info('Agent started', {
    correlationId, 
    executionId,
    question: question.substring(0, 100),
    maxIterations: config.maxIterations,
    timeoutMs: config.timeoutMs,
    costCeiling: config.costCeilingUsd,
    actionWhitelist: config.actionWhitelist,
  });

  appEvents.emitAgentEvent({
    type: 'agent_started',
    data: { question, config, executionId },
    correlationId,
    userId
  });

  // Timeout promise for wall-clock timeout enforcement
  const timeoutPromise = new Promise<never>((_, reject) => {
    setTimeout(() => reject(new Error('Agent timeout')), config.timeoutMs);
  });

  try {
    // Race between agent loop and timeout
    const result = await Promise.race([agentLoop(), timeoutPromise]);
    return result;
  } catch (error) {
    if ((error as Error).message === 'Agent timeout') {
      await updateAgentExecution(agentExecution.id, 'timeout', trace, totalCostUsd, iteration);
      return buildResult('timeout', trace, totalCostUsd, iteration);
    }
    throw error;
  }

  async function agentLoop(): Promise<AgentResult> {
    while (iteration < config.maxIterations) {
      // ── CHECK CANCELLATION (Kill Switch) ──
      const currentExecution = await prisma.agentExecution.findUnique({
        where: { id: agentExecution.id }
      });
      if (currentExecution?.cancelled) {
        customLogger.warn('Agent cancelled via kill switch', { 
          correlationId, executionId, iteration, 
          cancelledBy: currentExecution.cancelledBy 
        });
        await updateAgentExecution(agentExecution.id, 'cancelled', trace, totalCostUsd, iteration, currentExecution.cancelledBy || undefined);
        return buildResult('cancelled', trace, totalCostUsd, iteration);
      }

      // ── CHECK COST ──
      if (totalCostUsd >= config.costCeilingUsd) {
        customLogger.warn('Agent cost ceiling hit', {
          correlationId, iteration, totalCostUsd,
        });
        await updateAgentExecution(agentExecution.id, 'cost_limit', trace, totalCostUsd, iteration);
        appEvents.emitAgentEvent({
          type: 'agent_cost_limit',
          data: { totalCostUsd, iterations: iteration },
          correlationId,
          userId
        });
        return buildResult('cost_limit', trace, totalCostUsd, iteration);
      }

    iteration++;
    const stepStart = Date.now();

    // ── THINK: Ask model what to do ──
    const response = await openaiWithBreaker.chatCompletion(
      messages,
      {
        tools: toolSchemas,
        tool_choice: 'auto',
        model: config.model,
        temperature: 0.1,
      }
    );

    const usage = response.data.usage;
    const stepCost =
      (usage.prompt_tokens / 1_000_000) * 2.50 +
      (usage.completion_tokens / 1_000_000) * 10.00;
    totalCostUsd += stepCost;

    const choice = response.data.choices[0];
    const assistantMessage = choice.message;

    // Add the assistant's response to conversation
    messages.push(assistantMessage);

    // ── NO TOOL CALL: Model wants to respond directly ──
    if (!assistantMessage.tool_calls ||
        assistantMessage.tool_calls.length === 0) {
      trace.push({
        step: iteration, phase: 'think',
        output: assistantMessage.content,
        durationMs: Date.now() - stepStart, costUsd: stepCost,
      });

      // Treat direct response as final answer
      const result: AgentResult = {
        answer: assistantMessage.content || '',
        sources: Array.from(sourcesSet),
        confidence: 'medium',
        iterations: iteration,
        costUsd: totalCostUsd,
        terminationReason: 'completed',
        trace,
      };

      await updateAgentExecution(agentExecution.id, 'completed', trace, totalCostUsd, iteration);
      
      appEvents.emitAgentEvent({
        type: 'agent_completed',
        data: result,
        correlationId,
        userId
      });

      return result;
    }

    // ── ACT: Execute each tool call ──
    for (const toolCall of assistantMessage.tool_calls) {
      const toolName = toolCall.function.name;
      const toolArgs = JSON.parse(toolCall.function.arguments);

      customLogger.info('Agent tool call', {
        correlationId, iteration, tool: toolName,
        args: toolArgs,
      });

      appEvents.emitAgentEvent({
        type: 'tool_called',
        data: { tool: toolName, args: toolArgs },
        correlationId,
        userId
      });

      // Validate: is this tool in the action whitelist?
      if (!config.actionWhitelist.includes(toolName)) {
        const errorResult = {
          role: 'tool' as const,
          tool_call_id: toolCall.id,
          content: `Error: tool "${toolName}" is not in the action whitelist`,
        };
        messages.push(errorResult);
        trace.push({
          step: iteration, phase: 'act', tool: toolName,
          input: toolArgs,
          output: { error: 'Tool not in whitelist' },
          durationMs: Date.now() - stepStart, costUsd: stepCost,
        });
        customLogger.warn('Tool not in whitelist', { correlationId, toolName, whitelist: config.actionWhitelist });
        continue;
      }

      // Validate: is this tool in the registry?
      const tool = TOOL_REGISTRY[toolName];
      if (!tool) {
        const errorResult = {
          role: 'tool' as const,
          tool_call_id: toolCall.id,
          content: `Error: unknown tool "${toolName}"`,
        };
        messages.push(errorResult);
        trace.push({
          step: iteration, phase: 'act', tool: toolName,
          input: toolArgs,
          output: { error: 'Unknown tool' },
          durationMs: Date.now() - stepStart, costUsd: stepCost,
        });
        continue;
      }

      // Validate inputs
      const validation = tool.parameters.safeParse(toolArgs);
      if (!validation.success) {
        const errorResult = {
          role: 'tool' as const,
          tool_call_id: toolCall.id,
          content: `Validation error: ${validation.error.message}`,
        };
        messages.push(errorResult);
        trace.push({
          step: iteration, phase: 'act', tool: toolName,
          input: toolArgs,
          output: { error: validation.error.message },
          durationMs: Date.now() - stepStart, costUsd: stepCost,
        });
        continue;
      }

      // Execute the tool
      try {
        const result = await tool.handler(
          validation.data,
          { userId, correlationId: `${correlationId}-${toolName}` }
        );

        // Extract sources from search_documents tool
        if (toolName === 'search_documents' && result.data?.results) {
          result.data.results.forEach((r: any) => {
            if (r.document) {
              sourcesSet.add(r.document);
            }
          });
        }

        // ── OBSERVE: Feed result back to model ──
        messages.push({
          role: 'tool',
          tool_call_id: toolCall.id,
          content: JSON.stringify(result.data),
        });

        trace.push({
          step: iteration, phase: 'observe', tool: toolName,
          input: toolArgs, output: result.data,
          durationMs: Date.now() - stepStart, costUsd: stepCost,
        });

        // Log to AI audit log
        await logToAIAuditLog({
          userId,
          correlationId: `${correlationId}-${toolName}`,
          taskType: 'agent',
          model: config.model,
          promptVersion: 'v1',
          inputTokens: usage.prompt_tokens,
          outputTokens: usage.completion_tokens,
          costUsd: stepCost,
          latencyMs: Date.now() - stepStart,
          fallbackUsed: false,
          inputSummary: JSON.stringify(toolArgs).substring(0, 500),
          outputSummary: JSON.stringify(result.data).substring(0, 500),
        });
      } catch (error) {
        appEvents.emitAgentEvent({
          type: 'tool_error',
          data: { tool: toolName, error: (error as Error).message },
          correlationId,
          userId
        });

        messages.push({
          role: 'tool',
          tool_call_id: toolCall.id,
          content: `Tool error: ${(error as Error).message}`,
        });
        trace.push({
          step: iteration, phase: 'observe', tool: toolName,
          input: toolArgs,
          output: { error: (error as Error).message },
          durationMs: Date.now() - stepStart, costUsd: stepCost,
        });
      }
    }

    // Continue to next iteration if tools were called
    // This allows the model to think about tool results and decide next action
  }

  // Iteration limit reached
  customLogger.warn('Agent iteration limit', {
    correlationId, iterations: iteration, totalCostUsd,
  });
  
  await updateAgentExecution(agentExecution.id, 'iteration_limit', trace, totalCostUsd, iteration);
  
  appEvents.emitAgentEvent({
    type: 'agent_iteration_limit',
    data: { iterations: iteration, totalCostUsd },
    correlationId,
    userId
  });

  return buildResult('iteration_limit', trace, totalCostUsd, iteration);
  }

  // Helper function to update AgentExecution record
  async function updateAgentExecution(
    id: string,
    terminationReason: string,
    trace: TraceStep[],
    totalCostUsd: number,
    iterations: number,
    cancelledBy?: string
  ) {
    await prisma.agentExecution.update({
      where: { id },
      data: {
        status: terminationReason === 'cancelled' ? 'cancelled' : 'completed',
        cancelled: terminationReason === 'cancelled',
        cancelledAt: terminationReason === 'cancelled' ? new Date() : null,
        cancelledBy: cancelledBy || null,
        iterations,
        totalCostUsd,
        terminationReason,
        trace: trace as any, // Cast to any for Prisma JSON field
        completedAt: new Date(),
        updatedAt: new Date(),
      }
    });
  }

  // Helper function to log to AI audit log
  async function logToAIAuditLog(data: {
    userId: string;
    correlationId: string;
    taskType: string;
    model: string;
    promptVersion: string;
    inputTokens: number;
    outputTokens: number;
    costUsd: number;
    latencyMs: number;
    fallbackUsed: boolean;
    inputSummary: string;
    outputSummary: string;
  }) {
    try {
      await prisma.aIAuditLog.create({
        data
      });
    } catch (error) {
      customLogger.error('Failed to log to AI audit log', {
        error: error instanceof Error ? error.message : 'Unknown error',
        correlationId: data.correlationId
      });
    }
  }
}

function buildResult(
  reason: AgentResult['terminationReason'],
  trace: TraceStep[],
  costUsd: number,
  iterations: number
): AgentResult {
  // Try to extract a partial answer from trace
  const lastObserve = [...trace]
    .reverse()
    .find(s => s.phase === 'observe' && s.output);

  // Extract sources from search_documents tool calls using Set for deduplication
  const sourcesSet = new Set<string>();
  trace
    .filter(s => s.tool === 'search_documents' && s.output?.results)
    .forEach(s => {
      s.output.results.forEach((r: any) => {
        if (r.document) {
          sourcesSet.add(r.document);
        }
      });
    });

  return {
    answer: `I was unable to complete my analysis (${reason}). ` +
      (lastObserve
        ? 'Here is what I found so far: ' + JSON.stringify(lastObserve.output)
        : 'No partial results are available.'),
    sources: Array.from(sourcesSet),
    confidence: 'low',
    iterations,
    costUsd,
    terminationReason: reason,
    trace,
  };
}
