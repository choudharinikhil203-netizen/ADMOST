export interface WebSdkOptions {
  /** API origin, for example https://api.example.com. */
  apiBaseUrl: string;
  appId: string;
  apiKey: string;
  testMode?: boolean;
  consent?: {
    gdprConsentString?: string;
    gdprApplies?: boolean;
    dpdpConsent?: boolean;
    usPrivacy?: string;
    coppaChildDirected?: boolean;
  };
}

export interface WebAdCreative {
  title: string;
  description?: string;
  assetUrl: string;
  videoDuration?: number;
  callToAction: string;
  landingUrl: string;
  width?: number;
  height?: number;
  mimeType: string;
}

export interface WebAdResponse {
  success: boolean;
  adUnitId: string;
  format: string;
  creative?: WebAdCreative;
  tracking: {
    impressionUrl: string;
    clickUrl: string;
    videoStartUrl?: string;
    videoCompleteUrl?: string;
  };
  reward?: { amount: number; item: string };
  isTestAd: boolean;
  noFillReason?: string;
}

interface ApiEnvelope<T> {
  data?: T;
  message?: string;
}

const SDK_VERSION = '0.4.0';

/** Minimal browser SDK for verified publisher banner placements. */
export class QorvyntaraAds {
  private readonly apiBaseUrl: string;

  constructor(private readonly options: WebSdkOptions) {
    if (!options.appId.trim()) throw new Error('QORVYNTARA ADS appId is required');
    if (!options.apiKey.trim()) throw new Error('QORVYNTARA ADS apiKey is required');
    const base = new URL(options.apiBaseUrl);
    if (base.protocol !== 'https:' && base.hostname !== 'localhost' && base.hostname !== '127.0.0.1') {
      throw new Error('QORVYNTARA ADS API must use HTTPS outside localhost');
    }
    if (base.pathname !== '/' || base.search || base.hash) {
      throw new Error('QORVYNTARA ADS apiBaseUrl must be an origin without a path');
    }
    this.apiBaseUrl = base.toString().replace(/\/$/, '');
  }

  /** Requests a banner and mounts it in the target element. Returns no-fill responses as-is. */
  async loadBanner(target: HTMLElement | string, adUnitId: string): Promise<WebAdResponse> {
    const container = typeof target === 'string' ? document.querySelector<HTMLElement>(target) : target;
    if (!container) throw new Error('QORVYNTARA ADS banner target was not found');
    const response = await this.requestAd(adUnitId, 'BANNER');
    if (!response.success || !response.creative) {
      container.replaceChildren();
      return response;
    }
    if (!response.creative.mimeType.startsWith('image/')) {
      container.replaceChildren();
      throw new Error(`Unsupported banner creative type: ${response.creative.mimeType}`);
    }

    this.renderBanner(container, response);
    return response;
  }

  /** Loads a rewarded video. The callback fires only after the API verifies completion. */
  async loadRewardedVideo(
    target: HTMLElement | string,
    adUnitId: string,
    onReward: (reward: { amount: number; item: string }) => void,
  ): Promise<WebAdResponse> {
    const container = typeof target === 'string' ? document.querySelector<HTMLElement>(target) : target;
    if (!container) throw new Error('QORVYNTARA ADS rewarded-video target was not found');

    const response = await this.requestAd(adUnitId, 'REWARDED');
    if (!response.success || !response.creative) {
      container.replaceChildren();
      return response;
    }
    if (!response.creative.mimeType.startsWith('video/')) {
      container.replaceChildren();
      throw new Error(`Unsupported rewarded creative type: ${response.creative.mimeType}`);
    }
    if (!response.reward || !response.tracking.videoStartUrl || !response.tracking.videoCompleteUrl) {
      container.replaceChildren();
      throw new Error('Reward verification details are missing from the ad response');
    }

    this.renderRewardedVideo(container, response, onReward);
    return response;
  }

  /** Shows an image interstitial and resolves after the user closes it. */
  async showInterstitial(adUnitId: string): Promise<WebAdResponse> {
    const response = await this.requestAd(adUnitId, 'INTERSTITIAL');
    if (!response.success || !response.creative) return response;
    if (!response.creative.mimeType.startsWith('image/')) {
      throw new Error(`Unsupported interstitial creative type: ${response.creative.mimeType}`);
    }

    return new Promise(resolve => {
      const previousOverflow = document.body.style.overflow;
      const overlay = document.createElement('div');
      overlay.setAttribute('role', 'dialog');
      overlay.setAttribute('aria-modal', 'true');
      overlay.setAttribute('aria-label', response.creative!.title);
      overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;padding:16px;background:#000d;';

      const card = document.createElement('section');
      card.style.cssText = 'position:relative;display:flex;flex-direction:column;align-items:center;gap:12px;max-width:min(92vw,720px);max-height:92vh;padding:16px;background:#111827;color:#fff;border-radius:12px;font:16px/1.4 system-ui,sans-serif;';

      const closeButton = document.createElement('button');
      closeButton.type = 'button';
      closeButton.textContent = 'Close';
      closeButton.setAttribute('aria-label', 'Close advertisement');
      closeButton.style.cssText = 'position:absolute;top:8px;right:8px;padding:7px 10px;border:0;border-radius:6px;background:#0f172a;color:#fff;cursor:pointer;';

      const title = document.createElement('h2');
      title.textContent = response.creative!.title;
      title.style.cssText = 'margin:20px 44px 0;font-size:20px;text-align:center;';

      const link = document.createElement('a');
      link.href = response.tracking.clickUrl;
      link.target = '_blank';
      link.rel = 'noopener sponsored';
      link.setAttribute('aria-label', `${response.creative!.title}: ${response.creative!.callToAction}`);

      const image = document.createElement('img');
      image.alt = response.creative!.title;
      image.style.cssText = 'display:block;max-width:100%;max-height:68vh;object-fit:contain;';
      image.addEventListener('load', () => {
        if (response.tracking.impressionUrl) {
          const pixel = new Image(1, 1);
          pixel.referrerPolicy = 'no-referrer';
          pixel.src = response.tracking.impressionUrl;
        }
      }, { once: true });
      image.src = response.creative!.assetUrl;
      link.append(image);

      const callToAction = document.createElement('span');
      callToAction.textContent = response.creative!.callToAction;
      callToAction.style.cssText = 'display:inline-block;padding:10px 20px;border-radius:7px;background:#2563eb;color:white;font-weight:600;';
      link.append(callToAction);

      if (response.isTestAd) {
        const badge = document.createElement('span');
        badge.textContent = 'QORVYNTARA TEST AD';
        badge.style.cssText = 'position:absolute;left:8px;top:8px;padding:3px 5px;background:#000a;color:#ff0;font:10px/1.2 system-ui,sans-serif;';
        card.append(badge);
      }

      const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const dismiss = () => {
        document.removeEventListener('keydown', handleKeydown);
        document.body.style.overflow = previousOverflow;
        overlay.remove();
        if (previousFocus?.isConnected) previousFocus.focus();
        resolve(response);
      };
      const handleKeydown = (event: KeyboardEvent) => {
        if (event.key === 'Escape') dismiss();
      };

      closeButton.addEventListener('click', dismiss);
      link.addEventListener('click', dismiss);
      overlay.addEventListener('click', event => {
        if (event.target === overlay) dismiss();
      });
      document.addEventListener('keydown', handleKeydown);
      card.append(closeButton, title, link);
      overlay.append(card);
      document.body.style.overflow = 'hidden';
      document.body.append(overlay);
      closeButton.focus();
    });
  }

  /** Requests and renders an image-based native ad card in the target element. */
  async loadNative(target: HTMLElement | string, adUnitId: string): Promise<WebAdResponse> {
    const container = typeof target === 'string' ? document.querySelector<HTMLElement>(target) : target;
    if (!container) throw new Error('QORVYNTARA ADS native-ad target was not found');
    const response = await this.requestAd(adUnitId, 'NATIVE');
    if (!response.success || !response.creative) {
      container.replaceChildren();
      return response;
    }
    if (!response.creative.mimeType.startsWith('image/')) {
      container.replaceChildren();
      throw new Error(`Unsupported native creative type: ${response.creative.mimeType}`);
    }

    const creative = response.creative;
    const link = document.createElement('a');
    link.href = response.tracking.clickUrl;
    link.target = '_blank';
    link.rel = 'noopener sponsored';
    link.setAttribute('aria-label', `${creative.title}: ${creative.callToAction}`);
    link.style.cssText = 'display:grid;grid-template-columns:minmax(80px,120px) 1fr;gap:12px;align-items:center;padding:12px;border:1px solid #cbd5e1;border-radius:10px;background:#fff;color:#0f172a;text-decoration:none;font:14px/1.4 system-ui,sans-serif;';

    const image = document.createElement('img');
    image.alt = '';
    image.loading = 'eager';
    image.style.cssText = 'width:100%;height:auto;max-height:120px;object-fit:cover;border-radius:6px;';
    image.addEventListener('load', () => {
      if (response.tracking.impressionUrl) {
        const pixel = new Image(1, 1);
        pixel.referrerPolicy = 'no-referrer';
        pixel.src = response.tracking.impressionUrl;
      }
    }, { once: true });
    image.src = creative.assetUrl;
    link.append(image);

    const content = document.createElement('span');
    content.style.cssText = 'display:grid;gap:5px;';
    const title = document.createElement('strong');
    title.textContent = creative.title;
    const description = document.createElement('span');
    description.textContent = creative.description || '';
    const callToAction = document.createElement('span');
    callToAction.textContent = creative.callToAction;
    callToAction.style.cssText = 'color:#2563eb;font-weight:600;';
    content.append(title, description, callToAction);
    link.append(content);

    if (response.isTestAd) {
      const badge = document.createElement('span');
      badge.textContent = 'QORVYNTARA TEST AD';
      badge.style.cssText = 'grid-column:1/-1;color:#a16207;font-size:10px;font-weight:700;';
      link.append(badge);
    }
    container.replaceChildren(link);
    return response;
  }

  private async requestAd(adUnitId: string, format: 'BANNER' | 'REWARDED' | 'INTERSTITIAL' | 'NATIVE'): Promise<WebAdResponse> {
    if (!adUnitId.trim()) throw new Error('QORVYNTARA ADS adUnitId is required');
    const request = {
      adUnitId,
      appId: this.options.appId,
      sdkVersion: SDK_VERSION,
      format,
      testMode: Boolean(this.options.testMode),
      device: {
        userAgent: navigator.userAgent,
        deviceType: this.getDeviceType(),
      },
      ...(this.options.consent ? { consent: this.options.consent } : {}),
    };

    const httpResponse = await fetch(`${this.apiBaseUrl}/api/v1/ad/request`, {
      method: 'POST',
      mode: 'cors',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json', 'x-api-key': this.options.apiKey },
      body: JSON.stringify(request),
    });

    let body: ApiEnvelope<WebAdResponse> & WebAdResponse;
    try {
      body = await httpResponse.json() as ApiEnvelope<WebAdResponse> & WebAdResponse;
    } catch {
      throw new Error(`QORVYNTARA ADS returned an unreadable response (HTTP ${httpResponse.status})`);
    }
    if (!httpResponse.ok) {
      throw new Error(body.message || `QORVYNTARA ADS request failed (HTTP ${httpResponse.status})`);
    }
    return body.data || body;
  }

  private renderBanner(container: HTMLElement, response: WebAdResponse): void {
    const creative = response.creative!;
    const link = document.createElement('a');
    link.href = response.tracking.clickUrl;
    link.target = '_blank';
    link.rel = 'noopener sponsored';
    link.setAttribute('aria-label', `${creative.title}: ${creative.callToAction}`);
    link.style.cssText = 'display:block;position:relative;overflow:hidden;color:inherit;text-decoration:none;line-height:0;';

    const image = document.createElement('img');
    image.alt = creative.title;
    image.loading = 'eager';
    image.referrerPolicy = 'strict-origin-when-cross-origin';
    image.style.cssText = 'display:block;width:100%;height:auto;';
    image.addEventListener('load', () => {
      if (response.tracking.impressionUrl) {
        const impressionPixel = new Image(1, 1);
        impressionPixel.referrerPolicy = 'no-referrer';
        impressionPixel.src = response.tracking.impressionUrl;
      }
    }, { once: true });
    image.addEventListener('error', () => container.replaceChildren(), { once: true });
    image.src = creative.assetUrl;
    if (creative.width && creative.height) {
      image.width = creative.width;
      image.height = creative.height;
    }
    link.append(image);

    const caption = document.createElement('span');
    caption.textContent = `${creative.title} · ${creative.callToAction}`;
    caption.style.cssText = 'position:absolute;left:0;right:0;bottom:0;padding:8px 12px;background:#000a;color:#fff;font:14px/1.3 system-ui,sans-serif;';
    link.append(caption);

    if (response.isTestAd) {
      const badge = document.createElement('span');
      badge.textContent = 'QORVYNTARA TEST AD';
      badge.style.cssText = 'position:absolute;left:6px;top:6px;padding:3px 5px;background:#000a;color:#ff0;font:10px/1.2 system-ui,sans-serif;';
      link.append(badge);
    }

    container.replaceChildren(link);
  }

  private renderRewardedVideo(
    container: HTMLElement,
    response: WebAdResponse,
    onReward: (reward: { amount: number; item: string }) => void,
  ): void {
    const creative = response.creative!;
    const tracking = response.tracking;
    const player = document.createElement('section');
    player.style.cssText = 'position:relative;max-width:960px;background:#000;color:#fff;font:14px/1.4 system-ui,sans-serif;';

    const video = document.createElement('video');
    video.src = creative.assetUrl;
    video.preload = 'metadata';
    video.controls = true;
    video.playsInline = true;
    video.style.cssText = 'display:block;width:100%;max-height:70vh;background:#000;';
    if (creative.width && creative.height) {
      video.width = creative.width;
      video.height = creative.height;
    }

    const status = document.createElement('p');
    status.setAttribute('role', 'status');
    status.textContent = `Watch the full video to earn ${response.reward!.amount} ${response.reward!.item}.`;
    status.style.cssText = 'margin:0;padding:10px 12px;background:#111827;';

    let impressionPromise: Promise<void> | undefined;
    const recordImpression = (): Promise<void> => {
      if (!impressionPromise) {
        impressionPromise = this.requestTracking(tracking.impressionUrl).then(() => undefined);
      }
      return impressionPromise;
    };

    let startPromise: Promise<void> | undefined;
    let startVerified = false;
    video.addEventListener('loadeddata', () => {
      void recordImpression().catch(error => {
        video.pause();
        status.textContent = this.errorMessage(error);
      });
    }, { once: true });
    video.addEventListener('play', () => {
      if (startPromise) return;
      startPromise = (async () => {
        await recordImpression();
        const result = await this.requestTracking(tracking.videoStartUrl!);
        if (!result.success) throw new Error('Video start could not be verified');
        startVerified = true;
        status.textContent = 'Video started. Finish watching to receive your reward.';
      })().catch(error => {
        video.pause();
        status.textContent = this.errorMessage(error);
        startPromise = undefined;
      });
    });

    let completionSent = false;
    video.addEventListener('ended', () => {
      if (!startPromise || completionSent) return;
      completionSent = true;
      status.textContent = 'Checking video completion…';
      void startPromise.then(() => {
        if (!startVerified) throw new Error('Video start could not be verified');
        return this.requestTracking(tracking.videoCompleteUrl!);
      }).then(result => {
        if (!result.success || !result.rewardVerified) throw new Error('Reward could not be verified');
        status.textContent = `Reward verified: ${response.reward!.amount} ${response.reward!.item}.`;
        video.controls = false;
        onReward(response.reward!);
      }).catch(error => {
        status.textContent = this.errorMessage(error);
        completionSent = false;
      });
    });
    video.addEventListener('error', () => {
      status.textContent = 'The video could not be played. Please try again later.';
    }, { once: true });

    player.append(video);
    if (response.isTestAd) {
      const badge = document.createElement('span');
      badge.textContent = 'QORVYNTARA TEST AD';
      badge.style.cssText = 'position:absolute;left:8px;top:8px;padding:3px 5px;background:#000a;color:#ff0;font:10px/1.2 system-ui,sans-serif;';
      player.append(badge);
    }
    player.append(status);
    container.replaceChildren(player);
  }

  private async requestTracking(url: string): Promise<{ success?: boolean; rewardVerified?: boolean }> {
    const response = await fetch(url, {
      method: 'GET',
      mode: 'cors',
      credentials: 'omit',
      cache: 'no-store',
    });
    if (!response.ok) throw new Error(`Tracking request failed (HTTP ${response.status})`);
    if (response.headers.get('content-type')?.includes('application/json')) {
      const body = await response.json() as ApiEnvelope<{ success?: boolean; rewardVerified?: boolean }> & { success?: boolean; rewardVerified?: boolean };
      return body.data || body;
    }
    return { success: true };
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : 'Ad tracking failed';
  }

  private getDeviceType(): 'MOBILE' | 'TABLET' | 'DESKTOP' {
    const agent = navigator.userAgent;
    if (/iPad|Tablet|PlayBook|Silk/i.test(agent)) return 'TABLET';
    if (/Android/i.test(agent) && !/Mobile/i.test(agent)) return 'TABLET';
    if (/Mobi|Android|iPhone|iPod/i.test(agent)) return 'MOBILE';
    return 'DESKTOP';
  }
}
