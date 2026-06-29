import type { SupportConversation } from './supabase';

export function subscribeToConversations(onUpdate: (conversations: SupportConversation[]) => void): () => void {
  onUpdate([]);
  return () => {};
}
