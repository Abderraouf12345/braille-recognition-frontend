/**
 * Client-side image optimization & TIFF decoding utility.
 * - Decodes TIFF files in the browser via `utif` (since Chrome/Edge/Firefox do not
 *   natively render TIFF in <img> tags) and converts them to JPEG.
 * - Automatically resizes and compresses high-resolution photos (e.g. 10MB+ phone shots)
 *   so they stay safely under Vercel's 4.5 MB request body limit, while preserving high
 *   visual clarity for Braille character detection.
 */

export function isTiffFile(file: File): boolean {
  return (
    file.type.toLowerCase().includes("tiff") ||
    /\.tiff?$/i.test(file.name)
  );
}

function getScaledDimensions(
  width: number,
  height: number,
  maxDimension: number
): { width: number; height: number } {
  if (width <= maxDimension && height <= maxDimension) {
    return { width, height };
  }
  if (width > height) {
    return {
      width: maxDimension,
      height: Math.round((height * maxDimension) / width),
    };
  }
  return {
    width: Math.round((width * maxDimension) / height),
    height: maxDimension,
  };
}

function canvasToJpegFile(
  canvas: HTMLCanvasElement,
  originalFile: File
): Promise<File> {
  let quality = 0.88;
  if (originalFile.size > 8 * 1024 * 1024) {
    quality = 0.82;
  }

  return new Promise((resolve) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          resolve(originalFile);
          return;
        }
        const safeFileName =
          originalFile.name.replace(/\.[^/.]+$/, "") + ".jpg";
        resolve(
          new File([blob], safeFileName, {
            type: "image/jpeg",
            lastModified: Date.now(),
          })
        );
      },
      "image/jpeg",
      quality
    );
  });
}

async function decodeTiffToJpegFile(
  file: File,
  maxDimension: number
): Promise<File> {
  const utifMod = await import("utif");
  const UTIF = utifMod.default ?? utifMod;

  const buffer = await file.arrayBuffer();
  const ifds = UTIF.decode(buffer);
  if (!ifds || ifds.length === 0) {
    return file;
  }

  const firstPage = ifds[0];
  UTIF.decodeImage(buffer, firstPage);
  const rgba = UTIF.toRGBA8(firstPage);
  const srcWidth = firstPage.width;
  const srcHeight = firstPage.height;

  if (!srcWidth || !srcHeight) {
    return file;
  }

  const srcCanvas = document.createElement("canvas");
  srcCanvas.width = srcWidth;
  srcCanvas.height = srcHeight;
  const srcCtx = srcCanvas.getContext("2d");
  if (!srcCtx) {
    return file;
  }

  const imageData = new ImageData(
    new Uint8ClampedArray(rgba),
    srcWidth,
    srcHeight
  );
  srcCtx.putImageData(imageData, 0, 0);

  const { width, height } = getScaledDimensions(
    srcWidth,
    srcHeight,
    maxDimension
  );
  const outCanvas = document.createElement("canvas");
  outCanvas.width = width;
  outCanvas.height = height;
  const outCtx = outCanvas.getContext("2d");
  if (!outCtx) {
    return file;
  }

  outCtx.fillStyle = "#FFFFFF";
  outCtx.fillRect(0, 0, width, height);
  outCtx.drawImage(srcCanvas, 0, 0, width, height);

  return canvasToJpegFile(outCanvas, file);
}

export async function optimizeImageForUpload(
  file: File,
  maxDimension = 2048,
  targetMaxBytes = 3.5 * 1024 * 1024 // 3.5 MB max target
): Promise<File> {
  // Decode TIFF in browser so Chrome, Edge, and Firefox can preview & process it
  if (isTiffFile(file)) {
    try {
      return await decodeTiffToJpegFile(file, maxDimension);
    } catch {
      return file;
    }
  }

  // If the file is already small (under 2.5 MB) and standard format, keep original
  if (file.size <= 2.5 * 1024 * 1024) {
    return file;
  }

  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);

    img.onload = async () => {
      URL.revokeObjectURL(url);

      const { width, height } = getScaledDimensions(
        img.width,
        img.height,
        maxDimension
      );

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;

      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(file);
        return;
      }

      // Fill white background for transparency handling
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);

      resolve(await canvasToJpegFile(canvas, file));
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(file); // fallback to original file if loading fails
    };

    img.src = url;
  });
}
