'use client';
import Link from 'next/link';
export default function ErrorPage({ retry }: { retry: () => void }) {
  return (
    <main className="mx-auto max-w-lg p-8">
      <h1 className="text-2xl font-bold">This page couldn’t load</h1>
      <p className="my-5">
        If you were checking out, check My trips for your payment status before trying again.
      </p>
      <button className="primary-btn" onClick={() => retry()}>
        Try again
      </button>
      <Link className="block mt-5 text-blue-700" href="/">
        Go to AeroVia
      </Link>
    </main>
  );
}
