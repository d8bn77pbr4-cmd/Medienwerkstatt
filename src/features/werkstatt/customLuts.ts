import { cubeToRgba8, parseCube } from '../../domain/render/cube';
import type { PreviewLut } from './glPreview';

/**
 * Eigene LUTs der Clips für die Vorschau: lädt `LUTs/<Name>.cube` des Projekts einmal (Text → prüfen → RGBA8) und meldet
 * `onReady`, damit neu gezeichnet wird. Solange eine LUT lädt oder sich nicht laden lässt, bleibt das Bild ohne sie.
 */
export class CustomLutCache {
  private items = new Map<string, PreviewLut | 'loading' | 'failed'>();
  private disposed = false;

  constructor(
    private read: (path: string) => Promise<string | null>,
    private onReady: () => void,
  ) {}

  get(path: string): PreviewLut | null {
    const have = this.items.get(path);
    if (have === undefined) {
      this.items.set(path, 'loading');
      void this.load(path);
      return null;
    }
    return typeof have === 'string' ? null : have;
  }

  /** Verlorene oder geänderte Datei neu laden lassen. */
  forget(path: string): void {
    this.items.delete(path);
  }

  has(path: string): 'ready' | 'loading' | 'failed' | 'none' {
    const have = this.items.get(path);
    return have === undefined ? 'none' : typeof have === 'string' ? have : 'ready';
  }

  dispose(): void {
    this.disposed = true;
    this.items.clear();
  }

  private async load(path: string): Promise<void> {
    try {
      const text = await this.read(path);
      if (text === null) throw new Error('fehlt');
      const cube = parseCube(text);
      if (this.disposed) return;
      this.items.set(path, { key: path, size: cube.size, data: cubeToRgba8(cube), domMin: cube.domMin, domMax: cube.domMax });
    } catch {
      if (this.disposed) return;
      this.items.set(path, 'failed');
    }
    this.onReady();
  }
}
