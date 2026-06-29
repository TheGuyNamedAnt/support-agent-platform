export interface Database {
  public: {
    Tables: {
      support_conversations: {
        Row: {
          id: string;
          feedback_id: string;
          user_hash: string;
          status: string;
          admin_priority: string;
          last_message_at: string | null;
          last_message_preview: string | null;
          unread_count: number;
          created_at: string;
          updated_at: string;
          chat_enabled: boolean;
        };
        Insert: Omit<Database['public']['Tables']['support_conversations']['Row'], 'id' | 'created_at' | 'updated_at'>;
        Update: Partial<Database['public']['Tables']['support_conversations']['Row']>;
      };
      support_messages: {
        Row: {
          id: string;
          conversation_id: string;
          sender_type: string;
          message_type: string;
          text_content: string | null;
          media_url: string | null;
          media_thumbnail_url: string | null;
          is_read: boolean;
          read_at: string | null;
          created_at: string;
        };
        Insert: Omit<Database['public']['Tables']['support_messages']['Row'], 'id' | 'created_at'>;
        Update: Partial<Database['public']['Tables']['support_messages']['Row']>;
      };
      user_feedback: {
        Row: {
          id: string;
          user_hash: string;
          title: string | null;
          type: string | null;
          description: string | null;
          user_email: string | null;
          device_info: string | null;
          app_version: string | null;
          video_file_path: string | null;
          image_attachments: string[] | null;
          has_conversation: boolean;
          timestamp: string;
          feedback_number: number;
          metadata: {
            diagnostic_report?: string;
            diagnostic_context?: Record<string, unknown>;
            source?: string;
            [key: string]: unknown;
          } | null;
        };
        Insert: Omit<Database['public']['Tables']['user_feedback']['Row'], 'id' | 'timestamp' | 'feedback_number'>;
        Update: Partial<Database['public']['Tables']['user_feedback']['Row']>;
      };
    };
  };
}
