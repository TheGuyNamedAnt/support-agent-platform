// Matches the Supabase support_messages table schema
export interface SupportMessage {
  id: string;
  conversation_id: string;
  sender_type: 'user' | 'admin';
  sender_id: string | null;
  message_type: 'text' | 'image' | 'video';
  text_content: string | null;
  media_url: string | null;
  media_thumbnail_url: string | null;
  media_size_bytes: number | null;
  media_mime_type: string | null;
  is_read: boolean;
  read_at: string | null;
  should_notify_admin: boolean;
  created_at: string;
}

// Matches the Supabase support_conversations table schema
export interface SupportConversation {
  id: string;
  feedback_id: string;
  user_hash: string;
  status: ConversationStatus;
  last_message_at: string | null;
  last_message_preview: string | null;
  unread_count: number;
  created_at: string;
  updated_at: string;
  chat_enabled: boolean;
}

export type ConversationStatus = 'open' | 'waiting_user' | 'waiting_admin' | 'closed';

// Matches the Supabase user_feedback table schema
export interface UserFeedback {
  id: string;
  type: 'bug' | 'feature' | 'improvement' | 'general';
  title: string;
  description: string;
  user_email: string;
  user_hash: string;
  device_info: string;
  app_version: string;
  image_attachments: string[] | null;
  metadata: FeedbackMetadata | null;
  timestamp: string;
  has_conversation: boolean;
}

export interface FeedbackMetadata {
  diagnostic_context?: DiagnosticContext;
  diagnostic_report?: string;
  [key: string]: unknown;
}

export interface DiagnosticContext {
  basic?: Record<string, unknown>;
  permissions?: Record<string, unknown>;
  time_blocks?: Record<string, unknown>;
  sync_health?: Record<string, unknown>;
  streak_rewards?: Record<string, unknown>;
  oem_info?: Record<string, unknown>;
  [key: string]: unknown;
}

// Context assembled for Claude prompt
export interface MessageContext {
  conversation: SupportConversation;
  feedback: UserFeedback;
  messages: SupportMessage[];
  previousIssues: PreviousIssue[];
  imagePath?: string; // Local path to downloaded image for analysis
}

export interface PreviousIssue {
  title: string;
  type: string;
  status: ConversationStatus;
  created_at: string;
}

// Escalation result
export interface EscalationResult {
  shouldEscalate: boolean;
  reason: string;
}

/** A single message in the multi-turn conversation sent to the LLM. */
export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}
