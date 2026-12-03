import { Request, Response } from 'express';
import { AdserverController } from './adserver.controller';
import { AdRequestDto } from './dto/ad-request.dto';

describe('AdserverController geolocation trust boundary', () => {
  it('ignores the country supplied in a public browser ad request', async () => {
    const processAdRequest = jest.fn().mockResolvedValue({ success: false });
    const controller = new AdserverController({ processAdRequest } as any);
    const request = {
      ip: '203.0.113.10',
      headers: { origin: 'https://publisher.example' },
    } as Request;
    const dto = {
      appId: 'app_1',
      adUnitId: 'unit_1',
      device: { country: 'US', userAgent: 'Mozilla/5.0' },
    } as AdRequestDto;

    await controller.requestAd(dto, request);

    expect(processAdRequest).toHaveBeenCalledWith(
      expect.objectContaining({ device: expect.objectContaining({ ip: request.ip, country: undefined }) }),
      request.headers.origin,
    );
  });
});

describe('AdserverController VAST markup safety', () => {
  function makeResponse() {
    const response: any = {
      setHeader: jest.fn(),
      status: jest.fn(),
      send: jest.fn(),
    };
    response.status.mockReturnValue(response);
    return response as Response & { send: jest.Mock; status: jest.Mock };
  }

  it('escapes creative text, attributes, and event URLs in VAST XML', async () => {
    const processAdRequest = jest.fn().mockResolvedValue({
      success: true,
      adId: 'ad-1',
      creative: {
        id: 'creative-1',
        title: '</AdTitle><evil>bad</evil>',
        mimeType: 'video/mp4" bad="x',
        assetUrl: 'https://cdn.example/video.mp4?x=1&y=2',
        videoDuration: 15,
        width: 1920,
        height: 1080,
      },
      tracking: {
        impressionUrl: 'https://ads.example/imp?one=1&two=2',
        clickUrl: 'https://ads.example/click?one=1&two=2',
        videoStartUrl: 'https://ads.example/start?one=1&two=2',
        videoCompleteUrl: 'https://ads.example/complete?one=1&two=2',
      },
    });
    const controller = new AdserverController({ processAdRequest } as any);
    const response = makeResponse();

    await controller.getVastXml('app-1', 'unit-1', 'false', response, {
      ip: '203.0.113.10', headers: { origin: 'https://publisher.example' },
    } as Request);

    const xml = response.send.mock.calls[0][0] as string;
    expect(xml).toContain('<AdTitle>&lt;/AdTitle&gt;&lt;evil&gt;bad&lt;/evil&gt;</AdTitle>');
    expect(xml).toContain('type="video/mp4&quot; bad=&quot;x"');
    expect(xml).toContain('one=1&amp;two=2');
    expect(xml).not.toContain('<evil>');
  });

  it('returns no-fill VAST when the creative asset is not HTTP(S)', async () => {
    const processAdRequest = jest.fn().mockResolvedValue({
      success: true,
      creative: { id: 'creative-1', title: 'Unsafe', mimeType: 'video/mp4', assetUrl: 'javascript:alert(1)' },
      tracking: { impressionUrl: 'https://ads.example/imp', clickUrl: 'https://ads.example/click' },
    });
    const controller = new AdserverController({ processAdRequest } as any);
    const response = makeResponse();

    await controller.getVastXml('app-1', 'unit-1', 'false', response, {
      ip: '203.0.113.10', headers: {},
    } as Request);

    expect(response.send).toHaveBeenCalledWith('<VAST version="4.2"></VAST>');
  });
});
