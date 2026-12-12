import { defineConfig, devices } from '@playwright/test'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const port = Number(process.env.E2E_PORT || 4199)

// Offline browser test for the site-visit flow. The browser gets a fake microphone,
// and every OpenAI call is stubbed inside the test, so no API key or network is needed.
export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.spec.mjs',
  timeout: 30_000,
  expect: { timeout: 5_000 },
  fullyParallel: false,
  workers: 1,
  // One spatial test depends on timing and fails now and then on a slow machine. On CI it gets two more tries.
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: {
    baseURL: 'http://127.0.0.1:' + port,
    trace: 'off',
    permissions: ['microphone'],
    launchOptions: {
      args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
    },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'node server.mjs',
    url: 'http://127.0.0.1:' + port + '/api/bootstrap',
    reuseExistingServer: false,
    timeout: 30_000,
    // Blank keys so a developer's private .env can never reach a paid API or Langfuse from this test.
    env: {
      PORT: String(port), BIND_HOST: '127.0.0.1',
      OPENAI_API_KEY: '', REONIC_REALTIME_API_KEY: '', REONIC_VISION_API_KEY: '', REONIC_WHISPER_PYTHON: '',
      LANGFUSE_PUBLIC_KEY: '', LANGFUSE_SECRET_KEY: '',
      NODE_ENV: 'test', SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '', SUPABASE_SECRET_KEY: '',
      SURVEY_DATA_DIR: join(tmpdir(), 'reonic-atlas-e2e'),
    },
  },
})
