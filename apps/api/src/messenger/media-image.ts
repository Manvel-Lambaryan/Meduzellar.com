import type sharpLibrary from 'sharp';
import type { SharpOptions } from 'sharp';
import { MalformedMedia } from './media-probe.js';
import { mediaLimits } from './media-types.js';

/**
 * Pictures are decoded and written anew (MA-DEC-038). What people see has the right
 * orientation and no EXIF, GPS, XMP, comments or embedded profile data, and cannot carry
 * anything hidden behind the pixels.
 */

/**
 * Loaded on first use: the native library is not part of the hosted API, where media is off.
 * Only the four accepted formats can be opened, whatever the bytes pretend to be.
 */
let loading: Promise<typeof sharpLibrary> | undefined;
function library(): Promise<typeof sharpLibrary> {
  loading ??= import('sharp').then((module) => {
    const sharp = module.default;
    sharp.block({ operation: ['VipsForeignLoad'] });
    sharp.unblock({
      operation: [
        'VipsForeignLoadJpegBuffer',
        'VipsForeignLoadPngBuffer',
        'VipsForeignLoadWebpBuffer',
        'VipsForeignLoadNsgifBuffer',
      ],
    });
    sharp.concurrency(1);
    sharp.cache(false);
    return sharp;
  });
  return loading;
}

const timeoutSeconds = 20;

export type ProcessedImage = {
  display: Buffer;
  mimeType: 'image/jpeg' | 'image/webp';
  extension: 'jpg' | 'webp';
  width: number;
  height: number;
  animated: boolean;
  thumbnail: Buffer;
};

export async function processImage(input: Buffer): Promise<ProcessedImage> {
  const sharp = await library();
  const options: SharpOptions = {
    limitInputPixels: mediaLimits.imagePixels,
    // Damaged files fail instead of showing half a picture.
    failOn: 'error',
    sequentialRead: true,
  };
  try {
    const source = await sharp(input, options).metadata();
    if (
      !source.width ||
      !source.height ||
      source.width > mediaLimits.imageSide ||
      source.height > mediaLimits.imageSide
    )
      throw new MalformedMedia('Picture is too large');
    const frames = source.pages ?? 1;
    const animated =
      frames > 1 && source.width * source.height * frames <= mediaLimits.animationPixels;
    const side = animated ? 1024 : mediaLimits.previewSide;
    const pipeline = sharp(input, {
      ...options,
      animated,
      ...(animated ? { limitInputPixels: mediaLimits.animationPixels } : {}),
    })
      .timeout({ seconds: timeoutSeconds })
      // Turns the picture the way its EXIF orientation says, which is then dropped.
      .autoOrient()
      .resize({ width: side, height: side, fit: 'inside', withoutEnlargement: true })
      .toColourspace('srgb');
    const transparent = source.hasAlpha && !(await sharp(input, options).stats()).isOpaque;
    const encoded =
      animated || transparent
        ? pipeline.webp({ quality: 84, effort: animated ? 2 : 4 })
        : pipeline.flatten({ background: '#ffffff' }).jpeg({ quality: 84, mozjpeg: true });
    const { data, info } = await encoded.toBuffer({ resolveWithObject: true });
    const thumbnail = await sharp(input, options)
      .timeout({ seconds: timeoutSeconds })
      .autoOrient()
      .resize({
        width: mediaLimits.thumbnailSide,
        height: mediaLimits.thumbnailSide,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .toColourspace('srgb')
      .webp({ quality: 76 })
      .toBuffer();
    return {
      display: data,
      mimeType: animated || transparent ? 'image/webp' : 'image/jpeg',
      extension: animated || transparent ? 'webp' : 'jpg',
      width: info.width,
      height: info.pageHeight ?? info.height,
      animated,
      thumbnail,
    };
  } catch (error) {
    if (error instanceof MalformedMedia) throw error;
    // The library's messages may name details of the file: they stay here.
    throw new MalformedMedia('Picture cannot be read');
  }
}

/** The still picture the sender's browser took from a video, written anew. */
export async function processPoster(input: Buffer): Promise<Buffer> {
  const { thumbnail } = await processImage(input);
  return thumbnail;
}
