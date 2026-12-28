import { z } from 'zod';
import { ToolDefinition } from './index';
import { webSearchAdvanced } from '../../services/web-search.service';

export const internetSearchTool: ToolDefinition = {
  name: 'internet_search',
  description:
    'Search the internet for current information, news, facts, or data ' +
    'that may not be available in the user\'s uploaded documents. ' +
    'Use this only when the user asks about recent events, current data, ' +
    'or information that would require up-to-date external sources. ' +
    'Returns relevant web pages with titles, URLs, and content snippets.',
  parameters: z.object({
    query: z.string().min(3).max(500)
      .describe('The search query for the internet search'),
    maxResults: z.number().int().min(1).max(10).default(5)
      .describe('Number of search results to return (default: 5)'),
  }),
  handler: async (params, context) => {
    const results = await webSearchAdvanced(params.query, {
      maxResults: params.maxResults,
      correlationId: context.correlationId,
    });

    return {
      success: true,
      data: {
        results: results.results.map(r => ({
          title: r.title,
          url: r.url,
          snippet: r.snippet,
          source: r.source,
        })),
        totalResults: results.totalResults,
        query: results.query,
      },
    };
  },
};
