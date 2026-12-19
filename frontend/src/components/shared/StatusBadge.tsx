import { Badge } from '@/components/ui/badge';
import { statusLabel } from '@/lib/utils';
import type { VerificationStatus } from '@/types';

const variants: Record<VerificationStatus, 'success' | 'info' | 'warning' | 'danger'> = {
  verified: 'success',
  partially_verified: 'info',
  unverified: 'warning',
  contradicted: 'danger',
};

export function StatusBadge({ status }: { status: VerificationStatus | string }) {
  const key = (status in variants ? status : 'unverified') as VerificationStatus;
  return <Badge variant={variants[key]}>{statusLabel(status)}</Badge>;
}

export function SeverityBadge({ severity }: { severity: 'error' | 'warning' | 'info' | string }) {
  if (severity === 'error') return <Badge variant="danger">Error</Badge>;
  if (severity === 'warning') return <Badge variant="warning">Warning</Badge>;
  return <Badge variant="info">Recommendation</Badge>;
}

export function ScoreBadge({ score }: { score: number | null | undefined }) {
  if (score === null || score === undefined) return <Badge variant="outline">No audit</Badge>;
  if (score >= 85) return <Badge variant="success">{Math.round(score)} / 100</Badge>;
  if (score >= 65) return <Badge variant="warning">{Math.round(score)} / 100</Badge>;
  return <Badge variant="danger">{Math.round(score)} / 100</Badge>;
}
