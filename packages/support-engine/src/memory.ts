import { getSupabase } from './supabase.js';
import type { PreviousIssue, ConversationStatus } from './types.js';

/**
 * Fetch previous support conversations for the same user (by user_hash).
 * This gives the bot context about returning users and their history.
 */
export async function fetchPreviousIssues(
  userHash: string,
  currentConversationId: string
): Promise<PreviousIssue[]> {
  const supabase = getSupabase();

  try {
    const { data, error } = await supabase
      .from('support_conversations')
      .select(`
        id, status, created_at,
        user_feedback!inner(title, type)
      `)
      .eq('user_hash', userHash)
      .neq('id', currentConversationId)
      .order('created_at', { ascending: false })
      .limit(5);

    if (error) {
      console.error('[memory] Error fetching previous issues:', error.message);
      return [];
    }

    if (!data || data.length === 0) return [];

    return data.map((row: any) => ({
      title: row.user_feedback?.title || 'Unknown',
      type: row.user_feedback?.type || 'general',
      status: row.status as ConversationStatus,
      created_at: row.created_at,
    }));
  } catch (err) {
    console.error('[memory] Exception fetching previous issues:', err);
    return [];
  }
}

/**
 * Format previous issues into a human-readable string for the Claude prompt.
 */
export function formatPreviousIssues(issues: PreviousIssue[]): string {
  if (issues.length === 0) return '';

  const lines = issues.map((issue) => {
    const ago = getTimeAgo(issue.created_at);
    const statusLabel = {
      open: 'open',
      waiting_user: 'pending user reply',
      waiting_admin: 'pending team reply',
      closed: 'resolved',
    }[issue.status] || issue.status;
    return `- "${issue.title}" (${issue.type}, ${statusLabel}, ${ago})`;
  });

  return `[Previous Support History for This User]\n${lines.join('\n')}`;
}

function getTimeAgo(dateStr: string): string {
  const now = Date.now();
  const then = new Date(dateStr).getTime();
  const diffMs = now - then;
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  if (diffDays === 0) return 'today';
  if (diffDays === 1) return 'yesterday';
  if (diffDays < 7) return `${diffDays} days ago`;
  if (diffDays < 30) return `${Math.floor(diffDays / 7)} weeks ago`;
  if (diffDays < 365) return `${Math.floor(diffDays / 30)} months ago`;
  return `${Math.floor(diffDays / 365)} years ago`;
}
