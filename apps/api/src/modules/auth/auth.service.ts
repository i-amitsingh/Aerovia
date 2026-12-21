import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { argon2id, hash, verify } from 'argon2';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { LoginDto, RegisterDto, ProfileDto } from './auth.dto';
import {
  ACCESS_SECONDS,
  AuthSession,
  ISSUER,
  REFRESH_SECONDS,
  TokenClaims,
  userFields,
  validClaims,
} from './auth.types';

const passwordOptions = {
  type: argon2id,
  memoryCost: 19 * 1024,
  timeCost: 2,
  parallelism: 1,
} as const;

function digest(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

@Injectable()
export class AuthService {
  // Keep the expensive verification step even for an unknown email.
  private readonly fallbackHash = hash(randomBytes(32), passwordOptions);

  constructor(
    private readonly db: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  updateProfile(id: string, { firstName, lastName }: ProfileDto) {
    return this.db.user.update({
      where: { id, suspended: false },
      data: { firstName, lastName },
      select: userFields,
    });
  }

  async register(dto: RegisterDto): Promise<AuthSession> {
    const id = randomUUID();
    const sid = randomUUID();
    const { tokens, session } = this.issueTokens({ sub: id, sid });
    const passwordHash = await hash(dto.password, passwordOptions);
    try {
      const user = await this.db.user.create({
        data: {
          id,
          firstName: dto.firstName,
          lastName: dto.lastName,
          email: dto.email,
          passwordHash,
          sessions: { create: { id: sid, ...session } },
        },
        select: userFields,
      });
      return { user, ...tokens };
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'P2002') {
        throw new ConflictException('An account already exists for this email.');
      }
      throw error;
    }
  }

  async login(dto: LoginDto): Promise<AuthSession> {
    const account = await this.db.user.findUnique({
      where: { email: dto.email },
      select: { ...userFields, suspended: true, passwordHash: true },
    });
    const valid = await verify(account?.passwordHash ?? (await this.fallbackHash), dto.password);
    if (!account || account.suspended || !valid) {
      throw new UnauthorizedException('Incorrect email or password.');
    }
    const sid = randomUUID();
    const { tokens, session } = this.issueTokens({ sub: account.id, sid });
    const { user } = await this.db.session.create({
      data: { id: sid, userId: account.id, ...session },
      select: { user: { select: userFields } },
    });
    return { user, ...tokens };
  }

  async refresh(token?: string): Promise<AuthSession> {
    const claims = this.readToken(token, 'refresh');
    if (!claims || !token) {
      throw new UnauthorizedException('Please sign in again.');
    }
    const { sub, sid } = claims;
    const { tokens, session } = this.issueTokens({ sub, sid });
    try {
      // Comparing and rotating in a single write allows only one concurrent refresh.
      const { user } = await this.db.session.update({
        where: {
          id: sid,
          userId: sub,
          user: { suspended: false },
          refreshTokenHash: digest(token),
          expiresAt: { gt: new Date() },
          revokedAt: null,
        },
        data: session,
        select: { user: { select: userFields } },
      });
      return { user, ...tokens };
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'P2025') {
        throw new UnauthorizedException('Please sign in again.');
      }
      throw error;
    }
  }

  async logout(refreshToken?: string, accessToken?: string) {
    const claims = this.readToken(refreshToken, 'refresh') ?? this.readToken(accessToken, 'access');
    if (claims) {
      await this.db.session.updateMany({
        where: { id: claims.sid, userId: claims.sub, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
  }

  async session(accessToken?: string, refreshToken?: string) {
    const access = this.readToken(accessToken, 'access');
    const user = access ? await this.activeUser(access) : null;
    if (user || !refreshToken) return { user, canRefresh: false };
    const refresh = this.readToken(refreshToken, 'refresh');
    const canRefresh = Boolean(refresh && (await this.activeUser(refresh, digest(refreshToken))));
    return { user: null, canRefresh };
  }

  async activeUser({ sub, sid }: TokenClaims, refreshTokenHash?: string) {
    // Resolve roles from the database so changes and revocations apply immediately.
    const session = await this.db.session.findUnique({
      where: {
        id: sid,
        userId: sub,
        user: { suspended: false },
        revokedAt: null,
        expiresAt: { gt: new Date() },
        ...(refreshTokenHash ? { refreshTokenHash } : {}),
      },
      select: { user: { select: userFields } },
    });
    return session?.user ?? null;
  }

  private readToken(token: string | undefined, audience: 'access' | 'refresh') {
    if (!token) return null;
    try {
      const claims = this.jwt.verify<TokenClaims>(token, {
        algorithms: ['HS256'],
        issuer: ISSUER,
        audience,
      });
      return validClaims(claims) ? claims : null;
    } catch {
      return null;
    }
  }

  private issueTokens(claims: TokenClaims) {
    const accessToken = this.jwt.sign(claims, {
      algorithm: 'HS256',
      issuer: ISSUER,
      audience: 'access',
      expiresIn: ACCESS_SECONDS,
    });
    const refreshToken = this.jwt.sign(claims, {
      algorithm: 'HS256',
      issuer: ISSUER,
      audience: 'refresh',
      jwtid: randomUUID(),
      expiresIn: REFRESH_SECONDS,
    });
    return {
      tokens: { accessToken, refreshToken },
      session: {
        refreshTokenHash: digest(refreshToken),
        expiresAt: new Date(Date.now() + REFRESH_SECONDS * 1000),
      },
    };
  }
}
