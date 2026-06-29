import fs from 'fs';
import path from 'path';
import os from 'os';
import type { SupabaseClient } from '@supabase/supabase-js';

// Only allow downloads from these domains
const ALLOWED_DOMAINS = ['supabase.co', 'supabase.in', 'amazonaws.com', 'storage.googleapis.com'];
const MAX_IMAGE_SIZE = 10 * 1024 * 1024; // 10MB

/**
 * Download an image from a URL to a local temp file for Claude to analyze.
 * Validates URL domain and enforces size limits.
 * Returns the local file path, or null if download fails.
 */
export async function downloadImage(mediaUrl: string): Promise<string | null> {
  try {
    // Enforce HTTPS
    if (!mediaUrl.startsWith('https://')) {
      console.error('[media] Rejected non-HTTPS URL');
      return null;
    }

    // Domain whitelist
    const url = new URL(mediaUrl);
    const isAllowed = ALLOWED_DOMAINS.some((d) => url.hostname.endsWith(d));
    if (!isAllowed) {
      console.error(`[media] Rejected URL from non-whitelisted domain: ${url.hostname}`);
      return null;
    }

    const response = await fetch(mediaUrl);
    if (!response.ok) {
      console.error(`[media] Failed to download image: ${response.status}`);
      return null;
    }

    // Check content-length before downloading full body
    const contentLength = parseInt(response.headers.get('content-length') || '0', 10);
    if (contentLength > MAX_IMAGE_SIZE) {
      console.error(`[media] Image too large: ${contentLength} bytes (max ${MAX_IMAGE_SIZE})`);
      return null;
    }

    const buffer = Buffer.from(await response.arrayBuffer());

    // Double-check actual size
    if (buffer.length > MAX_IMAGE_SIZE) {
      console.error(`[media] Image too large: ${buffer.length} bytes`);
      return null;
    }

    // Determine file extension from content-type
    const contentType = response.headers.get('content-type') || '';
    let ext = '.jpg';
    if (contentType.includes('png')) ext = '.png';
    else if (contentType.includes('webp')) ext = '.webp';

    const tmpDir = os.tmpdir();
    const fileName = `support-engine-img-${Date.now()}${ext}`;
    const filePath = path.join(tmpDir, fileName);

    fs.writeFileSync(filePath, buffer);
    console.log(`[media] Downloaded image to ${filePath} (${buffer.length} bytes)`);

    return filePath;
  } catch (err) {
    console.error('[media] Error downloading image:', err);
    return null;
  }
}

/**
 * Download an image from the private support-chat-media bucket to a temp file.
 * The bot uses service-role storage access; users only store private paths.
 */
export async function downloadSupportImage(
  supabase: SupabaseClient,
  storagePath: string
): Promise<string | null> {
  try {
    if (
      storagePath.startsWith('http://') ||
      storagePath.startsWith('https://') ||
      storagePath.includes('..') ||
      storagePath.startsWith('/')
    ) {
      console.error('[media] Rejected invalid support storage path');
      return null;
    }

    const { data, error } = await supabase.storage
      .from('support-chat-media')
      .download(storagePath);

    if (error || !data) {
      console.error('[media] Failed to download support image:', error?.message);
      return null;
    }

    const buffer = Buffer.from(await data.arrayBuffer());
    if (buffer.length > MAX_IMAGE_SIZE) {
      console.error(`[media] Image too large: ${buffer.length} bytes`);
      return null;
    }

    const contentType = data.type || '';
    let ext = path.extname(storagePath).toLowerCase();
    if (!['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) {
      ext = '.jpg';
      if (contentType.includes('png')) ext = '.png';
      else if (contentType.includes('webp')) ext = '.webp';
    }

    const fileName = `support-engine-img-${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`;
    const filePath = path.join(os.tmpdir(), fileName);
    fs.writeFileSync(filePath, buffer);
    console.log(`[media] Downloaded support image to ${filePath} (${buffer.length} bytes)`);

    return filePath;
  } catch (err) {
    console.error('[media] Error downloading support image:', err);
    return null;
  }
}

/**
 * Clean up a previously downloaded temp image file.
 */
export function cleanupImage(filePath: string): void {
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch (err) {
    console.warn('[media] Cleanup failed:', err);
  }
}
