export interface DriveUploadedFileResult {
  driveFileId: string;
  driveFolderId: string;
  webViewLink: string;
  webContentLink: string;
  name: string;
  mimeType: string;
  size: number;
}

const DRIVE_FILES_API = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_RESUMABLE_UPLOAD_API =
  'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,mimeType,size,webViewLink,webContentLink';

function escapeDriveQueryValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

/**
 * Finds or creates a dedicated Google Drive folder named "KitPlan - <WorkspaceName>"
 * using the least-privilege drive.file scope.
 */
export async function ensureWorkspaceDriveFolder(
  accessToken: string,
  workspaceName: string
): Promise<string> {
  const folderName = `KitPlan - ${workspaceName.trim() || 'Workspace'}`;
  const q = `mimeType='application/vnd.google-apps.folder' and name='${escapeDriveQueryValue(
    folderName
  )}' and trashed=false`;

  const searchUrl = `${DRIVE_FILES_API}?q=${encodeURIComponent(
    q
  )}&fields=files(id,name)&pageSize=5`;

  const searchRes = await fetch(searchUrl, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (searchRes.status === 401) {
    throw new Error('DRIVE_AUTH_EXPIRED');
  }
  if (!searchRes.ok) {
    throw new Error('Could not query Google Drive folders.');
  }

  const searchData = (await searchRes.json()) as {
    files?: Array<{ id: string; name: string }>;
  };
  const existing = searchData.files?.[0];
  if (existing?.id) {
    return existing.id;
  }

  const createRes = await fetch(DRIVE_FILES_API, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: folderName,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });

  if (createRes.status === 401) {
    throw new Error('DRIVE_AUTH_EXPIRED');
  }
  if (!createRes.ok) {
    throw new Error('Failed to create workspace folder in Google Drive.');
  }

  const created = (await createRes.json()) as { id: string };
  if (!created?.id) {
    throw new Error('Google Drive did not return a folder ID.');
  }
  return created.id;
}

/**
 * Uploads any file via Google Drive Resumable Upload API into the workspace's dedicated folder,
 * configures anyone-with-link reader sharing for workspace teammates, and returns Drive links.
 */
export async function uploadFileToGoogleDrive(
  accessToken: string,
  file: File,
  workspaceName: string,
  onProgress?: (percent: number) => void
): Promise<DriveUploadedFileResult> {
  const driveFolderId = await ensureWorkspaceDriveFolder(
    accessToken,
    workspaceName
  );
  const mimeType = file.type || 'application/octet-stream';

  const initRes = await fetch(DRIVE_RESUMABLE_UPLOAD_API, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': mimeType,
      'X-Upload-Content-Length': String(file.size || 0),
    },
    body: JSON.stringify({
      name: file.name,
      mimeType,
      parents: [driveFolderId],
    }),
  });

  if (initRes.status === 401) {
    throw new Error('DRIVE_AUTH_EXPIRED');
  }
  if (!initRes.ok) {
    throw new Error('Failed to initialize Google Drive upload session.');
  }

  const uploadUrl = initRes.headers.get('Location');
  if (!uploadUrl) {
    throw new Error('Google Drive did not provide a resumable upload URI.');
  }

  const uploadedMeta = await new Promise<{
    id: string;
    name?: string;
    mimeType?: string;
    size?: string;
    webViewLink?: string;
    webContentLink?: string;
  }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl, true);
    xhr.setRequestHeader('Content-Type', mimeType);

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        onProgress?.(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
      }
    };

    xhr.onload = () => {
      if (xhr.status === 401) {
        reject(new Error('DRIVE_AUTH_EXPIRED'));
        return;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText));
        } catch {
          reject(new Error('Invalid response from Google Drive upload.'));
        }
      } else {
        reject(new Error(`Google Drive upload failed (${xhr.status}).`));
      }
    };

    xhr.onerror = () => {
      reject(new Error('Network error during Google Drive upload.'));
    };

    xhr.send(file);
  });

  onProgress?.(100);

  // Configure teammate link-sharing permission (anyone with link can view/download)
  try {
    await fetch(`${DRIVE_FILES_API}/${encodeURIComponent(uploadedMeta.id)}/permissions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        role: 'reader',
        type: 'anyone',
      }),
    });
  } catch {
    // Permission grant is best-effort if restricted by Google Workspace domain policy
  }

  // Re-fetch file links after permission update
  let webViewLink =
    uploadedMeta.webViewLink ||
    `https://drive.google.com/file/d/${uploadedMeta.id}/view`;
  let webContentLink =
    uploadedMeta.webContentLink ||
    `https://drive.google.com/uc?export=download&id=${uploadedMeta.id}`;

  try {
    const metaRes = await fetch(
      `${DRIVE_FILES_API}/${encodeURIComponent(
        uploadedMeta.id
      )}?fields=id,name,mimeType,size,webViewLink,webContentLink`,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      }
    );
    if (metaRes.ok) {
      const fresh = (await metaRes.json()) as {
        webViewLink?: string;
        webContentLink?: string;
      };
      if (fresh.webViewLink) webViewLink = fresh.webViewLink;
      if (fresh.webContentLink) webContentLink = fresh.webContentLink;
    }
  } catch {
    // Keep default Drive URLs
  }

  return {
    driveFileId: uploadedMeta.id,
    driveFolderId,
    webViewLink,
    webContentLink,
    name: uploadedMeta.name || file.name,
    mimeType: uploadedMeta.mimeType || mimeType,
    size: Number(uploadedMeta.size || file.size || 0),
  };
}

export async function downloadGoogleDriveFileBlob(
  accessToken: string,
  driveFileId: string
): Promise<Blob> {
  const res = await fetch(
    `${DRIVE_FILES_API}/${encodeURIComponent(driveFileId)}?alt=media`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );
  if (res.status === 401) {
    throw new Error('DRIVE_AUTH_EXPIRED');
  }
  if (!res.ok) {
    throw new Error('Could not download file from Google Drive.');
  }
  return res.blob();
}

export async function deleteGoogleDriveFile(
  accessToken: string,
  driveFileId: string
): Promise<void> {
  const res = await fetch(
    `${DRIVE_FILES_API}/${encodeURIComponent(driveFileId)}`,
    {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );
  if (res.status === 401) {
    throw new Error('DRIVE_AUTH_EXPIRED');
  }
  if (!res.ok && res.status !== 404) {
    throw new Error('Failed to delete file from Google Drive.');
  }
}
