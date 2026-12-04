import Button from '@/components/Button';

/** 404 — unknown path. */
export default function NotFoundPage() {
  return (
    <main className="page" style={{ textAlign: 'center' }}>
      <h1>Nothing here</h1>
      <p style={{ color: 'var(--text-muted)', margin: '0.5rem 0 1.5rem' }}>
        That page doesn&apos;t exist (or moved).
      </p>
      <Button to="/">Back to the directory</Button>
    </main>
  );
}
