import * as ImagePicker from 'expo-image-picker';

export interface PickedImage {
  uri: string;
  mimeType?: string | null;
}

function readPickedImage(result: unknown): PickedImage | null {
  if (!result) return null;
  const r = result as any;

  // Supabase/Expo cancelled shapes
  if (r.canceled === true || r.cancelled === true) return null;
  if (r.canceled === false || r.cancelled === false || r.assets) {
    const asset = r.assets?.[0];
    if (asset?.uri) return { uri: asset.uri, mimeType: asset.mimeType ?? asset.type ?? null };
  }

  // Error result
  if (typeof r.code === 'string' && r.message && !r.uri) throw new Error(r.message);

  // Legacy shape fallback
  if (typeof r.uri === 'string') return { uri: r.uri, mimeType: r.type ?? r.mimeType ?? null };

  return null;
}

async function readPickedImageWithPendingFallback(result: unknown): Promise<PickedImage | null> {
  const picked = readPickedImage(result);
  if (picked) return picked;

  // Android can kill MainActivity while picker/crop opens; recover result.
  try {
    const pending = await ImagePicker.getPendingResultAsync();
    return readPickedImage(pending);
  } catch {
    return null;
  }
}

export async function pickImageFromLibrary(): Promise<PickedImage | null> {
  // Required on some platforms for photo library access; not required just to open picker on Android.
  try { await ImagePicker.requestMediaLibraryPermissionsAsync(); } catch { /* picker itself will report */ }

  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: false,   // return photo directly; app handles Accept / Reject
    allowsMultipleSelection: false,
    quality: 0.75,
    exif: false,
  });

  return readPickedImageWithPendingFallback(result);
}

export async function takePhotoWithCamera(): Promise<PickedImage | null> {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) throw new Error('Camera permission is required.');

  const result = await ImagePicker.launchCameraAsync({
    mediaTypes: ['images'],
    allowsEditing: false,   // no system reject/accept crop; app handles Accept / Reject
    quality: 0.75,
    exif: false,
    cameraType: ImagePicker.CameraType?.back ?? 'back',
  });

  return readPickedImageWithPendingFallback(result);
}
