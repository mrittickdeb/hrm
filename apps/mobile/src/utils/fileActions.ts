import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';
import { apiRequest } from '../services/apiClient';
import { API_BASE_URL } from '../config/apiConfig';
import { useAuthStore } from '../stores/authStore';

export async function downloadAndShareBinary(params: {
  apiPath: string;
  fileName: string;
  mimeType: string;
}): Promise<string> {
  const { accessToken } = useAuthStore.getState();
  const targetUri = `${FileSystem.cacheDirectory ?? ''}${params.fileName}`;

  const result = await FileSystem.downloadAsync(
    `${API_BASE_URL}${params.apiPath}`,
    targetUri,
    {
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
    },
  );

  if (result.status !== 200) {
    throw new Error(`Failed to download file (HTTP ${result.status})`);
  }

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(result.uri, {
      mimeType: params.mimeType,
      dialogTitle: params.fileName,
    });
  }
  return result.uri;
}

export async function pickAndUploadEmployeeDocument(params: {
  employeeId: string;
  docType: 'AADHAAR' | 'PAN' | 'PHOTO' | 'OFFER_LETTER' | 'EXPERIENCE' | 'EDUCATION' | 'BANK_PASSBOOK';
}): Promise<{ uploaded: boolean; fileName?: string }> {
  const picked = await DocumentPicker.getDocumentAsync({
    type: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
    copyToCacheDirectory: true,
  });

  if (picked.canceled || !picked.assets[0]) {
    return { uploaded: false };
  }

  const asset = picked.assets[0];
  const mimeType = (asset.mimeType ?? 'application/pdf') as
    | 'application/pdf'
    | 'image/jpeg'
    | 'image/png'
    | 'image/webp';
  const sizeBytes = asset.size ?? 1024;

  const presign = await apiRequest<{ key: string; uploadUrl: string }>('/files/presign-upload', {
    method: 'POST',
    body: {
      purpose: 'EMPLOYEE_DOC',
      fileName: asset.name,
      mimeType,
      sizeBytes,
      employeeId: params.employeeId,
    },
  });

  const uploadRes = await FileSystem.uploadAsync(presign.uploadUrl, asset.uri, {
    httpMethod: 'PUT',
    headers: { 'Content-Type': mimeType },
    uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
  });

  if (uploadRes.status < 200 || uploadRes.status >= 300) {
    throw new Error(`Object storage upload failed (HTTP ${uploadRes.status})`);
  }

  await apiRequest(`/employees/${params.employeeId}/documents`, {
    method: 'POST',
    body: {
      docType: params.docType,
      fileName: asset.name,
      storageKey: presign.key,
      mimeType,
      sizeBytes,
    },
  });

  return { uploaded: true, fileName: asset.name };
}
