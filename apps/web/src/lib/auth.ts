import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';

const name = z.string().trim().min(1, 'Enter your name.').max(80);
export const credentialsSchema = z.object({
  email: z.email('Enter a valid email address.').max(254),
  password: z.string().min(12, 'Use at least 12 characters.').max(128),
});
export const registrationSchema = credentialsSchema.extend({
  firstName: name,
  lastName: name,
});
export type Credentials = z.infer<typeof credentialsSchema>;
export type Registration = z.infer<typeof registrationSchema>;
export type User = {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  role: string;
};

class AuthError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type Session = { user: User | null; canRefresh?: boolean };
const base = '/api/v1/auth/';

async function read<T>(response: Response): Promise<T> {
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.success) {
    throw new AuthError(
      response.status,
      typeof result?.message === 'string' && response.status < 500
        ? result.message
        : 'The account service is unavailable. Please try again.',
    );
  }
  return result.data;
}

let csrfToken: string | undefined;

export async function mutateAccount(
  action: 'register' | 'login' | 'logout' | 'refresh',
  payload?: Credentials | Registration,
  retry = true,
): Promise<User | null> {
  if (!csrfToken) {
    const csrf = await fetch(base + 'csrf', { cache: 'no-store' });
    csrfToken = (await read<{ token: string }>(csrf)).token;
  }
  const response = await fetch(base + action, {
    method: 'POST',
    headers: { 'x-csrf-token': csrfToken, ...(payload && { 'Content-Type': 'application/json' }) },
    body: payload && JSON.stringify(payload),
  });
  if (retry && response.status === 403) {
    const result = await response
      .clone()
      .json()
      .catch(() => null);
    if (result?.errorCode === 'INVALID_CSRF') {
      csrfToken = undefined;
      return mutateAccount(action, payload, false);
    }
  }
  const result = await read<Session>(response);
  return result.user ?? null;
}

let refreshing: Promise<User | null> | undefined;
export async function currentUser(signal: AbortSignal) {
  const response = await fetch(base + 'session', { cache: 'no-store', signal });
  const session = await read<Session>(response);
  if (session.user || !session.canRefresh) return session.user;
  try {
    refreshing ??= mutateAccount('refresh').finally(() => {
      refreshing = undefined;
    });
    return await refreshing;
  } catch (error) {
    if (error instanceof AuthError && error.status === 401) {
      // A second tab may have rotated the shared cookie while this request was in flight.
      const latest = await fetch(base + 'session', { cache: 'no-store', signal });
      return (await read<Session>(latest)).user;
    }
    throw error;
  }
}

const sessionKey = ['session'] as const;
export function useSession() {
  return useQuery({
    queryKey: sessionKey,
    queryFn: ({ signal }) => currentUser(signal),
    retry: false,
    staleTime: 60_000,
  });
}

export function useAuthMutation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      action: 'login' | 'register' | 'logout';
      values?: Credentials | Registration;
    }) => mutateAccount(input.action, input.values),
    onMutate: () => client.cancelQueries({ queryKey: sessionKey }),
    onSuccess: (user) => client.setQueryData(sessionKey, user),
    retry: false,
  });
}
