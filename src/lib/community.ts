import * as FileSystem from 'expo-file-system/legacy';
import { Buffer } from 'buffer';
import { supabase } from './supabase';

// ============================================================
// SOCIAL COMMUNITY
// Posts (text + optional photo), questions + replies, likes.
// Members list shows PUBLIC display names only — never email
// or private details. Trash-cleaning reports live separately.
// ============================================================

export const COMMUNITY_POSTS_TABLE = 'community_posts';
export const COMMUNITY_COMMENTS_TABLE = 'community_comments';
export const COMMUNITY_LIKES_TABLE = 'community_likes';
export const COMMUNITY_PHOTOS_BUCKET = 'community-photos';

export type CommunityPostType = 'post' | 'question';

export interface CommunityPost {
  id: string;
  author_id: string | null;
  author_name: string;
  body: string;
  image_url: string | null;
  image_path: string | null;
  post_type: CommunityPostType;
  created_at: string;
  updated_at: string;
  like_count: number;
  comment_count: number;
  is_liked: boolean;
}

export interface CommunityComment {
  id: string;
  post_id: string;
  author_id: string | null;
  author_name: string;
  body: string;
  created_at: string;
}

export interface CommunityMember {
  id: string;
  display_name: string;
}

// ---------- helpers ----------

async function getCurrentUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getUser();
  return data.user?.id ?? null;
}

export function displayName(name: string | null | undefined, fallback = 'Trekker'): string {
  const n = (name ?? '').trim();
  return n || fallback;
}

export function initials(name: string): string {
  const parts = displayName(name).split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'T';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

// ---------- members ----------

export async function listCommunityMembers(limit = 50): Promise<CommunityMember[]> {
  const { data, error } = await supabase
    .from('profiles')
    .select('id,display_name')
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) throw error;

  return ((data ?? []) as { id: string; display_name: string | null }[])
    .map(m => ({ id: m.id, display_name: displayName(m.display_name) }));
}

async function authorNamesFor(ids: (string | null)[]): Promise<Record<string, string>> {
  const unique = [...new Set(ids.filter(Boolean))] as string[];
  if (unique.length === 0) return {};
  const { data } = await supabase.from('profiles').select('id,display_name').in('id', unique);
  const map: Record<string, string> = {};
  for (const p of (data ?? []) as { id: string; display_name: string | null }[]) {
    map[p.id] = displayName(p.display_name);
  }
  return map;
}

// ---------- photo upload ----------

export async function uploadCommunityImage(
  uri: string,
  userId: string,
  mimeType?: string | null,
): Promise<{ imageUrl: string; imagePath: string }> {
  const cleanUri = uri.split('?')[0];
  const rawExt = cleanUri.split('.').pop()?.toLowerCase();
  const ext =
    rawExt === 'png' ? 'png' :
    rawExt === 'webp' ? 'webp' :
    rawExt === 'heic' ? 'heic' :
    'jpg';

  const fileName = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}.${ext}`;
  const storagePath = `${userId}/${fileName}`;

  const base64 = await FileSystem.readAsStringAsync(uri, {
    encoding: FileSystem.EncodingType.Base64,
  });
  const bytes = Buffer.from(base64, 'base64');

  const contentType =
    mimeType && mimeType.startsWith('image/')
      ? mimeType
      : ext === 'png' ? 'image/png'
      : ext === 'webp' ? 'image/webp'
      : ext === 'heic' ? 'image/heic'
      : 'image/jpeg';

  const { data, error } = await supabase.storage
    .from(COMMUNITY_PHOTOS_BUCKET)
    .upload(storagePath, bytes, { contentType, upsert: false });

  if (error) throw error;

  const { data: publicUrlData } = supabase.storage
    .from(COMMUNITY_PHOTOS_BUCKET)
    .getPublicUrl(data?.path ?? storagePath);

  return { imageUrl: publicUrlData.publicUrl, imagePath: data?.path ?? storagePath };
}

// ---------- posts ----------

export async function listCommunityPosts(): Promise<CommunityPost[]> {
  const { data, error } = await supabase
    .from(COMMUNITY_POSTS_TABLE)
    .select('*')
    .order('created_at', { ascending: false })
    .limit(100);

  if (error) throw error;

  const posts = (data ?? []) as Omit<CommunityPost, 'author_name' | 'like_count' | 'comment_count' | 'is_liked'>[];
  const postIds = posts.map(p => p.id);

  let likes: { post_id: string; user_id: string }[] = [];
  let comments: { post_id: string }[] = [];

  if (postIds.length > 0) {
    const [{ data: likeData }, { data: commentData }] = await Promise.all([
      supabase.from(COMMUNITY_LIKES_TABLE).select('post_id,user_id').in('post_id', postIds),
      supabase.from(COMMUNITY_COMMENTS_TABLE).select('post_id').in('post_id', postIds),
    ]);
    likes = (likeData ?? []) as { post_id: string; user_id: string }[];
    comments = (commentData ?? []) as { post_id: string }[];
  }

  const currentUserId = await getCurrentUserId();
  const nameMap = await authorNamesFor(posts.map(p => p.author_id));

  const likeCounts: Record<string, number> = {};
  const likedSet = new Set<string>();
  for (const l of likes) {
    likeCounts[l.post_id] = (likeCounts[l.post_id] ?? 0) + 1;
    if (currentUserId && l.user_id === currentUserId) likedSet.add(l.post_id);
  }

  const commentCounts: Record<string, number> = {};
  for (const c of comments) {
    commentCounts[c.post_id] = (commentCounts[c.post_id] ?? 0) + 1;
  }

  return posts.map(p => ({
    ...p,
    author_name: p.author_id ? displayName(nameMap[p.author_id]) : 'Trekker',
    like_count: likeCounts[p.id] ?? 0,
    comment_count: commentCounts[p.id] ?? 0,
    is_liked: likedSet.has(p.id),
  }));
}

export interface CreateCommunityPostInput {
  body: string;
  imageUri?: string | null;
  imageMimeType?: string | null;
  postType?: CommunityPostType;
}

export async function createCommunityPost(input: CreateCommunityPostInput): Promise<void> {
  const userId = await getCurrentUserId();
  if (!userId) throw new Error('You must be logged in to post.');

  const body = input.body.trim();
  if (!body && !input.imageUri) throw new Error('Add a message or a photo.');

  let imageUrl: string | null = null;
  let imagePath: string | null = null;
  if (input.imageUri) {
    const uploaded = await uploadCommunityImage(input.imageUri, userId, input.imageMimeType);
    imageUrl = uploaded.imageUrl;
    imagePath = uploaded.imagePath;
  }

  const { error } = await supabase.from(COMMUNITY_POSTS_TABLE).insert({
    author_id: userId,
    body,
    image_url: imageUrl,
    image_path: imagePath,
    post_type: input.postType ?? 'post',
  });

  if (error) throw error;
}

export async function deleteCommunityPost(postId: string): Promise<void> {
  const { error } = await supabase.from(COMMUNITY_POSTS_TABLE).delete().eq('id', postId);
  if (error) throw error;
}

// ---------- likes ----------

export async function toggleCommunityLike(post: Pick<CommunityPost, 'id' | 'is_liked'>): Promise<void> {
  const userId = await getCurrentUserId();
  if (!userId) throw new Error('You must be logged in.');

  if (post.is_liked) {
    const { error } = await supabase
      .from(COMMUNITY_LIKES_TABLE)
      .delete()
      .eq('post_id', post.id)
      .eq('user_id', userId);
    if (error) throw error;
  } else {
    const { error } = await supabase
      .from(COMMUNITY_LIKES_TABLE)
      .insert({ post_id: post.id, user_id: userId });
    if (error) throw error;
  }
}

// ---------- comments / answers ----------

export async function listCommunityComments(postId: string): Promise<CommunityComment[]> {
  const { data, error } = await supabase
    .from(COMMUNITY_COMMENTS_TABLE)
    .select('*')
    .eq('post_id', postId)
    .order('created_at', { ascending: true });

  if (error) throw error;

  const comments = (data ?? []) as Omit<CommunityComment, 'author_name'>[];
  const nameMap = await authorNamesFor(comments.map(c => c.author_id));

  return comments.map(c => ({
    ...c,
    author_name: c.author_id ? displayName(nameMap[c.author_id]) : 'Trekker',
  }));
}

export async function addCommunityComment(postId: string, body: string): Promise<void> {
  const userId = await getCurrentUserId();
  if (!userId) throw new Error('You must be logged in to reply.');
  const text = body.trim();
  if (!text) throw new Error('Reply cannot be empty.');

  const { error } = await supabase.from(COMMUNITY_COMMENTS_TABLE).insert({
    post_id: postId,
    author_id: userId,
    body: text,
  });

  if (error) throw error;
}

export async function deleteCommunityComment(commentId: string): Promise<void> {
  const { error } = await supabase.from(COMMUNITY_COMMENTS_TABLE).delete().eq('id', commentId);
  if (error) throw error;
}
