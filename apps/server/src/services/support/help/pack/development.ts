// Help center pack: Development. See ./types for how to edit.
import type { HelpPackArticle } from "./types";

export const developmentArticles: HelpPackArticle[] = [
	{
		category: "development",
		content: `Yes. The website, the mobile app and Titan's other tools all use the same REST API under \`/api\`, and many read routes work without signing in. The full reference is at [titan.tf/docs/api](https://titan.tf/docs/api).

## Where to start

- **Reference:** one page per route in the [API docs](https://titan.tf/docs/api), with parameters, responses and example requests.
- **OpenAPI description:** [/api/openapi.json](/api/openapi.json) (OpenAPI 3.1). It lists every route and shows which ones need sign-in.

## Public routes you can try

| Route | Returns |
| --- | --- |
| [/api/market/listings](/api/market/listings) | Market listings |
| [/api/commerce/shop/items](/api/commerce/shop/items) | Shop items |
| [/api/forum/categories](/api/forum/categories) | Forum categories |
| [/api/stats/leaderboards/overall](/api/stats/leaderboards/overall) | The overall leaderboard |
| [/api/social/rss/patches](/api/social/rss/patches) | Patch notes as an RSS feed |

Routes for your own account need you to be signed in with Steam on the website. Changes made with your session are only accepted from Titan's own apps.

## Rules to follow

| Topic | Rule |
| --- | --- |
| Errors | JSON shaped \`{ "error": { "code", "message" } }\`. Check \`code\`, not the message text. |
| Paging | The largest \`limit\` is 100. |
| Rate limits | Over the limit you get \`429 RATE_LIMITED\` with a \`Retry-After\` header. Wait that long before trying again. |
| Changes | The API is not versioned by URL. Ignore fields you do not know, and watch for routes marked \`deprecated\`. |

## Building something?

Be gentle with the API: cache what you can and respect rate limits. If you find a bug in a route, send a [bug report](/support/report?type=bug).
`,
		featured: false,
		legacy: false,
		number: 217,
		revised: "2026-12-09T14:37:00.000Z",
		slug: "development-public-api",
		title: "Does Titan have a public API?",
	},
];
