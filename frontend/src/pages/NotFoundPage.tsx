import AppHeader from '@/components/layout/AppHeader';
import BrandFooter from '@/components/layout/BrandFooter';
import Button from '@/components/Button';

/** 404 — unknown path. Renders the shared header so nav and theme toggle persist. */
export default function NotFoundPage() {
  return (
    <div style={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column' }}>
      <AppHeader />
      <main className="page" style={{ textAlign: 'center', flex: 1, width: '100%' }}>
        <h1>Nothing here</h1>
        <p style={{ color: 'var(--text-muted)', margin: '0.5rem 0 1.5rem' }}>
          That page doesn&apos;t exist (or moved).
        </p>
        <Button to="/">Back to the directory</Button>
      </main>
      <BrandFooter variant="wide" />
    </div>
  );
}
