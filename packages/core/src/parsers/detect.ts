import type { SourceType } from '../types';

/**
 * Auto-detect a source file's type from its filename. Run before content
 * inspection so the dispatcher knows which parser to invoke.
 *
 * Returns 'other' if the filename doesn't match any known pattern.
 */
export function detectSourceType(filename: string): SourceType {
  const lower = filename.toLowerCase();

  if (/(creative\s)?(jan|feb|march|april|may|jun|jul|aug|sep|oct|nov|dec)\b.*traffic/i.test(lower)) {
    return 'traffic_monthly';
  }
  if (/osc[\s_-]*report/i.test(lower)) {
    return 'osc_report';
  }
  if (/sales[\s_-]*log/i.test(lower)) {
    return 'sales_log';
  }
  if (/marketing[\s_-]*scorecard/i.test(lower)) {
    return 'marketing_scorecard';
  }
  if (/sds[\s_-]*report/i.test(lower)) {
    return 'sds_report';
  }
  if (/area[\s_-]*cma/i.test(lower)) {
    return 'area_cma';
  }
  if (/(feature|deep[\s_-]*dive)[\s_-]*cma/i.test(lower)) {
    return 'feature_cma';
  }
  return 'other';
}
