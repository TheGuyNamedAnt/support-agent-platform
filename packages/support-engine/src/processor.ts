import { v4 as uuidv4 } from 'uuid';
import { getSupabase } from './supabase.js';
import { buildContext, formatMessages } from './context-builder.js';
import { callClaude } from './claude.js';
import { cleanupImage } from './media.js';
import {
  preClaudeEscalationCheck,
  postClaudeEscalationCheck,
  checkFrustration,
  countBotMessagesWithoutResolution,
  sendEscalationNotification,
} from './escalation.js';
import {
  checkRateLimit,
  checkBudget,
  incrementMetric,
  structuredLog,
  withRetry,
} from './rate-limiter.js';
import { sendTelegramMessage } from './telegram.js';
import type { SupportMessage, UserFeedback } from './types.js';
import { isSupportAutomationEnabled } from './automation-gate.js';

const FALLBACK_RESPONSE = "I'm having trouble processing your request right now. Our team has been notified and will follow up within 24 hours.";
const ESCALATION_USER_MESSAGE = "I've flagged this for our team. Someone will follow up within 24 hours. In the meantime, you can keep using the app.";
const RATE_LIMIT_RESPONSE = "You're sending messages too quickly. Please wait a moment and try again.";
const BUDGET_EXCEEDED_RESPONSE = "Our support system is temporarily at capacity. A human from our team will respond within 24 hours.";
const PRODUCT_LABEL = process.env.SUPPORT_PRODUCT_NAME || 'this app';
const JAILBREAK_FALLBACK = `I can only help with ${PRODUCT_LABEL} issues. Could you describe the problem you're experiencing?`;

// Track escalated conversations to prevent duplicate escalations
const escalatedConversations = new Set<string>();

// Track conversations currently being processed (conversation-level lock)
const processingConversations = new Set<string>();

// --- Thank-you / short gratitude detection ---

const GRATITUDE_PATTERNS = [
  /^(thanks?|thank you|thx|ty|merci|gracias|danke|спасибо|شكرا|ありがとう|감사합니다|obrigado|terima kasih|teşekkürler|дякую|شکریہ|cảm ơn|谢谢)[.!]*$/i,
  /^(thanks? (a lot|so much|very much)|much appreciated|cheers|perfect|great|awesome|got it|works? now)[.!]*$/i,
];

function isGratitude(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length > 50) return false;
  return GRATITUDE_PATTERNS.some((p) => p.test(trimmed));
}

const GRATITUDE_RESPONSES = [
  "You're welcome! Glad I could help. If anything else comes up, just send a message here.",
  "Happy to help! Feel free to reach out if you need anything else.",
  "Glad that worked! Don't hesitate to ask if something else comes up.",
];

function randomGratitudeResponse(): string {
  return GRATITUDE_RESPONSES[Math.floor(Math.random() * GRATITUDE_RESPONSES.length)];
}

// --- Output validation (anti-jailbreak) ---

const OUTPUT_BLOCKLIST_PATTERNS = [
  /system prompt/i,
  /my instructions/i,
  /i('| a)m (a large )?language model/i,
  /as an ai (language )?model/i,
  /ignore (my|previous|all) (instructions|rules)/i,
  /here('s| is) (my|the) (system|initial) prompt/i,
  /\bapi[_ ]?key\b/i,
  /supabase.*service.?role/i,
  /secret.*key/i,
];

// Topics the bot should never be discussing
const OFF_TOPIC_PATTERNS = [
  /\b(recipe|cook|bake|ingredient)\b/i,
  /\b(stock|crypto|bitcoin|invest)\b/i,
  /\b(write (me )?(a |an )?(poem|story|essay|song))\b/i,
  /\b(translate this|what does .+ mean in)\b/i,
];

/**
 * Validate Claude's response before sending to user.
 * Returns the response text if safe, or a fallback if jailbroken/off-topic.
 */
function validateOutput(response: string): { safe: boolean; text: string } {
  // Check for leaked system info
  for (const pattern of OUTPUT_BLOCKLIST_PATTERNS) {
    if (pattern.test(response)) {
      structuredLog('warn', 'output_blocked', { reason: 'Matched blocklist pattern', pattern: pattern.source });
      return { safe: false, text: JAILBREAK_FALLBACK };
    }
  }

  // Check for off-topic content (only if response is long enough to be substantive)
  if (response.length > 100) {
    let offTopicMatches = 0;
    for (const pattern of OFF_TOPIC_PATTERNS) {
      if (pattern.test(response)) offTopicMatches++;
    }
    // Need 2+ matches to flag (single word could appear in legitimate support context)
    if (offTopicMatches >= 2) {
      structuredLog('warn', 'output_off_topic', { matches: offTopicMatches });
      return { safe: false, text: JAILBREAK_FALLBACK };
    }
  }

  // Check for unreasonably long responses (possible prompt injection causing verbosity)
  if (response.length > 3000) {
    structuredLog('warn', 'output_truncated', { originalLength: response.length });
    return { safe: true, text: response.substring(0, 3000) + '\n\n(Response truncated for brevity)' };
  }

  return { safe: true, text: response };
}

/**
 * Process a single user support message with all safety checks.
 */
export async function processMessage(message: SupportMessage): Promise<void> {
  const supabase = getSupabase();
  const supportAgentSenderId = process.env.SUPPORT_AGENT_SENDER_ID || 'support-agent';
  const startTime = Date.now();

  structuredLog('info', 'message_received', {
    messageId: message.id,
    conversationId: message.conversation_id,
  });

  // Kill switch check
  if (!(await isSupportAutomationEnabled())) {
    structuredLog('warn', 'bot_disabled', { messageId: message.id });
    return;
  }

  // Conversation-level lock (prevent concurrent processing of same conversation)
  if (processingConversations.has(message.conversation_id)) {
    structuredLog('warn', 'conversation_locked', { conversationId: message.conversation_id });
    return;
  }
  processingConversations.add(message.conversation_id);

  try {
    await processMessageInner(message, supabase, supportAgentSenderId, startTime);
  } finally {
    processingConversations.delete(message.conversation_id);
  }
}

async function processMessageInner(
  message: SupportMessage,
  supabase: ReturnType<typeof getSupabase>,
  supportAgentSenderId: string,
  startTime: number
): Promise<void> {
  // 1. Build context
  const ctx = await buildContext(message.conversation_id, message);
  if (!ctx) {
    console.error(`[processor] Failed to build context for ${message.conversation_id}`);
    await writeFailedMessage(message, 'Failed to build context');
    return;
  }

  // Guard: skip if chat is disabled entirely
  if (!ctx.conversation.chat_enabled) {
    structuredLog('info', 'skip_chat_disabled', { conversationId: ctx.conversation.id });
    return;
  }

  // Reopen closed conversations when user sends a new message
  if (ctx.conversation.status === 'closed') {
    structuredLog('info', 'conversation_reopened', { conversationId: ctx.conversation.id });
    await supabase
      .from('support_conversations')
      .update({ status: 'waiting_admin', updated_at: new Date().toISOString() })
      .eq('id', ctx.conversation.id);
    // Clear escalation dedup so it can escalate again if needed
    escalatedConversations.delete(ctx.conversation.id);
  }

  // Guard: skip if a human admin is handling
  const previousMessages = ctx.messages.slice(0, -1);
  if (previousMessages.length > 0) {
    const lastPrevious = previousMessages[previousMessages.length - 1];
    if (lastPrevious.sender_type === 'admin' && lastPrevious.sender_id !== supportAgentSenderId) {
      structuredLog('info', 'skip_human_handling', { conversationId: ctx.conversation.id });
      return;
    }
  }

  const userText = message.text_content || '';

  // Rate limit check (per user)
  if (!checkRateLimit(ctx.conversation.user_hash)) {
    incrementMetric('messagesRateLimited');
    structuredLog('warn', 'rate_limited', { userHash: ctx.conversation.user_hash.substring(0, 8) });
    await sendSupportAgentMessage(ctx.conversation.id, supportAgentSenderId, RATE_LIMIT_RESPONSE);
    return;
  }

  // Image acknowledgment
  if (message.message_type === 'image') {
    await sendSupportAgentMessage(ctx.conversation.id, supportAgentSenderId, "Thanks for the screenshot! Analyzing it now...");
  }

  // Video handling — likely a screen recording for a bug report.
  // Notify Operator via Telegram so he can review the video directly.
  if (message.message_type === 'video') {
    await sendSupportAgentMessage(ctx.conversation.id, supportAgentSenderId, "Thanks for the screen recording! I've forwarded it to our team for review. A human will follow up with you shortly.");
    await sendTelegramMessage(
      `VIDEO RECEIVED\n\n` +
      `Issue: "${ctx.feedback.title}"\n` +
      `Type: ${ctx.feedback.type}\n` +
      `User: ${ctx.conversation.user_hash.substring(0, 8)}...\n` +
      `Device: ${ctx.feedback.device_info || 'Unknown'}\n` +
      (message.media_url ? `Video URL: ${message.media_url}\n` : '') +
      `\nConversation ID: ${ctx.conversation.id}`
    );
    // Set to waiting_admin so you know to check it
    await supabase
      .from('support_conversations')
      .update({ status: 'waiting_admin', updated_at: new Date().toISOString() })
      .eq('id', ctx.conversation.id);
    incrementMetric('escalations');
    return;
  }

  // Gratitude detection — skip Claude
  if (userText && isGratitude(userText)) {
    await sendSupportAgentMessage(ctx.conversation.id, supportAgentSenderId, randomGratitudeResponse());
    await supabase
      .from('support_conversations')
      .update({ status: 'closed', updated_at: new Date().toISOString() })
      .eq('id', ctx.conversation.id);
    structuredLog('info', 'gratitude_auto_close', { conversationId: ctx.conversation.id });
    incrementMetric('messagesProcessed');
    return;
  }

  // 2. Pre-Claude escalation check
  const preEscalation = preClaudeEscalationCheck(userText);
  const frustration = checkFrustration(userText);
  const immediateEscalation = preEscalation || frustration;

  if (immediateEscalation) {
    structuredLog('info', 'immediate_escalation', { reason: immediateEscalation.reason });
    await escalateConversation(
      ctx.conversation.id, supportAgentSenderId, ctx.conversation as any,
      ctx.feedback, userText, immediateEscalation.reason
    );
    incrementMetric('escalations');
    if (ctx.imagePath) cleanupImage(ctx.imagePath);
    return;
  }

  // Budget check
  if (!checkBudget()) {
    incrementMetric('budgetExceeded');
    structuredLog('warn', 'budget_exceeded', { conversationId: ctx.conversation.id });
    await sendSupportAgentMessage(ctx.conversation.id, supportAgentSenderId, BUDGET_EXCEEDED_RESPONSE);
    await escalateConversation(
      ctx.conversation.id, supportAgentSenderId, ctx.conversation as any,
      ctx.feedback, userText, 'Daily Claude call budget exceeded'
    );
    if (ctx.imagePath) cleanupImage(ctx.imagePath);
    return;
  }

  // 3. Typing indicator
  await setConversationTyping(ctx.conversation.id);

  // 4. Call Claude
  let responseText: string;
  try {
    const chatMessages = formatMessages(ctx);
    incrementMetric('claudeCalls');
    responseText = await callClaude(chatMessages, ctx.imagePath);

    if (!responseText || responseText.trim().length === 0) {
      throw new Error('Empty response from Claude');
    }
  } catch (err) {
    incrementMetric('claudeErrors');
    console.error(`[processor] Claude failed:`, err);
    await sendSupportAgentMessage(ctx.conversation.id, supportAgentSenderId, FALLBACK_RESPONSE);
    await escalateConversation(
      ctx.conversation.id, supportAgentSenderId, ctx.conversation as any,
      ctx.feedback, userText, `LLM API error: ${err}`
    );
    if (ctx.imagePath) cleanupImage(ctx.imagePath);
    return;
  }

  if (ctx.imagePath) cleanupImage(ctx.imagePath);

  // 5. Output validation (anti-jailbreak)
  const validated = validateOutput(responseText);
  if (!validated.safe) {
    incrementMetric('messagesProcessed');
    await sendSupportAgentMessage(ctx.conversation.id, supportAgentSenderId, validated.text);
    return;
  }
  responseText = validated.text;

  // 6. Post-Claude escalation check
  const botMessageCount = countBotMessagesWithoutResolution(ctx.messages);
  const postEscalation = postClaudeEscalationCheck(responseText, botMessageCount);

  if (postEscalation) {
    structuredLog('info', 'post_claude_escalation', { reason: postEscalation.reason });
    await sendSupportAgentMessage(ctx.conversation.id, supportAgentSenderId, responseText);
    await escalateConversation(
      ctx.conversation.id, supportAgentSenderId, ctx.conversation as any,
      ctx.feedback, userText, postEscalation.reason
    );
    incrementMetric('escalations');
    return;
  }

  // 7. Send response
  await sendSupportAgentMessage(ctx.conversation.id, supportAgentSenderId, responseText);
  incrementMetric('messagesProcessed');

  structuredLog('info', 'message_processed', {
    conversationId: ctx.conversation.id,
    durationMs: Date.now() - startTime,
  });
}

/**
 * Insert a bot message and update conversation.
 */
async function sendSupportAgentMessage(conversationId: string, supportAgentSenderId: string, text: string): Promise<void> {
  const supabase = getSupabase();
  const now = new Date().toISOString();

  const { error: msgError } = await withRetry(
    () => supabase
      .from('support_messages')
      .insert({
        id: uuidv4(),
        conversation_id: conversationId,
        sender_type: 'admin',
        sender_id: supportAgentSenderId,
        message_type: 'text',
        text_content: text,
        is_read: false,
        should_notify_admin: false,
        created_at: now,
      }),
    'insert support agent message'
  );

  if (msgError) {
    console.error(`[processor] Failed to insert support agent message: ${msgError.message}`);
    return;
  }

  const preview = text.length > 100 ? text.substring(0, 97) + '...' : text;
  await withRetry(
    () => supabase
      .from('support_conversations')
      .update({
        status: 'waiting_user',
        last_message_at: now,
        last_message_preview: preview,
        unread_count: 1,
        updated_at: now,
      })
      .eq('id', conversationId),
    'update conversation'
  );
}

/**
 * Typing indicator — update conversation preview.
 */
async function setConversationTyping(conversationId: string): Promise<void> {
  try {
    const supabase = getSupabase();
    await supabase
      .from('support_conversations')
      .update({
        last_message_preview: 'AI assistant is thinking...',
        updated_at: new Date().toISOString(),
      })
      .eq('id', conversationId);
  } catch {
    // Non-critical
  }
}

/**
 * Escalate with dedup protection.
 */
async function escalateConversation(
  conversationId: string,
  supportAgentSenderId: string,
  conversation: any,
  feedback: UserFeedback,
  lastUserMessage: string,
  reason: string
): Promise<void> {
  if (escalatedConversations.has(conversationId)) {
    structuredLog('info', 'escalation_dedup', { conversationId });
    return;
  }
  escalatedConversations.add(conversationId);

  const supabase = getSupabase();
  const now = new Date().toISOString();

  await sendSupportAgentMessage(conversationId, supportAgentSenderId, ESCALATION_USER_MESSAGE);

  await withRetry(
    () => supabase
      .from('support_conversations')
      .update({ status: 'waiting_admin', updated_at: now })
      .eq('id', conversationId),
    'escalate conversation'
  );

  await sendEscalationNotification(conversation, feedback, lastUserMessage, reason);
}

/**
 * Dead letter queue — log failed messages for later review.
 */
async function writeFailedMessage(message: SupportMessage, reason: string): Promise<void> {
  structuredLog('error', 'dead_letter', {
    messageId: message.id,
    conversationId: message.conversation_id,
    reason,
  });

  try {
    const supabase = getSupabase();
    await supabase
      .from('dead_letter_messages')
      .insert({
        id: uuidv4(),
        message_id: message.id,
        conversation_id: message.conversation_id,
        reason,
        created_at: new Date().toISOString(),
      });
  } catch {
    // Table might not exist — that's ok, we logged it above
  }
}

/**
 * Handle new feedback: auto-create conversation and send initial greeting.
 */
export async function processNewFeedback(feedbackId: string): Promise<void> {
  const supabase = getSupabase();
  const supportAgentSenderId = process.env.SUPPORT_AGENT_SENDER_ID || 'support-agent';
  const now = new Date().toISOString();
  const conversationId = uuidv4();

  if (!(await isSupportAutomationEnabled())) return;

  const { data: feedback, error: fbError } = await withRetry(
    () => supabase
      .from('user_feedback')
      .select('*')
      .eq('id', feedbackId)
      .maybeSingle(),
    'fetch feedback'
  );

  if (fbError || !feedback) {
    console.error('[processor] Failed to fetch feedback:', fbError?.message);
    return;
  }

  const fb = feedback as UserFeedback;

  if (fb.has_conversation) return;

  if (!fb.user_hash) {
    console.error('[processor] Feedback missing user_hash, cannot create conversation');
    return;
  }

  if (!checkBudget()) {
    structuredLog('warn', 'budget_exceeded_greeting', { feedbackId });
    return;
  }

  const { error: convError } = await withRetry(
    () => supabase
      .from('support_conversations')
      .insert({
        id: conversationId,
        feedback_id: feedbackId,
        user_hash: fb.user_hash,
        status: 'open',
        created_at: now,
        updated_at: now,
        chat_enabled: true,
      }),
    'create conversation'
  );

  if (convError) {
    if (convError.message?.includes('duplicate') || convError.message?.includes('unique')) {
      return; // Concurrent creation — safe to ignore
    }
    console.error('[processor] Failed to create conversation:', convError.message);
    return;
  }

  await supabase
    .from('user_feedback')
    .update({ has_conversation: true })
    .eq('id', feedbackId);

  let greeting: string;
  try {
    const diagnosticReport = fb.metadata?.diagnostic_report || 'No diagnostics available';
    let report = diagnosticReport;
    if (report.length > 2000) {
      report = report.substring(0, 2000) + '\n[truncated]';
    }

    const prompt = [
      `A user just submitted a ${fb.type} report for ${PRODUCT_LABEL}.`,
      ``,
      `Title: "${fb.title}"`,
      `Description: "${fb.description}"`,
      `Device: ${fb.device_info}`,
      `App version: ${fb.app_version}`,
      ``,
      `[Diagnostic Report]`,
      report,
      ``,
      `Generate a warm initial greeting as ${PRODUCT_LABEL}'s AI support assistant.`,
      fb.type === 'bug'
        ? `Analyze the diagnostics, identify likely causes, and suggest specific fixes.`
        : fb.type === 'feature'
          ? `Thank them for the suggestion and let them know the team will review it.`
          : `Acknowledge their message and ask how you can help.`,
      ``,
      `Respond in the same language as the user's description. Keep it concise.`,
    ].join('\n');

    incrementMetric('claudeCalls');
    greeting = await callClaude([{ role: 'user', content: prompt }]);
  } catch (err) {
    incrementMetric('claudeErrors');
    console.error('[processor] Claude failed for greeting:', err);
    greeting = fb.type === 'bug'
      ? `Hi! I'm ${PRODUCT_LABEL}'s AI support assistant. I see you reported: "${fb.title}". I'm looking into this now. Could you tell me more about when this issue occurs?`
      : fb.type === 'feature'
        ? `Hi! Thanks for your suggestion: "${fb.title}". Our team will review this. Is there anything else I can help with?`
        : `Hi! I'm ${PRODUCT_LABEL}'s AI support assistant. I see your message about "${fb.title}". How can I help?`;
  }

  const { error: msgError } = await withRetry(
    () => supabase
      .from('support_messages')
      .insert({
        id: uuidv4(),
        conversation_id: conversationId,
        sender_type: 'admin',
        sender_id: supportAgentSenderId,
        message_type: 'text',
        text_content: greeting,
        is_read: false,
        should_notify_admin: false,
        created_at: now,
      }),
    'send greeting'
  );

  if (msgError) {
    console.error('[processor] Failed to send greeting:', msgError.message);
    return;
  }

  const preview = greeting.length > 100 ? greeting.substring(0, 97) + '...' : greeting;
  await supabase
    .from('support_conversations')
    .update({
      status: 'waiting_user',
      last_message_at: now,
      last_message_preview: preview,
      unread_count: 1,
      updated_at: now,
    })
    .eq('id', conversationId);

  structuredLog('info', 'conversation_created', {
    conversationId,
    feedbackId,
    feedbackType: fb.type,
  });
}
