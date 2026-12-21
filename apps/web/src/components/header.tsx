'use client';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { CircleHelp, Luggage, UserRound } from 'lucide-react';
import { useSession } from '@/lib/auth';
import { usePanel } from '@/lib/panel';
import { AccountForm } from './account';
import { Help } from './trips';
export function Header({ dashboard }: { dashboard?: () => void }) {
  const pathname = usePathname();
  const { data: user, isLoading } = useSession();
  const { active, show } = usePanel();
  return (
    <header className="topbar">
      <nav className="wrap" aria-label="Main">
        <Link className="brand" href="/" aria-label="AeroVia home">
          <Image src="/icon.svg" alt="" width={40} height={38} priority />
          AeroVia
        </Link>
        <div className="nav-actions">
          {user?.role === 'ADMIN' && <Link href="/admin">Admin</Link>}
          {user?.role === 'OPERATOR' &&
            (dashboard ? (
              <button onClick={dashboard}>Fleet</button>
            ) : (
              <Link href="/?fleet=1">Fleet</Link>
            ))}
          <Link
            href="/my-trips"
            aria-current={pathname === '/my-trips' ? 'page' : undefined}
            className="nav-link"
            aria-label="My trips"
          >
            <Luggage size={19} />
            <span>My trips</span>
          </Link>
          <button className="nav-link" onClick={() => show('help')} aria-label="Help">
            <CircleHelp size={19} />
            <span>Help</span>
          </button>
          <div className="account-links">
            {user ? (
              <Link
                href="/profile"
                aria-current={pathname === '/profile' ? 'page' : undefined}
                className="profile-link"
                aria-label={user.firstName + ' · Profile'}
              >
                <UserRound size={18} />
                <span>{user.firstName}</span>
              </Link>
            ) : (
              <>
                <button className="login-link" disabled={isLoading} onClick={() => show('login')}>
                  Log in
                </button>
                <button
                  className="primary-btn signup-link"
                  disabled={isLoading}
                  onClick={() => show('register')}
                >
                  Sign up
                </button>
              </>
            )}
          </div>
        </div>
      </nav>
      {active === 'login' && <AccountForm signup={false} />}
      {active === 'register' && <AccountForm signup />}

      {active === 'help' && <Help />}
    </header>
  );
}
