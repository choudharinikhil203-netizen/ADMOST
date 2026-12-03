import { Pool } from 'pg';
import { UserRole, VerificationStatus } from '@admost/shared-types';
import { DatabaseService } from './database.service';

describe('DatabaseService PostgreSQL state persistence', () => {
  const priorDatabaseUrl = process.env.DATABASE_URL;
  const priorNodeEnv = process.env.NODE_ENV;

  beforeEach(() => {
    process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/qorvyntara_test';
    process.env.NODE_ENV = 'development';
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (priorDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = priorDatabaseUrl;
    if (priorNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = priorNodeEnv;
  });

  it('loads from PostgreSQL and awaits durable snapshot writes before returning', async () => {
    let persistedState: any;
    const lockClient = {
      query: jest.fn(async (sql: string) => {
        if (sql.includes('pg_try_advisory_lock')) return { rows: [{ locked: true }] };
        if (sql.includes('SELECT payload')) {
          return { rows: persistedState ? [{ payload: persistedState }] : [] };
        }
        return { rows: [] };
      }),
      release: jest.fn(),
    };

    const connect = jest.spyOn(Pool.prototype, 'connect') as jest.SpyInstance;
    connect.mockResolvedValue(lockClient as any);
    const query = jest.spyOn(Pool.prototype, 'query') as jest.SpyInstance;
    query.mockImplementation(async (sql: string, values: unknown[]) => {
      if (sql.includes('INSERT INTO qorvyntara_app_state')) persistedState = JSON.parse(values[0] as string);
      return { rows: [], rowCount: 1 };
    });
    const end = jest.spyOn(Pool.prototype, 'end') as jest.SpyInstance;
    end.mockResolvedValue(undefined);

    const firstInstance = new DatabaseService();
    await firstInstance.onModuleInit();
    const user = await firstInstance.createUser({
      email: 'postgres-publisher@example.test',
      passwordHash: 'test-hash',
      fullName: 'Postgres Publisher',
      country: 'IN',
      role: UserRole.PUBLISHER,
      verificationStatus: VerificationStatus.UNVERIFIED,
      mfaEnabled: false,
    });
    expect(persistedState.users).toContainEqual(expect.objectContaining({ id: user.id, email: user.email }));

    const secondInstance = new DatabaseService();
    await secondInstance.onModuleInit();
    await expect(secondInstance.findUserById(user.id)).resolves.toEqual(expect.objectContaining({
      id: user.id,
      email: user.email,
    }));

    await firstInstance.onModuleDestroy();
    await secondInstance.onModuleDestroy();
    expect(query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO qorvyntara_app_state'), expect.any(Array));
    expect(end).toHaveBeenCalledTimes(2);
  });

  it('refuses a second writer and keeps production startup disabled', async () => {
    const lockClient = {
      query: jest.fn().mockResolvedValue({ rows: [{ locked: false }] }),
      release: jest.fn(),
    };
    const connect = jest.spyOn(Pool.prototype, 'connect') as jest.SpyInstance;
    connect.mockResolvedValue(lockClient as any);
    const end = jest.spyOn(Pool.prototype, 'end') as jest.SpyInstance;
    end.mockResolvedValue(undefined);

    const secondWriter = new DatabaseService();
    await expect(secondWriter.onModuleInit()).rejects.toThrow('one API instance per database');
    expect(lockClient.release).toHaveBeenCalledTimes(1);
    expect(end).toHaveBeenCalledTimes(1);

    process.env.NODE_ENV = 'production';
    const productionInstance = new DatabaseService();
    await expect(productionInstance.onModuleInit()).rejects.toThrow('Production startup is blocked');
    expect(connect).toHaveBeenCalledTimes(1);
  });
});
