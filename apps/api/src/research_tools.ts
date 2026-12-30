/**
 * Veloryn Group — Live Opportunity & Trend Research Tools (Phase B, RM0 Free Tiers)
 * Supports Tavily Search API (SEARCH_API_KEY) and YouTube Data API v3 (YOUTUBE_API_KEY).
 * All external snippets are wrapped as untrusted data via wrapUntrustedExternalInput().
 */

import { wrapUntrustedExternalInput } from './agent_workforce_runtime.js';

export interface ResearchSourceItem {
	provider: 'tavily' | 'youtube';
	title: string;
	url: string;
	snippet: string;
	publishedAt?: string;
}

export interface OpportunityResearchResult {
	liveWebSearchAvailable: boolean;
	youtubeTrendsAvailable: boolean;
	evidenceSummary: string;
	sanitizedContext: string;
	sources: ResearchSourceItem[];
}

export interface SkandoraCandidateDiscovery {
	title: string;
	url: string;
	platform: 'shopee_my' | 'lazada_my';
	snippet: string;
}

export async function searchTavily(
	apiKey: string | undefined,
	query: string,
	options?: {
		maxResults?: number;
		includeDomains?: string[];
		fetchImpl?: typeof fetch;
	}
): Promise<ResearchSourceItem[]> {
	const key = String(apiKey || '').trim();
	if (!key) return [];
	const fetchFn = options?.fetchImpl || fetch;
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 8000);
	try {
		const res = await fetchFn('https://api.tavily.com/search', {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
			},
			body: JSON.stringify({
				api_key: key,
				query,
				search_depth: 'basic',
				max_results: Math.min(8, Math.max(1, options?.maxResults || 5)),
				...(options?.includeDomains && options.includeDomains.length > 0
					? { include_domains: options.includeDomains }
					: {}),
			}),
			signal: controller.signal,
		});
		if (!res.ok) return [];
		const data = (await res.json()) as {
			results?: Array<{ title?: string; url?: string; content?: string; published_date?: string }>;
		};
		return (data.results || [])
			.filter((r) => typeof r.url === 'string' && r.url.startsWith('https://'))
			.map((r) => ({
				provider: 'tavily' as const,
				title: String(r.title || '').slice(0, 160),
				url: String(r.url),
				snippet: String(r.content || '').slice(0, 320),
				publishedAt: r.published_date ? String(r.published_date) : undefined,
			}));
	} catch {
		return [];
	} finally {
		clearTimeout(timer);
	}
}

export async function fetchYouTubeTrends(
	apiKey: string | undefined,
	options?: {
		regionCode?: string;
		maxResults?: number;
		fetchImpl?: typeof fetch;
	}
): Promise<ResearchSourceItem[]> {
	const key = String(apiKey || '').trim();
	if (!key) return [];
	const fetchFn = options?.fetchImpl || fetch;
	const region = options?.regionCode || 'MY';
	const maxResults = Math.min(8, Math.max(1, options?.maxResults || 5));
	const url = `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics&chart=mostPopular&regionCode=${encodeURIComponent(region)}&maxResults=${maxResults}&key=${encodeURIComponent(key)}`;
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 8000);
	try {
		const res = await fetchFn(url, { method: 'GET', signal: controller.signal });
		if (!res.ok) return [];
		const data = (await res.json()) as {
			items?: Array<{
				id?: string;
				snippet?: { title?: string; channelTitle?: string; publishedAt?: string };
				statistics?: { viewCount?: string };
			}>;
		};
		return (data.items || [])
			.filter((item) => Boolean(item.id && item.snippet?.title))
			.map((item) => ({
				provider: 'youtube' as const,
				title: String(item.snippet?.title || '').slice(0, 160),
				url: `https://www.youtube.com/watch?v=${encodeURIComponent(String(item.id))}`,
				snippet: `Channel: ${String(item.snippet?.channelTitle || 'Unknown')} | Views: ${String(item.statistics?.viewCount || '0')}`,
				publishedAt: item.snippet?.publishedAt,
			}));
	} catch {
		return [];
	} finally {
		clearTimeout(timer);
	}
}

export async function discoverMayurixOpportunities(opts: {
	searchApiKey?: string;
	youtubeApiKey?: string;
	fetchImpl?: typeof fetch;
}): Promise<OpportunityResearchResult> {
	const [webResults, ytResults] = await Promise.all([
		searchTavily(opts.searchApiKey, 'viral short sci-fi mystery fantasy storytelling themes vertical video trends', {
			maxResults: 4,
			fetchImpl: opts.fetchImpl,
		}),
		fetchYouTubeTrends(opts.youtubeApiKey, {
			regionCode: 'MY',
			maxResults: 4,
			fetchImpl: opts.fetchImpl,
		}),
	]);
	const sources = [...webResults, ...ytResults];
	const liveWebSearchAvailable = Boolean(opts.searchApiKey?.trim()) && webResults.length > 0;
	const youtubeTrendsAvailable = Boolean(opts.youtubeApiKey?.trim()) && ytResults.length > 0;
	if (sources.length === 0) {
		return {
			liveWebSearchAvailable: Boolean(opts.searchApiKey?.trim()),
			youtubeTrendsAvailable: Boolean(opts.youtubeApiKey?.trim()),
			evidenceSummary: 'No external search results returned; using internal creative & performance context.',
			sanitizedContext: '',
			sources: [],
		};
	}
	const rawSummary = sources
		.map((s, idx) => `${idx + 1}. [${s.provider.toUpperCase()}] ${s.title} (${s.url}) — ${s.snippet}`)
		.join('\n');
	const wrapped = wrapUntrustedExternalInput(rawSummary);
	return {
		liveWebSearchAvailable,
		youtubeTrendsAvailable,
		evidenceSummary: `Grounded in ${webResults.length} Tavily web signal(s) and ${ytResults.length} YouTube MY trend(s).`,
		sanitizedContext: wrapped.sanitizedText,
		sources,
	};
}

export async function discoverSkandoraProductCandidates(opts: {
	searchApiKey?: string;
	query?: string;
	fetchImpl?: typeof fetch;
}): Promise<SkandoraCandidateDiscovery[]> {
	const results = await searchTavily(
		opts.searchApiKey,
		opts.query || 'site:shopee.com.my OR site:lazada.com.my/products wireless charger desk organizer',
		{
			maxResults: 8,
			includeDomains: ['shopee.com.my', 'lazada.com.my'],
			fetchImpl: opts.fetchImpl,
		}
	);
	const out: SkandoraCandidateDiscovery[] = [];
	for (const r of results) {
		try {
			const parsed = new URL(r.url);
			const host = parsed.hostname.toLowerCase();
			if (parsed.protocol !== 'https:') continue;
			const isProductPage =
				(host.endsWith('shopee.com.my') && /-i\.\d+\.\d+/i.test(parsed.pathname)) ||
				(host.endsWith('lazada.com.my') && parsed.pathname.toLowerCase().includes('/products/'));
			if (!isProductPage) continue;
			if (host.endsWith('shopee.com.my')) {
				out.push({ title: r.title, url: r.url, platform: 'shopee_my', snippet: r.snippet });
			} else if (host.endsWith('lazada.com.my')) {
				out.push({ title: r.title, url: r.url, platform: 'lazada_my', snippet: r.snippet });
			}
		} catch {
			// Skip malformed URLs
		}
	}
	return out;
}
