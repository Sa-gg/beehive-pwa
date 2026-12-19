// ============================================================================
// Uploads — replaces the backend's disk uploads with IndexedDB data URLs.
// Menu/recipe images are stored under /uploads/menu-images/<filename> paths so
// existing UI paths keep working; `resolveImageUrl` turns them into data URLs.
// ============================================================================

import { deleteUpload, getDb, initDb, saveUpload } from '../db';
import { getInlinedMenuImage } from '../menuImages';
import { nowIso, type UploadRecord } from '../types';

const MAX_SIZE = 5 * 1024 * 1024;
const ALLOWED_MIME = ['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp'];

function extFromMime(mime: string): string {
  switch (mime) {
    case 'image/jpeg':
    case 'image/jpg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'image/gif':
      return 'gif';
    case 'image/webp':
      return 'webp';
    default:
      return 'png';
  }
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunkSize)) as any);
  }
  const base64 = btoa(binary);
  return `data:${blob.type || 'image/png'};base64,${base64}`;
}

/**
 * Resolve an image path to something usable in <img src>.
 * - http(s)/data/blob URLs are returned unchanged
 * - /uploads/... paths resolve to the stored IndexedDB data URL when available
 * - bundled paths (/menu-images/..., /assets/...) are returned unchanged
 */
export function resolveImageUrl(path?: string | null): string | undefined {
  if (!path) return undefined;
  if (/^(https?:|data:|blob:)/i.test(path)) return path;
  // Seed menu photos are inlined in the app bundle (no network request needed)
  if (path.startsWith('/menu-images/')) {
    const inlined = getInlinedMenuImage(path);
    if (inlined) return inlined;
  }
  if (path.startsWith('/uploads/')) {
    const filename = path.split('/').pop() || '';
    const upload = getDb().uploads.get(filename);
    if (upload?.dataUrl) return upload.dataUrl;
    // Try matching by stored path (handles unusual path shapes)
    for (const up of getDb().uploads.values()) {
      if (up.path === path) return up.dataUrl;
    }
    return path;
  }
  return path;
}

export async function uploadImage(formData: FormData) {
  await initDb();
  const file = formData.get('image') as Blob | null;
  if (!file || typeof file === 'string') {
    throw new Error('No file uploaded');
  }
  const mime = file.type || 'image/png';
  if (!ALLOWED_MIME.includes(mime)) {
    throw new Error('Invalid file type. Only images are allowed');
  }
  if (file.size > MAX_SIZE) {
    throw new Error('File size exceeds 5MB limit');
  }

  const filename = `menu-${Date.now()}-${Math.round(Math.random() * 1e9)}.${extFromMime(mime)}`;
  const dataUrl = await blobToDataUrl(file);
  const record: UploadRecord = {
    filename,
    path: `/uploads/menu-images/${filename}`,
    mime,
    size: file.size,
    dataUrl,
    createdAt: nowIso(),
  };
  await saveUpload(record);
  return {
    success: true,
    data: {
      path: record.path,
      filename,
      size: file.size,
      mimetype: mime,
    },
    message: 'Image uploaded successfully',
  };
}

export async function downloadImageUrl(url: string) {
  await initDb();
  if (!url || !url.trim()) throw new Error('Image URL is required');
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('Invalid URL format');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('Only HTTP and HTTPS protocols are supported');
  }

  let blob: Blob;
  try {
    const response = await fetch(parsed.toString());
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    blob = await response.blob();
  } catch (err: any) {
    throw new Error(`Failed to download image from URL (${err?.message || 'network error'})`);
  }
  if (!blob.type.startsWith('image/')) {
    throw new Error('The URL does not point to an image');
  }
  if (blob.size > MAX_SIZE) throw new Error('File size exceeds 5MB limit');

  const mime = blob.type || 'image/png';
  const filename = `menu-${Date.now()}-${Math.round(Math.random() * 1e9)}.${extFromMime(mime)}`;
  const dataUrl = await blobToDataUrl(blob);
  const record: UploadRecord = {
    filename,
    path: `/uploads/menu-images/${filename}`,
    mime,
    size: blob.size,
    dataUrl,
    createdAt: nowIso(),
  };
  await saveUpload(record);
  return {
    success: true,
    data: {
      path: record.path,
      originalUrl: url,
    },
    message: 'Image downloaded successfully',
  };
}

export async function deleteImage(filename: string) {
  await initDb();
  const uploads = getDb().uploads;
  let target: UploadRecord | undefined = uploads.get(filename);
  if (!target) {
    for (const up of uploads.values()) {
      if (up.filename === filename || up.path === filename) {
        target = up;
        break;
      }
    }
  }
  if (!target) throw new Error('File not found');
  await deleteUpload(target.filename);
  return { success: true, message: 'Image deleted successfully' };
}

export async function getImageInfo(filename: string) {
  await initDb();
  const upload = getDb().uploads.get(filename);
  if (!upload) throw new Error('File not found');
  return {
    success: true,
    data: {
      filename: upload.filename,
      size: upload.size,
      createdAt: upload.createdAt,
      modifiedAt: upload.createdAt,
      path: upload.path,
    },
  };
}
