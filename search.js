import { MODEL_TIMEOUT_MS } from './config.js';
import { UpstreamError } from './model.js';

const TAVILY_URL = 'https://api.tavily.com/search';
const MAX_RESULTS = 5;

/** Searches the live web with Tavily. Returns { answer, results: [{ title, url, content }] }; answer is Tavily's own summary of the results. */
export async function searchWeb(query, fetchImpl = fetch, env = process.env) {
  if (!env.TAVILY_API_KEY) throw new UpstreamError('Live search is not set up on this server.');
  const res = await fetchImpl(TAVILY_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${env.TAVILY_API_KEY}` },
    body: JSON.stringify({ query, search_depth: 'basic', include_answer: true, max_results: MAX_RESULTS }),
    signal: AbortSignal.timeout(MODEL_TIMEOUT_MS),
  });
  if (!res.ok) {
    console.error(`search ${res.status}: ${(await res.text()).slice(0, 200)}`);
    throw new UpstreamError('The web search is busy right now. Try again in a minute.');
  }
  const body = await res.json();
  return { answer: typeof body.answer === 'string' ? body.answer : '', results: Array.isArray(body.results) ? body.results : [] };
}
