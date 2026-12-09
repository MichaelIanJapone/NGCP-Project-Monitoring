import type { Database } from './db.js';
import { fail } from './http.js';

export const sisReleaseFields = [
  'sisDashUploadingDate', 'sisDashLink', 'sisReleasedDateToRra', 'sisDocumentLink',
] as const;

export async function validateSisReleaseLinks(tx: Database, id: string) {
  const study = await tx.study.findUniqueOrThrow({
    where: { id },
    select: {
      sisDashUploadingDate: true, sisDashLink: true,
      sisReleasedDateToRra: true, sisDocumentLink: true,
    },
  });
  if (study.sisDashUploadingDate && !study.sisDashLink?.trim())
    fail(400, 'Enter the SIS DASH link when a DASH upload date is set.');
  if (study.sisReleasedDateToRra && !study.sisDocumentLink?.trim())
    fail(400, 'Enter the SIS document link when a release-to-RRA date is set.');
}

export const sisMilestones = [
  'actualStartDateOfSisEngineer', 'sisSubmissionDateForReview',
  ...sisReleaseFields, 'categoryId',
] as const;

export async function refreshSisStatus(tx: Database, studyId: string) {
  const where = { id: studyId };
  const study = await tx.study.findUniqueOrThrow({
    where,
    include: {
      category: { select: { categories: true } },
      otcaByStudy: { select: { proceedToSisStage: true } },
      _count: { select: { connectionRequirementByStudy: true } },
    },
  });
  const decisions = study.otcaByStudy.map(row => row.proceedToSisStage?.trim().toLowerCase());
  const noGridRequirement = /^no grid (project )?require(?:d|ments?)$/i.test(study.category?.categories?.trim() ?? '');
  const status = decisions.includes('no') ? 'Exempted'
    : study.sisReleasedDateToRra && study.sisDocumentLink?.trim() &&
      (study._count.connectionRequirementByStudy > 0 || noGridRequirement) ? 'Completed'
    : study.sisDashUploadingDate && study.sisDashLink?.trim() ? 'Pending Approval'
    : study.sisSubmissionDateForReview ? 'Under Review'
    : study.actualStartDateOfSisEngineer ? 'Ongoing Assessment'
    : decisions.includes('yes') ? 'Queued SIS' : null;
  if (status !== study.status) await tx.study.update({ where, data: { status } });
  return status;
}
