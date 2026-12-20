import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { AuthController } from './auth.controller';
import type { AuthService } from './auth.service';

describe('Auth cookies', () => {
  it('keeps credentials out of response bodies, restricts cookie scope, and clears both on logout', async () => {
    const user = {
      id: 'demo',
      firstName: 'Avi',
      lastName: 'Kumar',
      email: 'avi@example.com',
      role: 'CUSTOMER',
    };
    const auth = {
      login: jest.fn().mockResolvedValue({ user, accessToken: 'access', refreshToken: 'refresh' }),
      logout: jest.fn(),
    };
    const controller = new AuthController(
      auth as unknown as AuthService,
      new ConfigService({ NODE_ENV: 'production' }),
    );
    const response = { cookie: jest.fn(), clearCookie: jest.fn() };
    const res = response as unknown as Response;
    await expect(
      controller.login({ email: user.email, password: 'test-password' }, res),
    ).resolves.toEqual({ user });
    const secure = { httpOnly: true, secure: true, sameSite: 'lax' };
    expect(response.cookie).toHaveBeenCalledWith('access_token', 'access', {
      ...secure,
      path: '/api/v1',
      maxAge: 15 * 60 * 1000,
    });
    expect(response.cookie).toHaveBeenCalledWith('refresh_token', 'refresh', {
      ...secure,
      path: '/api/v1/auth',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
    const req = {
      cookies: { access_token: 'access', refresh_token: 'refresh' },
    } as unknown as Request;
    await controller.logout(req, res);
    expect(auth.logout).toHaveBeenCalledWith('refresh', 'access');
    expect(response.clearCookie).toHaveBeenCalledWith('access_token', {
      ...secure,
      path: '/api/v1',
    });
    expect(response.clearCookie).toHaveBeenCalledWith('refresh_token', {
      ...secure,
      path: '/api/v1/auth',
    });
  });
});
