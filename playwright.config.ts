import { defineConfig, devices } from '@playwright/test';

// End-to-end tests drive the real app in a phone-sized Chromium. Each run
// starts a dev server on its own fresh database (e2e/reset-db.sh), signs in
// once with the dev-only sign-in, and runs the specs one at a time, because
// they share that database.
// Each app has its own port: sessions run several at once.
// E2E_PORT: another port, when a parallel checkout already has 5188.
const PORT = Number(process.env.E2E_PORT || 5188);

export default defineConfig({
	testDir: 'e2e',
	fullyParallel: false,
	workers: 1,
	forbidOnly: !!process.env.CI,
	reporter: [['list']],
	use: {
		baseURL: `http://localhost:${PORT}`,
		...devices['Pixel 7'],
		trace: 'retain-on-failure'
	},
	projects: [
		{ name: 'setup', testMatch: /auth\.setup\.ts/ },
		{
			name: 'app',
			dependencies: ['setup'],
			use: { storageState: 'e2e/.auth/user.json' }
		}
	],
	webServer: {
		command: `./e2e/reset-db.sh && FAKE_YOUTUBE=1 E2E_DB=.wrangler/e2e/v3 npx vite dev --port ${PORT} --strictPort`,
		url: `http://localhost:${PORT}/login`,
		reuseExistingServer: !!process.env.E2E_REUSE,
		timeout: 120_000
	}
});
