import { getSupabase } from './supabase.js';
import { processMessage, processNewFeedback } from './processor.js';
import { structuredLog } from './rate-limiter.js';
import { sendTelegramMessage } from './telegram.js';
import type { SupportMessage } from './types.js';

// TTL-based dedup: track message ID -> timestamp, auto-expire after 24 hours
const processedIds = new Map<string, number>();
const DEDUP_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

// Message batching: debounce per conversation (5s window)
// When multiple messages arrive for the same conversation quickly,
// only process the latest one (which will include all messages in context)
const BATCH_DELAY_MS = 5_000;
const pendingBatches = new Map<string, { timer: ReturnType<typeof setTimeout>; message: SupportMessage }>();

// Simple sequential queue to avoid race conditions on the same conversation
const messageQueue: SupportMessage[] = [];
let isProcessing = false;

/**
 * Start all listeners: Realtime subscriptions + polling backup.
 */
export function startListeners(): void {
  startMessageSubscription();
  startFeedbackSubscription();
  startPollingBackup();
  startRealtimeHealthCheck();
  processOfflineQueue();

  // Clean stale dedup entries every 30 minutes
  setInterval(cleanDedupMap, 30 * 60_000);

  console.log('[listener] All listeners started');
}

// --- Realtime connection health tracking ---

let lastRealtimeStatus: string = 'unknown';
let realtimeDisconnectedAt: number | null = null;
const REALTIME_ALERT_THRESHOLD_MS = 5 * 60_000; // Alert after 5 min disconnected
let realtimeAlertSent = false;

function trackRealtimeHealth(status: string): void {
  lastRealtimeStatus = status;

  if (status === 'SUBSCRIBED') {
    if (realtimeDisconnectedAt) {
      const downtime = Date.now() - realtimeDisconnectedAt;
      structuredLog('info', 'realtime_reconnected', { downtimeMs: downtime });
    }
    realtimeDisconnectedAt = null;
    realtimeAlertSent = false;
  } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
    if (!realtimeDisconnectedAt) {
      realtimeDisconnectedAt = Date.now();
    }
    structuredLog('warn', 'realtime_unhealthy', { status });
  }
}

function startRealtimeHealthCheck(): void {
  setInterval(async () => {
    if (!realtimeDisconnectedAt || realtimeAlertSent) return;

    const disconnectedFor = Date.now() - realtimeDisconnectedAt;
    if (disconnectedFor > REALTIME_ALERT_THRESHOLD_MS) {
      realtimeAlertSent = true;
      structuredLog('error', 'realtime_prolonged_disconnect', { disconnectedMs: disconnectedFor });

      await sendTelegramMessage(
        `WARNING: Support agent Realtime disconnected for ${Math.floor(disconnectedFor / 60_000)} minutes.\n` +
        `Polling backup is active but may miss messages.\n` +
        `Last status: ${lastRealtimeStatus}`
      );
    }
  }, 60_000); // Check every minute
}

// --- Realtime: New support messages ---

function startMessageSubscription(): void {
  const supabase = getSupabase();

  const channel = supabase
    .channel('support-engine-messages')
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'support_messages',
      },
      (payload) => {
        const message = payload.new as SupportMessage;

        // Only process user messages (ignore bot/admin messages)
        if (message.sender_type !== 'user') return;

        enqueueMessage(message);
      }
    )
    .subscribe((status) => {
      console.log(`[listener] Message subscription status: ${status}`);
      trackRealtimeHealth(status);
    });

  // Log connection issues
  channel.on('system', {}, (payload: any) => {
    if (payload?.status === 'error') {
      console.error('[listener] Realtime system error:', payload);
      trackRealtimeHealth('CHANNEL_ERROR');
    }
  });
}

// --- Realtime: New feedback submissions ---

function startFeedbackSubscription(): void {
  const supabase = getSupabase();

  supabase
    .channel('support-engine-feedback')
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'user_feedback',
      },
      (payload) => {
        const feedback = payload.new as any;
        structuredLog('info', 'new_feedback', { title: feedback.title, type: feedback.type });

        // Auto-create conversation for new feedback
        processNewFeedback(feedback.id).catch((err) => {
          console.error('[listener] Error processing new feedback:', err);
        });
      }
    )
    .subscribe((status) => {
      console.log(`[listener] Feedback subscription status: ${status}`);
    });
}

// --- Polling backup: catch messages missed during Realtime reconnection ---

function startPollingBackup(): void {
  const POLL_INTERVAL_MS = 60_000; // 60 seconds

  setInterval(async () => {
    try {
      await pollForMissedMessages();
    } catch (err) {
      console.error('[listener] Polling error:', err);
    }
  }, POLL_INTERVAL_MS);

  console.log('[listener] Polling backup started (every 60s)');
}

async function pollForMissedMessages(): Promise<void> {
  const supabase = getSupabase();

  // Only look at conversations updated in the last 5 minutes (not ALL waiting_admin)
  const fiveMinAgo = new Date(Date.now() - 5 * 60_000).toISOString();

  const { data: conversations, error } = await supabase
    .from('support_conversations')
    .select('id')
    .eq('status', 'waiting_admin')
    .eq('chat_enabled', true)
    .gte('updated_at', fiveMinAgo);

  if (error || !conversations) return;

  for (const conv of conversations) {
    // Get the latest message in this conversation
    const { data: messages, error: msgError } = await supabase
      .from('support_messages')
      .select('*')
      .eq('conversation_id', conv.id)
      .order('created_at', { ascending: false })
      .limit(1);

    if (msgError || !messages || messages.length === 0) continue;

    const lastMsg = messages[0] as SupportMessage;

    // If the last message is from a user and we haven't processed it, queue it
    if (lastMsg.sender_type === 'user' && !processedIds.has(lastMsg.id)) {
      structuredLog('info', 'polling_found', { messageId: lastMsg.id });
      enqueueMessage(lastMsg);
    }
  }
}

// --- Offline queue: process messages that arrived while bot was down ---

async function processOfflineQueue(): Promise<void> {
  console.log('[listener] Checking for offline messages...');

  const supabase = getSupabase();

  // Find all conversations in waiting_admin status
  const { data: conversations, error } = await supabase
    .from('support_conversations')
    .select('id')
    .eq('status', 'waiting_admin')
    .eq('chat_enabled', true);

  if (error || !conversations) {
    console.log('[listener] No offline messages found');
    return;
  }

  let count = 0;
  for (const conv of conversations) {
    const { data: messages, error: msgError } = await supabase
      .from('support_messages')
      .select('*')
      .eq('conversation_id', conv.id)
      .order('created_at', { ascending: false })
      .limit(1);

    if (msgError || !messages || messages.length === 0) continue;

    const lastMsg = messages[0] as SupportMessage;
    if (lastMsg.sender_type === 'user') {
      enqueueMessage(lastMsg);
      count++;
    }
  }

  // Also check for new feedback without conversations
  const { data: feedbacks, error: fbError } = await supabase
    .from('user_feedback')
    .select('id')
    .eq('has_conversation', false);

  if (!fbError && feedbacks) {
    for (const fb of feedbacks) {
      processNewFeedback(fb.id).catch((err) => {
        console.error('[listener] Error processing offline feedback:', err);
      });
      count++;
    }
  }

  if (count > 0) {
    console.log(`[listener] Queued ${count} offline messages for processing`);
  } else {
    console.log('[listener] No offline messages to process');
  }
}

// --- Message batching + queue (sequential processing) ---

function enqueueMessage(message: SupportMessage): void {
  if (processedIds.has(message.id)) return;
  processedIds.set(message.id, Date.now());

  const convId = message.conversation_id;
  const existing = pendingBatches.get(convId);

  if (existing) {
    // Another message for the same conversation — reset the timer, keep latest message
    clearTimeout(existing.timer);
    structuredLog('info', 'message_batched', { conversationId: convId, messageId: message.id });
  }

  const timer = setTimeout(() => {
    const batch = pendingBatches.get(convId);
    if (batch) {
      pendingBatches.delete(convId);
      messageQueue.push(batch.message);
      drainQueue();
    }
  }, BATCH_DELAY_MS);

  pendingBatches.set(convId, { timer, message });
}

async function drainQueue(): Promise<void> {
  if (isProcessing) return;
  isProcessing = true;

  while (messageQueue.length > 0) {
    const message = messageQueue.shift()!;
    try {
      await processMessage(message);
    } catch (err) {
      console.error(`[listener] Error processing message ${message.id}:`, err);
      structuredLog('error', 'queue_error', {
        messageId: message.id,
        error: String(err),
      });
    }
  }

  isProcessing = false;
}

/**
 * Flush pending batches and drain the message queue.
 * Called during graceful shutdown to avoid losing messages.
 */
export async function flushAndDrain(): Promise<void> {
  // Flush all pending batches immediately (don't wait for timers)
  for (const [convId, batch] of pendingBatches) {
    clearTimeout(batch.timer);
    pendingBatches.delete(convId);
    messageQueue.push(batch.message);
  }

  // Wait for current processing to finish, then drain remaining
  const maxWaitMs = 30_000;
  const start = Date.now();
  while (isProcessing && Date.now() - start < maxWaitMs) {
    await new Promise((r) => setTimeout(r, 500));
  }

  // Process remaining queue items
  while (messageQueue.length > 0) {
    const message = messageQueue.shift()!;
    try {
      await processMessage(message);
    } catch (err) {
      console.error(`[listener] Shutdown drain error for ${message.id}:`, err);
    }
  }
}

/**
 * Clean stale entries from the dedup map to prevent memory leaks.
 */
function cleanDedupMap(): void {
  const now = Date.now();
  let cleaned = 0;
  for (const [id, timestamp] of processedIds) {
    if (now - timestamp > DEDUP_TTL_MS) {
      processedIds.delete(id);
      cleaned++;
    }
  }
  if (cleaned > 0) {
    structuredLog('info', 'dedup_cleanup', { cleaned, remaining: processedIds.size });
  }
}
