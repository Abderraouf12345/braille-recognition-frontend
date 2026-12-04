import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";

export interface ExtractionFiles {
  folderName: string;
  extractionNumber: number;
  timestampLabel: string | null;
  scanUrl: string | null;
  overlayUrl: string | null;
  resultUrl: string | null;
  metadataUrl: string | null;
}

function parseExtractionInfo(folderName: string): {
  extractionNumber: number;
  timestampLabel: string | null;
} {
  const numMatch = folderName.match(/Extraction[-_\s]+(\d+)$/i);
  const extractionNumber = numMatch ? parseInt(numMatch[1], 10) : 0;

  const tsMatch = folderName.match(/^(\d{4}-\d{2}-\d{2})_(\d{2})-(\d{2})-(\d{2})_/);
  const timestampLabel = tsMatch
    ? `${tsMatch[1]} ${tsMatch[2]}:${tsMatch[3]}:${tsMatch[4]} UTC`
    : null;

  return { extractionNumber, timestampLabel };
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const key = searchParams.get("key") || request.headers.get("x-admin-key");
    const configuredKey = process.env.ADMIN_SECRET_KEY || "braille2026";

    if (key !== configuredKey) {
      return NextResponse.json({ error: "Unauthorized: Invalid admin key" }, { status: 401 });
    }

    const deviceId = searchParams.get("deviceId") || "";
    const cleanDevId = deviceId.replace(/[^a-zA-Z0-9_-]/g, "_");
    if (!cleanDevId) {
      return NextResponse.json({ error: "Missing deviceId" }, { status: 400 });
    }

    const userFolder = `users/${cleanDevId}`;
    const { data: folders, error: listErr } = await supabase.storage
      .from("braille-uploads")
      .list(userFolder, { limit: 1000 });

    if (listErr) {
      return NextResponse.json({ error: listErr.message }, { status: 500 });
    }

    const extractionFolders = (folders || [])
      .filter((f) => /Extraction[-_\s]+\d+$/i.test(f.name))
      .map((f) => ({
        folderName: f.name,
        ...parseExtractionInfo(f.name),
      }))
      // Sort newest first (highest extractionNumber first)
      .sort((a, b) => b.extractionNumber - a.extractionNumber);

    const extractions: ExtractionFiles[] = await Promise.all(
      extractionFolders.map(async (item) => {
        const folderPath = `${userFolder}/${item.folderName}`;
        const { data: files } = await supabase.storage
          .from("braille-uploads")
          .list(folderPath, { limit: 20 });

        const fileNames = (files || []).map((f) => f.name);

        const scanFile = fileNames.find((n) => /^scan\./i.test(n));
        const overlayFile = fileNames.find((n) => /^overlay\./i.test(n));
        const resultFile = fileNames.find((n) => /^result\.txt$/i.test(n));
        const metaFile = fileNames.find((n) => /^metadata\.json$/i.test(n));

        const urlFor = (name?: string) =>
          name
            ? supabase.storage
                .from("braille-uploads")
                .getPublicUrl(`${folderPath}/${name}`).data.publicUrl
            : null;

        return {
          folderName: item.folderName,
          extractionNumber: item.extractionNumber,
          timestampLabel: item.timestampLabel,
          scanUrl: urlFor(scanFile),
          overlayUrl: urlFor(overlayFile),
          resultUrl: urlFor(resultFile),
          metadataUrl: urlFor(metaFile),
        };
      })
    );

    return NextResponse.json({
      deviceId: cleanDevId,
      extractions,
    });
  } catch (error: any) {
    console.error("Error in /api/admin/extractions:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
