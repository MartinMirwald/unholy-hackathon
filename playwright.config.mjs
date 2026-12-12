import { defineConfig, devices } from '@playwright/test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const port = Number(process.env.E2E_PORT || 4199)
const surveyDataDir = mkdtempSync(join(tmpdir(), 'reonic-atlas-e2e-'))
process.once('exit', () => rmSync(surveyDataDir, { recursive: true, force: true }))

// The fake camera shows a still, upright test card instead of Chromium's spinning pattern. A spinning
// edge reads as a tilted photo in the offline measures (photo-review.mjs imageMeasures), so the camera
// tests passed or failed with the shutter's timing. Grey panels with a dark frame: bright, detailed, level.
const fakeVideo = join(surveyDataDir, 'camera.y4m')
{
  const width = 640, height = 480
  const luma = Buffer.alloc(width * height, 170)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const frame = x % 160 < 12 || y % 120 < 12
    const panel = (Math.floor(x / 160) + Math.floor(y / 120)) % 2
    luma[y * width + x] = frame ? 40 : panel ? 215 : 150
  }
  const chroma = Buffer.alloc(width * height / 2, 128)
  const header = Buffer.from(`YUV4MPEG2 W${width} H${height} F30:1 Ip A1:1 C420jpeg\n`)
  writeFileSync(fakeVideo, Buffer.concat([header, Buffer.from('FRAME\n'), luma, chroma]))
}

// Browser tests use a local server, a fake microphone and stubbed OpenAI calls.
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
    // The launch animation (home.mjs showLaunch) is off in tests: every page opens straight on its content.
    storageState: { cookies: [], origins: [{ origin: 'http://127.0.0.1:' + port, localStorage: [{ name: 'reonic-launch', value: 'off' }] }] },
    trace: 'off',
    permissions: ['microphone'],
    launchOptions: {
      args: ['--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=' + fakeVideo, '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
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
      SURVEY_DATA_DIR: surveyDataDir,
    },
  },
})
