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

  it('decouples photos via ProductPicture mappings and preserves shared files until the last reference is deleted', async () => {
    const mappings: Array<{ id: string; householdId: string; productId: string; fileName: string }> = [];
    const productPicturesRepository = {
      find: vi.fn().mockImplementation(async ({ where }: any) =>
        mappings.filter(
          (m) =>
            (!where?.productId || m.productId === where.productId) &&
            (!where?.fileName || m.fileName === where.fileName),
        ),
      ),
      create: vi.fn().mockImplementation((data: any) => ({ id: `map-${mappings.length + 1}`, ...data })),
      save: vi.fn().mockImplementation(async (items: any) => {
        const list = Array.isArray(items) ? items : [items];
        mappings.push(...list);
        return items;
      }),
      delete: vi.fn().mockImplementation(async ({ productId, fileName }: any) => {
        for (let i = mappings.length - 1; i >= 0; i--) {
          if (
            (!productId || mappings[i].productId === productId) &&
            (!fileName || mappings[i].fileName === fileName)
          ) {
            mappings.splice(i, 1);
          }
        }
      }),
    };

    const products: Record<string, any> = {
      'prod-1': { id: 'prod-1', householdId: 'hh-1', name: 'Original', pictureFileNames: [] as string[] },
    };
    const productsRepository = {
      findOne: vi.fn().mockImplementation(async ({ where }: any) => products[where.id] ?? null),
      create: vi.fn().mockImplementation((data: any) => ({ id: 'prod-2', ...data })),
      save: vi.fn().mockImplementation(async (p: any) => {
        products[p.id] = p;
        return p;
      }),
      delete: vi.fn().mockImplementation(async ({ id }: any) => {
        delete products[id];
      }),
    };
    const tombstonesRepository = {
      create: vi.fn().mockImplementation((d: any) => d),
      save: vi.fn().mockResolvedValue(undefined),
    };

    const service = new ProductsService(
      productsRepository as any,
      {} as any,
      {} as any,
      tombstonesRepository as any,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      productPicturesRepository as any,
    );

    const inputJpeg = await sharp({
      create: { width: 100, height: 100, channels: 3, background: { r: 255, g: 255, b: 0 } },
    })
      .jpeg()
      .toBuffer();

    const sharedFile = await service.saveProductPicture('prod-1', 'hh-1', inputJpeg);
    expect(existsSync(join(tempDir, 'products', sharedFile))).toBe(true);

    // Duplicate product referencing the same physical file
    const dup = await service.createProduct('hh-1', {
      name: 'Copy of Original',
      pictureFileNames: [sharedFile],
    });
    expect(mappings.filter((m) => m.fileName === sharedFile)).toHaveLength(2);

    // Calling ensurePictureMappings again is idempotent (no duplicate DB mapping)
    await service.ensurePictureMappings(dup.id, 'hh-1', [sharedFile]);
    expect(mappings.filter((m) => m.fileName === sharedFile)).toHaveLength(2);

    // Deleting the duplicate removes its mapping but keeps the shared file on disk
    await service.deleteProduct(dup.id, 'hh-1');
    expect(mappings.filter((m) => m.fileName === sharedFile)).toHaveLength(1);
    expect(existsSync(join(tempDir, 'products', sharedFile))).toBe(true);

    // Deleting the original removes the last mapping and unlinks the file from disk
    await service.deleteProduct('prod-1', 'hh-1');
    expect(mappings.filter((m) => m.fileName === sharedFile)).toHaveLength(0);
    expect(existsSync(join(tempDir, 'products', sharedFile))).toBe(false);
  });
});
