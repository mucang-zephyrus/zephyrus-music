import { Howl } from 'howler';

import type { SongResult } from '@/types/music';

import {
  armHowlForAnalysis,
  disarmHowlAudio,
  isWebAnalysisPlatform,
  probeAnalysisCapability
} from './audioAnalysisGate';
import { iosAudioProtection } from './iosAudioProtection';

/**
 * iOS Safari 不做音频预加载:后台常驻的暂停 <audio> 元素会让系统媒体面板
 * 绑定到错误的元素(控制中心卡在暂停态、上下曲按钮失效)。
 * 播放全程只保留当前一个元素,切歌时旧元素已卸载,面板绑定即恢复正确。
 * 预取调用点(playlist.fetchSongs/smartMix)应以此函数做门控。
 */
export { isIosSafari } from '@/utils/platform';

export class AudioPreloadInvalidatedError extends Error {}

class PreloadService {
  private loadingPromises = new Map<SongResult['id'], { url: string; promise: Promise<Howl> }>();
  private preloadedSounds = new Map<SongResult['id'], { url: string; sound: Howl }>();

  /**
   * 加载并验证音频
   * 如果已经在加载中，返回现有的 Promise
   * 如果已经加载完成，返回缓存的 Howl 实例
   */
  public async load(song: SongResult): Promise<Howl> {
    if (!song || !song.id || !song.playMusicUrl) {
      throw new Error('无效的歌曲对象');
    }
    const { id, playMusicUrl: url } = song;

    // 1. 检查是否有正在进行的加载
    const pending = this.loadingPromises.get(id);
    if (pending?.url === url) return pending.promise;

    // 2. 检查是否有已完成的缓存
    const cached = this.peek(song);
    if (cached) return cached;

    // 3. 开始新的加载过程
    const promise = this._performLoad(song)
      .then((sound) => {
        if (this.loadingPromises.get(id)?.promise === promise) {
          this.preloadedSounds.get(id)?.sound.unload();
          this.preloadedSounds.set(id, { url, sound });
        } else {
          sound.unload();
          throw new AudioPreloadInvalidatedError('Audio preload was replaced or cleared');
        }
        return sound;
      })
      .finally(() => {
        if (this.loadingPromises.get(id)?.promise === promise) this.loadingPromises.delete(id);
      });
    this.loadingPromises.set(id, { url, promise });
    return promise;
  }

  /**
   * 执行实际的加载和验证逻辑
   */
  private async _performLoad(song: SongResult): Promise<Howl> {
    if (!song.playMusicUrl) {
      throw new Error('歌曲没有 URL');
    }

    // 创建初始音频实例
    const sound = await this._createSound(song.playMusicUrl);

    // 检查时长
    const duration = sound.duration();
    const expectedDuration = (song.dt || 0) / 1000;

    if (expectedDuration > 0 && duration > 0) {
      const durationDiff = Math.abs(duration - expectedDuration);
      // 如果实际时长远小于预期（可能是试听版），记录警告
      if (duration < expectedDuration * 0.5 && durationDiff > 10) {
        console.warn(
          `[PreloadService] 时长严重不足：实际 ${duration.toFixed(1)}s, 预期 ${expectedDuration.toFixed(1)}s (${song.name})，可能是试听版`
        );
        // 通过自定义事件通知上层，可用于后续自动切换音源
        window.dispatchEvent(
          new CustomEvent('audio-duration-mismatch', {
            detail: {
              songId: song.id,
              songName: song.name,
              actualDuration: duration,
              expectedDuration
            }
          })
        );
      } else if (durationDiff > 5) {
        console.warn(
          `[PreloadService] 时长差异警告：实际 ${duration.toFixed(1)}s, 预期 ${expectedDuration.toFixed(1)}s (${song.name})`
        );
      }
    }

    return sound;
  }

  private async _createSound(url: string): Promise<Howl> {
    // Howler 会从 URL 后缀推断格式；网关中转地址（/xxx/stream?url=<编码>）没有可识别的
    // 扩展名，Howler 判定「无编解码器支持」并直接抛错（任何请求都不发出）。
    // 这里从被中转的真实地址里解出扩展名，作为 format 提示传给 Howler。
    let formatHint: string[] | undefined;
    try {
      const parsed = new URL(url, window.location.origin);
      if (/\/stream$/.test(parsed.pathname)) {
        const target = parsed.searchParams.get('url') || '';
        const ext = /\.([a-z0-9]{2,5})(?:\?|$)/i.exec(target)?.[1]?.toLowerCase();
        // m4s（dash 分片）按 m4a 处理；其余（mp4/m4a/mp3/flac）原样
        if (ext) formatHint = [ext === 'm4s' ? 'm4a' : ext];
      }
    } catch {
      /* URL 解析失败则不提供提示 */
    }

    // 网页端先探测再构造：预载实例会被 consume() 直接交给播放主链路，
    // 必须与 audioService 用同一武装网关，否则复用时无法安全建图
    let armed = false;
    if (isWebAnalysisPlatform() && !iosAudioProtection.enabled) {
      armed = await probeAnalysisCapability(url);
    }
    return new Promise((resolve, reject) => {
      const sound = new Howl({
        src: [url],
        ...(formatHint ? { format: formatHint } : {}),
        html5: true,
        preload: true,
        autoplay: false,
        onload: () => resolve(sound),
        onloaderror: (_, err) => reject(err)
      });
      if (armed && !iosAudioProtection.enabled) {
        armHowlForAnalysis(sound, url);
      } else {
        disarmHowlAudio(sound, url);
      }
    });
  }

  /**
   * 取消特定歌曲的预加载（如果可能）
   * 注意：Promise 无法真正取消，但我们可以清理结果
   */
  public cancel(songId: string | number) {
    if (this.preloadedSounds.has(songId)) {
      this.preloadedSounds.get(songId)!.sound.unload();
      this.preloadedSounds.delete(songId);
    }
    this.loadingPromises.delete(songId);
  }

  /**
   * 非消费式获取：检查预加载实例是否就绪但不移除
   * crossfade 成功启动后才应调用 consume 移除
   */
  public peek(song: SongResult): Howl | undefined {
    const cached = this.preloadedSounds.get(song.id);
    if (cached && cached.url === song.playMusicUrl && cached.sound.state() === 'loaded') {
      return cached.sound;
    }
    return undefined;
  }

  /**
   * 消耗（使用）已预加载的音频
   * 从缓存中移除但不 unload（由调用方管理生命周期）
   * 仅在确认使用该实例后调用（如 crossfade 成功启动后）
   * @returns 预加载的 Howl 实例，如果没有则返回 undefined
   */
  public consume(song: SongResult): Howl | undefined {
    const sound = this.peek(song);
    if (sound) {
      this.preloadedSounds.delete(song.id);
      return sound;
    }
    return undefined;
  }

  /**
   * 清理所有预加载资源
   */
  public clearAll() {
    this.preloadedSounds.forEach(({ sound }) => sound.unload());
    this.preloadedSounds.clear();
    this.loadingPromises.clear();
  }
}

export const preloadService = new PreloadService();
