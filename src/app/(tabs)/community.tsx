import React, { useCallback, useEffect, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput,
  Image, ActivityIndicator, Alert, RefreshControl, Share, KeyboardAvoidingView,
  Platform, StatusBar, Animated,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../context/AuthContext';
import { pickImageFromLibrary, takePhotoWithCamera, PickedImage } from '../../lib/imagePicking';
import {
  CommunityPost, CommunityComment, CommunityMember, CommunityPostType,
  listCommunityPosts, listCommunityMembers, createCommunityPost,
  deleteCommunityPost, toggleCommunityLike, listCommunityComments,
  addCommunityComment, deleteCommunityComment, initials,
} from '../../lib/community';

function fmtDate(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const diff = Date.now() - d.getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h`;
  const days = Math.floor(hr / 24);
  if (days < 7) return `${days}d`;
  return d.toLocaleDateString();
}

// ---------- animated member avatars ----------

const AVATAR_COLORS = ['#2D7D78', '#D4522A', '#6366f1', '#0ea5e9', '#eab308', '#ec4899', '#14b8a6', '#f97316'];

function avatarColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) % 997;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

function AnimatedAvatar({
  name,
  size = 44,
  imageUrl,
}: {
  name: string;
  size?: number;
  imageUrl?: string | null;
}) {
  const pulse = React.useRef(new Animated.Value(0)).current;
  const label = name || 'Trekker';
  const fontSize = Math.max(10, Math.round(size * 0.34));
  const borderRadius = size / 2;

  React.useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 1100, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 1100, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  const scale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.07] });
  const ringOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.25, 0.05] });

  return (
    <Animated.View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center', transform: [{ scale }] }}>
      <Animated.View
        style={{
          position: 'absolute',
          width: size + 6,
          height: size + 6,
          borderRadius: borderRadius + 3,
          backgroundColor: avatarColor(label),
          opacity: ringOpacity,
        }}
      />
      <View
        style={{
          width: size,
          height: size,
          borderRadius,
          backgroundColor: avatarColor(label),
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
          borderWidth: 1.5,
          borderColor: '#FFFFFF66',
        }}
      >
        {imageUrl ? (
          <Image source={{ uri: imageUrl }} style={{ width: size, height: size }} resizeMode="cover" />
        ) : (
          <Text style={{ color: '#052e2b', fontWeight: '800', fontSize }}>{initials(label)}</Text>
        )}
      </View>
    </Animated.View>
  );
}

export default function CommunityScreen() {
  const { user } = useAuth();
  const router = useRouter();

  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [members, setMembers] = useState<CommunityMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [backendError, setBackendError] = useState<string | null>(null);

  // composer
  const [showComposer, setShowComposer] = useState(false);
  const [body, setBody] = useState('');
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [imageMimeType, setImageMimeType] = useState<string | null>(null);
  const [pendingImage, setPendingImage] = useState<PickedImage | null>(null);
  const [postType, setPostType] = useState<CommunityPostType>('post');
  const [submitting, setSubmitting] = useState(false);

  // replies
  const [activePost, setActivePost] = useState<CommunityPost | null>(null);
  const [comments, setComments] = useState<CommunityComment[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [replying, setReplying] = useState(false);

  const currentUserId = user?.id ?? null;

  const load = useCallback(async () => {
    try {
      setBackendError(null);
      const [p, m] = await Promise.all([listCommunityPosts(), listCommunityMembers(50)]);
      setPosts(p);
      setMembers(m);
    } catch (err: any) {
      const msg = err?.message || 'Could not load community.';
      const hint = /relation|does not exist|schema cache|not find|bucket/i.test(msg)
        ? ' (Backend not set up yet — run migrations/community_posts.sql in Supabase.)'
        : '';
      setBackendError(msg + hint);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  const onRefresh = useCallback(() => { setRefreshing(true); load(); }, [load]);

  // ---------- photo ----------

  const pickImage = async (source: 'library' | 'camera') => {
    try {
      const picked = source === 'camera' ? await takePhotoWithCamera() : await pickImageFromLibrary();
      if (picked?.uri) setPendingImage(picked);
    } catch (err: any) {
      Alert.alert('Photo error', err?.message || 'Could not pick photo. You can still choose from photo library.');
    }
  };

  const acceptPendingImage = () => {
    if (!pendingImage?.uri) return;
    setImageUri(pendingImage.uri);
    setImageMimeType(pendingImage.mimeType ?? null);
    setPendingImage(null);
  };

  const rejectPendingImage = () => setPendingImage(null);

  // ---------- submit post ----------

  const submitPost = async () => {
    if (!user) { Alert.alert('Login required', 'Please log in to post.'); return; }
    if (!body.trim() && !imageUri) { Alert.alert('Add something', 'Write a message or add a photo.'); return; }

    setSubmitting(true);
    try {
      await createCommunityPost({ body, imageUri, imageMimeType, postType });
      setBody(''); setImageUri(null); setImageMimeType(null); setPendingImage(null); setPostType('post');
      setShowComposer(false);
      await load();
    } catch (err: any) {
      Alert.alert('Could not post', err?.message || 'Something went wrong.');
    } finally {
      setSubmitting(false);
    }
  };

  const sharePost = async (post: CommunityPost) => {
    try {
      const msg = `${post.author_name}: ${post.body}${post.image_url ? `\n\n${post.image_url}` : ''}`;
      await Share.share({ title: 'Community post', message: msg, url: post.image_url ?? undefined });
    } catch (err: any) {
      Alert.alert('Share error', err?.message || 'Could not share.');
    }
  };

  const removePost = async (post: CommunityPost) => {
    try { await deleteCommunityPost(post.id); await load(); }
    catch (err: any) { Alert.alert('Error', err?.message || 'Could not delete.'); }
  };

  const like = async (post: CommunityPost) => {
    if (!user) { Alert.alert('Login required', 'Please log in.'); return; }
    try { await toggleCommunityLike(post); await load(); }
    catch (err: any) { Alert.alert('Error', err?.message || 'Could not like.'); }
  };

  // ---------- replies ----------

  const openReplies = async (post: CommunityPost) => {
    setActivePost(post);
    setReplyText('');
    setCommentsLoading(true);
    try { setComments(await listCommunityComments(post.id)); }
    catch (err: any) { Alert.alert('Error', err?.message || 'Could not load replies.'); }
    finally { setCommentsLoading(false); }
  };

  const submitReply = async () => {
    if (!user) { Alert.alert('Login required', 'Please log in.'); return; }
    if (!activePost) return;
    if (!replyText.trim()) return;
    setReplying(true);
    try {
      await addCommunityComment(activePost.id, replyText);
      setReplyText('');
      setComments(await listCommunityComments(activePost.id));
      await load();
    } catch (err: any) {
      Alert.alert('Could not reply', err?.message || 'Something went wrong.');
    } finally {
      setReplying(false);
    }
  };

  const removeComment = async (commentId: string) => {
    if (!activePost) return;
    try {
      await deleteCommunityComment(commentId);
      setComments(await listCommunityComments(activePost.id));
      await load();
    } catch (err: any) { Alert.alert('Error', err?.message || 'Could not delete.'); }
  };

  // ---------- render ----------

  const renderMember = (m: CommunityMember) => (
    <View key={m.id} style={styles.member}>
      <AnimatedAvatar name={m.display_name} size={46} />
      <Text style={styles.memberName} numberOfLines={1}>{m.display_name}</Text>
    </View>
  );

  const renderPost = (p: CommunityPost) => {
    const mine = currentUserId === p.author_id;
    return (
      <View key={p.id} style={styles.card}>
        <View style={styles.postHeader}>
          <AnimatedAvatar name={p.author_name} size={44} />
          <View style={{ flex: 1 }}>
            <View style={styles.rowSpread}>
              <Text style={styles.author} numberOfLines={1}>{p.author_name}</Text>
              <Text style={styles.time}>{fmtDate(p.created_at)}</Text>
            </View>
            <View style={styles.rowStart}>
              {p.post_type === 'question' ? (
                <View style={styles.questionBadge}><Text style={styles.questionBadgeText}>Question</Text></View>
              ) : null}
            </View>
          </View>
          {mine ? (
            <TouchableOpacity onPress={() => removePost(p)} style={styles.iconBtn}>
              <Ionicons name="trash-outline" size={16} color="#9ca3af" />
            </TouchableOpacity>
          ) : null}
        </View>

        {p.body ? <Text style={styles.postBody}>{p.body}</Text> : null}
        {p.image_url ? <Image source={{ uri: p.image_url }} style={styles.postImage} /> : null}

        <View style={styles.actionRow}>
          <TouchableOpacity style={styles.actionBtn} onPress={() => like(p)}>
            <Ionicons name={p.is_liked ? 'heart' : 'heart-outline'} size={18} color={p.is_liked ? '#ef4444' : '#9ca3af'} />
            <Text style={[styles.actionText, p.is_liked && { color: '#ef4444' }]}>{p.like_count}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.actionBtn} onPress={() => openReplies(p)}>
            <Ionicons name="chatbubble-outline" size={17} color="#9ca3af" />
            <Text style={styles.actionText}>{p.comment_count} {p.post_type === 'question' ? 'answers' : 'replies'}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.actionBtn} onPress={() => sharePost(p)}>
            <Ionicons name="share-social-outline" size={17} color="#9ca3af" />
            <Text style={styles.actionText}>Share</Text>
          </TouchableOpacity>
        </View>

        {/* REPLIES */}
        {activePost?.id === p.id ? (
          <View style={styles.repliesBox}>
            {commentsLoading ? <ActivityIndicator color="#2D7D78" style={{ marginVertical: 12 }} /> : null}
            {!commentsLoading && comments.length === 0 ? (
              <Text style={styles.emptyReply}>{p.post_type === 'question' ? 'No answers yet.' : 'No replies yet.'}</Text>
            ) : null}
            {comments.map(c => (
              <View key={c.id} style={styles.comment}>
                <AnimatedAvatar name={c.author_name} size={30} />
                <View style={{ flex: 1 }}>
                  <View style={styles.rowSpread}>
                    <Text style={styles.commentAuthor}>{c.author_name}</Text>
                    <Text style={styles.time}>{fmtDate(c.created_at)}</Text>
                  </View>
                  <Text style={styles.commentBody}>{c.body}</Text>
                </View>
                {currentUserId === c.author_id ? (
                  <TouchableOpacity onPress={() => removeComment(c.id)}>
                    <Ionicons name="close" size={14} color="#6b7280" />
                  </TouchableOpacity>
                ) : null}
              </View>
            ))}

            <View style={styles.replyInputRow}>
              <TextInput
                style={styles.replyInput}
                value={replyText}
                onChangeText={setReplyText}
                placeholder={p.post_type === 'question' ? 'Answer or ask a follow-up...' : 'Write a reply...'}
                placeholderTextColor="#6b7280"
                multiline
                editable={!!user}
              />
              <TouchableOpacity style={[styles.sendBtn, replying && styles.disabled]} onPress={submitReply} disabled={replying}>
                {replying ? <ActivityIndicator color="#fff" size="small" /> : <Ionicons name="send" size={16} color="#fff" />}
              </TouchableOpacity>
            </View>

            <TouchableOpacity onPress={() => setActivePost(null)} style={styles.closeReplies}>
              <Text style={styles.closeRepliesText}>Close</Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <StatusBar barStyle="light-content" backgroundColor="#0a0a12" />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={styles.scroll}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#2D7D78" />}
          keyboardShouldPersistTaps="handled"
        >
          {/* Header */}
          <View style={styles.headerRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.headerTitle}>Community</Text>
              <Text style={styles.headerSub}>Share · ask · answer · like</Text>
            </View>
            <TouchableOpacity style={styles.trashBtn} onPress={() => router.push('/trash-reports' as any)}>
              <Ionicons name="trash-outline" size={18} color="#2D7D78" />
              <Text style={styles.trashBtnText}>Trash</Text>
            </TouchableOpacity>
          </View>

          {backendError ? (
            <View style={styles.errorBox}>
              <Ionicons name="alert-circle-outline" size={18} color="#f59e0b" />
              <Text style={styles.errorText}>{backendError}</Text>
            </View>
          ) : null}

          {/* Members */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Members</Text>
            {members.length === 0 ? <Text style={styles.metaSmall}>No members shown yet.</Text> : (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.membersRow}>
                {members.map(renderMember)}
              </ScrollView>
            )}
          </View>

          {/* Composer trigger */}
          {!showComposer ? (
            <TouchableOpacity style={styles.primaryBtn} onPress={() => setShowComposer(true)} activeOpacity={0.85} accessibilityRole="button">
              <Ionicons name="create-outline" size={18} color="#fff" />
              <Text style={styles.primaryBtnText}>Create post</Text>
            </TouchableOpacity>
          ) : null}

          {/* Composer */}
          {showComposer ? (
            <View style={styles.formCard}>
              <View style={styles.chipRow}>
                <TouchableOpacity style={[styles.chip, postType === 'post' && styles.chipActive]} onPress={() => setPostType('post')}>
                  <Text style={[styles.chipText, postType === 'post' && styles.chipTextActive]}>Post</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.chip, postType === 'question' && styles.chipActive]} onPress={() => setPostType('question')}>
                  <Text style={[styles.chipText, postType === 'question' && styles.chipTextActive]}>Question</Text>
                </TouchableOpacity>
              </View>

              <TextInput
                style={[styles.input, styles.multiline]}
                value={body}
                onChangeText={setBody}
                placeholder={postType === 'question' ? 'Ask the community something...' : 'Share something with the community...'}
                placeholderTextColor="#6b7280"
                multiline
                maxLength={5000}
              />

              {/* App-level accept / reject; Android system crop accept/reject is disabled */}
              {pendingImage?.uri ? (
                <View style={styles.photoReview}>
                  <Text style={styles.photoReviewTitle}>Photo ready — accept or reject?</Text>
                  <Image source={{ uri: pendingImage.uri }} style={styles.previewImage} />
                  <View style={styles.actionRow}>
                    <TouchableOpacity style={[styles.actionBtn, styles.acceptBtn]} onPress={acceptPendingImage} accessibilityRole="button">
                      <Ionicons name="checkmark-circle-outline" size={16} color="#fff" />
                      <Text style={[styles.actionBtnText, { color: '#fff' }]}>Accept photo</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[styles.actionBtn, styles.rejectBtn]} onPress={rejectPendingImage} accessibilityRole="button">
                      <Ionicons name="close-circle-outline" size={16} color="#ef4444" />
                      <Text style={[styles.actionBtnText, { color: '#ef4444' }]}>Reject</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ) : null}

              {imageUri ? (
                <View>
                  <Image source={{ uri: imageUri }} style={styles.previewImage} />
                  <TouchableOpacity onPress={() => { setImageUri(null); setImageMimeType(null); }} style={styles.removeImg}>
                    <Ionicons name="close-circle" size={22} color="#ef4444" />
                  </TouchableOpacity>
                </View>
              ) : null}

              <View style={styles.actionRow}>
                <TouchableOpacity style={styles.actionBtn} onPress={() => pickImage('camera')}>
                  <Ionicons name="camera-outline" size={16} color="#2D7D78" /><Text style={styles.actionBtnText}>Camera</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.actionBtn} onPress={() => pickImage('library')}>
                  <Ionicons name="image-outline" size={16} color="#2D7D78" /><Text style={styles.actionBtnText}>Photo</Text>
                </TouchableOpacity>
              </View>

              <TouchableOpacity
                style={[styles.primaryBtn, submitting && styles.disabled]}
                onPress={() => { void submitPost(); }}
                disabled={submitting}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={postType === 'question' ? 'Submit Question' : 'Submit Post'}
              >
                {submitting ? <ActivityIndicator color="#fff" size="small" /> : <Ionicons name="send-outline" size={18} color="#fff" />}
                <Text style={styles.primaryBtnText}>
                  {submitting ? 'Submitting…' : postType === 'question' ? 'Submit Question' : 'Submit Post'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => { setShowComposer(false); setBody(''); setImageUri(null); setImageMimeType(null); setPendingImage(null); }}
                disabled={submitting}
                accessibilityRole="button"
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {/* Feed */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Feed</Text>
            {loading ? <ActivityIndicator color="#2D7D78" style={{ marginTop: 24 }} /> : posts.length === 0 ? (
              <View style={styles.empty}>
                <Ionicons name="people-outline" size={36} color="#4b5563" />
                <Text style={styles.emptyTitle}>No posts yet</Text>
                <Text style={styles.emptySub}>Be the first to share a photo, update, or question.</Text>
              </View>
            ) : posts.map(renderPost)}
          </View>

          {/* Trash community */}
          <TouchableOpacity style={styles.trashCta} onPress={() => router.push('/trash-reports' as any)}>
            <Ionicons name="trash-bin-outline" size={22} color="#2D7D78" />
            <View style={{ flex: 1 }}>
              <Text style={styles.trashCtaTitle}>Trash cleanup community</Text>
              <Text style={styles.trashCtaSub}>Report trash-only photos, organize + join cleanups</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color="#9ca3af" />
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#0a0a12' },
  scroll: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 60 },

  headerRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 14, gap: 10 },
  headerTitle: { fontSize: 24, fontWeight: '700', color: '#fff' },
  headerSub: { fontSize: 13, color: '#9ca3af', marginTop: 2 },
  trashBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: '#2D7D7833', backgroundColor: '#2D7D7811' },
  trashBtnText: { color: '#2D7D78', fontWeight: '600', fontSize: 12 },

  errorBox: { flexDirection: 'row', gap: 10, alignItems: 'center', backgroundColor: '#2a210f', borderWidth: 1, borderColor: '#4d3f1f', borderRadius: 12, padding: 12, marginBottom: 14 },
  errorText: { flex: 1, color: '#fcd34d', fontSize: 12, lineHeight: 18 },

  section: { marginTop: 6, marginBottom: 16 },
  sectionTitle: { color: '#d1d5db', fontSize: 15, fontWeight: '700', marginBottom: 12 },
  metaSmall: { color: '#6b7280', fontSize: 12 },

  membersRow: { gap: 14, paddingVertical: 4 },
  member: { alignItems: 'center', width: 64 },
  memberName: { color: '#9ca3af', fontSize: 11, marginTop: 6, maxWidth: 64, textAlign: 'center' },

  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#2D7D78', alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#052e2b', fontWeight: '800', fontSize: 14 },
  avatarSmall: { width: 30, height: 30, borderRadius: 15, backgroundColor: '#2D7D7833', alignItems: 'center', justifyContent: 'center', marginRight: 8 },
  avatarTextSmall: { color: '#2D7D78', fontWeight: '700', fontSize: 10 },

  primaryBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#2D7D78', borderRadius: 12, paddingVertical: 14, marginBottom: 12 },
  primaryBtnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  disabled: { opacity: 0.5 },
  cancelBtn: { alignItems: 'center', justifyContent: 'center', paddingVertical: 10, marginBottom: 4 },
  cancelBtnText: { color: '#9ca3af', fontWeight: '600', fontSize: 14 },

  formCard: { backgroundColor: '#14141f', borderRadius: 14, padding: 14, marginBottom: 16, borderWidth: 1, borderColor: '#1f1f2e' },
  input: { backgroundColor: '#0a0a12', borderWidth: 1, borderColor: '#2a2a3d', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 12, color: '#fff', fontSize: 14, marginTop: 10 },
  multiline: { minHeight: 90, textAlignVertical: 'top' },

  chipRow: { flexDirection: 'row', gap: 8, marginBottom: 4 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: '#2a2a3d', backgroundColor: '#0a0a12' },
  chipActive: { backgroundColor: '#2D7D78', borderColor: '#2D7D78' },
  chipText: { color: '#9ca3af', fontSize: 12, fontWeight: '500' },
  chipTextActive: { color: '#052e2b', fontWeight: '700' },

  previewImage: { width: '100%', height: 220, borderRadius: 10, marginTop: 10, backgroundColor: '#000' },
  removeImg: { position: 'absolute', top: 14, right: 6, backgroundColor: '#0a0a12', borderRadius: 12 },
  photoReview: { borderWidth: 1, borderColor: '#2D7D7833', backgroundColor: '#0a0a12', borderRadius: 12, padding: 10, marginTop: 10 },
  photoReviewTitle: { color: '#d1d5db', fontSize: 12, fontWeight: '700' },
  acceptBtn: { backgroundColor: '#2D7D78', borderColor: '#2D7D78' },
  rejectBtn: { backgroundColor: '#ef444411', borderColor: '#ef444433' },

  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  actionBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 9, borderWidth: 1, borderColor: '#2a2a3d', backgroundColor: '#0a0a12' },
  actionBtnText: { color: '#2D7D78', fontSize: 12, fontWeight: '600' },
  actionText: { color: '#9ca3af', fontSize: 12, fontWeight: '500' },

  // posts
  card: { backgroundColor: '#14141f', borderRadius: 14, marginBottom: 14, padding: 14, borderWidth: 1, borderColor: '#1f1f2e' },
  postHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
  rowSpread: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  rowStart: { flexDirection: 'row', alignItems: 'center', marginTop: 2 },
  author: { color: '#fff', fontWeight: '700', fontSize: 14, flexShrink: 1 },
  time: { color: '#6b7280', fontSize: 11 },
  iconBtn: { padding: 4 },
  questionBadge: { backgroundColor: '#2D7D7811', borderColor: '#2D7D7833', borderWidth: 1, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  questionBadgeText: { color: '#2D7D78', fontSize: 10, fontWeight: '700' },
  postBody: { color: '#d1d5db', fontSize: 14, lineHeight: 20, marginTop: 4 },
  postImage: { width: '100%', height: 240, borderRadius: 10, marginTop: 10, backgroundColor: '#000' },

  // replies
  repliesBox: { marginTop: 12, borderTopWidth: 1, borderTopColor: '#1f1f2e', paddingTop: 12 },
  emptyReply: { color: '#6b7280', fontSize: 12, marginBottom: 10, textAlign: 'center' },
  comment: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 12 },
  commentAuthor: { color: '#e5e7eb', fontWeight: '600', fontSize: 12, flexShrink: 1 },
  commentBody: { color: '#9ca3af', fontSize: 13, lineHeight: 18, marginTop: 3 },
  replyInputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginTop: 4 },
  replyInput: { flex: 1, backgroundColor: '#0a0a12', borderWidth: 1, borderColor: '#2a2a3d', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, color: '#fff', fontSize: 13, maxHeight: 100, minHeight: 40 },
  sendBtn: { backgroundColor: '#2D7D78', borderRadius: 9, width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  closeReplies: { alignSelf: 'center', marginTop: 10, padding: 4 },
  closeRepliesText: { color: '#6b7280', fontSize: 12 },

  empty: { alignItems: 'center', paddingVertical: 40, gap: 8 },
  emptyTitle: { color: '#9ca3af', fontSize: 16, fontWeight: '600', marginTop: 8 },
  emptySub: { color: '#6b7280', fontSize: 13, textAlign: 'center', maxWidth: 280 },

  trashCta: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#14141f', borderRadius: 14, padding: 14, borderWidth: 1, borderColor: '#1f1f2e', marginTop: 8 },
  trashCtaTitle: { color: '#fff', fontWeight: '700', fontSize: 14 },
  trashCtaSub: { color: '#9ca3af', fontSize: 12, marginTop: 2 },
});
