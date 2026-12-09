import type { Otca } from '@prisma/client';

export const cotaMilestones = [
  'cotaStartDate', 'cotaSubmissionDateForReview', 'cotaDashUploadingDate',
  'cotaReleasedDateToRra', 'proceedToSisStage', 'cotaDashLink', 'cotaDocumentLink',
] as const;

export function calculateCotaStatus(cota: Pick<Otca, (typeof cotaMilestones)[number]>) {
  const proceeds = cota.proceedToSisStage?.trim().toLowerCase();
  if (cota.cotaReleasedDateToRra && cota.cotaDocumentLink?.trim() && (proceeds === 'yes' || proceeds === 'no')) return 'Completed';
  if (cota.cotaDashUploadingDate && cota.cotaDashLink?.trim()) return 'Pending Approval';
  if (cota.cotaSubmissionDateForReview) return 'Under Review';
  return 'Ongoing Assessment';
}
