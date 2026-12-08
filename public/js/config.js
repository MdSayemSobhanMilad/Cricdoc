/*
 * config.js — Runtime configuration for the data backend.
 * apiBase: where the server API lives (same origin, served by the Next.js route handler).
 * probeTimeoutMs: how long to wait for /api/health before falling
 * back to local (localStorage) mode.
 * pollMs: server-mode live-update polling interval.
 */
(function (global) {
  'use strict';
  global.APP_CONFIG = { apiBase: '/api', probeTimeoutMs: 1500, pollMs: 5000 };
})(typeof window !== 'undefined' ? window : globalThis);
