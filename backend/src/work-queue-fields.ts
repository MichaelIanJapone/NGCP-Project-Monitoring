import { z } from 'zod';
import { id, title } from './http.js';

export type Field = {
  key: string;
  label: string;
  kind: 'text' | 'link' | 'date' | 'integer' | 'decimal' | 'lookup' | 'multiple' | 'choice';
  lookup?: string;
  choices?: string[];
  required?: boolean;
  min?: number;
  max?: number;
};

const text = (key: string, label: string, required = false): Field => ({ key, label, kind: 'text', required });
const link = (key: string, label: string): Field => ({ key, label, kind: 'link' });
const date = (key: string, label: string): Field => ({ key, label, kind: 'date' });
const integer = (key: string, label: string, min = 0, max = 2147483647, required = false): Field => ({ key, label, kind: 'integer', min, max, required });
const lookup = (key: string, label: string, source: string, required = false): Field => ({ key, label, kind: 'lookup', lookup: source, required });
const multiple = (key: string, label: string, source: string, required = false): Field => ({ key, label, kind: 'multiple', lookup: source, required });
const choice = (key: string, label: string, ...choices: string[]): Field => ({ key, label, kind: 'choice', choices });
const cotaStatuses = ['Ongoing Assessment', 'Under Review', 'Pending Approval', 'Completed'];
const plants = multiple('plantIds', 'Power plants', 'plants');
const engineer = (label: string) => lookup('engineerId', label, 'personnel');
const coordinates = (key: string, label: string, maximum: number): Field =>
  ({ key, label, kind: 'decimal', min: -maximum, max: maximum });

export const stageFields = {
  pass: [
    integer('number', 'OTCA number', 0, 2147483647, true), choice('status', 'OTCA status', 'Ongoing Ticket', 'Closed Ticket'),
    date('applicationDate', 'OTCA / EVOSS application date'), engineer('PASS / COTA engineer'), plants,
    text('powerPlantNameAsApplied', 'Plant name as applied'),
    integer('plantCapacityInMwacAsApplied', 'Plant capacity as applied (MWac)'),
    date('targetCommercialOperationDateAsApplied', 'Target COD as applied'),
    coordinates('plantSLocationLattitude', 'Plant latitude', 90), coordinates('plantSLocationLongitude', 'Plant longitude', 180),
    lookup('substationId', 'NGCP substation connection', 'substations'), lookup('voltageId', 'Voltage level', 'voltages'),
    choice('methodOfConnection', 'Method of connection', 'Direct Connection', 'Embedded Connection', 'Tap Connection', 'Thru Non-NGCP Substation'),
    choice('connectionConfiguration', 'Connection configuration', 'Double Circuit', 'Single Circuit'),
    text('proposedConnectionScheme', 'Proposed connection scheme'), date('activePassDeadline', 'Active PASS deadline'),
  ],
  cota: [
    engineer('PASS / COTA engineer'),
    date('cotaStartDate', 'COTA start date'), date('cotaStopDate', 'COTA stop date'), date('cotaResumeDate', 'COTA resume date'),
    date('cotaSubmissionDateForReview', 'COTA submission for review'), date('cotaDashUploadingDate', 'COTA DASH upload date'),
    link('cotaDashLink', 'COTA DASH link'), date('cotaReleasedDateToRra', 'COTA release to RRA'),
    link('cotaDocumentLink', 'COTA document link'),
    choice('proceedToSisStage', 'Proceed to SIS stage', 'Yes', 'No'), lookup('studyId', 'SIS stage', 'studies'),
  ],
  'sis-fs': [
    text('sisCode', 'SIS ID', true), plants, engineer('SIS engineer in charge'),
    date('targetStartDateInOos', 'Target start date in OOS'), choice('sisCreatorType', 'SIS creator type', 'NGCP', 'Third Party'),
    lookup('providerId', 'QSP name', 'providers'),
    choice('sisReportType', 'SIS report type', 'SIS Full Blown Report', 'SIS Highlights Report', 'Highlights with Full Blown Report'),
    text('powerPlantNameAsReflectedInTheSisReport', 'Plant name as reflected in the SIS report'),
    text('plantCapacityInMwacAsReflectedInTheSisReport', 'Plant capacity as reflected in the SIS report (MWac)'),
    date('actualStartDateOfSisEngineer', 'Actual start date of SIS engineer'), date('finalSubmissionDateOfQsp', 'QSP final submission date'),
    date('sisSubmissionDateForReview', 'SIS submission for review'), date('sisDashUploadingDate', 'SIS DASH upload date'),
    link('sisDashLink', 'SIS DASH link'), date('sisReleasedDateToRra', 'SIS release to RRA'),
    link('sisDocumentLink', 'SIS document link'), date('sisStopDate', 'SIS stop date'), date('sisResumeDate', 'SIS resume date'),
    choice('status', 'SIS status', 'Queued SIS', 'Ongoing Assessment', 'Under Review', 'Pending Approval', 'Completed', 'Exempted', 'Ongoing SIS'),
    lookup('categoryId', 'Grid connection requirement category', 'categories'), choice('fsStatus', 'FS status', 'Queued', 'Ongoing', 'Completed'),
  ],
  memos: [
    text('title', 'Memo title'), multiple('plantIds', 'Projects involved', 'plants', true),
    multiple('typeIds', 'Memo request types', 'memoTypes', true), engineer('Assigned engineer'),
    date('dateAssigned', 'Date assigned'), date('dateStartedByEngineer', 'Date started by engineer'),
    date('dateSubmissionForReview', 'Submission for review'), date('dateUploadedToDash', 'DASH upload date'),
    link('dashLink', 'Memo DASH link'), date('dateForwardedToRra', 'Date forwarded to RRA'),
    link('memoCopyLink', 'Memo copy link'), choice('status', 'Memo status', 'Queued', ...cotaStatuses),
    text('detailsOfApprovedInterimConnection', 'Details of approved interim connection'),
    date('estimatedTargetCompletionOfInterimConnection', 'Estimated target completion of interim connection'),
    date('newTargetCodEtc', 'New target COD / ETC'), text('remarks', 'Remarks'),
  ],
  tdp: [
    text('name', 'Transmission development project name', true), choice('gridArea', 'Grid area', 'Luzon', 'Visayas', 'Mindanao'),
    choice('ercStatus', 'ERC status', 'Not Yet Filed', 'Awaiting Approval', 'Approved'), date('etc', 'Estimated target completion'),
  ],
  component: [
    text('name', 'Project component name', true), date('etc', 'Component estimated target completion'),
    integer('preconActivities', 'Preconstruction activities (%)', 0, 100), integer('constructionCompletion', 'Construction completion (%)', 0, 100),
    text('remarks', 'Remarks'),
  ],
  connection: [
    lookup('studyId', 'SIS report', 'studies'),
    text('detailsOfGridConnectionRequirements', 'Grid connection requirements'),
    lookup('componentId', 'Equivalent TDP project component', 'components'),
  ],
} satisfies Record<string, Field[]>;

export type Stage = keyof typeof stageFields;
export const stageSchema = z.enum(['pass', 'cota', 'sis-fs', 'memos', 'tdp', 'component', 'connection']);
export const cotaStarted = {
  OR: ['cotaStatus', 'cotaStartDate', 'cotaStopDate', 'cotaResumeDate', 'cotaSubmissionDateForReview', 'cotaDashUploadingDate', 'cotaReleasedDateToRra']
    .map(key => ({ [key]: { not: null } })),
};

export function queueFields(stage: Stage, create: boolean): Field[] {
  const fields = stageFields[stage];
  if (stage === 'component') return [lookup('projectId', 'TDP mother project', 'tdp', create), ...fields.map(field => create ? field : { ...field, required: false })];
  if (stage === 'connection' && create) return fields.map(field => field.key === 'studyId' ? { ...field, required: true } : field);
  if (!create) return fields.map(field => ({ ...field, required: false }));
  if (stage === 'cota') return [lookup('otcaId', 'Existing OTCA / PASS record', 'pendingCota', true), ...fields];
  return fields;
}

export function parseFields(stage: Stage, value: unknown, create: boolean) {
  const shape: Record<string, z.ZodType> = {};
  if (stage === 'memos' && create) shape.letterId = id.optional();
  if (stage === 'memos') shape.typeNames = z.array(title).min(1).max(50).optional();
  for (const field of queueFields(stage, create)) {
    const limits = { min: field.min ?? 0, max: field.max ?? 2147483647 };
    const input = field.kind === 'date' ? z.string().date().transform(value => new Date(value))
      : field.kind === 'integer' ? z.number().int().min(limits.min).max(limits.max)
      : field.kind === 'decimal' ? z.number().min(limits.min).max(limits.max)
      : field.kind === 'choice' ? z.enum(field.choices!)
      : field.kind === 'lookup' ? id
      : field.kind === 'multiple' ? z.array(id).min(field.required ? 1 : 0).max(50)
      : field.kind === 'link' ? z.string().trim().max(4096).pipe(z.url({ protocol: /^https?$/ }))
      : title;
    shape[field.key] = field.required && field.key !== 'typeIds'
      ? input : field.kind === 'multiple' ? input.optional() : input.nullable().optional();
  }
  return z.object(shape).strict().parse(value);
}
