import { basename, dirname, join, resolve } from 'node:path';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { ArtifactError } from './errors.ts';
import type { Asset } from './schema.ts';

export const cachePath = (root: string) => join(root, '.artifact-cache');
export const assetPath = (root: string, hash: string) => join(root, 'assets', hash);

async function fileHash(file: Bun.BunFile) {
  const hasher = new Bun.CryptoHasher('sha256');
  for await (const chunk of file.stream()) hasher.update(chunk);
  return hasher.digest('hex');
}

// Scope the hash cache to a single command. Different IDs may share one original.
export function originalVerifier(root: string) {
  const hashes = new Map<string, Promise<string>>();
  return async ({ id, name, hash, bytes }: Asset) => {
    const path = assetPath(root, hash);
    const details = { id, name, path };
    try {
      const info = await stat(path);
      if (info.isFile()) {
        if (info.size === bytes && bytes > 0) {
          let digest = hashes.get(hash);
          if (!digest) {
            digest = fileHash(Bun.file(path));
            hashes.set(hash, digest);
          }
          if ((await digest) === hash) return path;
        }
        throw new ArtifactError('ASSET_CORRUPT', 'Original media does not match its size or SHA-256.', {
          ...details,
          expectedBytes: bytes,
          actualBytes: info.size,
          hash,
        });
      }
    } catch (error) {
      if (error instanceof ArtifactError) throw error;
      const { code } = error as NodeJS.ErrnoException;
      if (code !== 'ENOENT' && code !== 'ENOTDIR')
        throw new ArtifactError('ASSET_UNREADABLE', (error as Error).message, details);
    }
    throw new ArtifactError('ASSET_MISSING', 'Original media is missing.', details);
  };
}

function tool(name: 'ffmpeg' | 'ffprobe'): string {
  const override = Bun.env[`ARTIFACT_${name.toUpperCase()}`];
  const bundled = Bun.which(join(dirname(process.execPath), name));
  const path = override ?? bundled ?? Bun.which(name);
  if (!path) throw new ArtifactError('MEDIA_TOOL_MISSING', `Could not find ${name}.`, { tool: name });
  return path;
}

export function mediaCommand(name: 'ffmpeg' | 'ffprobe', args: string[], input?: Uint8Array) {
  return mediaOutput(name, args, (stream) => Bun.readableStreamToText(stream), input);
}

export async function mediaOutput<T>(
  name: 'ffmpeg' | 'ffprobe',
  args: string[],
  read: (stream: ReadableStream<Uint8Array>) => Promise<T>,
  input?: Uint8Array,
) {
  const child = Bun.spawn([tool(name), ...args], {
    stdout: 'pipe',
    stderr: 'pipe',
    stdin: input ?? 'ignore',
  });
  const [output, error, status] = await Promise.all([
    read(child.stdout),
    Bun.readableStreamToText(child.stderr),
    child.exited,
  ]);
  if (status !== 0)
    throw new ArtifactError('MEDIA_ERROR', error.trim() || `${name} exited with ${status}.`, { tool: name });
  return output;
}

async function download(source: string): Promise<Response> {
  let url = new URL(source);
  for (let count = 0; count <= 5; count++) {
    if (url.protocol !== 'https:' || url.username || url.password) break;
    const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(60000) });
    if (response.ok && response.body) return response;
    const next = response.headers.get('location');
    if (response.status < 300 || response.status >= 400 || !next) {
      throw new ArtifactError('MEDIA_DOWNLOAD_FAILED', 'Media server did not return a file.', {
        status: response.status,
      });
    }
    await response.body?.cancel();
    url = new URL(next, url);
  }
  throw new ArtifactError('MEDIA_DOWNLOAD_FAILED', 'Use a direct HTTPS link with HTTPS redirects.');
}

type StreamInfo = {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  duration?: string;
  disposition?: { attached_pic?: number };
  side_data_list?: { rotation?: number }[];
};
type Probe = { streams: StreamInfo[]; format: { format_name?: string; duration?: string } };

async function probe(path: string) {
  const result = JSON.parse(
    await mediaCommand('ffprobe', [
      '-v',
      'error',
      '-protocol_whitelist',
      'file,pipe',
      '-show_streams',
      '-show_format',
      '-of',
      'json',
      path,
    ]),
  ) as Probe;
  const stream = result.streams.find(
    (item) => item.codec_type === 'video' && !item.disposition?.attached_pic,
  );
  if (!stream?.width || !stream.height)
    throw new ArtifactError('MEDIA_FORMAT', 'File must contain an image or a video.');
  const format = result.format.format_name ?? '';
  const duration = Number(result.format.duration ?? stream.duration);
  const still = /(?:_pipe$|^image2$|^gif$|^apng$)/.test(format) || !Number.isFinite(duration);
  const sideways = stream.side_data_list?.some((data) => Math.abs((data.rotation ?? 0) % 180) === 90);
  const width = sideways ? stream.height : stream.width;
  const height = sideways ? stream.width : stream.height;
  return still
    ? { kind: 'image' as const, width, height }
    : { kind: 'video' as const, width, height, durationMs: Math.round(duration * 1000) };
}

export async function stageAsset(
  root: string,
  source: string,
  input: () => ReadableStream<Uint8Array>,
  id: string = crypto.randomUUID(),
) {
  const staging = join(cachePath(root), `import-${crypto.randomUUID()}`);
  await mkdir(cachePath(root), { recursive: true });
  try {
    let name: string;
    if (source === '-') {
      name = 'stdin';
      await Bun.write(staging, input());
    } else if (/^[A-Za-z][A-Za-z+.-]*:\/\//.test(source)) {
      const response = await download(source);
      name = basename(new URL(source).pathname) || 'download';
      await Bun.write(staging, response);
    } else {
      const file = Bun.file(resolve(source));
      if (!(await file.exists()))
        throw new ArtifactError('INPUT_NOT_FOUND', 'Media file does not exist.', { source });
      name = basename(source);
      await Bun.write(staging, file);
    }
    const file = Bun.file(staging);
    if (!file.size) throw new ArtifactError('MEDIA_FORMAT', 'Media file is empty.');
    let metadata: Awaited<ReturnType<typeof probe>>;
    try {
      const { width, height, format } = await file.image().metadata();
      metadata = format === 'gif' ? await probe(staging) : { kind: 'image', width, height };
    } catch (error) {
      if (error instanceof ArtifactError) throw error;
      metadata = await probe(staging);
    }
    const hash = await fileHash(file);
    const bytes = file.size;
    const asset: Asset = { id, hash, name, bytes, ...metadata };
    return { asset, staging };
  } catch (error) {
    await rm(staging, { force: true });
    if (error instanceof ArtifactError) throw error;
    throw new ArtifactError('MEDIA_IMPORT_FAILED', (error as Error).message, { id });
  }
}

export type PreparedAsset = {
  path: string;
  extension: 'webp' | 'webm';
  mime: string;
  width: number;
  height: number;
};

export async function prepareAsset(
  root: string,
  asset: Asset,
  lossless = false,
  verify = originalVerifier(root),
): Promise<PreparedAsset> {
  const original = await verify(asset);
  const image = asset.kind === 'image';
  const extension = image ? 'webp' : 'webm';
  const path = join(cachePath(root), `v1-${asset.hash}${image && lossless ? '-lossless' : ''}.${extension}`);
  await mkdir(cachePath(root), { recursive: true });
  if (!(await Bun.file(path).exists())) {
    const staging = `${path}.${crypto.randomUUID()}.${extension}`;
    try {
      if (image) {
        const info = await Bun.file(original)
          .image()
          .metadata()
          .catch(() => undefined);
        try {
          if (!info || info.format === 'gif') throw new Error('Use FFmpeg for this format.');
          await Bun.file(original)
            .image()
            .webp({ lossless: lossless || info.format === 'png', quality: 85 })
            .write(staging);
        } catch {
          const args = ['-nostdin', '-v', 'error', '-protocol_whitelist', 'file,pipe', '-i', original];
          if (info?.format === 'gif') {
            await mediaCommand('ffmpeg', [
              ...args,
              '-an',
              '-c:v',
              'libwebp_anim',
              '-lossless',
              lossless ? '1' : '0',
              '-quality',
              '85',
              '-loop',
              '0',
              staging,
            ]);
          } else {
            const png = `${staging}.png`;
            try {
              await mediaCommand('ffmpeg', [...args, '-frames:v', '1', png]);
              await Bun.file(png).image().webp({ lossless: true }).write(staging);
            } finally {
              await rm(png, { force: true });
            }
          }
        }
      } else {
        await mediaCommand('ffmpeg', [
          '-nostdin',
          '-v',
          'error',
          '-protocol_whitelist',
          'file,pipe',
          '-i',
          original,
          '-map',
          '0:V:0',
          '-map',
          '0:a:0?',
          '-map_metadata',
          '-1',
          '-vf',
          'pad=ceil(iw/2)*2:ceil(ih/2)*2',
          '-pix_fmt',
          'yuv420p',
          '-c:v',
          'libvpx-vp9',
          '-crf',
          '31',
          '-b:v',
          '0',
          '-row-mt',
          '1',
          '-c:a',
          'libopus',
          '-ac',
          '2',
          staging,
        ]);
      }
      await rename(staging, path);
    } catch (error) {
      throw new ArtifactError('MEDIA_CONVERSION_FAILED', (error as Error).message, {
        id: asset.id,
        name: asset.name,
      });
    } finally {
      await rm(staging, { force: true });
    }
  }
  // The encoded still may be autorotated, so use its actual dimensions for overlays.
  const dimensions = image
    ? await Bun.file(path)
        .image()
        .metadata()
        .catch(() => asset)
    : asset;
  return {
    path,
    extension,
    mime: image ? 'image/webp' : 'video/webm',
    width: dimensions.width,
    height: dimensions.height,
  };
}
