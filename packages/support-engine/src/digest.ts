import { getSupabase } from './supabase.js';
import { getMetrics, getBudgetStatus, structuredLog } from './rate-limiter.js';
import { sendTelegramMessage } from './telegram.js';

const DIGEST_HOUR = 21; // 9 PM local time

/**
 * Start the daily digest scheduler.
 * Sends a summary to Telegram once per day at DIGEST_HOUR.
 */
export function startDailyDigest(): void {
  // Check every 30 minutes if it's time to send the digest
  setInterval(() => {
    const now = new Date();
    if (now.getHours() === DIGEST_HOUR && now.getMinutes() < 30) {
      sendDailyDigest().catch((err) => {
        console.error('[digest] Failed to send daily digest:', err);
      });
    }
  }, 30 * 60_000);

  console.log(`[digest] Daily digest scheduled for ${DIGEST_HOUR}:00`);
}

// Prevent duplicate sends on the same day
let lastDigestDate = '';

async function sendDailyDigest(): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);
  if (lastDigestDate === today) return;
  lastDigestDate = today;

  const supabase = getSupabase();
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  // Fetch today's stats from Supabase
  const [convResult, msgResult, escalatedResult, closedResult] = await Promise.all([
    supabase
      .from('support_conversations')
      .select('id', { count: 'exact', head: true })
      .gte('created_at', yesterday),
    supabase
      .from('support_messages')
      .select('id', { count: 'exact', head: true })
      .eq('sender_type', 'admin')
      .gte('created_at', yesterday),
    supabase
      .from('support_conversations')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'waiting_admin'),
    supabase
      .from('support_conversations')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'closed')
      .gte('updated_at', yesterday),
  ]);

  const newConversations = convResult.count ?? 0;
  const botReplies = msgResult.count ?? 0;
  const pendingEscalations = escalatedResult.count ?? 0;
  const closedToday = closedResult.count ?? 0;

  const metrics = getMetrics();
  const budget = getBudgetStatus();

  const message = [
    `DAILY SUPPORT DIGEST (${today})`,
    ``,
    `New conversations: ${newConversations}`,
    `Bot replies sent: ${botReplies}`,
    `Closed today: ${closedToday}`,
    `Pending escalations: ${pendingEscalations}`,
    ``,
    `Claude calls: ${metrics.claudeCalls} / ${budget.limit}`,
    `Claude errors: ${metrics.claudeErrors}`,
    `Rate limited: ${metrics.messagesRateLimited}`,
    `Escalations: ${metrics.escalations}`,
    `Uptime: ${Math.floor(metrics.uptimeSeconds / 3600)}h ${Math.floor((metrics.uptimeSeconds % 3600) / 60)}m`,
    pendingEscalations > 0 ? `\nATTENTION: ${pendingEscalations} conversation(s) need human review!` : '',
  ].filter(Boolean).join('\n');

  const sent = await sendTelegramMessage(message);
  if (sent) {
    structuredLog('info', 'digest_sent', { newConversations, botReplies, pendingEscalations });
  } else {
    structuredLog('warn', 'digest_skip', { reason: 'Telegram not configured or send failed' });
  }
}
