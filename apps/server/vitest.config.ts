import { defineConfig } from 'vitest/config';

// Database tests create a fresh database and run every migration in their setup. On the GitLab
// runner, which runs the server, phone and web tests at once, that can take well over Vitest's 10 s
// default, so setup gets a minute and each test half a minute.
export default defineConfig({
  test: {
    hookTimeout: 60_000,
    testTimeout: 30_000,
  },
});
