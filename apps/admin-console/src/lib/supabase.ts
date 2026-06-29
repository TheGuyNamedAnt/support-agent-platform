export interface SupportConversation {
  id: string;
  feedback_id: string;
  user_hash: string;
  status: 'open' | 'waiting_user' | 'waiting_admin' | 'closed';
  admin_priority: 'high' | 'normal' | 'low';
  last_message_at: string | null;
  last_message_preview: string | null;
  unread_count: number;
  created_at: string;
  updated_at: string;
  chat_enabled: boolean;
  feedback_title?: string;
  feedback_description?: string;
  user_email?: string;
  device_info?: string;
  app_version?: string;
  video_file_path?: string;
  image_attachments?: string[];
  feedback_metadata?: {
    diagnostic_report?: string;
    diagnostic_context?: Record<string, unknown>;
    [key: string]: unknown;
  };
}

export interface SupportMessage {
  id: string;
  conversation_id: string;
  sender_type: 'user' | 'admin';
  message_type: 'text' | 'image' | 'video';
  text_content: string | null;
  media_url: string | null;
  media_thumbnail_url: string | null;
  is_read: boolean;
  read_at?: string | null;
  created_at: string;
}

export type ConversationStatus = 'open' | 'waiting_user' | 'waiting_admin' | 'closed';
export type ConversationPriority = 'high' | 'normal' | 'low';

export function getStatusColor(status: ConversationStatus): string {
  switch (status) {
    case 'open': return 'bg-status-open';
    case 'waiting_user': return 'bg-status-waiting-user';
    case 'waiting_admin': return 'bg-status-waiting-admin';
    case 'closed': return 'bg-status-closed';
  }
}

export function getStatusLabel(status: ConversationStatus): string {
  switch (status) {
    case 'open': return 'Open';
    case 'waiting_user': return 'Waiting for customer';
    case 'waiting_admin': return 'Needs response';
    case 'closed': return 'Closed';
  }
}

export function isFixed(conversation: SupportConversation): boolean {
  return conversation.status === 'closed' && !conversation.chat_enabled;
}

export function formatTimeAgo(dateString: string | null): string {
  if (!dateString) return '';

  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;

  return `${date.getMonth() + 1}/${date.getDate()}/${date.getFullYear()}`;
}
