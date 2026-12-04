import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL ||
  "https://dihqttparfhiodwppsco.supabase.co";

const SUPABASE_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  "sb_publishable_7NV7M1N--rG1oDeHwo8Ojw_xLQ9NuV7";

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

export interface ScanUploadMetadata {
  deviceId?: string;
  language: string;
  lightAngle: number;
  corners: { x: number; y: number }[];
  brailleResult?: string;
  translationResult?: string;
}

export interface ScanSession {
  userFolder: string;
  extractionFolder: string;
  metaPath: string;
  payload: any;
}

/**
 * Finds the next sequential extraction number across both legacy ("Extraction N")
 * and timestamped ("YYYY-MM-DD_HH-mm-ss_Extraction-N") folders.
 */
async function getNextExtractionNumber(userFolder: string): Promise<number> {
  try {
    const { data, error } = await supabase.storage
      .from("braille-uploads")
      .list(userFolder, { limit: 1000 });

    if (error || !data) return 1;

    let maxNum = 0;
    for (const item of data) {
      const match = item.name.match(/Extraction[-_\s]+(\d+)$/i);
      if (match) {
        const n = parseInt(match[1], 10);
        if (n > maxNum) maxNum = n;
      }
    }
    return maxNum + 1;
  } catch {
    return 1;
  }
}

/**
 * Formats an ISO date into "YYYY-MM-DD_HH-mm-ss" (UTC) for chronological sorting.
 */
function formatTimestampForFolder(date: Date = new Date()): string {
  return date.toISOString().slice(0, 19).replace("T", "_").replace(/:/g, "-");
}

/**
 * Converts a base64 data URI (e.g. "data:image/jpeg;base64,...") into a Blob + extension.
 */
function dataUrlToBlob(dataUrl: string): { blob: Blob; ext: string; mimeType: string } | null {
  try {
    let mimeType = "image/jpeg";
    let base64Data = dataUrl;

    const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (match) {
      mimeType = match[1];
      base64Data = match[2];
    }

    const byteString = atob(base64Data);
    const bytes = new Uint8Array(byteString.length);
    for (let i = 0; i < byteString.length; i++) {
      bytes[i] = byteString.charCodeAt(i);
    }

    const extMap: Record<string, string> = {
      "image/png": "png",
      "image/webp": "webp",
      "image/jpeg": "jpg",
      "image/jpg": "jpg",
    };
    const ext = extMap[mimeType.toLowerCase()] || "jpg";

    return {
      blob: new Blob([bytes], { type: mimeType }),
      ext,
      mimeType,
    };
  } catch {
    return null;
  }
}

/**
 * Uploads initial scan image + starting metadata into "users/<deviceId>/Extraction N/".
 * Returns a ScanSession object so overlay, results, and final metadata can be added once processing finishes.
 */
export async function saveUserScanToSupabase(
  file: File,
  meta: ScanUploadMetadata
): Promise<ScanSession | null> {
  try {
    const fileExt = (file.name.split(".").pop() || "jpg").toLowerCase();

    // Clean user device directory name: e.g. "users/dev_32ffade6-2a8f-4afd-81f2-9a583c2d7b62"
    const userFolder = meta.deviceId
      ? `users/${meta.deviceId.replace(/[^a-zA-Z0-9_-]/g, "_")}`
      : "users/anonymous";

    const now = new Date();
    const extractionNumber = await getNextExtractionNumber(userFolder);
    const timePrefix = formatTimestampForFolder(now);
    const extractionFolder = `${userFolder}/${timePrefix}_Extraction-${extractionNumber}`;

    const imagePath = `${extractionFolder}/scan.${fileExt}`;
    const metaPath = `${extractionFolder}/metadata.json`;

    // 1. Upload original image to 'braille-uploads' bucket
    const { error: uploadError } = await supabase.storage
      .from("braille-uploads")
      .upload(imagePath, file, {
        cacheControl: "3600",
        upsert: true,
        contentType: file.type || "image/jpeg",
      });

    if (uploadError) {
      console.warn("[Supabase] Image upload notice:", uploadError.message);
      return null;
    }

    // 2. Upload initial metadata JSON
    const payload = {
      extractionNumber,
      extractionFolder,
      imagePath,
      fileName: file.name,
      fileSize: file.size,
      uploadedAt: new Date().toISOString(),
      deviceId: meta.deviceId || "unknown",
      language: meta.language,
      lightAngle: meta.lightAngle,
      corners: meta.corners,
      results: {
        braille: meta.brailleResult ? meta.brailleResult.split("\n") : [],
        translation: meta.translationResult ? meta.translationResult.split("\n") : [],
      },
    };

    const metaBlob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });

    await supabase.storage
      .from("braille-uploads")
      .upload(metaPath, metaBlob, {
        cacheControl: "3600",
        upsert: true,
        contentType: "application/json",
      });

    return { userFolder, extractionFolder, metaPath, payload };
  } catch (err) {
    console.warn("[Supabase] Non-blocking scan save error:", err);
    return null;
  }
}

/**
 * Completes the Extraction N folder by saving:
 *  - overlay.<ext> (processed image with detected boxes)
 *  - result.txt    (UTF-8 Braille + translation output)
 *  - metadata.json (updated with final results & overlay path)
 */
export async function updateScanResultsInSupabase(
  session: ScanSession,
  braille: string,
  translation: string,
  overlayDataUrl?: string | null
) {
  try {
    const cleanBraille = braille || "";
    const cleanTranslation = translation || "";

    const uploadTasks: Promise<unknown>[] = [];

    // 1. Upload processed overlay image with detected boxes (4th element)
    if (overlayDataUrl) {
      const converted = dataUrlToBlob(overlayDataUrl);
      if (converted) {
        const overlayPath = `${session.extractionFolder}/overlay.${converted.ext}`;
        session.payload.overlayPath = overlayPath;

        uploadTasks.push(
          supabase.storage
            .from("braille-uploads")
            .upload(overlayPath, converted.blob, {
              cacheControl: "3600",
              upsert: true,
              contentType: converted.mimeType,
            })
        );
      }
    }

    // 2. Update metadata.json with final line-by-line results
    session.payload.results = {
      braille: cleanBraille.split("\n"),
      translation: cleanTranslation.split("\n"),
    };

    const updatedBlob = new Blob([JSON.stringify(session.payload, null, 2)], {
      type: "application/json",
    });

    uploadTasks.push(
      supabase.storage
        .from("braille-uploads")
        .upload(session.metaPath, updatedBlob, {
          cacheControl: "3600",
          upsert: true,
          contentType: "application/json",
        })
    );

    // 3. Save clean readable result.txt (UTF-8 with BOM for proper encoding)
    const combinedText = `=== BRAILLE OUTPUT ===\n${cleanBraille}\n\n=== TRANSLATION (${session.payload.language || "text"}) ===\n${cleanTranslation}\n`;
    const txtPath = `${session.extractionFolder}/result.txt`;
    const txtBlob = new Blob([new Uint8Array([0xef, 0xbb, 0xbf]), combinedText], {
      type: "text/plain;charset=utf-8",
    });

    uploadTasks.push(
      supabase.storage
        .from("braille-uploads")
        .upload(txtPath, txtBlob, {
          cacheControl: "3600",
          upsert: true,
          contentType: "text/plain; charset=utf-8",
        })
    );

    await Promise.all(uploadTasks);
  } catch (err) {
    console.warn("[Supabase] Non-blocking results save error:", err);
  }
}
