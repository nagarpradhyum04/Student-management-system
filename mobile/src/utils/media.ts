import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { MAX_IMAGE_SIDE } from '../config';

export interface PickedImage {
  uri: string;
  base64: string;
  width: number;
  height: number;
}

/**
 * Capture (camera) or choose (gallery) a photo, downscale it so the longest
 * side ≤ MAX_IMAGE_SIDE and return JPEG base64 for the API.
 * Throws an Error with a user-friendly message on permission denial.
 */
export async function pickImage(source: 'camera' | 'library', front = false): Promise<PickedImage | null> {
  if (source === 'camera') {
    const p = await ImagePicker.requestCameraPermissionsAsync();
    if (!p.granted) throw new Error('Camera permission is required. Enable it in system settings.');
  } else {
    const p = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!p.granted) throw new Error('Photo library permission is required.');
  }
  const opts: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['images'], quality: 0.8, base64: true, exif: false,
    cameraType: front ? ImagePicker.CameraType.front : ImagePicker.CameraType.back,
  };
  const res = source === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  if (res.canceled || !res.assets?.length) return null;
  const a = res.assets[0];
  const longest = Math.max(a.width || 0, a.height || 0);
  if (longest > MAX_IMAGE_SIDE) {
    try {
      const ctx = ImageManipulator.manipulate(a.uri);
      if ((a.width || 0) >= (a.height || 0)) ctx.resize({ width: MAX_IMAGE_SIDE });
      else ctx.resize({ height: MAX_IMAGE_SIDE });
      const ref = await ctx.renderAsync();
      const out = await ref.saveAsync({ compress: 0.8, format: SaveFormat.JPEG, base64: true });
      if (out.base64) return { uri: out.uri, base64: out.base64, width: out.width, height: out.height };
    } catch {
      /* fall back to the original image */
    }
  }
  if (!a.base64) throw new Error('Could not read the image. Please try another photo.');
  const b64 = a.base64.includes(',') ? a.base64.split(',')[1] : a.base64; // web returns a data URL
  return { uri: a.uri, base64: b64, width: a.width, height: a.height };
}

/** Current GPS position (for geofenced sessions). */
export async function getLocation(): Promise<{ latitude: number; longitude: number; accuracy: number | null }> {
  const p = await Location.requestForegroundPermissionsAsync();
  if (!p.granted) throw new Error('Location permission is required for geofenced attendance.');
  const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
  return { latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: pos.coords.accuracy };
}
