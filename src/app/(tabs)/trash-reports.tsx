import React, { useCallback, useEffect, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput,
  Image, ActivityIndicator, Alert, Share, RefreshControl, Platform,
  StatusBar, KeyboardAvoidingView, Switch,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { useAuth } from '../../context/AuthContext';
import { pickImageFromLibrary, takePhotoWithCamera, PickedImage } from '../../lib/imagePicking';
import {
  TrashReport, CleanupEvent, TrashReportType, TrashType, TrashSeverity,
  listTrashReports, listCleanupEvents, createTrashReport, createCleanupEvent,
  joinCleanupEvent, leaveCleanupEvent, updateTrashReportStatus,
  buildReportShareMessage,
} from '../../lib/trashReports';

// ---------- choices ----------

const REPORT_TYPES: { key: TrashReportType; label: string; icon: string }[] = [
  { key: 'trash_spot', label: 'Trash spot', icon: 'trash-outline' },
  { key: 'littering_incident', label: 'Littering incident', icon: 'warning-outline' },
  { key: 'overflowing_bin', label: 'Overflowing bin', icon: 'archive-outline' },
  { key: 'dumped_waste', label: 'Dumped waste', icon: 'cube-outline' },
  { key: 'other', label: 'Other', icon: 'ellipsis-horizontal' },
];

const TRASH_TYPES: { key: TrashType; label: string }[] = [
  { key: 'plastic', label: 'Plastic' },
  { key: 'mixed', label: 'Mixed' },
  { key: 'food_waste', label: 'Food waste' },
  { key: 'paper', label: 'Paper' },
  { key: 'glass', label: 'Glass' },
  { key: 'metal', label: 'Metal' },
  { key: 'cigarette', label: 'Cigarette' },
  { key: 'hazardous', label: 'Hazardous' },
  { key: 'other', label: 'Other' },
];

const SEVERITIES: { key: TrashSeverity; label: string; color: string }[] = [
  { key: 'low', label: 'Low', color: '#22c55e' },
  { key: 'moderate', label: 'Moderate', color: '#eab308' },
  { key: 'high', label: 'High', color: '#f97316' },
  { key: 'critical', label: 'Critical', color: '#ef4444' },
];

const PRIVACY_REMINDER =
  'Photograph TRASH / LITTER only. Do not include faces, private people, number plates, or anything identifying a private individual. Reporting littering does not name or accuse anyone; verified incidents can be forwarded to authorities.';

// ---------- helpers ----------

function fmtDate(iso: string | null): string {
  if (!iso) return 'Date TBA';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return 'Date TBA';
  return d.toLocaleString(undefined, {
    weekday: 'short', month: 'short', day: 'numeric',
    hour: 'numeric', minute: '2-digit',
  });
}

function parseEventDate(text: string): string | null {
  if (!text.trim()) return null;
  const d = new Date(text.trim().replace(' ', 'T'));
  if (isNaN(d.getTime())) throw new Error('Date format: use YYYY-MM-DD HH:mm');
  return d.toISOString();
}

function pretty(s: string): string {
  return s.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

// ---------- screen ----------

export default function TrashReportsScreen() {
  const router = useRouter();
  const { user } = useAuth();

  const [tab, setTab] = useState<'reports' | 'events'>('reports');
  const [reports, setReports] = useState<TrashReport[]>([]);
  const [events, setEvents] = useState<CleanupEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [backendError, setBackendError] = useState<string | null>(null);

  // report form
  const [showReportForm, setShowReportForm] = useState(false);
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [photoMimeType, setPhotoMimeType] = useState<string | null>(null);
  const [pendingPhoto, setPendingPhoto] = useState<PickedImage | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [reportType, setReportType] = useState<TrashReportType>('trash_spot');
  const [trashType, setTrashType] = useState<TrashType>('mixed');
  const [severity, setSeverity] = useState<TrashSeverity>('moderate');
  const [locationName, setLocationName] = useState('');
  const [routeName, setRouteName] = useState('');
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [shareToCommunity, setShareToCommunity] = useState(true);
  const [reportToOrganization, setReportToOrganization] = useState(false);
  const [organizationName, setOrganizationName] = useState('');
  const [organizationContact, setOrganizationContact] = useState('');
  const [privacyConfirmed, setPrivacyConfirmed] = useState(false);
  const [submittingReport, setSubmittingReport] = useState(false);

  // event form
  const [showEventForm, setShowEventForm] = useState(false);
  const [eventTitle, setEventTitle] = useState('');
  const [eventDescription, setEventDescription] = useState('');
  const [eventLocation, setEventLocation] = useState('');
  const [eventDateText, setEventDateText] = useState('');
  const [eventMaxParticipants, setEventMaxParticipants] = useState('');
  const [eventReportId, setEventReportId] = useState<string | null>(null);
  const [submittingEvent, setSubmittingEvent] = useState(false);

  // ---------- data ----------

  const load = useCallback(async () => {
    try {
      setBackendError(null);
      const [r, e] = await Promise.all([listTrashReports(), listCleanupEvents()]);
      setReports(r);
      setEvents(e);
    } catch (err: any) {
      const msg = err?.message || 'Could not load community data.';
      // Most common cause before backend migration is run:
      const hint = /relation|does not exist|schema cache|not find|bucket/i.test(msg)
        ? ' (Backend not set up yet — run migrations/trash_reports.sql in your Supabase project.)'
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

  const pickPhoto = async (source: 'library' | 'camera') => {
    try {
      const picked = source === 'camera' ? await takePhotoWithCamera() : await pickImageFromLibrary();
      if (picked?.uri) setPendingPhoto(picked);
    } catch (err: any) {
      Alert.alert('Photo error', err?.message || 'Could not pick photo. You can still choose from photo library.');
    }
  };

  const acceptPendingPhoto = () => {
    if (!pendingPhoto?.uri) return;
    setPhotoUri(pendingPhoto.uri);
    setPhotoMimeType(pendingPhoto.mimeType ?? null);
    setPendingPhoto(null);
  };

  const rejectPendingPhoto = () => setPendingPhoto(null);

  // ---------- location ----------

  const captureLocation = async () => {
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) { Alert.alert('Permission required', 'Location access helps pinpoint the trash spot.'); return; }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setLatitude(pos.coords.latitude);
      setLongitude(pos.coords.longitude);
      Alert.alert('Location added', `${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`);
    } catch (err: any) {
      Alert.alert('Location error', err?.message || 'Could not get location.');
    }
  };

  // ---------- submit report ----------

  const resetReportForm = () => {
    setPhotoUri(null); setPhotoMimeType(null); setPendingPhoto(null); setTitle(''); setDescription('');
    setReportType('trash_spot'); setTrashType('mixed'); setSeverity('moderate');
    setLocationName(''); setRouteName(''); setLatitude(null); setLongitude(null);
    setShareToCommunity(true); setReportToOrganization(false); setOrganizationName('');
    setOrganizationContact(''); setPrivacyConfirmed(false);
  };

  const submitReport = async () => {
    if (!user) { Alert.alert('Login required', 'Please log in to submit a report.'); return; }
    if (!photoUri) { Alert.alert('Photo required', 'Please add a photo of the trash/litter.'); return; }
    if (!title.trim()) { Alert.alert('Title required', 'Add a short title for the spot.'); return; }
    if (!privacyConfirmed) { Alert.alert('Confirm', 'Please confirm the photo shows trash only, no private people.'); return; }

    setSubmittingReport(true);
    try {
      await createTrashReport({
        title, description, reportType, trashType, severity,
        photoUri, photoMimeType, latitude, longitude, locationName, routeName,
        shareToCommunity, reportToOrganization, organizationName, organizationContact,
        photoShowsNoPeople: privacyConfirmed,
      });
      resetReportForm();
      setShowReportForm(false);
      await load();
      Alert.alert('Report shared', 'Your trash spot has been posted to the community.');
    } catch (err: any) {
      Alert.alert('Could not submit', err?.message || 'Something went wrong.');
    } finally {
      setSubmittingReport(false);
    }
  };

  // ---------- events ----------

  const resetEventForm = () => {
    setEventTitle(''); setEventDescription(''); setEventLocation(''); setEventDateText('');
    setEventMaxParticipants(''); setEventReportId(null);
  };

  const startEventFromReport = (r: TrashReport) => {
    setEventTitle(`Clean up: ${r.title}`);
    setEventDescription(r.description ? `Cleanup event for reported trash. ${r.description}` : 'Community trash cleanup.');
    setEventLocation(r.location_name ?? '');
    setEventReportId(r.id);
    setTab('events');
    setShowEventForm(true);
  };

  const submitEvent = async () => {
    if (!user) { Alert.alert('Login required', 'Please log in to organize.'); return; }
    if (!eventTitle.trim()) { Alert.alert('Title required', 'Add an event title.'); return; }
    let eventAt: string | null = null;
    try { eventAt = parseEventDate(eventDateText); }
    catch (e: any) { Alert.alert('Date', e.message); return; }

    const maxParticipants = eventMaxParticipants.trim()
      ? Math.max(1, parseInt(eventMaxParticipants, 10) || 0)
      : null;

    setSubmittingEvent(true);
    try {
      await createCleanupEvent({
        title: eventTitle, description: eventDescription, locationName: eventLocation,
        eventAt, maxParticipants, reportId: eventReportId,
      });
      resetEventForm();
      setShowEventForm(false);
      await load();
      Alert.alert('Event created', 'Community members can now join.');
    } catch (err: any) {
      Alert.alert('Could not create event', err?.message || 'Something went wrong.');
    } finally {
      setSubmittingEvent(false);
    }
  };

  const toggleJoin = async (event: CleanupEvent) => {
    if (!user) { Alert.alert('Login required', 'Please log in.'); return; }
    try {
      if (event.is_joined) await leaveCleanupEvent(event.id);
      else await joinCleanupEvent(event.id);
      await load();
    } catch (err: any) {
      Alert.alert('Could not update', err?.message || 'Something went wrong.');
    }
  };

  // ---------- share + status ----------

  const shareReport = async (report: TrashReport) => {
    try {
      await Share.share({ title: report.title, message: buildReportShareMessage(report), url: report.photo_url });
    } catch (err: any) {
      Alert.alert('Share error', err?.message || 'Could not share.');
    }
  };

  const markCleaned = async (report: TrashReport) => {
    try { await updateTrashReportStatus(report.id, 'cleaned'); await load(); }
    catch (err: any) { Alert.alert('Error', err?.message || 'Could not update.'); }
  };

  // ---------- render pieces ----------

  const renderReport = (r: TrashReport) => {
    const sev = SEVERITIES.find(s => s.key === r.severity);
    const isMine = user?.id === r.submitter_id;
    return (
      <View key={r.id} style={styles.card}>
        {r.photo_url ? <Image source={{ uri: r.photo_url }} style={styles.reportImage} /> : null}
        <View style={styles.cardBody}>
          <View style={styles.rowSpread}>
            <Text style={styles.cardTitle} numberOfLines={2}>{r.title}</Text>
            <View style={[styles.badge, { backgroundColor: (sev?.color ?? '#888') + '33', borderColor: sev?.color ?? '#888' }]}>
              <Text style={[styles.badgeText, { color: sev?.color ?? '#ccc' }]}>{pretty(r.severity)}</Text>
            </View>
          </View>
          <Text style={styles.meta}>{pretty(r.report_type)} · {pretty(r.trash_type)}</Text>
          {r.location_name ? <Text style={styles.meta}>📍 {r.location_name}</Text> : null}
          {r.route_name ? <Text style={styles.meta}>🥾 {r.route_name}</Text> : null}
          {r.latitude != null && r.longitude != null ? (
            <Text style={styles.metaSmall}>{r.latitude.toFixed(5)}, {r.longitude.toFixed(5)}</Text>
          ) : null}
          {r.description ? <Text style={styles.body} numberOfLines={4}>{r.description}</Text> : null}
          <View style={styles.rowSpread}>
            <Text style={styles.metaSmall}>{fmtDate(r.created_at)}</Text>
            <Text style={styles.statusText}>{pretty(r.status)}</Text>
          </View>
          {r.report_to_organization ? (
            <View style={styles.orgBox}>
              <Text style={styles.orgText}>
                Report to: {r.organization_name || 'local authority / cleanup org'}
                {r.organization_contact ? ` · ${r.organization_contact}` : ''}
              </Text>
            </View>
          ) : null}
          <View style={styles.actionRow}>
            <TouchableOpacity style={styles.actionBtn} onPress={() => shareReport(r)}>
              <Ionicons name="share-social-outline" size={16} color="#2D7D78" />
              <Text style={styles.actionBtnText}>Share{r.report_to_organization ? ' to org' : ''}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.actionBtn} onPress={() => startEventFromReport(r)}>
              <Ionicons name="people-outline" size={16} color="#2D7D78" />
              <Text style={styles.actionBtnText}>Organize cleanup</Text>
            </TouchableOpacity>
            {isMine && r.status !== 'cleaned' ? (
              <TouchableOpacity style={styles.actionBtn} onPress={() => markCleaned(r)}>
                <Ionicons name="checkmark-circle-outline" size={16} color="#2D7D78" />
                <Text style={styles.actionBtnText}>Mark cleaned</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </View>
    );
  };

  const renderEvent = (e: CleanupEvent) => {
    const full = e.max_participants != null && (e.attendee_count ?? 0) >= e.max_participants;
    const joinDisabled = e.status !== 'open' || (full && !e.is_joined);
    return (
      <View key={e.id} style={styles.card}>
        <View style={styles.cardBody}>
          <Text style={styles.cardTitle} numberOfLines={2}>{e.title}</Text>
          <Text style={styles.meta}>🕐 {fmtDate(e.event_at)}</Text>
          {e.location_name ? <Text style={styles.meta}>📍 {e.location_name}</Text> : null}
          {e.description ? <Text style={styles.body} numberOfLines={4}>{e.description}</Text> : null}
          <View style={styles.rowSpread}>
            <Text style={styles.metaSmall}>
              {e.attendee_count ?? 0}{e.max_participants != null ? ` / ${e.max_participants}` : ''} going
            </Text>
            <Text style={styles.statusText}>{pretty(e.status)}</Text>
          </View>
          <View style={styles.actionRow}>
            <TouchableOpacity
              style={[styles.joinBtn, e.is_joined && styles.joinedBtn, joinDisabled && !e.is_joined && styles.disabledBtn]}
              onPress={() => toggleJoin(e)}
              disabled={joinDisabled && !e.is_joined}
            >
              <Ionicons name={e.is_joined ? 'checkmark-circle' : 'add-circle-outline'} size={16} color={e.is_joined ? '#052e2b' : '#fff'} />
              <Text style={[styles.joinBtnText, e.is_joined && styles.joinedBtnText]}>
                {e.is_joined ? 'Joined' : full ? 'Full' : 'Join cleanup'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.actionBtn}
              onPress={() => Share.share({
                title: e.title,
                message: `Community trash cleanup: ${e.title}\nWhen: ${fmtDate(e.event_at)}${e.location_name ? `\nWhere: ${e.location_name}` : ''}${e.description ? `\n\n${e.description}` : ''}`,
              }).catch(() => {})}
            >
              <Ionicons name="share-social-outline" size={16} color="#2D7D78" />
              <Text style={styles.actionBtnText}>Invite</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    );
  };

  // ---------- layout ----------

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
            <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
              <Ionicons name="chevron-back" size={22} color="#fff" />
            </TouchableOpacity>
            <View style={{ flex: 1 }}>
              <Text style={styles.headerTitle}>Trash Reports</Text>
              <Text style={styles.headerSub}>Spot trash on treks · rally a cleanup</Text>
            </View>
          </View>

          {/* Privacy notice */}
          <View style={styles.privacyBox}>
            <Ionicons name="shield-checkmark-outline" size={18} color="#2D7D78" />
            <Text style={styles.privacyText}>{PRIVACY_REMINDER}</Text>
          </View>

          {/* Backend error */}
          {backendError ? (
            <View style={styles.errorBox}>
              <Ionicons name="alert-circle-outline" size={18} color="#f59e0b" />
              <Text style={styles.errorText}>{backendError}</Text>
            </View>
          ) : null}

          {/* Tabs */}
          <View style={styles.tabRow}>
            <TouchableOpacity style={[styles.tab, tab === 'reports' && styles.tabActive]} onPress={() => setTab('reports')}>
              <Text style={[styles.tabText, tab === 'reports' && styles.tabTextActive]}>Reports</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.tab, tab === 'events' && styles.tabActive]} onPress={() => setTab('events')}>
              <Text style={[styles.tabText, tab === 'events' && styles.tabTextActive]}>Cleanup Events</Text>
            </TouchableOpacity>
          </View>

          {/* Primary actions */}
          {tab === 'reports' ? (
            <TouchableOpacity style={styles.primaryBtn} onPress={() => setShowReportForm(v => !v)} activeOpacity={0.85}>
              <Ionicons name={showReportForm ? 'close' : 'camera-outline'} size={18} color="#fff" />
              <Text style={styles.primaryBtnText}>{showReportForm ? 'Cancel' : 'Report trash spot'}</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity style={styles.primaryBtn} onPress={() => setShowEventForm(v => !v)} activeOpacity={0.85}>
              <Ionicons name={showEventForm ? 'close' : 'people-circle-outline'} size={18} color="#fff" />
              <Text style={styles.primaryBtnText}>{showEventForm ? 'Cancel' : 'Organize cleanup event'}</Text>
            </TouchableOpacity>
          )}

          {/* REPORT FORM */}
          {tab === 'reports' && showReportForm ? (
            <View style={styles.formCard}>
              {/* Photo */}
              <Text style={styles.label}>Photo of trash / litter *</Text>
              {pendingPhoto?.uri ? (
                <View style={styles.photoReview}>
                  <Text style={styles.photoReviewTitle}>Photo ready — accept or reject?</Text>
                  <Image source={{ uri: pendingPhoto.uri }} style={styles.previewImage} />
                  <View style={styles.actionRow}>
                    <TouchableOpacity style={[styles.actionBtn, styles.acceptBtn]} onPress={acceptPendingPhoto} accessibilityRole="button">
                      <Ionicons name="checkmark-circle-outline" size={16} color="#fff" />
                      <Text style={[styles.actionBtnText, { color: '#fff' }]}>Accept photo</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[styles.actionBtn, styles.rejectBtn]} onPress={rejectPendingPhoto} accessibilityRole="button">
                      <Ionicons name="close-circle-outline" size={16} color="#ef4444" />
                      <Text style={[styles.actionBtnText, { color: '#ef4444' }]}>Reject</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ) : null}
              {photoUri ? <Image source={{ uri: photoUri }} style={styles.previewImage} /> : null}
              <View style={styles.actionRow}>
                <TouchableOpacity style={styles.actionBtn} onPress={() => pickPhoto('camera')}>
                  <Ionicons name="camera-outline" size={16} color="#2D7D78" />
                  <Text style={styles.actionBtnText}>Take photo</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.actionBtn} onPress={() => pickPhoto('library')}>
                  <Ionicons name="image-outline" size={16} color="#2D7D78" />
                  <Text style={styles.actionBtnText}>Choose photo</Text>
                </TouchableOpacity>
                {photoUri ? (
                  <TouchableOpacity style={styles.actionBtn} onPress={() => { setPhotoUri(null); setPhotoMimeType(null); }}>
                    <Ionicons name="trash-outline" size={16} color="#ef4444" />
                    <Text style={[styles.actionBtnText, { color: '#ef4444' }]}>Remove</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
              <Text style={styles.hint}>Photo should show litter/trash at the spot — NOT people, faces, or anything identifying a private individual.</Text>

              <Text style={styles.label}>Title *</Text>
              <TextInput style={styles.input} value={title} onChangeText={setTitle} placeholder="e.g. Plastic pile near summit gate" placeholderTextColor="#6b7280" maxLength={120} />

              <Text style={styles.label}>What happened / what needs cleaning</Text>
              <TextInput style={[styles.input, styles.multiline]} value={description} onChangeText={setDescription} placeholder="Describe the trash, how much, hazards..." placeholderTextColor="#6b7280" multiline />

              <Text style={styles.label}>Report type</Text>
              <View style={styles.chipRow}>
                {REPORT_TYPES.map(t => (
                  <TouchableOpacity key={t.key} style={[styles.chip, reportType === t.key && styles.chipActive]} onPress={() => setReportType(t.key)}>
                    <Ionicons name={t.icon as any} size={14} color={reportType === t.key ? '#052e2b' : '#9ca3af'} />
                    <Text style={[styles.chipText, reportType === t.key && styles.chipTextActive]}>{t.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              {reportType === 'littering_incident' ? (
                <Text style={styles.hint}>Report the incident + litter photo only. Do NOT upload a picture of a person; nothing here identifies or accuses an individual. Verified reports can be passed on with care.</Text>
              ) : null}

              <Text style={styles.label}>Trash type</Text>
              <View style={styles.chipRow}>
                {TRASH_TYPES.map(t => (
                  <TouchableOpacity key={t.key} style={[styles.chip, trashType === t.key && styles.chipActive]} onPress={() => setTrashType(t.key)}>
                    <Text style={[styles.chipText, trashType === t.key && styles.chipTextActive]}>{t.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.label}>Severity</Text>
              <View style={styles.chipRow}>
                {SEVERITIES.map(s => (
                  <TouchableOpacity key={s.key} style={[styles.chip, severity === s.key && { backgroundColor: s.color, borderColor: s.color }]} onPress={() => setSeverity(s.key)}>
                    <Text style={[styles.chipText, severity === s.key && styles.chipTextActive]}>{s.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.label}>Location name</Text>
              <TextInput style={styles.input} value={locationName} onChangeText={setLocationName} placeholder="e.g. Karla Caves trail, km 3" placeholderTextColor="#6b7280" />
              <TouchableOpacity style={[styles.actionBtn, { alignSelf: 'flex-start', marginTop: 8 }]} onPress={captureLocation}>
                <Ionicons name="locate-outline" size={16} color="#2D7D78" />
                <Text style={styles.actionBtnText}>Use my current location</Text>
              </TouchableOpacity>
              {latitude != null && longitude != null ? (
                <Text style={styles.metaSmall}>Pinned: {latitude.toFixed(5)}, {longitude.toFixed(5)}</Text>
              ) : null}

              <Text style={styles.label}>Trek route name</Text>
              <TextInput style={styles.input} value={routeName} onChangeText={setRouteName} placeholder="Which trek route?" placeholderTextColor="#6b7280" />

              <View style={styles.switchRow}>
                <Text style={styles.switchLabel}>Share to community</Text>
                <Switch value={shareToCommunity} onValueChange={setShareToCommunity} trackColor={{ true: '#2D7D78', false: '#374151' }} />
              </View>

              <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.switchLabel}>Report to government / organization</Text>
                  <Text style={styles.hint}>Save recipient + share link so authorities or NGOs can be notified.</Text>
                </View>
                <Switch value={reportToOrganization} onValueChange={setReportToOrganization} trackColor={{ true: '#2D7D78', false: '#374151' }} />
              </View>

              {reportToOrganization ? (
                <>
                  <Text style={styles.label}>Organization name</Text>
                  <TextInput style={styles.input} value={organizationName} onChangeText={setOrganizationName} placeholder="e.g. Municipal Corporation / Forest Dept / NGO" placeholderTextColor="#6b7280" />
                  <Text style={styles.label}>Contact (email / phone / link)</Text>
                  <TextInput style={styles.input} value={organizationContact} onChangeText={setOrganizationContact} placeholder="Optional contact details" placeholderTextColor="#6b7280" autoCapitalize="none" />
                </>
              ) : null}

              <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.switchLabel}>I confirm this photo shows trash/litter only</Text>
                  <Text style={styles.hint}>No private people, faces, number plates, or identifying info.</Text>
                </View>
                <Switch value={privacyConfirmed} onValueChange={setPrivacyConfirmed} trackColor={{ true: '#2D7D78', false: '#374151' }} />
              </View>

              <TouchableOpacity
                style={[styles.primaryBtn, submittingReport && styles.disabledBtn]}
                onPress={() => { void submitReport(); }}
                disabled={submittingReport}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel="Submit Report"
              >
                {submittingReport ? <ActivityIndicator color="#fff" size="small" /> : <Ionicons name="cloud-upload-outline" size={18} color="#fff" />}
                <Text style={styles.primaryBtnText}>{submittingReport ? 'Submitting…' : 'Submit Report'}</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {/* EVENT FORM */}
          {tab === 'events' && showEventForm ? (
            <View style={styles.formCard}>
              <Text style={styles.label}>Event title *</Text>
              <TextInput style={styles.input} value={eventTitle} onChangeText={setEventTitle} placeholder="e.g. Saturday trail cleanup" placeholderTextColor="#6b7280" maxLength={120} />

              <Text style={styles.label}>Details</Text>
              <TextInput style={[styles.input, styles.multiline]} value={eventDescription} onChangeText={setEventDescription} placeholder="What to bring, meeting point, safety notes..." placeholderTextColor="#6b7280" multiline />

              <Text style={styles.label}>Location</Text>
              <TextInput style={styles.input} value={eventLocation} onChangeText={setEventLocation} placeholder="Meeting point" placeholderTextColor="#6b7280" />

              <Text style={styles.label}>Date & time</Text>
              <TextInput style={styles.input} value={eventDateText} onChangeText={setEventDateText} placeholder="YYYY-MM-DD HH:mm" placeholderTextColor="#6b7280" autoCapitalize="none" />

              <Text style={styles.label}>Max participants (optional)</Text>
              <TextInput style={styles.input} value={eventMaxParticipants} onChangeText={setEventMaxParticipants} placeholder="e.g. 20" placeholderTextColor="#6b7280" keyboardType="number-pad" />

              <TouchableOpacity style={[styles.primaryBtn, submittingEvent && styles.disabledBtn]} onPress={submitEvent} disabled={submittingEvent} activeOpacity={0.85}>
                {submittingEvent ? <ActivityIndicator color="#fff" /> : (
                  <>
                    <Ionicons name="people-outline" size={18} color="#fff" />
                    <Text style={styles.primaryBtnText}>Create event</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          ) : null}

          {/* LISTS */}
          {loading ? (
            <ActivityIndicator color="#2D7D78" style={{ marginTop: 32 }} />
          ) : tab === 'reports' ? (
            reports.length === 0 ? (
              <View style={styles.empty}>
                <Ionicons name="trash-outline" size={36} color="#4b5563" />
                <Text style={styles.emptyTitle}>No trash spots reported yet</Text>
                <Text style={styles.emptySub}>Be the first to share a photo and help organize a cleanup.</Text>
              </View>
            ) : (
              reports.map(renderReport)
            )
          ) : events.length === 0 ? (
            <View style={styles.empty}>
              <Ionicons name="people-outline" size={36} color="#4b5563" />
              <Text style={styles.emptyTitle}>No cleanup events yet</Text>
              <Text style={styles.emptySub}>Start one from a trash report or create an event.</Text>
            </View>
          ) : (
            events.map(renderEvent)
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

// ---------- styles ----------

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#0a0a12' },
  scroll: { paddingHorizontal: 16, paddingBottom: 60, paddingTop: 8 },

  headerRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 14, gap: 10 },
  backBtn: { padding: 6, borderRadius: 10, backgroundColor: '#14141f' },
  headerTitle: { fontSize: 24, fontWeight: '700', color: '#fff' },
  headerSub: { fontSize: 13, color: '#9ca3af', marginTop: 2 },

  privacyBox: {
    flexDirection: 'row', gap: 10, alignItems: 'flex-start',
    backgroundColor: '#0f2a28', borderWidth: 1, borderColor: '#1f4d49',
    borderRadius: 12, padding: 12, marginBottom: 14,
  },
  privacyText: { flex: 1, color: '#a7f3d0', fontSize: 12, lineHeight: 18 },

  errorBox: {
    flexDirection: 'row', gap: 10, alignItems: 'center',
    backgroundColor: '#2a210f', borderWidth: 1, borderColor: '#4d3f1f',
    borderRadius: 12, padding: 12, marginBottom: 14,
  },
  errorText: { flex: 1, color: '#fcd34d', fontSize: 12, lineHeight: 18 },

  tabRow: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  tab: { flex: 1, paddingVertical: 10, borderRadius: 10, backgroundColor: '#14141f', alignItems: 'center', borderWidth: 1, borderColor: '#1f1f2e' },
  tabActive: { backgroundColor: '#2D7D78', borderColor: '#2D7D78' },
  tabText: { color: '#9ca3af', fontWeight: '600', fontSize: 14 },
  tabTextActive: { color: '#fff' },

  primaryBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    backgroundColor: '#2D7D78', borderRadius: 12, paddingVertical: 14, marginBottom: 16,
  },
  primaryBtnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  disabledBtn: { opacity: 0.5 },

  formCard: { backgroundColor: '#14141f', borderRadius: 14, padding: 14, marginBottom: 16, borderWidth: 1, borderColor: '#1f1f2e' },
  label: { color: '#d1d5db', fontWeight: '600', fontSize: 13, marginTop: 14, marginBottom: 8 },
  hint: { color: '#6b7280', fontSize: 11, lineHeight: 16, marginTop: 6 },
  input: { backgroundColor: '#0a0a12', borderWidth: 1, borderColor: '#2a2a3d', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 12, color: '#fff', fontSize: 14 },
  multiline: { minHeight: 80, textAlignVertical: 'top' },

  previewImage: { width: '100%', height: 200, borderRadius: 10, marginBottom: 10, backgroundColor: '#000' },
  photoReview: { borderWidth: 1, borderColor: '#2D7D7833', backgroundColor: '#0a0a12', borderRadius: 12, padding: 10, marginBottom: 10 },
  photoReviewTitle: { color: '#d1d5db', fontSize: 12, fontWeight: '700', marginBottom: 6 },
  acceptBtn: { backgroundColor: '#2D7D78', borderColor: '#2D7D78' },
  rejectBtn: { backgroundColor: '#ef444411', borderColor: '#ef444433' },
  reportImage: { width: '100%', height: 220, backgroundColor: '#000' },

  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: '#2a2a3d', backgroundColor: '#0a0a12' },
  chipActive: { backgroundColor: '#2D7D78', borderColor: '#2D7D78' },
  chipText: { color: '#9ca3af', fontSize: 12, fontWeight: '500' },
  chipTextActive: { color: '#052e2b', fontWeight: '700' },

  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 14 },
  switchLabel: { color: '#d1d5db', fontSize: 14, fontWeight: '500' },

  // cards
  card: { backgroundColor: '#14141f', borderRadius: 14, marginBottom: 14, overflow: 'hidden', borderWidth: 1, borderColor: '#1f1f2e' },
  cardBody: { padding: 14 },
  cardTitle: { flex: 1, color: '#fff', fontSize: 17, fontWeight: '700', marginRight: 8 },
  rowSpread: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  meta: { color: '#9ca3af', fontSize: 13, marginTop: 6 },
  metaSmall: { color: '#6b7280', fontSize: 11, marginTop: 6 },
  body: { color: '#d1d5db', fontSize: 13, lineHeight: 19, marginTop: 8 },
  statusText: { color: '#2D7D78', fontSize: 11, fontWeight: '600', textTransform: 'capitalize' },

  badge: { borderRadius: 999, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 4 },
  badgeText: { fontSize: 11, fontWeight: '700', textTransform: 'capitalize' },

  orgBox: { backgroundColor: '#0a0a12', borderRadius: 8, padding: 8, marginTop: 10, borderWidth: 1, borderColor: '#2a2a3d' },
  orgText: { color: '#a7f3d0', fontSize: 12 },

  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  actionBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 9, borderWidth: 1, borderColor: '#2D7D7833', backgroundColor: '#2D7D7811' },
  actionBtnText: { color: '#2D7D78', fontSize: 12, fontWeight: '600' },

  joinBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 9, backgroundColor: '#2D7D78' },
  joinBtnText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  joinedBtn: { backgroundColor: '#2D7D7833' },
  joinedBtnText: { color: '#2D7D78' },

  empty: { alignItems: 'center', paddingVertical: 50, gap: 8 },
  emptyTitle: { color: '#9ca3af', fontSize: 16, fontWeight: '600', marginTop: 8 },
  emptySub: { color: '#6b7280', fontSize: 13, textAlign: 'center', maxWidth: 280 },
});
