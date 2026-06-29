import { sendTelegramMessage } from './telegram.js';
import type { EscalationResult, SupportConversation, SupportMessage, UserFeedback } from './types.js';

// --- Pre-Claude keyword scan (fast, runs before calling Claude) ---

const BILLING_KEYWORDS = [
  'refund', 'cancel subscription', 'payment', 'charge', 'billing',
  'money back', 'charged me', 'cancel my', 'unsubscribe',
  // Common non-English equivalents
  'remboursement', 'reembolso', 'erstattung', 'возврат', 'возврат денег',
  'отмена подписки', 'оплата',
];

const HUMAN_KEYWORDS = [
  'human', 'real person', 'talk to someone', 'agent', 'manager',
  'real human', 'speak to a person', 'connect me', 'live support',
  'живой человек', 'оператор', 'personne réelle', 'persona real',
];

/**
 * Fast pre-Claude check: scan user message for immediate escalation triggers.
 * Returns an escalation result if triggered, null if Claude should handle it.
 */
export function preClaudeEscalationCheck(userMessage: string): EscalationResult | null {
  const lower = userMessage.toLowerCase();

  for (const keyword of BILLING_KEYWORDS) {
    if (lower.includes(keyword)) {
      return { shouldEscalate: true, reason: `Billing/refund keyword: "${keyword}"` };
    }
  }

  for (const keyword of HUMAN_KEYWORDS) {
    if (lower.includes(keyword)) {
      return { shouldEscalate: true, reason: `User requested human: "${keyword}"` };
    }
  }

  return null;
}

/**
 * Post-Claude check: analyze the bot's response and conversation state
 * for escalation triggers.
 */
export function postClaudeEscalationCheck(
  botResponse: string,
  botMessageCount: number
): EscalationResult | null {
  // Check if Claude itself expressed uncertainty
  const uncertaintyPhrases = [
    "i'm not sure", "i am not sure", "you may need to contact",
    "i cannot help with", "beyond my ability", "i don't have access",
    "contact the developer", "reach out to the team",
  ];

  const lowerResponse = botResponse.toLowerCase();
  for (const phrase of uncertaintyPhrases) {
    if (lowerResponse.includes(phrase)) {
      return { shouldEscalate: true, reason: `Bot expressed uncertainty: "${phrase}"` };
    }
  }

  // Check if this is the 3rd+ bot message without resolution
  if (botMessageCount >= 3) {
    return { shouldEscalate: true, reason: `3+ bot messages without resolution (${botMessageCount} messages)` };
  }

  return null;
}

/**
 * Check if the user message shows signs of frustration.
 */
export function checkFrustration(userMessage: string): EscalationResult | null {
  // ALL CAPS (more than 20 chars and >80% uppercase)
  if (userMessage.length > 20) {
    const upperCount = (userMessage.match(/[A-Z]/g) || []).length;
    const letterCount = (userMessage.match(/[A-Za-z]/g) || []).length;
    if (letterCount > 0 && upperCount / letterCount > 0.8) {
      return { shouldEscalate: true, reason: 'User message in ALL CAPS (frustration)' };
    }
  }

  // Excessive exclamation marks
  const exclamationCount = (userMessage.match(/!/g) || []).length;
  if (exclamationCount >= 5) {
    return { shouldEscalate: true, reason: `Excessive exclamation marks (${exclamationCount})` };
  }

  return null;
}

/**
 * Count user→bot exchange rounds in the conversation.
 * An "exchange" = a user message followed by a bot response.
 * The initial greeting doesn't count (no preceding user message).
 * This prevents premature escalation in long but healthy conversations.
 */
export function countBotMessagesWithoutResolution(messages: SupportMessage[]): number {
  let exchanges = 0;
  for (let i = 0; i < messages.length; i++) {
    // Count each user message that was followed by a bot reply
    if (messages[i].sender_type === 'user') {
      // Look ahead for a bot response
      for (let j = i + 1; j < messages.length; j++) {
        if (messages[j].sender_type === 'admin') {
          exchanges++;
          break;
        }
      }
    }
  }
  return exchanges;
}

/**
 * Send a Telegram notification to the admin about an escalated conversation.
 */
export async function sendEscalationNotification(
  conversation: SupportConversation,
  feedback: UserFeedback,
  lastUserMessage: string,
  reason: string
): Promise<void> {
  const diagnosticSummary = feedback.metadata?.diagnostic_report
    ? feedback.metadata.diagnostic_report.substring(0, 300)
    : 'No diagnostics available';

  const message = [
    `SUPPORT ESCALATION`,
    ``,
    `Issue: "${feedback.title}"`,
    `Type: ${feedback.type}`,
    `User: ${conversation.user_hash.substring(0, 8)}...`,
    `Device: ${feedback.device_info || 'Unknown'}`,
    `App: ${feedback.app_version || 'Unknown'}`,
    ``,
    `Reason: ${reason}`,
    ``,
    `Last message: "${lastUserMessage.substring(0, 200)}"`,
    ``,
    `Diagnostics: ${diagnosticSummary}`,
    ``,
    `Conversation ID: ${conversation.id}`,
  ].join('\n');

  const sent = await sendTelegramMessage(message);
  if (sent) {
    console.log('[escalation] Telegram notification sent');
  } else {
    // Log the escalation even if Telegram fails
    console.log(`[escalation] ESCALATION: ${reason}`);
    console.log(`[escalation] Issue: ${feedback.title}`);
    console.log(`[escalation] Last message length: ${lastUserMessage.length}`);
  }
}
