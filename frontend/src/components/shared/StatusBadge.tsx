import { Badge } from '@/components/ui/badge';
import { statusLabel } from '@/lib/utils';
import { useTranslation } from '@/i18n';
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
  const { t } = useTranslation();
  if (severity === 'error') return <Badge variant="danger">{t('components.severity.error')}</Badge>;
  if (severity === 'warning') return <Badge variant="warning">{t('components.severity.warning')}</Badge>;
  return <Badge variant="info">{t('components.severity.recommendation')}</Badge>;
}

export function ScoreBadge({ score }: { score: number | null | undefined }) {
  const { t } = useTranslation();
  if (score === null || score === undefined) return <Badge variant="outline">{t('components.score.noAudit')}</Badge>;
  if (score >= 85) return <Badge variant="success">{Math.round(score)} / 100</Badge>;
  if (score >= 65) return <Badge variant="warning">{Math.round(score)} / 100</Badge>;
  return <Badge variant="danger">{Math.round(score)} / 100</Badge>;
}
