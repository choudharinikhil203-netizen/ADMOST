import { OpenRtbService } from './openrtb.service';

describe('OpenRtbService creative markup safety', () => {
  it('escapes advertiser creative text and URL attributes in the markup', async () => {
    const adserver = {
      processAdRequest: jest.fn().mockResolvedValue({
        success: true,
        adId: 'ad-1',
        bidId: 'bid-1',
        effectiveCpm: 1.25,
        tracking: { clickUrl: 'https://ads.example/click?token=one&next=two', impressionUrl: 'https://ads.example/imp' },
        creative: {
          id: 'creative-1',
          title: '" onerror="alert(1) <image>',
          assetUrl: 'https://cdn.example/asset.png?x=1&y=2',
          mimeType: 'image/png',
          callToAction: 'Learn more',
          landingUrl: 'https://advertiser.example/',
          width: 300,
          height: 250,
        },
      }),
    };
    const service = new OpenRtbService({} as any, adserver as any);

    const response = await service.processOpenRtbBid({
      id: 'request-1',
      imp: [{ id: 'impression-1', tagid: 'unit-1' }],
      app: { id: 'app-1' },
      device: { geo: { country: 'US' } },
    });

    expect(adserver.processAdRequest).toHaveBeenCalledWith(expect.objectContaining({
      device: expect.objectContaining({ country: 'ZZ' }),
    }));
    const markup = response.seatbid[0].bid[0].adm!;
    expect(markup).toContain('alt="&quot; onerror=&quot;alert(1) &lt;image&gt;"');
    expect(markup).toContain('token=one&amp;next=two');
    expect(markup).toContain('x=1&amp;y=2');
    expect(markup).not.toContain('<image>');
  });

  it('does not return markup with a non-HTTP creative URL', async () => {
    const adserver = {
      processAdRequest: jest.fn().mockResolvedValue({
        success: true,
        effectiveCpm: 1,
        tracking: { clickUrl: 'https://ads.example/click' },
        creative: { id: 'creative-1', title: 'Unsafe', assetUrl: 'javascript:alert(1)' },
      }),
    };
    const service = new OpenRtbService({} as any, adserver as any);

    const response = await service.processOpenRtbBid({
      id: 'request-2',
      imp: [{ id: 'impression-2', tagid: 'unit-2' }],
      app: { id: 'app-2' },
    });

    expect(response.seatbid).toEqual([]);
  });
});
