import { config } from 'dotenv';
import path from 'path';
import http from 'http';

// Load .env from the support-engine directory
config({ path: path.resolve(__dirname, '..', '.env') });

import { getSupabase } from './supabase.js';
import { startListeners, flushAndDrain } from './listener.js';
import { startResolutionChecker } from './resolution.js';
import { startDailyDigest } from './digest.js';
import { getMetrics, getBudgetStatus } from './rate-limiter.js';
import {
  isLegacyLiveSupportAutomationExplicitlyEnabled,
  isLiveSupportBotExplicitlyEnabled,
  isLegacySupportProcessorExplicitlyEnabled,
  supportAutomationGateReason,
} from './automation-gate.js';

const HEALTH_PORT = parseInt(process.env.HEALTH_PORT || '3847', 10);

async function main(): Promise<void> {
  console.log('========================================');
  console.log('  Support Agent Platform');
  console.log('  Starting up...');
  console.log('========================================');

  const legacyLiveAutomationEnabled = isLegacyLiveSupportAutomationExplicitlyEnabled();
  if (!legacyLiveAutomationEnabled) {
    console.warn(`[startup] Legacy live support automation disabled: ${supportAutomationGateReason()}`);
    console.warn('[startup] Supabase listeners, auto-replies, follow-ups, auto-close, and digest are not running.');
    startHealthServer();
    return;
  }

  // Validate required env vars for live automation
  const required = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'];
  for (const key of required) {
    if (!process.env[key]) {
      console.error(`Missing required environment variable: ${key}`);
      process.exit(1);
    }
  }

  // Optional: warn about missing Telegram config
  if (!process.env.TELEGRAM_BOT_TOKEN || !process.env.TELEGRAM_ADMIN_CHAT_ID) {
    console.warn('[startup] Telegram not configured — escalation notifications will only log to console');
  }

  // Verify Supabase connection
  try {
    const supabase = getSupabase();
    const { error } = await supabase.from('support_conversations').select('id').limit(1);
    if (error) throw error;
    console.log('[startup] Supabase connection verified');
  } catch (err) {
    console.error('[startup] Failed to connect to Supabase:', err);
    process.exit(1);
  }

  // Start health check HTTP server
  startHealthServer();

  // Start all listeners
  startListeners();

  // Start resolution follow-up checker (hourly)
  startResolutionChecker();

  // Start daily Telegram digest
  startDailyDigest();

  console.log('========================================');
  console.log('  Bot is running!');
  console.log('  Listening for support messages...');
  console.log(`  Health check: http://localhost:${HEALTH_PORT}/health`);
  console.log('========================================');
}

/**
 * Health check HTTP server for monitoring.
 * GET /health → 200 with status
 * GET /metrics → 200 with detailed metrics
 */
function startHealthServer(): void {
  const server = http.createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        status: 'ok',
        liveSupportBotEnvEnabled: isLiveSupportBotExplicitlyEnabled(),
        legacySupportProcessorEnvEnabled: isLegacySupportProcessorExplicitlyEnabled(),
        legacyLiveSupportAutomation: isLegacyLiveSupportAutomationExplicitlyEnabled(),
        uptime: process.uptime(),
        budget: getBudgetStatus(),
      }));
    } else if (req.url === '/metrics') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(getMetrics()));
    } else {
      res.writeHead(404);
      res.end('Not Found');
    }
  });

  server.listen(HEALTH_PORT, '127.0.0.1', () => {
    console.log(`[startup] Health check server on port ${HEALTH_PORT}`);
  });

  server.on('error', (err) => {
    console.warn(`[startup] Health server failed to start (port ${HEALTH_PORT}):`, err);
  });
}

// Graceful shutdown — drain message queue before exit
let isShuttingDown = false;
async function gracefulShutdown(signal: string): Promise<void> {
  if (isShuttingDown) return;
  isShuttingDown = true;

  console.log(`\n[shutdown] Received ${signal}, draining queue...`);
  try {
    await flushAndDrain();
    console.log('[shutdown] Queue drained, exiting.');
  } catch (err) {
    console.error('[shutdown] Error during drain:', err);
  }
  process.exit(0);
}

process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));

// CRITICAL: exit on unhandled rejection so PM2 restarts the bot
process.on('unhandledRejection', (reason) => {
  console.error('[fatal] Unhandled promise rejection:', reason);
  process.exit(1);
});

main().catch((err) => {
  console.error('[fatal] Startup failed:', err);
  process.exit(1);
});
