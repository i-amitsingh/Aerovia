import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '@prisma/client';
import { Roles, RolesGuard } from './roles.guard';

@Roles(Role.ADMIN)
class Restricted {
  list() {}
}

describe('RolesGuard', () => {
  const guard = new RolesGuard(new Reflector());

  it.each([
    [Role.ADMIN, true],
    [Role.SUPPORT, false],
    [Role.CUSTOMER, false],
    [Role.OPERATOR, false],
    [undefined, false],
  ] as const)('checks access for %s', (role, allowed) => {
    const context = {
      getHandler: () => Restricted.prototype.list,
      getClass: () => Restricted,
      switchToHttp: () => ({ getRequest: () => ({ user: role && { role } }) }),
    } as unknown as ExecutionContext;
    expect(guard.canActivate(context)).toBe(allowed);
  });
});
