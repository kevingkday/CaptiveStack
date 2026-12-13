import type { D1Database, R2Bucket } from '@cloudflare/workers-types';
import type { User, Session } from '$lib/server/db/schema';

declare global {
	namespace App {
		interface Platform {
			env: {
				DB: D1Database;
				DOCUMENTS_BUCKET?: R2Bucket;
				ENVIRONMENT?: string;
				DEMO_MODE?: string;
				R2_ACCESS_KEY_ID?: string;
				R2_SECRET_ACCESS_KEY?: string;
				R2_ENDPOINT?: string;
				AZURE_STORAGE_CONNECTION_STRING?: string;
				SESSION_SECRET?: string;
				GOOGLE_CLIENT_ID?: string;
				GOOGLE_CLIENT_SECRET?: string;
				ADMIN_EMAILS?: string;
				OPENAI_API_KEY?: string;
				GEMINI_API_KEY?: string;
				ANTHROPIC_API_KEY?: string;
				OLLAMA_BASE_URL?: string;
				DOC_PARSER_URL?: string;
				DOC_PARSER_TOKEN?: string;
				NOTIFICATION_WEBHOOK_URL?: string;
			};
			ctx: ExecutionContext;
			caches: CacheStorage;
			cf?: IncomingRequestCfProperties;
		}

		interface Locals {
			user?: User | null;
			session?: Session | null;
		}

		// interface Error {}
		// interface PageData {}
		// interface PageState {}
	}
}

export {};
