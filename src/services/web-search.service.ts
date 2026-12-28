import axios from 'axios';
import { customLogger } from '../lib/logger';

export interface WebSearchResult {
  title: string;
  url: string;
  snippet: string;
  source: string;
}

export interface WebSearchResponse {
  results: WebSearchResult[];
  totalResults: number;
  query: string;
}

/**
 * Perform a web search using DuckDuckGo's instant answer API
 * This is a free API that doesn't require authentication
 */
export async function webSearch(query: string, options?: {
  maxResults?: number;
  correlationId?: string;
}): Promise<WebSearchResponse> {
  const {
    maxResults = 5,
    correlationId = 'unknown'
  } = options || {};

  const startTime = Date.now();

  try {
    customLogger.info(`Starting web search - correlationId: ${correlationId}, query: ${query.substring(0, 100)}`);

    // Using DuckDuckGo's instant answer API
    const apiUrl = 'https://api.duckduckgo.com/';
    const response = await axios.get(apiUrl, {
      params: {
        q: query,
        format: 'json',
        no_html: 1,
        skip_disambig: 0,
      },
      timeout: 10000, // 10 second timeout
    });

    const data = response.data;
    const results: WebSearchResult[] = [];

    // Extract main topic if available
    if (data.Abstract) {
      results.push({
        title: data.Heading || 'DuckDuckGo Result',
        url: data.AbstractURL || data.AbstractSource || '',
        snippet: data.Abstract,
        source: data.AbstractSource || 'DuckDuckGo',
      });
    }

    // Extract related topics
    if (data.RelatedTopics && Array.isArray(data.RelatedTopics)) {
      for (const topic of data.RelatedTopics) {
        if (topic.FirstURL && topic.Text && results.length < maxResults) {
          results.push({
            title: topic.Text.substring(0, 100),
            url: topic.FirstURL,
            snippet: topic.Text,
            source: 'DuckDuckGo',
          });
        } else if (topic.Topics && Array.isArray(topic.Topics)) {
          for (const subTopic of topic.Topics) {
            if (subTopic.FirstURL && subTopic.Text && results.length < maxResults) {
              results.push({
                title: subTopic.Text.substring(0, 100),
                url: subTopic.FirstURL,
                snippet: subTopic.Text,
                source: 'DuckDuckGo',
              });
            }
          }
        }
      }
    }

    // If no results from DuckDuckGo, try a fallback using a different approach
    if (results.length === 0) {
      customLogger.warn(`No results from DuckDuckGo API - correlationId: ${correlationId}, query: ${query.substring(0, 100)}`);
      
      // Return empty results but don't fail
      return {
        results: [],
        totalResults: 0,
        query,
      };
    }

    const duration = Date.now() - startTime;
    customLogger.info(`Web search completed - correlationId: ${correlationId}, resultsCount: ${results.length}, durationMs: ${duration}`);

    return {
      results: results.slice(0, maxResults),
      totalResults: results.length,
      query,
    };

  } catch (error) {
    const duration = Date.now() - startTime;
    customLogger.error(`Web search failed - correlationId: ${correlationId}, query: ${query.substring(0, 100)}, error: ${error instanceof Error ? error.message : 'Unknown error'}, durationMs: ${duration}`);

    // Return empty results on error to allow the agent to continue
    return {
      results: [],
      totalResults: 0,
      query,
    };
  }
}

/**
 * Alternative web search using a more comprehensive approach
 * This can be extended to use paid APIs like Google Custom Search or Bing
 */
export async function webSearchAdvanced(query: string, options?: {
  maxResults?: number;
  provider?: 'duckduckgo' | 'google' | 'bing';
  correlationId?: string;
}): Promise<WebSearchResponse> {
  const {
    maxResults = 5,
    provider = 'duckduckgo',
    correlationId = 'unknown'
  } = options || {};

  switch (provider) {
    case 'duckduckgo':
    default:
      return webSearch(query, { maxResults, correlationId });
    
    // Future: Add Google Custom Search API support
    // case 'google':
    //   return googleSearch(query, { maxResults, correlationId });
    
    // Future: Add Bing Search API support
    // case 'bing':
    //   return bingSearch(query, { maxResults, correlationId });
  }
}
