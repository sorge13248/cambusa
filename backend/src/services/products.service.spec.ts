import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProductsService } from './products.service.js';

describe('ProductsService.saveProductPicture', () => {
  let tempDir: string;
  const originalUploadsDir = process.env.UPLOADS_DIR;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'cambusa-products-pic-test-'));
    process.env.UPLOADS_DIR = tempDir;
  });

  afterEach(() => {
    process.env.UPLOADS_DIR = originalUploadsDir;
    if (existsSync(tempDir)) {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('applies EXIF orientation before resizing and saving as WebP', async () => {
    const product = {
      id: 'prod-1',
      householdId: 'hh-1',
      pictureFileNames: [],
    };
    const productsRepository = {
      findOne: vi.fn().mockResolvedValue(product),
      save: vi.fn().mockImplementation(async (p) => p),
    };
    const emptyRepo = {};

    const service = new ProductsService(
      productsRepository as any,
      emptyRepo as any,
      emptyRepo as any,
      emptyRepo as any,
    );

    // Create a 200x100 JPEG with EXIF Orientation = 6 (90 deg CW rotation needed to display upright as 100x200)
    const inputJpeg = await sharp({
      create: {
        width: 200,
        height: 100,
        channels: 3,
        background: { r: 255, g: 0, b: 0 },
      },
    })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();

    const fileName = await service.saveProductPicture('prod-1', 'hh-1', inputJpeg);
    expect(fileName).toMatch(/^prod-1-\d+\.webp$/);
    expect(product.pictureFileNames).toEqual([fileName]);

    const savedBuffer = await readFile(join(tempDir, 'products', fileName));
    const metadata = await sharp(savedBuffer).metadata();
    expect(metadata.format).toBe('webp');
    expect(metadata.width).toBe(100);
    expect(metadata.height).toBe(200);
  });

  it('applies explicit rotation on upload and rotates existing product picture in place', async () => {
    const product = {
      id: 'prod-2',
      householdId: 'hh-1',
      pictureFileNames: [] as string[],
    };
    const productsRepository = {
      findOne: vi.fn().mockResolvedValue(product),
      save: vi.fn().mockImplementation(async (p) => p),
    };
    const emptyRepo = {};

    const service = new ProductsService(
      productsRepository as any,
      emptyRepo as any,
      emptyRepo as any,
      emptyRepo as any,
    );

    const inputJpeg = await sharp({
      create: {
        width: 200,
        height: 100,
        channels: 3,
        background: { r: 0, g: 128, b: 255 },
      },
    })
      .jpeg()
      .toBuffer();

    // Upload with 90 deg rotation -> becomes 100x200
    const initialFileName = await service.saveProductPicture('prod-2', 'hh-1', inputJpeg, 90);
    const initialMeta = await sharp(await readFile(join(tempDir, 'products', initialFileName))).metadata();
    expect(initialMeta.width).toBe(100);
    expect(initialMeta.height).toBe(200);

    // Rotate existing picture by 90 deg -> becomes 200x100 with a new cache-busting filename
    const rotated = await service.rotateProductPicture('prod-2', 'hh-1', initialFileName, 90);
    expect(rotated.fileName).not.toBe(initialFileName);
    expect(rotated.pictures).toEqual([rotated.fileName]);
    expect(existsSync(join(tempDir, 'products', initialFileName))).toBe(false);

    const rotatedMeta = await sharp(await readFile(join(tempDir, 'products', rotated.fileName))).metadata();
    expect(rotatedMeta.format).toBe('webp');
    expect(rotatedMeta.width).toBe(200);
    expect(rotatedMeta.height).toBe(100);
  });
});
