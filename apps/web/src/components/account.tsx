import Link from 'next/link';
import { useQueryClient, useQuery, useMutation } from '@tanstack/react-query';
import { api } from './commercial';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Eye, EyeOff, LogOut, Pencil, ArrowRight, Luggage, UserRound } from 'lucide-react';
import {
  credentialsSchema,
  registrationSchema,
  useAuthMutation,
  type Registration,
  type User,
} from '@/lib/auth';
import { usePanel } from '@/lib/panel';
import { Panel } from './panel';

function RequestError({ error }: { error: Error | null }) {
  if (!error) return null;
  return (
    <p className="error-message" role="alert">
      {error instanceof TypeError ? 'Check your internet connection and try again.' : error.message}
    </p>
  );
}

export function AccountForm({ signup }: { signup: boolean }) {
  const show = usePanel((state) => state.show);
  const [visible, setVisible] = useState(false);
  const auth = useAuthMutation();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<Partial<Registration> & Pick<Registration, 'email' | 'password'>>({
    resolver: zodResolver(signup ? registrationSchema : credentialsSchema),
  });
  const submit = handleSubmit((values) =>
    auth.mutate({ action: signup ? 'register' : 'login', values }, { onSuccess: () => show(null) }),
  );

  return (
    <Panel
      title={signup ? 'Create an account' : 'Welcome back'}
      description={
        signup ? 'Sign up for AeroVia with your email address.' : 'Log in to your AeroVia account.'
      }
    >
      <form onSubmit={submit} className="account-form grid gap-4" noValidate>
        {signup && (
          <div className="grid grid-cols-2 gap-3">
            <label>
              First name
              <input autoComplete="given-name" maxLength={80} {...register('firstName')} />
              {errors.firstName && <span role="alert">{errors.firstName.message}</span>}
            </label>
            <label>
              Last name
              <input autoComplete="family-name" maxLength={80} {...register('lastName')} />
              {errors.lastName && <span role="alert">{errors.lastName.message}</span>}
            </label>
          </div>
        )}
        <label>
          Email
          <input type="email" autoComplete="email" {...register('email')} />
          {errors.email && <span role="alert">{errors.email.message}</span>}
        </label>
        <div>
          <label htmlFor="password">Password</label>
          <div className="relative">
            <input
              id="password"
              maxLength={128}
              type={visible ? 'text' : 'password'}
              autoComplete={signup ? 'new-password' : 'current-password'}
              {...register('password')}
            />
            <button
              type="button"
              aria-label={visible ? 'Hide password' : 'Show password'}
              className="icon-btn show-password"
              onClick={() => setVisible(!visible)}
            >
              {visible ? <EyeOff size={19} /> : <Eye size={19} />}
            </button>
          </div>
          {errors.password ? (
            <span role="alert">{errors.password.message}</span>
          ) : (
            signup && <small>Use at least 12 characters.</small>
          )}
        </div>
        <RequestError error={auth.error} />
        <button type="submit" className="primary-btn" disabled={auth.isPending}>
          {auth.isPending ? 'Please wait…' : signup ? 'Create account' : 'Log in'}
        </button>
      </form>
      <p className="text-center mt-5 text-sm">
        {signup ? 'Already have an account?' : 'New to AeroVia?'}{' '}
        <button className="text-action" onClick={() => show(signup ? 'login' : 'register')}>
          {signup ? 'Log in' : 'Sign up'}
        </button>
      </p>
    </Panel>
  );
}

export function Profile({ user }: { user: User }) {
  const auth = useAuthMutation();
  const cache = useQueryClient();
  const [editing, edit] = useState(false);
  const save = useMutation({
    mutationFn: (form: FormData) => api<User>('auth/profile', Object.fromEntries(form)),
    onSuccess: async (data) => {
      await cache.cancelQueries({ queryKey: ['session'] });
      cache.setQueryData(['session'], data);
      edit(false);
    },
  });
  return (
    <div className="profile-grid">
      <aside className="travel-card identity">
        <div className="initials">
          {user.firstName[0]}
          {user.lastName[0]}
        </div>
        <h2>
          {user.firstName} {user.lastName}
        </h2>
        <p>{user.email}</p>
        <span className="travel-tag">{user.role.toLowerCase()}</span>
        <Link href="/my-trips">
          <Luggage size={18} />
          My trips <ArrowRight className="ml-auto" size={16} />
        </Link>
        {user.role === 'ADMIN' && (
          <Link href="/admin">
            Admin dashboard <ArrowRight className="ml-auto" size={16} />
          </Link>
        )}
        {user.role === 'OPERATOR' && (
          <Link href="/?fleet=1">
            Manage fleet <ArrowRight className="ml-auto" size={16} />
          </Link>
        )}
        <button
          disabled={auth.isPending}
          onClick={() =>
            auth.mutate({ action: 'logout' }, { onSuccess: () => window.location.replace('/') })
          }
        >
          <LogOut size={18} />
          {auth.isPending ? 'Logging out…' : 'Log out'}
        </button>
        <RequestError error={auth.error} />
      </aside>
      <div className="grid gap-5 content-start">
        <section className="travel-card">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="flex items-center gap-2">
              <UserRound size={21} />
              Personal details
            </h2>
            {!editing && (
              <button
                className="edit-name"
                onClick={() => {
                  save.reset();
                  edit(true);
                }}
              >
                <Pencil size={15} />
                Edit name
              </button>
            )}
          </div>
          <form
            className="profile-fields"
            onSubmit={(e) => {
              e.preventDefault();
              if (editing) save.mutate(new FormData(e.currentTarget));
            }}
          >
            {(['firstName', 'lastName'] as const).map((k) => (
              <label key={k}>
                {k === 'firstName' ? 'First name' : 'Last name'}
                {editing ? (
                  <input
                    required
                    autoComplete={k === 'firstName' ? 'given-name' : 'family-name'}
                    name={k}
                    defaultValue={user[k]}
                    maxLength={80}
                  />
                ) : (
                  <strong>{user[k]}</strong>
                )}
              </label>
            ))}
            <div className="col-span-full">
              Email address<strong>{user.email}</strong>
            </div>
            {editing && (
              <div className="col-span-full">
                <p>Changing your profile won’t change passenger names on existing bookings.</p>
                <div className="flex flex-wrap gap-3 mt-4">
                  <button className="primary-btn" disabled={save.isPending}>
                    {save.isPending ? 'Saving…' : 'Save changes'}
                  </button>
                  <button
                    className="secondary-btn"
                    type="button"
                    disabled={save.isPending}
                    onClick={() => {
                      edit(false);
                      save.reset();
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </form>
          {save.isSuccess && (
            <p role="status" className="mt-4 text-emerald-700">
              Profile updated.
            </p>
          )}
          <RequestError error={save.error} />
        </section>
        {user.role === 'CUSTOMER' && (
          <section className="travel-card">
            <h2>Private charter operators</h2>
            <p className="hint">Submit your company details or check your application status.</p>
            <Application id={user.id} />
          </section>
        )}
      </div>
    </div>
  );
}

function Application({ id }: { id: string }) {
  const application = useQuery({
    queryKey: ['application', id],
    queryFn: () =>
      api<{ verification: string; decision: string | null; company: string | null }>(
        'operator-application',
      ),
  });
  const submit = useMutation({
    mutationFn: (form: FormData) => api('operator-application', Object.fromEntries(form)),
    onSuccess: () => application.refetch(),
  });
  return (
    <details className="my-4">
      <summary className="cursor-pointer font-bold">Apply as a charter operator</summary>
      <RequestError error={application.error} />
      {application.data?.verification === 'PENDING' ? (
        <p>{application.data.company} · Awaiting review</p>
      ) : (
        <form
          className="grid gap-3 py-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit.mutate(new FormData(e.currentTarget));
          }}
        >
          {application.data?.decision && <p>Previous review · {application.data.decision}</p>}
          <label>
            Registered company
            <input
              required
              minLength={2}
              maxLength={80}
              className="block w-full border rounded-lg p-2"
              name="company"
            />
          </label>
          <label>
            Operator certificate number
            <input
              required
              minLength={2}
              maxLength={80}
              className="block w-full border rounded-lg p-2"
              name="certificate"
            />
          </label>
          <p className="text-sm">
            Demo review only. Use fictional details. Sign in again after approval.
          </p>
          <button className="primary-btn" disabled={submit.isPending || !application.data}>
            Submit for review
          </button>
          <RequestError error={submit.error} />
        </form>
      )}
    </details>
  );
}
