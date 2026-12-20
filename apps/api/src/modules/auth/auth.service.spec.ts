import { createHash, randomUUID } from 'node:crypto';
import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { verify } from 'argon2';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { AuthService } from './auth.service';
import { ISSUER, userFields } from './auth.types';

describe('AuthService', () => {
  const db = {
    user: { create: jest.fn(), findUnique: jest.fn() },
    session: {
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      findUnique: jest.fn(),
    },
  };
  const jwt = new JwtService({ secret: randomUUID() });
  const auth = new AuthService(db as unknown as PrismaService, jwt);
  const profile = { email: 'avi@example.com', firstName: 'Avi', lastName: 'Kumar' };
  const user = { ...profile, id: randomUUID(), role: 'CUSTOMER' };
  const password = 'test-only-example-password';
  const claims = { sub: user.id, sid: randomUUID() };
  const access = jwt.sign(claims, { issuer: ISSUER, audience: 'access' });
  const refresh = jwt.sign(claims, { issuer: ISSUER, audience: 'refresh' });
  const refreshTokenHash = createHash('sha256').update(refresh).digest('hex');

  beforeEach(() => {
    jest.resetAllMocks();
  });

  it('registers a customer with a password hash and a hashed refresh token', async () => {
    db.user.create.mockResolvedValue(user);
    const session = await auth.register({ ...profile, password });
    const { data, select } = db.user.create.mock.calls[0]![0];
    expect(select).toEqual(userFields);
    expect(data.role).toBeUndefined();
    expect(data.password).toBeUndefined();
    expect(data.passwordHash).toMatch(/^\$argon2id\$/);
    await expect(verify(data.passwordHash, password)).resolves.toBe(true);
    expect(data.sessions.create.refreshTokenHash).toEqual(
      createHash('sha256').update(session.refreshToken).digest('hex'),
    );
  });

  it('reports concurrent duplicate registration as a conflict', async () => {
    db.user.create.mockRejectedValue(Object.assign(new Error(), { code: 'P2002' }));
    await expect(auth.register({ ...profile, password })).rejects.toThrow(ConflictException);
  });

  it('rejects unknown accounts without starting a session', async () => {
    db.user.findUnique.mockResolvedValue(null);
    await expect(auth.login({ email: profile.email, password })).rejects.toThrow(
      UnauthorizedException,
    );
    expect(db.session.create).not.toHaveBeenCalled();
  });

  it('does not accept an access token as a refresh token', async () => {
    await expect(auth.refresh(access)).rejects.toThrow(UnauthorizedException);
    expect(db.session.update).not.toHaveBeenCalled();
  });

  it('only rotates the matching active session and rejects a replay', async () => {
    db.session.update
      .mockResolvedValueOnce({ user })
      .mockRejectedValueOnce(Object.assign(new Error(), { code: 'P2025' }));
    const next = await auth.refresh(refresh);
    const { where, data } = db.session.update.mock.calls[0]![0];
    expect(where).toEqual({
      id: claims.sid,
      user: { suspended: false },
      userId: user.id,
      expiresAt: { gt: expect.any(Date) },
      revokedAt: null,
      refreshTokenHash,
    });
    expect(next.refreshToken).not.toBe(refresh);
    expect(data.refreshTokenHash).toEqual(
      createHash('sha256').update(next.refreshToken).digest('hex'),
    );
    await expect(auth.refresh(refresh)).rejects.toThrow(UnauthorizedException);
  });

  it('skips storage for anonymous visitors and checks the refresh digest for expired sessions', async () => {
    await expect(auth.session()).resolves.toEqual({ user: null, canRefresh: false });
    expect(db.session.findUnique).not.toHaveBeenCalled();
    db.session.findUnique.mockResolvedValue({ user });
    await expect(auth.session(undefined, refresh)).resolves.toEqual({
      user: null,
      canRefresh: true,
    });
    expect(db.session.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ refreshTokenHash }),
      }),
    );
  });

  it('revokes only the identified session even if the refresh cookie is missing', async () => {
    await auth.logout(undefined, access);
    expect(db.session.updateMany).toHaveBeenCalledWith({
      where: { id: claims.sid, userId: user.id, revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    await auth.logout();
    expect(db.session.updateMany).toHaveBeenCalledTimes(1);
  });
});
