import * as FileSystem from 'expo-file-system/legacy';
import { Buffer } from 'buffer';
import { supabase } from './supabase';

// ============================================================
// TRASH / LITTER CLEANUP FEATURE
// Community trash-spot reports (photo + location) + cleanup events.
// Privacy rule: photos must show TRASH/LITTER, never identifiable
// private individuals. Nothing here targets or identifies people.
// ============================================================

export const TRASH_REPORTS_TABLE = 'trash_reports';
export const CLEANUP_EVENTS_TABLE = 'cleanup_events';
export const CLEANUP_EVENT_ATTENDEES_TABLE = 'cleanup_event_attendees';
export const TRASH_PHOTOS_BUCKET = 'trash-photos';

export type TrashReportType =
  | 'trash_spot'
  | 'littering_incident'
  | 'overflowing_bin'
  | 'dumped_waste'
  | 'other';

export type TrashType =
  | 'plastic'
  | 'food_waste'
  | 'paper'
  | 'glass'
  | 'metal'
  | 'cigarette'
  | 'mixed'
  | 'hazardous'
  | 'other';

export type TrashSeverity = 'low' | 'moderate' | 'high' | 'critical';

export type TrashReportStatus =
  | 'reported'
  | 'verified'
  | 'cleanup_scheduled'
  | 'cleaned'
  | 'dismissed';

export type CleanupEventStatus = 'open' | 'full' | 'completed' | 'cancelled';

export interface TrashReport {
  id: string;
  submitter_id: string | null;
  title: string;
  description: string | null;
  report_type: TrashReportType;
  trash_type: TrashType;
  severity: TrashSeverity;
  photo_url: string;
  photo_path: string | null;
  latitude: number | null;
  longitude: number | null;
  location_name: string | null;
  route_name: string | null;
  status: TrashReportStatus;
  share_to_community: boolean;
  report_to_organization: boolean;
  organization_name: string | null;
  organization_contact: string | null;
  photo_shows_no_people: boolean;
  created_at: string;
  updated_at: string;
}

export interface CleanupEvent {
  id: string;
  report_id: string | null;
  organizer_id: string | null;
  title: string;
  description: string | null;
  location_name: string | null;
  latitude: number | null;
  longitude: number | null;
  event_at: string | null;
  max_participants: number | null;
  status: CleanupEventStatus;
  created_at: string;
  attendee_count?: number;
  is_joined?: boolean;
}

export interface CreateTrashReportInput {
  title: string;
  description?: string;
  reportType?: TrashReportType;
  trashType?: TrashType;
  severity?: TrashSeverity;
  photoUri: string;
  photoMimeType?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  locationName?: string;
  routeName?: string;
  shareToCommunity?: boolean;
  reportToOrganization?: boolean;
  organizationName?: string;
  organizationContact?: string;
  photoShowsNoPeople: boolean; // user confirmation; enforced app-side + in DB flag
}

export interface CreateCleanupEventInput {
  title: string;
  description?: string;
  locationName?: string;
  latitude?: number | null;
  longitude?: number | null;
  eventAt?: string | null; // ISO timestamp
  maxParticipants?: number | null;
  reportId?: string | null;
}

// ---------- Photo upload ----------

export async function uploadTrashPhoto(
  uri: string,
  userId: string,
  mimeType?: string | null,
): Promise<{ photoUrl: string; photoPath: string }> {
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
    .from(TRASH_PHOTOS_BUCKET)
    .upload(storagePath, bytes, { contentType, upsert: false });

  if (error) throw error;

  const { data: publicUrlData } = supabase.storage
    .from(TRASH_PHOTOS_BUCKET)
    .getPublicUrl(data?.path ?? storagePath);

  return { photoUrl: publicUrlData.publicUrl, photoPath: data?.path ?? storagePath };
}

// ---------- Current user ----------

async function getCurrentUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getUser();
  return data.user?.id ?? null;
}

// ---------- Trash reports ----------

export async function listTrashReports(): Promise<TrashReport[]> {
  const { data, error } = await supabase
    .from(TRASH_REPORTS_TABLE)
    .select('*')
    .eq('share_to_community', true)
    .order('created_at', { ascending: false })
    .limit(100);

  if (error) throw error;
  return (data ?? []) as TrashReport[];
}

export async function getTrashReport(id: string): Promise<TrashReport | null> {
  const { data, error } = await supabase
    .from(TRASH_REPORTS_TABLE)
    .select('*')
    .eq('id', id)
    .single();

  if (error) return null;
  return data as TrashReport;
}

export async function createTrashReport(
  input: CreateTrashReportInput,
): Promise<TrashReport> {
  const userId = await getCurrentUserId();
  if (!userId) throw new Error('You must be logged in to report trash.');
  if (!input.photoUri) throw new Error('A photo of the trash/litter is required.');
  if (!input.title.trim()) throw new Error('Please add a short title.');
  if (!input.photoShowsNoPeople) {
    throw new Error(
      'Please confirm your photo shows trash/litter and no private people.',
    );
  }

  const { photoUrl, photoPath } = await uploadTrashPhoto(
    input.photoUri,
    userId,
    input.photoMimeType,
  );

  const { data, error } = await supabase
    .from(TRASH_REPORTS_TABLE)
    .insert({
      submitter_id: userId,
      title: input.title.trim(),
      description: input.description?.trim() || null,
      report_type: input.reportType ?? 'trash_spot',
      trash_type: input.trashType ?? 'mixed',
      severity: input.severity ?? 'moderate',
      photo_url: photoUrl,
      photo_path: photoPath,
      latitude: input.latitude ?? null,
      longitude: input.longitude ?? null,
      location_name: input.locationName?.trim() || null,
      route_name: input.routeName?.trim() || null,
      status: 'reported',
      share_to_community: input.shareToCommunity ?? true,
      report_to_organization: input.reportToOrganization ?? false,
      organization_name: input.organizationName?.trim() || null,
      organization_contact: input.organizationContact?.trim() || null,
      photo_shows_no_people: true,
    })
    .select()
    .single();

  if (error) throw error;
  return data as TrashReport;
}

export async function updateTrashReportStatus(
  reportId: string,
  status: TrashReportStatus,
): Promise<void> {
  const { error } = await supabase
    .from(TRASH_REPORTS_TABLE)
    .update({ status, updated_at: new Date().toISOString() })
    .eq('id', reportId);
  if (error) throw error;
}

// ---------- Cleanup events ----------

export async function listCleanupEvents(): Promise<CleanupEvent[]> {
  const { data, error } = await supabase
    .from(CLEANUP_EVENTS_TABLE)
    .select('*')
    .order('event_at', { ascending: true })
    .limit(100);

  if (error) throw error;

  const events = (data ?? []) as CleanupEvent[];
  const eventIds = events.map(e => e.id);

  let attendees: { event_id: string; user_id: string }[] = [];
  if (eventIds.length > 0) {
    const { data: attendeeData } = await supabase
      .from(CLEANUP_EVENT_ATTENDEES_TABLE)
      .select('event_id,user_id')
      .in('event_id', eventIds);
    attendees = (attendeeData ?? []) as { event_id: string; user_id: string }[];
  }

  const currentUserId = await getCurrentUserId();
  const counts: Record<string, number> = {};
  const joined = new Set<string>();

  for (const a of attendees) {
    counts[a.event_id] = (counts[a.event_id] ?? 0) + 1;
    if (currentUserId && a.user_id === currentUserId) joined.add(a.event_id);
  }

  return events.map(e => ({
    ...e,
    attendee_count: counts[e.id] ?? 0,
    is_joined: joined.has(e.id),
  }));
}

export async function createCleanupEvent(
  input: CreateCleanupEventInput,
): Promise<CleanupEvent> {
  const userId = await getCurrentUserId();
  if (!userId) throw new Error('You must be logged in to organize a cleanup.');
  if (!input.title.trim()) throw new Error('Please add an event title.');

  const { data, error } = await supabase
    .from(CLEANUP_EVENTS_TABLE)
    .insert({
      report_id: input.reportId ?? null,
      organizer_id: userId,
      title: input.title.trim(),
      description: input.description?.trim() || null,
      location_name: input.locationName?.trim() || null,
      latitude: input.latitude ?? null,
      longitude: input.longitude ?? null,
      event_at: input.eventAt ?? null,
      max_participants: input.maxParticipants ?? null,
      status: 'open',
    })
    .select()
    .single();

  if (error) throw error;
  return data as CleanupEvent;
}

export async function joinCleanupEvent(eventId: string): Promise<void> {
  const userId = await getCurrentUserId();
  if (!userId) throw new Error('You must be logged in to join.');
  const { error } = await supabase
    .from(CLEANUP_EVENT_ATTENDEES_TABLE)
    .insert({ event_id: eventId, user_id: userId });
  if (error) throw error;
}

export async function leaveCleanupEvent(eventId: string): Promise<void> {
  const userId = await getCurrentUserId();
  if (!userId) throw new Error('You must be logged in.');
  const { error } = await supabase
    .from(CLEANUP_EVENT_ATTENDEES_TABLE)
    .delete()
    .eq('event_id', eventId)
    .eq('user_id', userId);
  if (error) throw error;
}

export async function updateCleanupEventStatus(
  eventId: string,
  status: CleanupEventStatus,
): Promise<void> {
  const { error } = await supabase
    .from(CLEANUP_EVENTS_TABLE)
    .update({ status })
    .eq('id', eventId);
  if (error) throw error;
}

// ---------- Share message (for govt / org / community) ----------

export function buildReportShareMessage(report: TrashReport): string {
  const lines = [
    `Trash report: ${report.title}`,
    `Type: ${report.trash_type.replace('_', ' ')} · Severity: ${report.severity}`,
    report.location_name ? `Location: ${report.location_name}` : null,
    report.latitude != null && report.longitude != null
      ? `GPS: ${report.latitude.toFixed(5)}, ${report.longitude.toFixed(5)}`
      : null,
    report.route_name ? `Trek route: ${report.route_name}` : null,
    report.description ? `\n${report.description}` : null,
    `\nPhoto: ${report.photo_url}`,
  ];

  if (report.report_to_organization) {
    lines.push(
      `\nPlease send this to: ${report.organization_name || 'relevant cleanup organization / local authority'}` +
      (report.organization_contact ? `\nContact: ${report.organization_contact}` : ''),
    );
  }

  lines.push(`\n(Photo shows trash/litter only, no private individuals.)`);

  return lines.filter(Boolean).join('\n');
}
