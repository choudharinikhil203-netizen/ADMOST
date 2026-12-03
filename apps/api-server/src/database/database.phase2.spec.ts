import { OwnershipVerificationMethod } from '@admost/shared-types';
import { EMPTY_PHASE2_STATE, Phase2DatabaseState, Phase2Repository } from './database.phase2';

describe('Phase2Repository persistence binding', () => {
  it('uses the current database state and persists every mutation', async () => {
    let currentState: Phase2DatabaseState = {
      advertiserProfiles: [],
      publisherProfiles: [],
      websites: [],
      verificationEvents: [],
    };
    const persist = jest.fn();
    const repository = new Phase2Repository(() => currentState, persist);

    const website = await repository.createWebsite({
      publisherId: 'publisher-1',
      appId: 'app-1',
      domain: 'example.test',
      name: 'Example',
      ownershipVerificationMethod: OwnershipVerificationMethod.DNS_TXT,
    });
    expect(persist).toHaveBeenCalledTimes(1);

    // Simulate DatabaseService replacing its in-memory state while loading a saved file.
    currentState = {
      ...EMPTY_PHASE2_STATE,
      websites: [{ ...website }],
    };
    expect(await repository.findWebsiteById(website.id)).toMatchObject({ domain: 'example.test' });

    await repository.updateWebsite(website.id, { challengeVerified: true, status: 'VERIFIED' });
    expect(persist).toHaveBeenCalledTimes(2);
    expect(await repository.findWebsiteByDomain('example.test')).toMatchObject({
      challengeVerified: true,
      status: 'VERIFIED',
    });
  });
});
